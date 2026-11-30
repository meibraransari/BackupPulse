-- AlterTable api_keys
ALTER TABLE "api_keys" ADD COLUMN IF NOT EXISTS "s3_bucket" TEXT;
ALTER TABLE "api_keys" ADD COLUMN IF NOT EXISTS "s3_region" TEXT;

-- CreateTable project_storage_configs
CREATE TABLE IF NOT EXISTS "project_storage_configs" (
    "id" TEXT NOT NULL,
    "project_name" TEXT NOT NULL,
    "s3_bucket" TEXT NOT NULL,
    "s3_region" TEXT,
    "s3_prefix" TEXT,
    "description" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_storage_configs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "project_storage_configs_project_name_key" ON "project_storage_configs"("project_name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "project_storage_configs_project_name_idx" ON "project_storage_configs"("project_name");
