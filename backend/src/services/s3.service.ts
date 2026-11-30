import { S3Client, PutObjectCommand, S3ClientConfig } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config/env';

export interface PresignedUrlRequestParams {
  filename: string;
  contentType?: string;
  expiresIn?: number; // seconds, default 900 (15 min)
  prefix?: string;    // default 'backups'
  serverName?: string;
  projectName?: string;
}

export interface PresignedUrlResult {
  success: boolean;
  presignedUrl: string;
  key: string;
  bucket: string;
  region: string;
  expiresIn: number;
  uploadMethod: 'PUT';
  headers: {
    'Content-Type': string;
  };
  curlExample: string;
}

class S3Service {
  /**
   * Instantiate and return configured S3Client.
   * If AWS_WITHOUT_KEY is true, uses IAM role / default credential provider chain (production).
   * If false, passes explicit accessKeyId & secretAccessKey (DEV/QA/UAT).
   */
  getS3Client(): S3Client {
    const region = config.AWS_S3_REGION || 'ap-south-1';
    const clientOptions: S3ClientConfig = {
      region,
    };

    if (!config.AWS_WITHOUT_KEY && config.AWS_ACCESS_KEY_ID && config.AWS_SECRET_ACCESS_KEY) {
      clientOptions.credentials = {
        accessKeyId: config.AWS_ACCESS_KEY_ID,
        secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
      };
    }

    return new S3Client(clientOptions);
  }

  /**
   * Generate an S3 PUT Presigned URL allowing clients to upload backup zip/archive files directly to AWS S3.
   */
  async generatePresignedUrl(params: PresignedUrlRequestParams): Promise<PresignedUrlResult> {
    if (!config.AWS_S3_ENABLED) {
      throw new Error('AWS S3 cloud storage is currently disabled in System Settings (AWS_S3_ENABLED=false).');
    }

    const bucket = config.AWS_S3_BUCKET || 'backuppulse-bucket';
    const region = config.AWS_S3_REGION || 'ap-south-1';

    if (!bucket) {
      throw new Error('AWS_S3_BUCKET is not configured.');
    }

    // Clean and sanitize filename (prevent path traversal)
    let rawFilename = (params.filename || 'backup.zip').trim();
    rawFilename = rawFilename.replace(/(\.\.[\/\\])+/g, '').replace(/^[\\\/]+/, '');
    if (!rawFilename) {
      rawFilename = `backup_${Date.now()}.zip`;
    }

    // Object key formatting
    const prefix = params.prefix ? params.prefix.replace(/^\/+|\/+$/g, '') : 'backups';
    const key = prefix ? `${prefix}/${rawFilename}` : rawFilename;

    // Detect or default content type
    let contentType = params.contentType?.trim();
    if (!contentType) {
      const lower = rawFilename.toLowerCase();
      if (lower.endsWith('.zip')) contentType = 'application/zip';
      else if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz')) contentType = 'application/gzip';
      else if (lower.endsWith('.sql')) contentType = 'application/sql';
      else if (lower.endsWith('.tar')) contentType = 'application/x-tar';
      else contentType = 'application/octet-stream';
    }

    const expiresIn = Math.min(Math.max(params.expiresIn ? Number(params.expiresIn) : 900, 60), 86400); // 1 min to 24 hours

    const s3Client = this.getS3Client();

    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
      Metadata: {
        'uploaded-by': 'backuppulse-agent',
        ...(params.projectName ? { 'project-name': params.projectName } : {}),
        ...(params.serverName ? { 'server-name': params.serverName } : {}),
      },
    });

    const presignedUrl = await getSignedUrl(s3Client, command, { expiresIn });

    const curlExample = `curl -X PUT -T "${rawFilename}" -H "Content-Type: ${contentType}" "${presignedUrl}"`;

    return {
      success: true,
      presignedUrl,
      key,
      bucket,
      region,
      expiresIn,
      uploadMethod: 'PUT',
      headers: {
        'Content-Type': contentType,
      },
      curlExample,
    };
  }

  /**
   * Test S3 connectivity & configuration by generating a diagnostic sample presigned URL.
   */
  async testS3Connection(): Promise<{ success: boolean; message: string; details?: any }> {
    if (!config.AWS_S3_BUCKET) {
      return {
        success: false,
        message: 'AWS_S3_BUCKET name is not configured in settings.',
      };
    }

    try {
      const sample = await this.generatePresignedUrl({
        filename: 'connection_test_diagnostic.zip',
        expiresIn: 300,
        prefix: 'diagnostics',
      });

      const mode = config.AWS_WITHOUT_KEY ? 'IAM Role (AWS_WITHOUT_KEY=true)' : 'Access Keys (AWS_WITHOUT_KEY=false)';

      return {
        success: true,
        message: `Successfully verified AWS S3 configuration using ${mode}. Generated valid presigned upload URL for bucket "${sample.bucket}" in region "${sample.region}".`,
        details: {
          bucket: sample.bucket,
          region: sample.region,
          key: sample.key,
          mode,
          expiresIn: sample.expiresIn,
          presignedUrlPreview: sample.presignedUrl.slice(0, 80) + '...',
        },
      };
    } catch (err: any) {
      return {
        success: false,
        message: `AWS S3 verification failed: ${err.message}`,
      };
    }
  }
}

export const s3Service = new S3Service();
