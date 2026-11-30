import dotenv from 'dotenv';
import path from 'path';

// Load .env from workspace root or current dir
dotenv.config({ path: path.resolve(process.cwd(), '../.env') });
dotenv.config();

export const config = {
  NODE_ENV: process.env.NODE_ENV || 'development',
  PORT: parseInt(process.env.PORT || '3000', 10),
  HOST: process.env.HOST || '0.0.0.0',
  APP_BASE_URL: process.env.APP_BASE_URL || 'http://localhost:3000',

  DATABASE_URL: process.env.DATABASE_URL || 'postgresql://postgres:postgres_secure_pass_123@localhost:5432/backup_monitor_db?schema=public',

  JWT_SECRET: process.env.JWT_SECRET || 'super_secret_jwt_key_default_change_in_prod',
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '7d',

  INGESTION_API_KEY: process.env.INGESTION_API_KEY || 'bkp_live_secret_key_12345',

  INITIAL_ADMIN_USERNAME: process.env.INITIAL_ADMIN_USERNAME || 'admin',
  INITIAL_ADMIN_PASSWORD: process.env.INITIAL_ADMIN_PASSWORD || 'Admin@123456',

  // Automated Report Schedule (Cron)
  REPORT_CRON: process.env.REPORT_CRON || process.env.GOOGLE_CHAT_REPORT_CRON || '0 9 * * *',

  // Real-Time Instant Alert Configuration (Alert immediately on FAILED or Anomaly)
  INSTANT_ALERT_ON_FAILURE: process.env.INSTANT_ALERT_ON_FAILURE !== 'false',

  // Google Chat Channel Settings
  ENABLE_GOOGLE_CHAT:
    process.env.ENABLE_GOOGLE_CHAT === 'true' ||
    (process.env.ENABLE_GOOGLE_CHAT !== 'false' && process.env.ENABLE_DAILY_REPORT !== 'false' && !!process.env.GOOGLE_CHAT_WEBHOOK_URL),
  GOOGLE_CHAT_WEBHOOK_URL: process.env.GOOGLE_CHAT_WEBHOOK_URL || '',

  // Slack Channel Settings (Block Kit Incoming Webhook)
  ENABLE_SLACK:
    process.env.ENABLE_SLACK === 'true' ||
    (process.env.ENABLE_SLACK !== 'false' && !!process.env.SLACK_WEBHOOK_URL),
  SLACK_WEBHOOK_URL: process.env.SLACK_WEBHOOK_URL || '',

  // Discord Channel Settings (Rich Embed Webhook)
  ENABLE_DISCORD:
    process.env.ENABLE_DISCORD === 'true' ||
    (process.env.ENABLE_DISCORD !== 'false' && !!process.env.DISCORD_WEBHOOK_URL),
  DISCORD_WEBHOOK_URL: process.env.DISCORD_WEBHOOK_URL || '',

  // Telegram Channel Settings (Bot API)
  ENABLE_TELEGRAM:
    process.env.ENABLE_TELEGRAM === 'true' ||
    (process.env.ENABLE_TELEGRAM !== 'false' && !!process.env.TELEGRAM_BOT_TOKEN && !!process.env.TELEGRAM_CHAT_ID),
  TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN || '',
  TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID || '',

  // Email Channel Settings (Unified for SMTP, SendGrid, and AWS SES)
  ENABLE_SMTP:
    process.env.ENABLE_SMTP === 'true' ||
    process.env.ENABLE_EMAIL === 'true' ||
    process.env.ENABLE_SENDGRID === 'true' ||
    process.env.ENABLE_SES === 'true',
  ENABLE_EMAIL:
    process.env.ENABLE_SMTP === 'true' ||
    process.env.ENABLE_EMAIL === 'true' ||
    process.env.ENABLE_SENDGRID === 'true' ||
    process.env.ENABLE_SES === 'true',

  EMAIL_PROVIDER: (
    process.env.EMAIL_PROVIDER ||
    (process.env.SENDGRID_API_KEY && !process.env.SMTP_HOST ? 'sendgrid' : '') ||
    ((process.env.AWS_SES_ACCESS_KEY_ID || process.env.AWS_SES_REGION) && !process.env.SMTP_HOST ? 'ses' : '') ||
    'smtp'
  ).toLowerCase() as 'smtp' | 'sendgrid' | 'ses',

  EMAIL_FROM:
    process.env.EMAIL_FROM ||
    process.env.SMTP_FROM ||
    process.env.SENDGRID_FROM ||
    process.env.AWS_SES_FROM ||
    'BackupPulse <alerts@backup-pulse.internal>',
  EMAIL_TO:
    process.env.EMAIL_TO ||
    process.env.SMTP_TO ||
    process.env.SENDGRID_TO ||
    process.env.AWS_SES_TO ||
    '',

  // 1. Standard SMTP Settings
  SMTP_HOST: process.env.SMTP_HOST || '',
  SMTP_PORT: parseInt(process.env.SMTP_PORT || '587', 10),
  SMTP_SECURE: process.env.SMTP_SECURE === 'true',
  SMTP_USER: process.env.SMTP_USER || '',
  SMTP_PASSWORD: process.env.SMTP_PASSWORD || '',
  SMTP_FROM: process.env.SMTP_FROM || process.env.EMAIL_FROM || 'BackupPulse <alerts@backup-pulse.internal>',
  SMTP_TO: process.env.SMTP_TO || process.env.EMAIL_TO || '',

  // 2. SendGrid Settings
  SENDGRID_API_KEY: process.env.SENDGRID_API_KEY || '',
  SENDGRID_FROM: process.env.SENDGRID_FROM || process.env.EMAIL_FROM || process.env.SMTP_FROM || 'BackupPulse <alerts@backup-pulse.internal>',

  // 3. AWS SES Settings
  AWS_SES_REGION: process.env.AWS_SES_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1',
  AWS_SES_ACCESS_KEY_ID: process.env.AWS_SES_ACCESS_KEY_ID || process.env.AWS_ACCESS_KEY_ID || '',
  AWS_SES_SECRET_ACCESS_KEY: process.env.AWS_SES_SECRET_ACCESS_KEY || process.env.AWS_SECRET_ACCESS_KEY || '',
  AWS_SES_FROM: process.env.AWS_SES_FROM || process.env.EMAIL_FROM || process.env.SMTP_FROM || 'BackupPulse <alerts@backup-pulse.internal>',

  // 4. Amazon AWS S3 Storage Settings
  AWS_S3_ENABLED: process.env.AWS_S3_ENABLED !== 'false',
  AWS_S3_REGION: process.env.AWS_S3_REGION || process.env.AWS_DEFAULT_REGION || 'ap-south-1',
  AWS_S3_BUCKET: process.env.AWS_S3_BUCKET || 'backuppulse-bucket',
  AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID || '',
  AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY || '',
  // false = pass explicit keys (DEV/QA/UAT); true = use IAM roles only (prod)
  AWS_WITHOUT_KEY: process.env.AWS_WITHOUT_KEY === 'true',

  // Console Logging Configuration (applies across development & production)
  ENABLE_CONSOLE_LOG: process.env.ENABLE_CONSOLE_LOG !== 'false',
  LOG_LEVEL: process.env.LOG_LEVEL || 'info',

  // Database Housekeeping & Data Retention (e.g. 365 days)
  DB_RETENTION_DAYS: parseInt(process.env.DB_RETENTION_DAYS || '365', 10),
  ENABLE_HOUSEKEEPING: process.env.ENABLE_HOUSEKEEPING !== 'false',
  HOUSEKEEPING_CRON: process.env.HOUSEKEEPING_CRON || '0 3 * * *', // Daily at 03:00 AM

  // Swagger Documentation Configuration (can be enabled or disabled in production)
  ENABLE_SWAGGER:
    process.env.ENABLE_SWAGGER !== undefined
      ? process.env.ENABLE_SWAGGER === 'true'
      : (process.env.NODE_ENV === 'production' ? false : true),

  // Backup Size Anomaly Detection Configuration
  ANOMALY_DETECTION_ENABLED: process.env.ANOMALY_DETECTION_ENABLED !== 'false',
  ANOMALY_DROP_THRESHOLD_PERCENT: parseInt(process.env.ANOMALY_DROP_THRESHOLD_PERCENT || '40', 10),
  ANOMALY_MIN_HISTORICAL_RUNS: parseInt(process.env.ANOMALY_MIN_HISTORICAL_RUNS || '2', 10),
  ANOMALY_EXCLUDED_HOSTS: process.env.ANOMALY_EXCLUDED_HOSTS || '',
  ANOMALY_EXCLUDED_PROJECTS: process.env.ANOMALY_EXCLUDED_PROJECTS || '',
};

