-- CreateTable s3_buckets
CREATE TABLE IF NOT EXISTS "s3_buckets" (
    "id" TEXT NOT NULL,
    "bucket_name" TEXT NOT NULL,
    "display_name" TEXT,
    "region" TEXT NOT NULL DEFAULT 'ap-south-1',
    "default_prefix" TEXT NOT NULL DEFAULT 'backups',
    "use_iam_role" BOOLEAN NOT NULL DEFAULT false,
    "aws_access_key_id" TEXT,
    "aws_secret_access_key" TEXT,
    "endpoint_url" TEXT,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "storage_class" TEXT NOT NULL DEFAULT 'STANDARD',
    "retention_days" INTEGER,
    "description" TEXT,
    "last_tested_at" TIMESTAMP(3),
    "last_test_status" TEXT NOT NULL DEFAULT 'UNTESTED',
    "last_test_message" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "s3_buckets_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "s3_buckets_bucket_name_key" ON "s3_buckets"("bucket_name");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "s3_buckets_region_idx" ON "s3_buckets"("region");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "s3_buckets_is_enabled_idx" ON "s3_buckets"("is_enabled");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "s3_buckets_use_iam_role_idx" ON "s3_buckets"("use_iam_role");
