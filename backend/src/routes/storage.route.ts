import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import crypto from 'crypto';
import { prisma } from '../db/prisma';
import { config } from '../config/env';
import { s3Service } from '../services/s3.service';
import { recordAuditLog, getRequestMetadata } from '../services/audit.service';

/**
 * Validates token against either the Master Ingestion API Key
 * or Scoped API Keys stored in the database.
 */
async function authenticateToken(request: FastifyRequest): Promise<{
  isValid: boolean;
  isMaster: boolean;
  username: string;
  keyRecord?: any;
  error?: string;
}> {
  // 1. Check if authenticated via JWT (admin or dashboard operator)
  const reqUser = (request as any).user;
  if (reqUser && reqUser.username) {
    return {
      isValid: true,
      isMaster: reqUser.role === 'admin',
      username: reqUser.username,
    };
  }

  // 2. Extract token from Headers, Body, or Query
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
      error: 'Unauthorized: Missing API token. Please provide x-api-key header or Bearer token.',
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
  const presignedUrlSchema = {
    description:
      'Generate an Amazon AWS S3 Presigned PUT URL allowing backup clients and servers to upload zip/tar archives directly to AWS S3. Validates client against Master API Key or Scoped API Tokens.',
    tags: ['Storage & Presigned URLs'],
    headers: {
      type: 'object',
      properties: {
        'x-api-key': {
          type: 'string',
          description: 'Client API Token created in BackupPulse or Master Ingestion Key',
        },
        authorization: {
          type: 'string',
          description: 'Bearer <token> alternative authentication',
        },
      },
    },
    body: {
      type: 'object',
      required: ['filename'],
      properties: {
        filename: {
          type: 'string',
          description: 'Name of the backup archive file (e.g. production_db_20261130.zip)',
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
        projectName: {
          type: 'string',
          description: 'Optional project identifier for S3 metadata tagging',
        },
        serverName: {
          type: 'string',
          description: 'Optional server/hostname identifier for S3 metadata tagging',
        },
        token: {
          type: 'string',
          description: 'Optional API token in body if not passing in headers',
        },
      },
    },
    response: {
      200: {
        type: 'object',
        properties: {
          success: { type: 'boolean' },
          presignedUrl: { type: 'string' },
          key: { type: 'string' },
          bucket: { type: 'string' },
          region: { type: 'string' },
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
    },
  };

  const handlePresignedUrlRequest = async (request: FastifyRequest, reply: FastifyReply) => {
    // 1. Authenticate Token
    const authResult = await authenticateToken(request);
    if (!authResult.isValid) {
      return reply.status(401).send({ error: authResult.error || 'Unauthorized: Invalid API Token' });
    }

    // 2. Extract parameters (supports POST body or GET query)
    const body = (request.body || {}) as any;
    const query = (request.query || {}) as any;

    const filename = (body.filename || query.filename || query.file || '').trim();
    if (!filename) {
      return reply.status(400).send({
        error: 'Missing required parameter: "filename" (e.g. backup_20261130.zip)',
      });
    }

    const contentType = body.contentType || query.contentType;
    const expiresIn = body.expiresIn || query.expiresIn;
    const prefix = body.prefix || query.prefix;
    const projectName = body.projectName || query.projectName || authResult.keyRecord?.projectName;
    const serverName = body.serverName || query.serverName || authResult.keyRecord?.serverId;
    const requestedBucket = body.bucket || query.bucket;

    // Security check: If keyRecord is scoped to a specific project, ensure client doesn't attempt to spoof another project
    if (authResult.keyRecord?.projectName && projectName && authResult.keyRecord.projectName !== projectName) {
      return reply.status(403).send({
        error: `Forbidden: This API token is scoped exclusively to project "${authResult.keyRecord.projectName}" and cannot generate upload URLs for project "${projectName}".`,
      });
    }

    // 3. Resolve Storage Configuration via Option C (Hierarchical Hybrid Cascade)
    const storageConfig = await s3Service.resolveStorageConfig({
      tokenRecord: authResult.keyRecord,
      requestedProject: projectName,
      requestedBucket,
      isMaster: authResult.isMaster,
    });

    // 4. Generate Presigned URL via S3 Service
    try {
      const result = await s3Service.generatePresignedUrl({
        filename,
        bucket: storageConfig.bucket,
        region: storageConfig.region,
        contentType,
        expiresIn: expiresIn ? parseInt(expiresIn, 10) : undefined,
        prefix: prefix || storageConfig.prefix || 'backups',
        projectName,
        serverName,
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
          expiresIn: result.expiresIn,
          authenticatedAs: authResult.username,
          isMaster: authResult.isMaster,
          resolutionSource: storageConfig.source,
          mappedProject: storageConfig.projectName,
        },
      }).catch(() => {});

      return reply.send({
        ...result,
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
  fastify.post('/api/v1/storage/s3/presigned-url', { schema: presignedUrlSchema }, handlePresignedUrlRequest);

  // Convenient GET support: GET /api/v1/storage/s3/presigned-url?filename=...
  fastify.get('/api/v1/storage/s3/presigned-url', {
    schema: {
      ...presignedUrlSchema,
      body: undefined,
      querystring: {
        type: 'object',
        required: ['filename'],
        properties: {
          filename: { type: 'string', description: 'Name of the backup archive file' },
          contentType: { type: 'string', description: 'MIME type' },
          expiresIn: { type: 'integer', description: 'Expiration in seconds' },
          prefix: { type: 'string', description: 'S3 key prefix' },
          token: { type: 'string', description: 'API Token' },
        },
      },
    },
  }, handlePresignedUrlRequest);

  // Direct alias under /api/v1/backups/presigned-url for intuitive client integration
  fastify.post('/api/v1/backups/presigned-url', { schema: presignedUrlSchema }, handlePresignedUrlRequest);
  fastify.get('/api/v1/backups/presigned-url', {
    schema: {
      ...presignedUrlSchema,
      body: undefined,
      querystring: {
        type: 'object',
        required: ['filename'],
        properties: {
          filename: { type: 'string', description: 'Name of the backup archive file' },
          contentType: { type: 'string', description: 'MIME type' },
          expiresIn: { type: 'integer', description: 'Expiration in seconds' },
          prefix: { type: 'string', description: 'S3 key prefix' },
          token: { type: 'string', description: 'API Token' },
        },
      },
    },
  }, handlePresignedUrlRequest);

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
          },
        },
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can test S3 bucket connections.' });
      }

      const { bucket, region } = request.body;
      const result = await s3Service.testS3Connection(bucket, region);

      if (!result.success) {
        return reply.status(400).send(result);
      }
      return reply.send(result);
    }
  );
}
