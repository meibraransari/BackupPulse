import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import crypto from 'crypto';
import { prisma } from '../db/prisma';
import { config } from '../config/env';
import { s3Service, maskSecretValue, maskAccessKeyPreview } from '../services/s3.service';
import { recordAuditLog, getRequestMetadata } from '../services/audit.service';

/**
 * Validates token against:
 * 1. Dashboard/Swagger JWT Bearer session (if Authorization: Bearer <jwt> is valid)
 * 2. Master Ingestion API Key (via x-api-key header, Bearer header, body, or query)
 * 3. Scoped API Keys stored in the database (bkp_...)
 */
async function authenticateToken(request: FastifyRequest): Promise<{
  isValid: boolean;
  isMaster: boolean;
  username: string;
  keyRecord?: any;
  error?: string;
}> {
  // 1. Check if already verified by Fastify or verify Authorization Bearer JWT
  const existingUser = (request as any).user;
  if (existingUser && existingUser.username) {
    return {
      isValid: true,
      isMaster: existingUser.role === 'admin',
      username: existingUser.username,
    };
  }

  if (
    request.headers.authorization &&
    request.headers.authorization.toLowerCase().startsWith('bearer ')
  ) {
    try {
      await request.jwtVerify();
      const jwtUser = (request as any).user;
      if (jwtUser && jwtUser.username) {
        return {
          isValid: true,
          isMaster: jwtUser.role === 'admin',
          username: jwtUser.username,
        };
      }
    } catch {
      // Not a signed JWT (e.g., client sent Bearer bkp_<apiKey>); continue to API key checks below
    }
  }

  // 2. Extract API token from Headers, Body, or Query
  let token = (request.headers['x-api-key'] as string) || '';
  if (!token && request.headers.authorization) {
    const parts = request.headers.authorization.split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
      token = parts[1];
    }
  }
  if (!token && (request.body as any)?.token) {
    token = (request.body as any).token;
  }
  if (!token && (request.body as any)?.apiKey) {
    token = (request.body as any).apiKey;
  }
  if (!token && (request.query as any)?.token) {
    token = (request.query as any).token;
  }
  if (!token && (request.query as any)?.apiKey) {
    token = (request.query as any).apiKey;
  }

  if (!token || !token.trim()) {
    return {
      isValid: false,
      isMaster: false,
      username: 'anonymous',
      error:
        'Unauthorized: Missing API token or JWT. Click Authorize in Swagger (apiKeyAuth / bearerAuth) or pass x-api-key header / token parameter.',
    };
  }

  const cleanToken = token.trim();

  // 3. Match against Master Ingestion API Key
  if (cleanToken === config.INGESTION_API_KEY) {
    return {
      isValid: true,
      isMaster: true,
      username: 'master-token-client',
    };
  }

  // 4. Match against Scoped API Tokens in Database
  const hash = crypto.createHash('sha256').update(cleanToken).digest('hex');
  const keyRecord = await prisma.apiKey.findUnique({
    where: { keyHash: hash },
  });

  if (!keyRecord || !keyRecord.isActive || keyRecord.revokedAt) {
    return {
      isValid: false,
      isMaster: false,
      username: 'invalid-token',
      error: 'Unauthorized: Invalid or revoked API token.',
    };
  }

  if (keyRecord.expiresAt && keyRecord.expiresAt < new Date()) {
    return {
      isValid: false,
      isMaster: false,
      username: keyRecord.name,
      error: 'Unauthorized: API token has expired.',
    };
  }

  // Update token usage asynchronously
  prisma.apiKey
    .update({
      where: { id: keyRecord.id },
      data: {
        lastUsedAt: new Date(),
      },
    })
    .catch(() => {});

  return {
    isValid: true,
    isMaster: false,
    username: keyRecord.name,
    keyRecord,
  };
}

export async function storageRoutes(fastify: FastifyInstance): Promise<void> {
  const presignedResponseSchemas = {
    200: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        presignedUrl: { type: 'string' },
        key: { type: 'string' },
        bucket: { type: 'string' },
        region: { type: 'string' },
        projectName: { type: 'string' },
        serverName: { type: 'string' },
        resolutionSource: { type: 'string' },
        expiresIn: { type: 'integer' },
        uploadMethod: { type: 'string' },
        headers: {
          type: 'object',
          properties: {
            'Content-Type': { type: 'string' },
          },
        },
        curlExample: { type: 'string' },
        message: { type: 'string' },
      },
    },
    400: {
      type: 'object',
      properties: {
        error: { type: 'string' },
      },
    },
    401: {
      type: 'object',
      properties: {
        error: { type: 'string' },
      },
    },
    403: {
      type: 'object',
      properties: {
        error: { type: 'string' },
      },
    },
    500: {
      type: 'object',
      properties: {
        error: { type: 'string' },
      },
    },
  };

  const presignedSecurity: Array<Record<string, string[]>> = [{ apiKeyAuth: [] }, { bearerAuth: [] }];

  const presignedPostSchema = {
    description:
      'Generate an Amazon AWS S3 Presigned PUT URL allowing backup clients and servers to upload zip/tar archives directly to AWS S3. Authenticate via Swagger Authorize (x-api-key or Bearer JWT), x-api-key header, or token field in body.',
    tags: ['Storage & Presigned URLs'],
    security: presignedSecurity,
    body: {
      type: 'object',
      required: ['filename'],
      properties: {
        filename: {
          type: 'string',
          description: 'Name of the backup archive file (e.g. production_db_20261201.zip)',
        },
        projectName: {
          type: 'string',
          description: 'Project identifier (used for S3 bucket routing & key path; auto-inherited if using project-scoped API token)',
        },
        project_name: {
          type: 'string',
          description: 'Snake_case alias for projectName',
        },
        serverName: {
          type: 'string',
          description: 'Optional server/hostname identifier for S3 metadata tagging',
        },
        server_name: {
          type: 'string',
          description: 'Snake_case alias for serverName',
        },
        bucket: {
          type: 'string',
          description: 'Optional target S3 bucket override (Master key / Admin only)',
        },
        contentType: {
          type: 'string',
          description: 'MIME content type (defaults to application/zip, application/gzip, or octet-stream)',
          default: 'application/zip',
        },
        expiresIn: {
          type: 'integer',
          description: 'URL expiration lifetime in seconds (min 60s, max 86400s / 24h, default: 900s / 15m)',
          default: 900,
        },
        prefix: {
          type: 'string',
          description: 'Optional S3 key folder prefix (default: backups)',
          default: 'backups',
        },
        token: {
          type: 'string',
          description: 'Optional API token in body if not using Authorize / x-api-key header',
        },
        apiKey: {
          type: 'string',
          description: 'Alternative field name for API token',
        },
      },
    },
    response: presignedResponseSchemas,
  };

  const presignedGetSchema = {
    description:
      'GET variant to generate an Amazon AWS S3 Presigned PUT URL via query parameters. Authenticate via Swagger Authorize (x-api-key or Bearer JWT) or token query parameter.',
    tags: ['Storage & Presigned URLs'],
    security: presignedSecurity,
    querystring: {
      type: 'object',
      required: ['filename'],
      properties: {
        filename: { type: 'string', description: 'Name of the backup archive file (e.g. db_20261201.zip)' },
        projectName: { type: 'string', description: 'Project identifier for bucket routing & S3 key path' },
        project_name: { type: 'string', description: 'Snake_case alias for projectName' },
        serverName: { type: 'string', description: 'Optional server/hostname identifier' },
        server_name: { type: 'string', description: 'Snake_case alias for serverName' },
        bucket: { type: 'string', description: 'Optional target S3 bucket override (Master key / Admin only)' },
        contentType: { type: 'string', description: 'MIME type (e.g. application/zip)' },
        expiresIn: { type: 'integer', description: 'Expiration in seconds (60 - 86400)' },
        prefix: { type: 'string', description: 'S3 key prefix (default: backups)' },
        token: { type: 'string', description: 'API Token if not passing in header' },
        apiKey: { type: 'string', description: 'Alternative API Token query parameter' },
      },
    },
    response: presignedResponseSchemas,
  };

  const handlePresignedUrlRequest = async (request: FastifyRequest, reply: FastifyReply) => {
    // 1. Authenticate Token or JWT
    const authResult = await authenticateToken(request);
    if (!authResult.isValid) {
      return reply.status(401).send({ error: authResult.error || 'Unauthorized: Invalid API Token' });
    }

    // 2. Extract parameters (supports POST body or GET query, both camelCase and snake_case)
    const body = (request.body || {}) as any;
    const query = (request.query || {}) as any;

    const filename = (body.filename || query.filename || query.file || '').trim();
    if (!filename) {
      return reply.status(400).send({
        error: 'Missing required parameter: "filename" (e.g. backup_20261201.zip)',
      });
    }

    const contentType = body.contentType || query.contentType;
    const rawExpiresIn = body.expiresIn !== undefined && body.expiresIn !== '' ? body.expiresIn : query.expiresIn;
    const expiresIn =
      rawExpiresIn !== undefined && rawExpiresIn !== '' && !isNaN(Number(rawExpiresIn))
        ? Number(rawExpiresIn)
        : undefined;

    const prefix = body.prefix !== undefined ? body.prefix : query.prefix;
    const rawProjectName =
      body.projectName || body.project_name || query.projectName || query.project_name || authResult.keyRecord?.projectName;
    const projectName = rawProjectName ? String(rawProjectName).trim() : undefined;

    const rawServerName =
      body.serverName || body.server_name || query.serverName || query.server_name || authResult.keyRecord?.serverId;
    const serverName = rawServerName ? String(rawServerName).trim() : undefined;

    const requestedBucket = body.bucket || query.bucket;

    // Security check: If keyRecord is scoped to a specific project, ensure client doesn't attempt to spoof another project
    if (
      authResult.keyRecord?.projectName &&
      projectName &&
      authResult.keyRecord.projectName.toLowerCase() !== projectName.toLowerCase()
    ) {
      return reply.status(403).send({
        error: `Forbidden: This API token is scoped exclusively to project "${authResult.keyRecord.projectName}" and cannot generate upload URLs for project "${projectName}".`,
      });
    }

    // 3. Resolve Storage Configuration via Option C (Hierarchical Hybrid Cascade)
    let storageConfig;
    try {
      storageConfig = await s3Service.resolveStorageConfig({
        tokenRecord: authResult.keyRecord,
        requestedProject: projectName,
        requestedBucket,
        isMaster: authResult.isMaster,
      });
    } catch (err: any) {
      return reply.status(400).send({
        error: err.message || 'Failed to resolve S3 bucket configuration.',
      });
    }

    // 4. Generate Presigned URL via S3 Service
    try {
      const result = await s3Service.generatePresignedUrl({
        filename,
        bucket: storageConfig.bucket,
        region: storageConfig.region,
        contentType,
        expiresIn,
        prefix: prefix !== undefined && prefix !== '' ? prefix : storageConfig.prefix || 'backups',
        projectName: projectName || storageConfig.projectName,
        serverName,
        useIamRole: storageConfig.useIamRole,
        awsAccessKeyId: storageConfig.awsAccessKeyId,
        awsSecretAccessKey: storageConfig.awsSecretAccessKey,
        endpointUrl: storageConfig.endpointUrl,
        storageClass: storageConfig.storageClass,
      });

      // 5. Governance Audit Trail
      recordAuditLog({
        ...getRequestMetadata(request),
        userId: (request as any).user?.id || null,
        username: authResult.username,
        userRole: (request as any).user?.role || 'CLIENT_TOKEN',
        action: 'S3_PRESIGNED_URL_GENERATED',
        category: 'SYSTEM',
        targetResource: result.key,
        details: {
          bucket: result.bucket,
          region: result.region,
          key: result.key,
          projectName: result.projectName || projectName || null,
          serverName: result.serverName || serverName || null,
          expiresIn: result.expiresIn,
          authenticatedAs: authResult.username,
          isMaster: authResult.isMaster,
          resolutionSource: storageConfig.source,
          mappedProject: storageConfig.projectName,
        },
      }).catch(() => {});

      return reply.send({
        ...result,
        projectName: result.projectName || projectName || storageConfig.projectName,
        serverName: result.serverName || serverName,
        resolutionSource: storageConfig.source,
        message: 'Presigned upload URL generated successfully. Use HTTP PUT with provided headers to upload your archive.',
      });
    } catch (err: any) {
      return reply.status(400).send({
        error: err.message || 'Failed to generate S3 presigned URL.',
      });
    }
  };

  // Primary API endpoint: POST /api/v1/storage/s3/presigned-url
  fastify.post('/api/v1/storage/s3/presigned-url', { schema: presignedPostSchema }, handlePresignedUrlRequest);

  // Convenient GET support: GET /api/v1/storage/s3/presigned-url?filename=...
  fastify.get('/api/v1/storage/s3/presigned-url', { schema: presignedGetSchema }, handlePresignedUrlRequest);

  // ==============================================================================
  // Multi-Bucket Project Storage Configuration CRUD Endpoints (Option C)
  // ==============================================================================

  // List all project storage mappings
  fastify.get(
    '/api/v1/storage/projects',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'List all project-to-bucket S3 storage mappings (Option C Hierarchical Hybrid)',
        tags: ['Storage & Presigned URLs'],
        security: [{ bearerAuth: [] }],
      },
    },
    async (request: any, reply: any) => {
      try {
        const mappings = await prisma.projectStorageConfig.findMany({
          orderBy: { projectName: 'asc' },
        });
        return reply.send({ success: true, data: mappings });
      } catch (err: any) {
        return reply.status(500).send({ error: 'Failed to retrieve project storage mappings: ' + err.message });
      }
    }
  );

  // Create or Update a project storage mapping (Admin only)
  fastify.post(
    '/api/v1/storage/projects',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Create or update project S3 bucket and region mapping',
        tags: ['Storage & Presigned URLs'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          required: ['projectName', 's3Bucket'],
          properties: {
            projectName: { type: 'string', minLength: 2, maxLength: 100 },
            s3Bucket: { type: 'string', minLength: 3, maxLength: 63 },
            s3Region: { type: 'string', default: 'ap-south-1' },
            s3Prefix: { type: 'string', default: 'backups' },
            description: { type: 'string' },
          },
        },
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can configure project storage mappings.' });
      }

      const { projectName, s3Bucket, s3Region, s3Prefix, description } = request.body;

      if (!projectName || !projectName.trim()) {
        return reply.status(400).send({ error: 'Project name is required.' });
      }
      if (!s3Bucket || !s3Bucket.trim()) {
        return reply.status(400).send({ error: 'S3 bucket name is required.' });
      }

      const cleanProject = projectName.trim();
      const cleanBucket = s3Bucket.trim().toLowerCase();
      const cleanRegion = (s3Region || config.AWS_S3_REGION || 'ap-south-1').trim();
      const cleanPrefix = (s3Prefix || 'backups').trim();

      try {
        const mapping = await prisma.projectStorageConfig.upsert({
          where: { projectName: cleanProject },
          update: {
            s3Bucket: cleanBucket,
            s3Region: cleanRegion,
            s3Prefix: cleanPrefix,
            description: description?.trim() || null,
          },
          create: {
            projectName: cleanProject,
            s3Bucket: cleanBucket,
            s3Region: cleanRegion,
            s3Prefix: cleanPrefix,
            description: description?.trim() || null,
          },
        });

        // Ensure corresponding S3Bucket registry entry exists
        await prisma.s3Bucket.upsert({
          where: { bucketName: cleanBucket },
          update: {},
          create: {
            bucketName: cleanBucket,
            region: cleanRegion,
            defaultPrefix: cleanPrefix,
            useIamRole: config.AWS_WITHOUT_KEY,
            isEnabled: true,
            isDefault: false,
            description: description?.trim() || `Bucket for project ${cleanProject}`,
            createdBy: user.username,
          },
        }).catch(() => {});

        recordAuditLog({
          ...getRequestMetadata(request),
          userId: user.id,
          username: user.username,
          userRole: user.role,
          action: 'PROJECT_STORAGE_CONFIG_SAVED',
          category: 'SYSTEM',
          targetResource: cleanProject,
          details: {
            projectName: cleanProject,
            s3Bucket: cleanBucket,
            s3Region: cleanRegion,
            s3Prefix: cleanPrefix,
          },
        }).catch(() => {});

        return reply.send({
          success: true,
          data: mapping,
          message: `Successfully mapped project "${cleanProject}" to S3 bucket "${cleanBucket}" (${cleanRegion}).`,
        });
      } catch (err: any) {
        return reply.status(400).send({ error: 'Failed to save project storage mapping: ' + err.message });
      }
    }
  );

  // Delete a project storage mapping (Admin only)
  fastify.delete(
    '/api/v1/storage/projects/:id',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Delete a project S3 bucket mapping by ID',
        tags: ['Storage & Presigned URLs'],
        security: [{ bearerAuth: [] }],
        params: {
          type: 'object',
          required: ['id'],
          properties: {
            id: { type: 'string' },
          },
        },
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can delete project storage mappings.' });
      }

      const { id } = request.params;

      try {
        const existing = await prisma.projectStorageConfig.findUnique({
          where: { id },
        });

        if (!existing) {
          return reply.status(404).send({ error: 'Project storage mapping not found.' });
        }

        await prisma.projectStorageConfig.delete({
          where: { id },
        });

        recordAuditLog({
          ...getRequestMetadata(request),
          userId: user.id,
          username: user.username,
          userRole: user.role,
          action: 'PROJECT_STORAGE_CONFIG_DELETED',
          category: 'SYSTEM',
          targetResource: existing.projectName,
          details: {
            id,
            projectName: existing.projectName,
            s3Bucket: existing.s3Bucket,
            s3Region: existing.s3Region,
          },
        }).catch(() => {});

        return reply.send({
          success: true,
          message: `Successfully removed S3 storage mapping for project "${existing.projectName}". Tokens will now fall back to the system default bucket.`,
        });
      } catch (err: any) {
        return reply.status(400).send({ error: 'Failed to delete project storage mapping: ' + err.message });
      }
    }
  );

  // Test custom S3 bucket connection directly
  fastify.post(
    '/api/v1/storage/test-bucket',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Test connectivity to a specific S3 bucket and region',
        tags: ['Storage & Presigned URLs'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          required: ['bucket'],
          properties: {
            bucket: { type: 'string' },
            region: { type: 'string' },
            useIamRole: { type: 'boolean' },
            awsAccessKeyId: { type: 'string' },
            awsSecretAccessKey: { type: 'string' },
            endpointUrl: { type: 'string' },
            bucketId: { type: 'string' },
          },
        },
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can test S3 bucket connections.' });
      }

      const { bucket, region, useIamRole, awsAccessKeyId, awsSecretAccessKey, endpointUrl, bucketId } = request.body;

      // If testing an existing bucket with masked secret, pull stored secret from DB
      let resolvedSecret = awsSecretAccessKey;
      let resolvedKeyId = awsAccessKeyId;
      if (bucketId && (!resolvedSecret || resolvedSecret.startsWith('••••'))) {
        const existing = await prisma.s3Bucket.findUnique({ where: { id: bucketId } });
        if (existing) {
          if (!resolvedSecret || resolvedSecret.startsWith('••••')) resolvedSecret = existing.awsSecretAccessKey || undefined;
          if (!resolvedKeyId) resolvedKeyId = existing.awsAccessKeyId || undefined;
        }
      }

      const overrides = useIamRole !== undefined || resolvedKeyId || resolvedSecret || endpointUrl
        ? {
            useIamRole,
            awsAccessKeyId: resolvedKeyId || null,
            awsSecretAccessKey: resolvedSecret || null,
            endpointUrl: endpointUrl || null,
          }
        : undefined;

      const result = await s3Service.testS3Connection(bucket, region, overrides);

      if (!result.success) {
        return reply.status(400).send(result);
      }
      return reply.send(result);
    }
  );

  // ==============================================================================
  // S3 Bucket Management Registry & Multi-Tenant Governance API
  // ==============================================================================

  const formatBucketPayload = (
    b: any,
    projectConfigs: any[],
    apiKeys: any[],
    backupStatsMap: Map<string, { count: number; totalBytes: number; lastBackupAt: Date | null }>,
    isAdmin: boolean
  ) => {
    const bNameLower = b.bucketName.toLowerCase();
    const mappedProjects = projectConfigs
      .filter((pc) => pc.s3Bucket?.toLowerCase() === bNameLower)
      .map((pc) => ({
        id: pc.id,
        projectName: pc.projectName,
        s3Region: pc.s3Region,
        s3Prefix: pc.s3Prefix || 'backups',
        description: pc.description,
      }));

    const mappedProjectNames = new Set(mappedProjects.map((p) => p.projectName.toLowerCase()));

    const directTokens = apiKeys
      .filter((k) => k.s3Bucket?.toLowerCase() === bNameLower)
      .map((k) => ({
        id: k.id,
        name: k.name,
        keyPrefix: k.keyPrefix,
        projectName: k.projectName,
        serverId: k.serverId,
        isActive: k.isActive && !k.revokedAt,
        mappingType: 'DIRECT_OVERRIDE' as const,
      }));

    const inheritedTokens = apiKeys
      .filter(
        (k) =>
          !k.s3Bucket &&
          k.projectName &&
          mappedProjectNames.has(k.projectName.toLowerCase())
      )
      .map((k) => ({
        id: k.id,
        name: k.name,
        keyPrefix: k.keyPrefix,
        projectName: k.projectName,
        serverId: k.serverId,
        isActive: k.isActive && !k.revokedAt,
        mappingType: 'PROJECT_INHERITED' as const,
      }));

    const isMapped = mappedProjects.length > 0 || directTokens.length > 0;
    const backupStats = backupStatsMap.get(bNameLower) || { count: 0, totalBytes: 0, lastBackupAt: null };

    return {
      id: b.id,
      bucketName: b.bucketName,
      displayName: b.displayName,
      region: b.region,
      defaultPrefix: b.defaultPrefix,
      useIamRole: b.useIamRole,
      awsAccessKeyId: isAdmin ? b.awsAccessKeyId : maskAccessKeyPreview(b.awsAccessKeyId),
      awsAccessKeyIdMasked: maskAccessKeyPreview(b.awsAccessKeyId),
      hasAccessKeyId: Boolean(b.awsAccessKeyId && b.awsAccessKeyId.trim()),
      awsSecretAccessKeyMasked: maskSecretValue(b.awsSecretAccessKey),
      hasSecretKey: Boolean(b.awsSecretAccessKey && b.awsSecretAccessKey.trim()),
      endpointUrl: b.endpointUrl,
      isEnabled: b.isEnabled,
      isDefault: b.isDefault,
      storageClass: b.storageClass || 'STANDARD',
      retentionDays: b.retentionDays,
      description: b.description,
      lastTestedAt: b.lastTestedAt,
      lastTestStatus: b.lastTestStatus || 'UNTESTED',
      lastTestMessage: b.lastTestMessage,
      createdBy: b.createdBy,
      createdAt: b.createdAt,
      updatedAt: b.updatedAt,
      isMapped,
      mappedProjects,
      directTokens,
      inheritedTokens,
      mappingCount: mappedProjects.length + directTokens.length,
      backupCount: backupStats.count,
      totalSizeBytes: backupStats.totalBytes,
      lastBackupAt: backupStats.lastBackupAt,
    };
  };

  const syncBucketProjects = async (
    bucketName: string,
    region: string,
    defaultPrefix: string,
    mappedProjects?: string[]
  ) => {
    if (!Array.isArray(mappedProjects)) return;
    const normalizedTargets = new Set(mappedProjects.map((p) => p.trim()).filter(Boolean));

    // Remove existing project mappings pointing to this bucket that are no longer in target list
    const existingForBucket = await prisma.projectStorageConfig.findMany({
      where: { s3Bucket: bucketName },
    });

    for (const existing of existingForBucket) {
      if (!normalizedTargets.has(existing.projectName)) {
        await prisma.projectStorageConfig.delete({ where: { id: existing.id } });
      }
    }

    // Upsert selected projects to point to this bucket
    for (const projName of normalizedTargets) {
      await prisma.projectStorageConfig.upsert({
        where: { projectName: projName },
        update: {
          s3Bucket: bucketName,
          s3Region: region,
          s3Prefix: defaultPrefix || 'backups',
        },
        create: {
          projectName: projName,
          s3Bucket: bucketName,
          s3Region: region,
          s3Prefix: defaultPrefix || 'backups',
        },
      });
    }
  };

  const cleanupBucketMappings = async (bucketNames: string[]) => {
    if (bucketNames.length === 0) return;
    await prisma.projectStorageConfig.deleteMany({
      where: { s3Bucket: { in: bucketNames } },
    });
    await prisma.apiKey.updateMany({
      where: { s3Bucket: { in: bucketNames } },
      data: { s3Bucket: null, s3Region: null },
    });
  };

  // 1. List all managed S3 buckets with advanced filters & KPI stats
  fastify.get(
    '/api/v1/storage/buckets',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'List all managed AWS S3 buckets with mapping details, credential masking, telemetry stats, and advanced filters',
        tags: ['Bucket Management'],
        security: [{ bearerAuth: [] }],
        querystring: {
          type: 'object',
          properties: {
            search: { type: 'string' },
            region: { type: 'string' },
            authMode: { type: 'string', enum: ['ALL', 'IAM_ROLE', 'ACCESS_KEYS'] },
            mappedStatus: { type: 'string', enum: ['ALL', 'MAPPED', 'UNMAPPED'] },
            enabledStatus: { type: 'string', enum: ['ALL', 'ENABLED', 'DISABLED'] },
            testStatus: { type: 'string', enum: ['ALL', 'VERIFIED', 'FAILED', 'UNTESTED'] },
            storageClass: { type: 'string' },
            projectName: { type: 'string' },
            sortBy: { type: 'string' },
            sortOrder: { type: 'string', enum: ['asc', 'desc'] },
          },
        },
      },
    },
    async (request: any, reply: any) => {
      try {
        const isAdmin = request.user?.role === 'admin';
        const q = (request.query || {}) as Record<string, string>;

        const [buckets, projectConfigs, apiKeys, reportAgg] = await Promise.all([
          prisma.s3Bucket.findMany({ orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }] }),
          prisma.projectStorageConfig.findMany({ orderBy: { projectName: 'asc' } }),
          prisma.apiKey.findMany({
            select: {
              id: true,
              name: true,
              keyPrefix: true,
              projectName: true,
              serverId: true,
              s3Bucket: true,
              s3Region: true,
              isActive: true,
              revokedAt: true,
            },
          }),
          prisma.backupReport.groupBy({
            by: ['s3Bucket'],
            where: { s3Bucket: { not: null } },
            _count: { _all: true },
            _sum: { backupSizeBytes: true },
            _max: { createdAt: true },
          }),
        ]);

        const backupStatsMap = new Map<string, { count: number; totalBytes: number; lastBackupAt: Date | null }>();
        for (const row of reportAgg) {
          if (row.s3Bucket) {
            backupStatsMap.set(row.s3Bucket.toLowerCase(), {
              count: row._count._all,
              totalBytes: Number(row._sum.backupSizeBytes || 0),
              lastBackupAt: row._max.createdAt || null,
            });
          }
        }

        const allEnriched = buckets.map((b) =>
          formatBucketPayload(b, projectConfigs, apiKeys, backupStatsMap, isAdmin)
        );

        // Compute fleet-wide bucket KPI stats (before filtering)
        const stats = {
          totalBuckets: allEnriched.length,
          enabledBuckets: allEnriched.filter((b) => b.isEnabled).length,
          disabledBuckets: allEnriched.filter((b) => !b.isEnabled).length,
          mappedBuckets: allEnriched.filter((b) => b.isMapped).length,
          unmappedBuckets: allEnriched.filter((b) => !b.isMapped).length,
          iamRoleBuckets: allEnriched.filter((b) => b.useIamRole).length,
          accessKeyBuckets: allEnriched.filter((b) => !b.useIamRole).length,
          verifiedBuckets: allEnriched.filter((b) => b.lastTestStatus === 'VERIFIED').length,
          failedBuckets: allEnriched.filter((b) => b.lastTestStatus === 'FAILED').length,
          totalBackupsStored: allEnriched.reduce((acc, b) => acc + b.backupCount, 0),
          totalBytesStored: allEnriched.reduce((acc, b) => acc + b.totalSizeBytes, 0),
          regions: Array.from(new Set(allEnriched.map((b) => b.region))).sort(),
        };

        // Apply Advanced Filters
        let filtered = allEnriched;

        if (q.search && q.search.trim()) {
          const term = q.search.trim().toLowerCase();
          filtered = filtered.filter(
            (b) =>
              b.bucketName.toLowerCase().includes(term) ||
              (b.displayName && b.displayName.toLowerCase().includes(term)) ||
              (b.description && b.description.toLowerCase().includes(term)) ||
              b.region.toLowerCase().includes(term) ||
              (b.awsAccessKeyId && b.awsAccessKeyId.toLowerCase().includes(term)) ||
              b.mappedProjects.some((p: any) => p.projectName.toLowerCase().includes(term)) ||
              b.directTokens.some((t: any) => t.name.toLowerCase().includes(term))
          );
        }

        if (q.region && q.region !== 'ALL') {
          filtered = filtered.filter((b) => b.region === q.region);
        }

        if (q.authMode && q.authMode !== 'ALL') {
          filtered = filtered.filter((b) =>
            q.authMode === 'IAM_ROLE' ? b.useIamRole : !b.useIamRole
          );
        }

        if (q.mappedStatus && q.mappedStatus !== 'ALL') {
          filtered = filtered.filter((b) =>
            q.mappedStatus === 'MAPPED' ? b.isMapped : !b.isMapped
          );
        }

        if (q.enabledStatus && q.enabledStatus !== 'ALL') {
          filtered = filtered.filter((b) =>
            q.enabledStatus === 'ENABLED' ? b.isEnabled : !b.isEnabled
          );
        }

        if (q.testStatus && q.testStatus !== 'ALL') {
          filtered = filtered.filter((b) => b.lastTestStatus === q.testStatus);
        }

        if (q.storageClass && q.storageClass !== 'ALL') {
          filtered = filtered.filter((b) => b.storageClass === q.storageClass);
        }

        if (q.projectName && q.projectName !== 'ALL') {
          const targetProj = q.projectName.toLowerCase();
          filtered = filtered.filter((b) =>
            b.mappedProjects.some((p: any) => p.projectName.toLowerCase() === targetProj)
          );
        }

        // Sorting
        const sortBy = q.sortBy || 'createdAt';
        const sortOrder = q.sortOrder === 'asc' ? 1 : -1;
        filtered = [...filtered].sort((a: any, b: any) => {
          if (sortBy === 'bucketName' || sortBy === 'region' || sortBy === 'storageClass') {
            return String(a[sortBy] || '').localeCompare(String(b[sortBy] || '')) * sortOrder;
          }
          if (sortBy === 'mappingCount' || sortBy === 'backupCount' || sortBy === 'totalSizeBytes') {
            return (Number(a[sortBy] || 0) - Number(b[sortBy] || 0)) * sortOrder;
          }
          const tA = new Date(a[sortBy] || a.createdAt).getTime();
          const tB = new Date(b[sortBy] || b.createdAt).getTime();
          return (tA - tB) * sortOrder;
        });

        return reply.send({ success: true, data: filtered, stats });
      } catch (err: any) {
        return reply.status(500).send({ error: 'Failed to retrieve S3 buckets: ' + err.message });
      }
    }
  );

  // 2. Get full detailed profile for a single S3 bucket (View Details Popup)
  fastify.get(
    '/api/v1/storage/buckets/:id',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Get complete S3 bucket details including mappings, tokens, and recent backup uploads',
        tags: ['Bucket Management'],
        security: [{ bearerAuth: [] }],
      },
    },
    async (request: any, reply: any) => {
      const { id } = request.params;
      const isAdmin = request.user?.role === 'admin';

      try {
        const bucket = await prisma.s3Bucket.findUnique({ where: { id } });
        if (!bucket) {
          return reply.status(404).send({ error: 'S3 bucket not found.' });
        }

        const [projectConfigs, apiKeys, recentBackups, reportAgg] = await Promise.all([
          prisma.projectStorageConfig.findMany({ orderBy: { projectName: 'asc' } }),
          prisma.apiKey.findMany({
            select: {
              id: true,
              name: true,
              keyPrefix: true,
              projectName: true,
              serverId: true,
              s3Bucket: true,
              s3Region: true,
              isActive: true,
              revokedAt: true,
            },
          }),
          prisma.backupReport.findMany({
            where: { s3Bucket: { equals: bucket.bucketName, mode: 'insensitive' } },
            orderBy: { createdAt: 'desc' },
            take: 10,
            select: {
              id: true,
              serverId: true,
              hostname: true,
              projectName: true,
              status: true,
              backupType: true,
              backupSizeHuman: true,
              backupSizeBytes: true,
              s3Key: true,
              zipFilename: true,
              createdAt: true,
            },
          }),
          prisma.backupReport.aggregate({
            where: { s3Bucket: { equals: bucket.bucketName, mode: 'insensitive' } },
            _count: { _all: true },
            _sum: { backupSizeBytes: true },
            _max: { createdAt: true },
          }),
        ]);

        const backupStatsMap = new Map<string, { count: number; totalBytes: number; lastBackupAt: Date | null }>();
        backupStatsMap.set(bucket.bucketName.toLowerCase(), {
          count: reportAgg._count._all,
          totalBytes: Number(reportAgg._sum.backupSizeBytes || 0),
          lastBackupAt: reportAgg._max.createdAt || null,
        });

        const formatted = formatBucketPayload(bucket, projectConfigs, apiKeys, backupStatsMap, isAdmin);

        return reply.send({
          success: true,
          data: {
            ...formatted,
            recentBackups: recentBackups.map((r) => ({
              ...r,
              backupSizeBytes: Number(r.backupSizeBytes || 0),
            })),
          },
        });
      } catch (err: any) {
        return reply.status(500).send({ error: 'Failed to load bucket details: ' + err.message });
      }
    }
  );

  // 3. Create a new S3 Bucket (Admin only)
  fastify.post(
    '/api/v1/storage/buckets',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Register a new S3 bucket with IAM Roles Mode or explicit AWS Access Keys and optional project mappings',
        tags: ['Bucket Management'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          required: ['bucketName'],
          properties: {
            bucketName: { type: 'string', minLength: 3, maxLength: 63 },
            displayName: { type: 'string' },
            region: { type: 'string', default: 'ap-south-1' },
            defaultPrefix: { type: 'string', default: 'backups' },
            useIamRole: { type: 'boolean', default: false },
            awsAccessKeyId: { type: 'string' },
            awsSecretAccessKey: { type: 'string' },
            endpointUrl: { type: 'string' },
            isEnabled: { type: 'boolean', default: true },
            isDefault: { type: 'boolean', default: false },
            storageClass: { type: 'string', default: 'STANDARD' },
            retentionDays: { type: 'integer' },
            description: { type: 'string' },
            mappedProjects: { type: 'array', items: { type: 'string' } },
          },
        },
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can create S3 buckets.' });
      }

      const body = request.body as any;
      const cleanBucketName = (body.bucketName || '').trim().toLowerCase();
      if (!cleanBucketName || cleanBucketName.length < 3) {
        return reply.status(400).send({ error: 'Valid S3 bucket name (min 3 chars) is required.' });
      }

      const existing = await prisma.s3Bucket.findUnique({ where: { bucketName: cleanBucketName } });
      if (existing) {
        return reply.status(409).send({ error: `Bucket "${cleanBucketName}" is already registered.` });
      }

      const cleanRegion = (body.region || config.AWS_S3_REGION || 'ap-south-1').trim();
      const cleanPrefix = (body.defaultPrefix || 'backups').trim();
      const useIamRole = Boolean(body.useIamRole);

      try {
        if (body.isDefault) {
          await prisma.s3Bucket.updateMany({ data: { isDefault: false } });
        }

        const created = await prisma.s3Bucket.create({
          data: {
            bucketName: cleanBucketName,
            displayName: body.displayName?.trim() || null,
            region: cleanRegion,
            defaultPrefix: cleanPrefix,
            useIamRole,
            awsAccessKeyId: useIamRole ? null : (body.awsAccessKeyId?.trim() || null),
            awsSecretAccessKey: useIamRole ? null : (body.awsSecretAccessKey?.trim() || null),
            endpointUrl: body.endpointUrl?.trim() || null,
            isEnabled: body.isEnabled !== undefined ? Boolean(body.isEnabled) : true,
            isDefault: Boolean(body.isDefault),
            storageClass: body.storageClass || 'STANDARD',
            retentionDays: body.retentionDays ? Number(body.retentionDays) : null,
            description: body.description?.trim() || null,
            createdBy: user.username,
          },
        });

        await syncBucketProjects(cleanBucketName, cleanRegion, cleanPrefix, body.mappedProjects);

        recordAuditLog({
          ...getRequestMetadata(request),
          userId: user.id,
          username: user.username,
          userRole: user.role,
          action: 'S3_BUCKET_CREATED',
          category: 'SYSTEM',
          targetResource: cleanBucketName,
          details: {
            bucketName: cleanBucketName,
            region: cleanRegion,
            useIamRole,
            isEnabled: created.isEnabled,
            isDefault: created.isDefault,
            mappedProjects: body.mappedProjects || [],
          },
        }).catch(() => {});

        return reply.status(201).send({
          success: true,
          data: {
            ...created,
            awsSecretAccessKeyMasked: maskSecretValue(created.awsSecretAccessKey),
            awsSecretAccessKey: undefined,
          },
          message: `S3 bucket "${cleanBucketName}" created successfully.`,
        });
      } catch (err: any) {
        return reply.status(400).send({ error: 'Failed to create bucket: ' + err.message });
      }
    }
  );

  // 4. Update an existing S3 Bucket (Admin only)
  fastify.put(
    '/api/v1/storage/buckets/:id',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Update S3 bucket settings, IAM Roles Mode, AWS credentials, or mapped projects',
        tags: ['Bucket Management'],
        security: [{ bearerAuth: [] }],
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can update S3 buckets.' });
      }

      const { id } = request.params;
      const body = (request.body || {}) as any;

      const existing = await prisma.s3Bucket.findUnique({ where: { id } });
      if (!existing) {
        return reply.status(404).send({ error: 'S3 bucket not found.' });
      }

      const newBucketName = body.bucketName ? body.bucketName.trim().toLowerCase() : existing.bucketName;
      if (newBucketName !== existing.bucketName) {
        const conflict = await prisma.s3Bucket.findUnique({ where: { bucketName: newBucketName } });
        if (conflict) {
          return reply.status(409).send({ error: `Another bucket named "${newBucketName}" already exists.` });
        }
      }

      const newRegion = body.region ? body.region.trim() : existing.region;
      const newPrefix = body.defaultPrefix !== undefined ? (body.defaultPrefix.trim() || 'backups') : existing.defaultPrefix;
      const useIamRole = body.useIamRole !== undefined ? Boolean(body.useIamRole) : existing.useIamRole;

      // Handle AWS Access Key ID & Secret Key update/preservation
      let nextAccessKeyId = existing.awsAccessKeyId;
      let nextSecretKey = existing.awsSecretAccessKey;

      if (useIamRole) {
        if (body.clearCredentials) {
          nextAccessKeyId = null;
          nextSecretKey = null;
        }
      } else {
        if (body.clearCredentials) {
          nextAccessKeyId = null;
          nextSecretKey = null;
        } else {
          if (body.awsAccessKeyId !== undefined) {
            nextAccessKeyId = body.awsAccessKeyId.trim() || null;
          }
          if (body.awsSecretAccessKey !== undefined && !String(body.awsSecretAccessKey).startsWith('••••')) {
            nextSecretKey = body.awsSecretAccessKey.trim() || null;
          }
        }
      }

      try {
        if (body.isDefault) {
          await prisma.s3Bucket.updateMany({ where: { id: { not: id } }, data: { isDefault: false } });
        }

        const updated = await prisma.s3Bucket.update({
          where: { id },
          data: {
            bucketName: newBucketName,
            displayName: body.displayName !== undefined ? (body.displayName?.trim() || null) : existing.displayName,
            region: newRegion,
            defaultPrefix: newPrefix,
            useIamRole,
            awsAccessKeyId: nextAccessKeyId,
            awsSecretAccessKey: nextSecretKey,
            endpointUrl: body.endpointUrl !== undefined ? (body.endpointUrl?.trim() || null) : existing.endpointUrl,
            isEnabled: body.isEnabled !== undefined ? Boolean(body.isEnabled) : existing.isEnabled,
            isDefault: body.isDefault !== undefined ? Boolean(body.isDefault) : existing.isDefault,
            storageClass: body.storageClass || existing.storageClass,
            retentionDays: body.retentionDays !== undefined ? (body.retentionDays ? Number(body.retentionDays) : null) : existing.retentionDays,
            description: body.description !== undefined ? (body.description?.trim() || null) : existing.description,
          },
        });

        // Cascade bucket rename or region updates to ProjectStorageConfig & ApiKey
        if (newBucketName !== existing.bucketName || newRegion !== existing.region) {
          await prisma.projectStorageConfig.updateMany({
            where: { s3Bucket: existing.bucketName },
            data: { s3Bucket: newBucketName, s3Region: newRegion },
          });
          await prisma.apiKey.updateMany({
            where: { s3Bucket: existing.bucketName },
            data: { s3Bucket: newBucketName, s3Region: newRegion },
          });
        }

        await syncBucketProjects(newBucketName, newRegion, newPrefix, body.mappedProjects);

        recordAuditLog({
          ...getRequestMetadata(request),
          userId: user.id,
          username: user.username,
          userRole: user.role,
          action: 'S3_BUCKET_UPDATED',
          category: 'SYSTEM',
          targetResource: newBucketName,
          details: {
            id,
            previousBucket: existing.bucketName,
            bucketName: newBucketName,
            region: newRegion,
            useIamRole,
            isEnabled: updated.isEnabled,
            isDefault: updated.isDefault,
          },
        }).catch(() => {});

        return reply.send({
          success: true,
          data: {
            ...updated,
            awsSecretAccessKeyMasked: maskSecretValue(updated.awsSecretAccessKey),
            awsSecretAccessKey: undefined,
          },
          message: `Bucket "${newBucketName}" updated successfully.`,
        });
      } catch (err: any) {
        return reply.status(400).send({ error: 'Failed to update bucket: ' + err.message });
      }
    }
  );

  // 5. Toggle Enable/Disable for a single S3 Bucket (Admin only)
  fastify.patch(
    '/api/v1/storage/buckets/:id/toggle',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Enable or disable an S3 bucket',
        tags: ['Bucket Management'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          required: ['isEnabled'],
          properties: {
            isEnabled: { type: 'boolean' },
          },
        },
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can toggle S3 buckets.' });
      }

      const { id } = request.params;
      const { isEnabled } = request.body as { isEnabled: boolean };

      const existing = await prisma.s3Bucket.findUnique({ where: { id } });
      if (!existing) {
        return reply.status(404).send({ error: 'S3 bucket not found.' });
      }

      const updated = await prisma.s3Bucket.update({
        where: { id },
        data: { isEnabled: Boolean(isEnabled) },
      });

      recordAuditLog({
        ...getRequestMetadata(request),
        userId: user.id,
        username: user.username,
        userRole: user.role,
        action: isEnabled ? 'S3_BUCKET_ENABLED' : 'S3_BUCKET_DISABLED',
        category: 'SYSTEM',
        targetResource: existing.bucketName,
        details: { id, bucketName: existing.bucketName, isEnabled: Boolean(isEnabled) },
      }).catch(() => {});

      return reply.send({
        success: true,
        data: { id: updated.id, bucketName: updated.bucketName, isEnabled: updated.isEnabled },
        message: `Bucket "${existing.bucketName}" has been ${isEnabled ? 'enabled' : 'disabled'}.`,
      });
    }
  );

  // 6. Test Live Connectivity for a registered S3 Bucket by ID (Admin only)
  fastify.post(
    '/api/v1/storage/buckets/:id/test',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Test live S3 connectivity and presigned signing for a bucket record and save test status',
        tags: ['Bucket Management'],
        security: [{ bearerAuth: [] }],
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can test S3 buckets.' });
      }

      const { id } = request.params;
      const existing = await prisma.s3Bucket.findUnique({ where: { id } });
      if (!existing) {
        return reply.status(404).send({ error: 'S3 bucket not found.' });
      }

      const result = await s3Service.testS3Connection(existing.bucketName, existing.region, {
        useIamRole: existing.useIamRole,
        awsAccessKeyId: existing.awsAccessKeyId,
        awsSecretAccessKey: existing.awsSecretAccessKey,
        endpointUrl: existing.endpointUrl,
      });

      await prisma.s3Bucket.update({
        where: { id },
        data: {
          lastTestedAt: new Date(),
          lastTestStatus: result.success ? 'VERIFIED' : 'FAILED',
          lastTestMessage: result.message,
        },
      });

      recordAuditLog({
        ...getRequestMetadata(request),
        userId: user.id,
        username: user.username,
        userRole: user.role,
        action: 'S3_BUCKET_TESTED',
        category: 'SYSTEM',
        targetResource: existing.bucketName,
        status: result.success ? 'SUCCESS' : 'FAILED',
        details: { id, bucketName: existing.bucketName, region: existing.region, message: result.message },
      }).catch(() => {});

      return reply.send({
        ...result,
        lastTestStatus: result.success ? 'VERIFIED' : 'FAILED',
        lastTestedAt: new Date().toISOString(),
      });
    }
  );

  // 7. Delete a single S3 Bucket (Admin only)
  fastify.delete(
    '/api/v1/storage/buckets/:id',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Delete an S3 bucket and clean up mapped project/token links',
        tags: ['Bucket Management'],
        security: [{ bearerAuth: [] }],
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can delete S3 buckets.' });
      }

      const { id } = request.params;
      const existing = await prisma.s3Bucket.findUnique({ where: { id } });
      if (!existing) {
        return reply.status(404).send({ error: 'S3 bucket not found.' });
      }

      await prisma.s3Bucket.delete({ where: { id } });
      await cleanupBucketMappings([existing.bucketName]);

      recordAuditLog({
        ...getRequestMetadata(request),
        userId: user.id,
        username: user.username,
        userRole: user.role,
        action: 'S3_BUCKET_DELETED',
        category: 'SYSTEM',
        targetResource: existing.bucketName,
        details: { id, bucketName: existing.bucketName, region: existing.region },
      }).catch(() => {});

      return reply.send({
        success: true,
        message: `Bucket "${existing.bucketName}" deleted and any associated mappings were removed.`,
      });
    }
  );

  // 8. Bulk Delete Selected S3 Buckets (Admin only)
  fastify.post(
    '/api/v1/storage/buckets/bulk-delete',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Bulk delete multiple selected S3 buckets',
        tags: ['Bucket Management'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          required: ['ids'],
          properties: {
            ids: { type: 'array', items: { type: 'string' }, minItems: 1 },
          },
        },
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can bulk delete S3 buckets.' });
      }

      const { ids } = request.body as { ids: string[] };
      const targets = await prisma.s3Bucket.findMany({
        where: { id: { in: ids } },
        select: { id: true, bucketName: true },
      });

      if (targets.length === 0) {
        return reply.status(404).send({ error: 'No matching buckets found for deletion.' });
      }

      const targetIds = targets.map((t) => t.id);
      const targetNames = targets.map((t) => t.bucketName);

      await prisma.s3Bucket.deleteMany({ where: { id: { in: targetIds } } });
      await cleanupBucketMappings(targetNames);

      recordAuditLog({
        ...getRequestMetadata(request),
        userId: user.id,
        username: user.username,
        userRole: user.role,
        action: 'S3_BUCKETS_BULK_DELETED',
        category: 'SYSTEM',
        targetResource: `${targetNames.length} bucket(s)`,
        details: { count: targetNames.length, bucketNames: targetNames },
      }).catch(() => {});

      return reply.send({
        success: true,
        deletedCount: targetNames.length,
        message: `Successfully deleted ${targetNames.length} S3 bucket(s).`,
      });
    }
  );

  // 9. Bulk Enable/Disable Selected S3 Buckets (Admin only)
  fastify.post(
    '/api/v1/storage/buckets/bulk-toggle',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Bulk enable or disable selected S3 buckets',
        tags: ['Bucket Management'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          required: ['ids', 'isEnabled'],
          properties: {
            ids: { type: 'array', items: { type: 'string' }, minItems: 1 },
            isEnabled: { type: 'boolean' },
          },
        },
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can bulk toggle S3 buckets.' });
      }

      const { ids, isEnabled } = request.body as { ids: string[]; isEnabled: boolean };
      const targets = await prisma.s3Bucket.findMany({
        where: { id: { in: ids } },
        select: { id: true, bucketName: true },
      });

      await prisma.s3Bucket.updateMany({
        where: { id: { in: ids } },
        data: { isEnabled: Boolean(isEnabled) },
      });

      recordAuditLog({
        ...getRequestMetadata(request),
        userId: user.id,
        username: user.username,
        userRole: user.role,
        action: isEnabled ? 'S3_BUCKETS_BULK_ENABLED' : 'S3_BUCKETS_BULK_DISABLED',
        category: 'SYSTEM',
        targetResource: `${targets.length} bucket(s)`,
        details: {
          count: targets.length,
          isEnabled: Boolean(isEnabled),
          bucketNames: targets.map((t) => t.bucketName),
        },
      }).catch(() => {});

      return reply.send({
        success: true,
        updatedCount: targets.length,
        message: `${targets.length} bucket(s) ${isEnabled ? 'enabled' : 'disabled'}.`,
      });
    }
  );
}
