import { S3Client, PutObjectCommand, HeadBucketCommand, S3ClientConfig } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import crypto from 'crypto';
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
  useIamRole?: boolean;
  awsAccessKeyId?: string | null;
  awsSecretAccessKey?: string | null;
  endpointUrl?: string | null;
  storageClass?: string | null;
}

export interface PresignedUrlResult {
  success: boolean;
  presignedUrl: string;
  key: string;
  bucket: string;
  region: string;
  projectName?: string;
  serverName?: string;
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
  useIamRole?: boolean;
  awsAccessKeyId?: string | null;
  awsSecretAccessKey?: string | null;
  endpointUrl?: string | null;
  storageClass?: string | null;
  bucketId?: string;
}

export interface S3ClientBuildOptions {
  region?: string;
  useIamRole?: boolean;
  awsAccessKeyId?: string | null;
  awsSecretAccessKey?: string | null;
  endpointUrl?: string | null;
}

export function maskSecretValue(val?: string | null): string | null {
  if (!val || !val.trim()) return null;
  const trimmed = val.trim();
  if (trimmed.length <= 4) return '••••••••';
  return '••••••••••••' + trimmed.slice(-4);
}

export function maskAccessKeyPreview(val?: string | null): string | null {
  if (!val || !val.trim()) return null;
  const trimmed = val.trim();
  if (trimmed.length <= 8) return trimmed.slice(0, 2) + '••••' + trimmed.slice(-2);
  return trimmed.slice(0, 4) + '••••••••' + trimmed.slice(-4);
}

class S3Service {
  private clientCache: Map<string, S3Client> = new Map();

  /**
   * Instantiate and return configured S3Client for a specific bucket/region/credential profile.
   * - If useIamRole is true: omits static credentials so AWS SDK uses IAM Role / Instance Profile / IRSA.
   * - If useIamRole is false and explicit keys are provided: uses those bucket-specific keys.
   * - Otherwise falls back to global AWS_* settings in System Settings.
   */
  getS3Client(options: string | S3ClientBuildOptions = {}): S3Client {
    const opts: S3ClientBuildOptions =
      typeof options === 'string' ? { region: options } : options;

    const region = opts.region || config.AWS_S3_REGION || 'ap-south-1';
    const endpointUrl = opts.endpointUrl?.trim() || undefined;

    const hasBucketExplicitKeys = Boolean(
      opts.awsAccessKeyId && opts.awsAccessKeyId.trim() &&
      opts.awsSecretAccessKey && opts.awsSecretAccessKey.trim()
    );

    let effectiveUseIamRole: boolean;
    let accessKeyId = '';
    let secretAccessKey = '';

    if (opts.useIamRole === true) {
      effectiveUseIamRole = true;
    } else if (opts.useIamRole === false && hasBucketExplicitKeys) {
      effectiveUseIamRole = false;
      accessKeyId = opts.awsAccessKeyId!.trim();
      secretAccessKey = opts.awsSecretAccessKey!.trim();
    } else if (hasBucketExplicitKeys) {
      effectiveUseIamRole = false;
      accessKeyId = opts.awsAccessKeyId!.trim();
      secretAccessKey = opts.awsSecretAccessKey!.trim();
    } else {
      effectiveUseIamRole = config.AWS_WITHOUT_KEY;
      if (!effectiveUseIamRole && config.AWS_ACCESS_KEY_ID && config.AWS_SECRET_ACCESS_KEY) {
        accessKeyId = config.AWS_ACCESS_KEY_ID;
        secretAccessKey = config.AWS_SECRET_ACCESS_KEY;
      }
    }

    const cacheKey = crypto
      .createHash('sha256')
      .update(`${region}|${effectiveUseIamRole}|${accessKeyId}|${secretAccessKey}|${endpointUrl || ''}`)
      .digest('hex');

    const cached = this.clientCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const clientOptions: S3ClientConfig = {
      region,
    };

    if (!effectiveUseIamRole && accessKeyId && secretAccessKey) {
      clientOptions.credentials = {
        accessKeyId,
        secretAccessKey,
      };
    }

    if (endpointUrl) {
      clientOptions.endpoint = endpointUrl;
      clientOptions.forcePathStyle = true;
    }

    const client = new S3Client(clientOptions);
    this.clientCache.set(cacheKey, client);
    return client;
  }

  /**
   * Initialize S3 Buckets table on boot from existing global settings, ProjectStorageConfigs, and ApiKeys
   * ONLY if s3_buckets is currently empty (non-destructive seed).
   */
  async initS3Buckets(): Promise<void> {
    try {
      const existingCount = await prisma.s3Bucket.count();
      if (existingCount > 0) return;

      const seeds = new Map<string, {
        bucketName: string;
        region: string;
        defaultPrefix: string;
        useIamRole: boolean;
        awsAccessKeyId: string | null;
        awsSecretAccessKey: string | null;
        isEnabled: boolean;
        isDefault: boolean;
        description: string;
      }>();

      // 1. Global configured default bucket
      if (config.AWS_S3_BUCKET && config.AWS_S3_BUCKET.trim()) {
        const globalName = config.AWS_S3_BUCKET.trim().toLowerCase();
        seeds.set(globalName, {
          bucketName: globalName,
          region: config.AWS_S3_REGION || 'ap-south-1',
          defaultPrefix: 'backups',
          useIamRole: config.AWS_WITHOUT_KEY,
          awsAccessKeyId: config.AWS_WITHOUT_KEY ? null : (config.AWS_ACCESS_KEY_ID || null),
          awsSecretAccessKey: config.AWS_WITHOUT_KEY ? null : (config.AWS_SECRET_ACCESS_KEY || null),
          isEnabled: config.AWS_S3_ENABLED,
          isDefault: true,
          description: 'Primary System Default S3 Vault (auto-imported from System Settings)',
        });
      }

      // 2. Existing ProjectStorageConfig buckets
      const projectConfigs = await prisma.projectStorageConfig.findMany();
      for (const pc of projectConfigs) {
        const bName = pc.s3Bucket?.trim().toLowerCase();
        if (bName && !seeds.has(bName)) {
          seeds.set(bName, {
            bucketName: bName,
            region: pc.s3Region?.trim() || config.AWS_S3_REGION || 'ap-south-1',
            defaultPrefix: pc.s3Prefix?.trim() || 'backups',
            useIamRole: config.AWS_WITHOUT_KEY,
            awsAccessKeyId: config.AWS_WITHOUT_KEY ? null : (config.AWS_ACCESS_KEY_ID || null),
            awsSecretAccessKey: config.AWS_WITHOUT_KEY ? null : (config.AWS_SECRET_ACCESS_KEY || null),
            isEnabled: true,
            isDefault: false,
            description: pc.description || `Project vault for ${pc.projectName}`,
          });
        }
      }

      // 3. Existing ApiKey bucket overrides
      const tokenBuckets = await prisma.apiKey.findMany({
        where: { s3Bucket: { not: null } },
        select: { s3Bucket: true, s3Region: true, name: true },
      });
      for (const tk of tokenBuckets) {
        const bName = tk.s3Bucket?.trim().toLowerCase();
        if (bName && !seeds.has(bName)) {
          seeds.set(bName, {
            bucketName: bName,
            region: tk.s3Region?.trim() || config.AWS_S3_REGION || 'ap-south-1',
            defaultPrefix: 'backups',
            useIamRole: config.AWS_WITHOUT_KEY,
            awsAccessKeyId: config.AWS_WITHOUT_KEY ? null : (config.AWS_ACCESS_KEY_ID || null),
            awsSecretAccessKey: config.AWS_WITHOUT_KEY ? null : (config.AWS_SECRET_ACCESS_KEY || null),
            isEnabled: true,
            isDefault: false,
            description: `Token override bucket (${tk.name})`,
          });
        }
      }

      for (const seed of seeds.values()) {
        await prisma.s3Bucket.create({
          data: {
            ...seed,
            createdBy: 'system',
          },
        }).catch(() => {});
      }

      if (seeds.size > 0) {
        console.log(`[S3-BUCKETS] Auto-seeded ${seeds.size} bucket(s) into s3_buckets registry.`);
      }
    } catch (err: any) {
      console.warn('[S3-BUCKETS] Skip initial seed:', err.message);
    }
  }

  /**
   * Resolve storage bucket & region using Option C (Hierarchical Hybrid Cascade)
   * enriched with Bucket Management credentials, IAM Role Mode, and Enabled guard.
   */
  async resolveStorageConfig(options: {
    tokenRecord?: any;
    requestedProject?: string;
    requestedBucket?: string;
    isMaster?: boolean;
  }): Promise<StorageResolutionResult> {
    const { tokenRecord, requestedProject, requestedBucket, isMaster } = options;

    let resolved: StorageResolutionResult | null = null;
    const effectiveProject = tokenRecord?.projectName || requestedProject;

    // Tier 1: Token explicit direct override
    if (tokenRecord?.s3Bucket && tokenRecord.s3Bucket.trim()) {
      resolved = {
        bucket: tokenRecord.s3Bucket.trim().toLowerCase(),
        region: tokenRecord.s3Region?.trim() || config.AWS_S3_REGION || 'ap-south-1',
        prefix: 'backups',
        projectName: effectiveProject,
        source: 'TOKEN_OVERRIDE',
      };
    }

    // Tier 2: Project Storage Config Mapping in database
    if (!resolved && effectiveProject && effectiveProject.trim()) {
      try {
        const projectConfig = await prisma.projectStorageConfig.findUnique({
          where: { projectName: effectiveProject.trim() },
        });

        if (projectConfig && projectConfig.s3Bucket) {
          resolved = {
            bucket: projectConfig.s3Bucket.trim().toLowerCase(),
            region: projectConfig.s3Region?.trim() || config.AWS_S3_REGION || 'ap-south-1',
            prefix: projectConfig.s3Prefix?.trim() || 'backups',
            projectName: effectiveProject.trim(),
            source: 'PROJECT_MAPPING',
          };
        }
      } catch {
        // Fallback cleanly
      }
    }

    // Master key explicit override
    if (!resolved && isMaster && requestedBucket && requestedBucket.trim()) {
      resolved = {
        bucket: requestedBucket.trim().toLowerCase(),
        region: config.AWS_S3_REGION || 'ap-south-1',
        prefix: 'backups',
        projectName: effectiveProject,
        source: 'TOKEN_OVERRIDE',
      };
    }

    // Tier 3: Managed Default Bucket or Global System Fallback
    if (!resolved) {
      let defaultBucketRecord: any = null;
      try {
        defaultBucketRecord = await prisma.s3Bucket.findFirst({
          where: { isDefault: true },
        });
      } catch {
        // Ignore if table not migrated yet
      }

      resolved = {
        bucket: defaultBucketRecord?.bucketName || (config.AWS_S3_BUCKET || 'backuppulse-bucket').toLowerCase(),
        region: defaultBucketRecord?.region || config.AWS_S3_REGION || 'ap-south-1',
        prefix: defaultBucketRecord?.defaultPrefix || 'backups',
        projectName: effectiveProject,
        source: 'SYSTEM_DEFAULT',
      };
    }

    // Enrich with registered S3Bucket policy & credentials
    try {
      const bucketRecord = await prisma.s3Bucket.findUnique({
        where: { bucketName: resolved.bucket },
      });

      if (bucketRecord) {
        if (!bucketRecord.isEnabled) {
          throw new Error(
            `Storage bucket "${bucketRecord.bucketName}" is currently DISABLED in Bucket Management. Re-enable it to accept uploads.`
          );
        }
        resolved.bucketId = bucketRecord.id;
        resolved.region = (resolved.source === 'TOKEN_OVERRIDE' && tokenRecord?.s3Region)
          ? tokenRecord.s3Region.trim()
          : bucketRecord.region || resolved.region;
        resolved.prefix = resolved.prefix || bucketRecord.defaultPrefix || 'backups';
        resolved.useIamRole = bucketRecord.useIamRole;
        resolved.awsAccessKeyId = bucketRecord.awsAccessKeyId;
        resolved.awsSecretAccessKey = bucketRecord.awsSecretAccessKey;
        resolved.endpointUrl = bucketRecord.endpointUrl;
        resolved.storageClass = bucketRecord.storageClass;
      }
    } catch (err: any) {
      if (err.message?.includes('DISABLED in Bucket Management')) {
        throw err;
      }
    }

    return resolved;
  }

  /**
   * Generate an S3 PUT Presigned URL allowing clients to upload backup zip/archive files directly to AWS S3.
   */
  async generatePresignedUrl(params: PresignedUrlRequestParams): Promise<PresignedUrlResult> {
    if (!config.AWS_S3_ENABLED) {
      throw new Error('AWS S3 cloud storage is currently disabled in System Settings (AWS_S3_ENABLED=false).');
    }

    const bucket = (params.bucket || config.AWS_S3_BUCKET || 'backuppulse-bucket').trim();
    const region = (params.region || config.AWS_S3_REGION || 'ap-south-1').trim();

    if (!bucket) {
      throw new Error('AWS S3 bucket is not configured or resolved.');
    }

    // Clean and sanitize filename (prevent path traversal)
    let rawFilename = (params.filename || 'backup.zip').trim();
    rawFilename = rawFilename.replace(/(\.\.[\/\\])+/g, '').replace(/^[\\\/]+/, '');
    if (!rawFilename) {
      rawFilename = `backup_${Date.now()}.zip`;
    }

    // Object key formatting (includes projectName segment when supplied)
    const prefix = params.prefix !== undefined ? params.prefix.replace(/^\/+|\/+$/g, '') : 'backups';
    const cleanProject = params.projectName
      ? params.projectName.trim().replace(/[\/\\]+/g, '-').replace(/^\.+/, '')
      : '';

    const keySegments: string[] = [];
    if (prefix) keySegments.push(prefix);
    if (
      cleanProject &&
      prefix.toLowerCase() !== cleanProject.toLowerCase() &&
      !prefix.toLowerCase().endsWith(`/${cleanProject.toLowerCase()}`)
    ) {
      keySegments.push(cleanProject);
    }
    keySegments.push(rawFilename);
    const key = keySegments.join('/');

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

    const expiresIn = Math.min(Math.max(params.expiresIn ? Number(params.expiresIn) : 900, 60), 86400);

    const s3Client = this.getS3Client({
      region,
      useIamRole: params.useIamRole,
      awsAccessKeyId: params.awsAccessKeyId,
      awsSecretAccessKey: params.awsSecretAccessKey,
      endpointUrl: params.endpointUrl,
    });

    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
      ...(params.storageClass && params.storageClass !== 'STANDARD' ? { StorageClass: params.storageClass as any } : {}),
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
      ...(cleanProject ? { projectName: cleanProject } : {}),
      ...(params.serverName?.trim() ? { serverName: params.serverName.trim() } : {}),
      expiresIn,
      uploadMethod: 'PUT',
      headers: {
        'Content-Type': contentType,
      },
      curlExample,
    };
  }

  /**
   * Test S3 connectivity & configuration:
   * 1. Validates presigned URL generation using exact credentials/IAM role
   * 2. Executes a live HeadBucket probe against AWS S3 (with 5s timeout)
   */
  async testS3Connection(
    customBucket?: string,
    customRegion?: string,
    overrides?: {
      useIamRole?: boolean;
      awsAccessKeyId?: string | null;
      awsSecretAccessKey?: string | null;
      endpointUrl?: string | null;
    }
  ): Promise<{ success: boolean; message: string; details?: any }> {
    const bucket = (customBucket || config.AWS_S3_BUCKET || 'backuppulse-bucket').trim();
    const region = (customRegion || config.AWS_S3_REGION || 'ap-south-1').trim();

    if (!bucket) {
      return {
        success: false,
        message: 'AWS S3 bucket name is not configured.',
      };
    }

    let useIamRole = overrides?.useIamRole;
    let awsAccessKeyId = overrides?.awsAccessKeyId;
    let awsSecretAccessKey = overrides?.awsSecretAccessKey;
    let endpointUrl = overrides?.endpointUrl;

    if (overrides === undefined) {
      try {
        const dbBucket = await prisma.s3Bucket.findUnique({ where: { bucketName: bucket.toLowerCase() } });
        if (dbBucket) {
          useIamRole = dbBucket.useIamRole;
          awsAccessKeyId = dbBucket.awsAccessKeyId;
          awsSecretAccessKey = dbBucket.awsSecretAccessKey;
          endpointUrl = dbBucket.endpointUrl;
        }
      } catch {
        // Ignore if unavailable
      }
    }

    const effectiveIam = useIamRole !== undefined ? useIamRole : config.AWS_WITHOUT_KEY;
    const mode = effectiveIam
      ? 'IAM Roles Mode (No static keys)'
      : awsAccessKeyId && awsSecretAccessKey
      ? 'Bucket Explicit Access Keys'
      : 'Global System Access Keys';

    const started = Date.now();
    let presignedPreview = '';

    try {
      const sample = await this.generatePresignedUrl({
        bucket,
        region,
        filename: 'connection_test_diagnostic.zip',
        expiresIn: 300,
        prefix: 'diagnostics',
        useIamRole: effectiveIam,
        awsAccessKeyId,
        awsSecretAccessKey,
        endpointUrl,
      });
      presignedPreview = sample.presignedUrl.slice(0, 80) + '...';
    } catch (signErr: any) {
      return {
        success: false,
        message: `Presigned URL signing failed (${mode}): ${signErr.message}`,
        details: { bucket, region, mode, presignValid: false, liveProbe: false },
      };
    }

    const client = this.getS3Client({
      region,
      useIamRole: effectiveIam,
      awsAccessKeyId,
      awsSecretAccessKey,
      endpointUrl,
    });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);

    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }), {
        abortSignal: controller.signal,
      });
      clearTimeout(timer);
      const latencyMs = Date.now() - started;

      return {
        success: true,
        message: `Live S3 connection verified for bucket "${bucket}" (${region}) using ${mode} in ${latencyMs}ms.`,
        details: {
          bucket,
          region,
          mode,
          latencyMs,
          presignValid: true,
          liveProbe: true,
          presignedUrlPreview: presignedPreview,
        },
      };
    } catch (err: any) {
      clearTimeout(timer);
      const latencyMs = Date.now() - started;
      const statusCode = err?.$metadata?.httpStatusCode;
      const errName = err?.name || 'S3Error';
      let reason = err?.message || 'Unknown S3 error';

      if (err?.name === 'AbortError') {
        reason = 'Connection timed out after 5000ms reaching AWS S3 endpoint.';
      } else if (statusCode === 404 || errName === 'NotFound') {
        reason = `Bucket "${bucket}" does not exist in AWS S3 (HTTP 404 NotFound).`;
      } else if (statusCode === 403 || errName === 'Forbidden' || errName === 'AccessDenied') {
        reason = `Access Denied (HTTP 403) — verify IAM permissions (s3:ListBucket, s3:PutObject) and credentials.`;
      } else if (statusCode === 301 || errName === 'PermanentRedirect') {
        reason = `Region mismatch (HTTP 301 PermanentRedirect) — bucket "${bucket}" exists in a different AWS region than "${region}".`;
      }

      return {
        success: false,
        message: `${reason} (Presigned URL signing succeeded locally, live S3 HeadBucket check failed).`,
        details: {
          bucket,
          region,
          mode,
          latencyMs,
          httpStatusCode: statusCode || null,
          errorCode: errName,
          presignValid: true,
          liveProbe: false,
          presignedUrlPreview: presignedPreview,
        },
      };
    }
  }
}

export const s3Service = new S3Service();
