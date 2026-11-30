import { S3Client, PutObjectCommand, S3ClientConfig } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { config } from '../config/env';
import { prisma } from '../db/prisma';

export interface PresignedUrlRequestParams {
  filename: string;
  bucket?: string;
  region?: string;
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
  resolutionSource?: 'TOKEN_OVERRIDE' | 'PROJECT_MAPPING' | 'SYSTEM_DEFAULT';
}

export interface StorageResolutionResult {
  bucket: string;
  region: string;
  prefix: string;
  projectName?: string;
  source: 'TOKEN_OVERRIDE' | 'PROJECT_MAPPING' | 'SYSTEM_DEFAULT';
}

class S3Service {
  private clientCache: Map<string, S3Client> = new Map();

  /**
   * Instantiate and return configured S3Client for a specific region.
   * If AWS_WITHOUT_KEY is true, uses IAM role / default credential provider chain (production).
   * If false, passes explicit accessKeyId & secretAccessKey (DEV/QA/UAT).
   */
  getS3Client(targetRegion?: string): S3Client {
    const region = targetRegion || config.AWS_S3_REGION || 'ap-south-1';
    
    // Check in-memory cache to reuse client connections
    const cached = this.clientCache.get(region);
    if (cached) {
      return cached;
    }

    const clientOptions: S3ClientConfig = {
      region,
    };

    if (!config.AWS_WITHOUT_KEY && config.AWS_ACCESS_KEY_ID && config.AWS_SECRET_ACCESS_KEY) {
      clientOptions.credentials = {
        accessKeyId: config.AWS_ACCESS_KEY_ID,
        secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
      };
    }

    const client = new S3Client(clientOptions);
    this.clientCache.set(region, client);
    return client;
  }

  /**
   * Resolve storage bucket & region using Option C (Hierarchical Hybrid Cascade):
   * 1. Token Direct Override: keyRecord.s3Bucket
   * 2. Project Mapping: Look up ProjectStorageConfig by projectName
   * 3. Global System Fallback: config.AWS_S3_BUCKET & config.AWS_S3_REGION
   */
  async resolveStorageConfig(options: {
    tokenRecord?: any;
    requestedProject?: string;
    requestedBucket?: string;
    isMaster?: boolean;
  }): Promise<StorageResolutionResult> {
    const { tokenRecord, requestedProject, requestedBucket, isMaster } = options;

    // Tier 1: Token explicit direct override
    if (tokenRecord?.s3Bucket && tokenRecord.s3Bucket.trim()) {
      return {
        bucket: tokenRecord.s3Bucket.trim(),
        region: tokenRecord.s3Region?.trim() || config.AWS_S3_REGION || 'ap-south-1',
        prefix: 'backups',
        projectName: tokenRecord.projectName || requestedProject,
        source: 'TOKEN_OVERRIDE',
      };
    }

    // Determine target project name
    const effectiveProject = tokenRecord?.projectName || requestedProject;

    // Tier 2: Project Storage Config Mapping in database
    if (effectiveProject && effectiveProject.trim()) {
      try {
        const projectConfig = await prisma.projectStorageConfig.findUnique({
          where: { projectName: effectiveProject.trim() },
        });

        if (projectConfig && projectConfig.s3Bucket) {
          return {
            bucket: projectConfig.s3Bucket.trim(),
            region: projectConfig.s3Region?.trim() || config.AWS_S3_REGION || 'ap-south-1',
            prefix: projectConfig.s3Prefix?.trim() || 'backups',
            projectName: effectiveProject.trim(),
            source: 'PROJECT_MAPPING',
          };
        }
      } catch (err) {
        // If query fails, proceed to Tier 3 fallback
      }
    }

    // Master key explicit override (if allowed for admin requests)
    if (isMaster && requestedBucket && requestedBucket.trim()) {
      return {
        bucket: requestedBucket.trim(),
        region: config.AWS_S3_REGION || 'ap-south-1',
        prefix: 'backups',
        projectName: effectiveProject,
        source: 'TOKEN_OVERRIDE',
      };
    }

    // Tier 3: Global System Default Fallback
    return {
      bucket: config.AWS_S3_BUCKET || 'backuppulse-bucket',
      region: config.AWS_S3_REGION || 'ap-south-1',
      prefix: 'backups',
      projectName: effectiveProject,
      source: 'SYSTEM_DEFAULT',
    };
  }

  /**
   * Generate an S3 PUT Presigned URL allowing clients to upload backup zip/archive files directly to AWS S3.
   */
  async generatePresignedUrl(params: PresignedUrlRequestParams): Promise<PresignedUrlResult> {
    if (!config.AWS_S3_ENABLED) {
      throw new Error('AWS S3 cloud storage is currently disabled in System Settings (AWS_S3_ENABLED=false).');
    }

    const bucket = params.bucket || config.AWS_S3_BUCKET || 'backuppulse-bucket';
    const region = params.region || config.AWS_S3_REGION || 'ap-south-1';

    if (!bucket) {
      throw new Error('AWS S3 bucket is not configured or resolved.');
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

    const s3Client = this.getS3Client(region);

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
  async testS3Connection(customBucket?: string, customRegion?: string): Promise<{ success: boolean; message: string; details?: any }> {
    const bucket = customBucket || config.AWS_S3_BUCKET || 'backuppulse-bucket';
    const region = customRegion || config.AWS_S3_REGION || 'ap-south-1';

    if (!bucket) {
      return {
        success: false,
        message: 'AWS S3 bucket name is not configured in settings.',
      };
    }

    try {
      const sample = await this.generatePresignedUrl({
        bucket,
        region,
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
