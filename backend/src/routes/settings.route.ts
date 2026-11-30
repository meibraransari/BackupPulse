import { FastifyInstance } from 'fastify';
import { getAllSettings, updateSettings } from '../services/settings.service';
import { sendTestGoogleChatNotification } from '../services/gchat.service';
import { sendTestEmailNotification } from '../services/smtp.service';
import {
  sendTestSlackNotification,
  sendTestDiscordNotification,
  sendTestTelegramNotification,
} from '../services/webhook.service';
import { recordAuditLog, getRequestMetadata } from '../services/audit.service';
import { s3Service } from '../services/s3.service';

export async function settingsRoutes(fastify: FastifyInstance) {
  // 1. Get all System Settings (Admin only)
  fastify.get(
    '/api/v1/settings',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Get all database-backed system settings grouped by category',
        tags: ['System Settings'],
        security: [{ bearerAuth: [] }],
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators have access to system settings.' });
      }

      const data = await getAllSettings();
      return reply.send(data);
    }
  );

  // 2. Update System Settings (Admin only, immediately reloads in memory)
  fastify.patch(
    '/api/v1/settings',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Update system settings in the database and immediately refresh running services without restart',
        tags: ['System Settings'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          required: ['settings'],
          properties: {
            settings: {
              type: 'object',
              additionalProperties: { type: 'string' },
            },
          },
        },
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can modify system settings.' });
      }

      const body = request.body as { settings: Record<string, string> };
      if (!body.settings || typeof body.settings !== 'object') {
        return reply.status(400).send({ error: 'Invalid payload: "settings" object is required.' });
      }

      try {
        const result = await updateSettings(body.settings, user.username || 'admin');

        // Record Governance Audit Log
        const reqMeta = getRequestMetadata(request);
        const keysList = Object.keys(body.settings);
        await recordAuditLog({
          userId: user.id,
          username: user.username || 'admin',
          userRole: user.role,
          ipAddress: reqMeta.ipAddress,
          userAgent: reqMeta.userAgent,
          action: 'SETTINGS_UPDATED',
          category: 'SETTINGS',
          targetResource: `Settings: ${keysList.length} key(s) modified (${keysList.slice(0, 3).join(', ')}${keysList.length > 3 ? '...' : ''})`,
          details: {
            updatedCount: result.updatedCount,
            keysModified: keysList,
            settings: body.settings,
          },
        });

        return reply.send(result);
      } catch (err: any) {
        return reply.status(400).send({ error: err.message });
      }
    }
  );

  // 3. Test a Notification Channel directly
  fastify.post(
    '/api/v1/settings/test-channel',
    {
      preValidation: [(fastify as any).authenticate],
      schema: {
        description: 'Test a notification channel (Google Chat, Slack, Discord, Telegram, or Email) using current settings',
        tags: ['System Settings'],
        security: [{ bearerAuth: [] }],
        body: {
          type: 'object',
          required: ['channel'],
          properties: {
            channel: {
              type: 'string',
              enum: ['google_chat', 'slack', 'discord', 'telegram', 'email', 'aws_s3', 's3'],
            },
          },
        },
      },
    },
    async (request: any, reply: any) => {
      const user = request.user;
      if (user?.role !== 'admin') {
        return reply.status(403).send({ error: 'Only administrators can test notification channels or storage services.' });
      }

      const { channel } = request.body as { channel: string };

      let result: { success: boolean; message: string; details?: any };

      switch (channel) {
        case 'google_chat':
          result = await sendTestGoogleChatNotification();
          break;
        case 'slack':
          result = await sendTestSlackNotification();
          break;
        case 'discord':
          result = await sendTestDiscordNotification();
          break;
        case 'telegram':
          result = await sendTestTelegramNotification();
          break;
        case 'email':
          result = await sendTestEmailNotification();
          break;
        case 'aws_s3':
        case 's3':
          result = await s3Service.testS3Connection();
          break;
        default:
          return reply.status(400).send({ error: `Unknown channel or storage service: ${channel}` });
      }

      if (!result.success) {
        return reply.status(400).send(result);
      }

      return reply.send(result);
    }
  );
}
