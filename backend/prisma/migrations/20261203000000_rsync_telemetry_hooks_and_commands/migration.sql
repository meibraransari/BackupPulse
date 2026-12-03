-- AlterTable rsync_servers: add SSH telemetry metrics columns
ALTER TABLE "rsync_servers" ADD COLUMN IF NOT EXISTS "cpu_percent" DOUBLE PRECISION;
ALTER TABLE "rsync_servers" ADD COLUMN IF NOT EXISTS "memory_percent" DOUBLE PRECISION;
ALTER TABLE "rsync_servers" ADD COLUMN IF NOT EXISTS "disk_percent" DOUBLE PRECISION;

-- AlterTable rsync_jobs: add custom command, telemetry/notify policy, and pre/post hook columns
ALTER TABLE "rsync_jobs" ADD COLUMN IF NOT EXISTS "custom_command" TEXT;
ALTER TABLE "rsync_jobs" ADD COLUMN IF NOT EXISTS "command_mode" TEXT NOT NULL DEFAULT 'SYSTEM';
ALTER TABLE "rsync_jobs" ADD COLUMN IF NOT EXISTS "record_telemetry" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "rsync_jobs" ADD COLUMN IF NOT EXISTS "notify_policy" TEXT NOT NULL DEFAULT 'FAILURE_ONLY';
ALTER TABLE "rsync_jobs" ADD COLUMN IF NOT EXISTS "pre_hook_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "rsync_jobs" ADD COLUMN IF NOT EXISTS "pre_hook_command" TEXT;
ALTER TABLE "rsync_jobs" ADD COLUMN IF NOT EXISTS "pre_hook_args" TEXT;
ALTER TABLE "rsync_jobs" ADD COLUMN IF NOT EXISTS "post_hook_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "rsync_jobs" ADD COLUMN IF NOT EXISTS "post_hook_command" TEXT;
ALTER TABLE "rsync_jobs" ADD COLUMN IF NOT EXISTS "post_hook_args" TEXT;
