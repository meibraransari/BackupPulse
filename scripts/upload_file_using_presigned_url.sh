#!/bin/bash
set -euo pipefail

API_URL="https://backuppulse.yourdomain.com/api/v1/storage/s3/presigned-url"

FILE="/tmp/backup.zip"
FILENAME="db_20261201.zip"
PROJECT_NAME="production-db"
EXPIRES_IN=1800
PREFIX="backups1"
API_KEY="bkp_xxxxxxxxxxxxxxxxxxxxxxxx"

echo "Step 1: Requesting S3 Presigned URL..."

RESPONSE=$(curl -s -G "$API_URL" \
  --data-urlencode "filename=$FILENAME" \
  --data-urlencode "project_name=$PROJECT_NAME" \
  --data-urlencode "expiresIn=$EXPIRES_IN" \
  --data-urlencode "prefix=$PREFIX" \
  --data-urlencode "apiKey=$API_KEY" \
  -H "accept: application/json")

if [ $? -ne 0 ]; then
    echo "ERROR: Failed to request presigned URL"
    exit 1
fi

echo "API Response: $RESPONSE"

# Extract presigned URL from JSON response
#PRESIGNED_URL=$(echo "$RESPONSE" | jq -r '.presigned_url // .url // empty')
PRESIGNED_URL=$(echo "$RESPONSE" | jq -r '.presignedUrl // .presigned_url // .url // empty')

if [ -z "$PRESIGNED_URL" ]; then
    echo "ERROR: Presigned URL not found in API response"
    exit 1
fi

echo "Presigned URL received."

echo "Step 2: Uploading file to S3..."

HTTP_CODE=$(curl -s -o /tmp/s3_response.txt \
  -w "%{http_code}" \
  -X PUT \
  --upload-file "$FILE" \
  "$PRESIGNED_URL")

if [ "$HTTP_CODE" = "200" ]; then
    echo "SUCCESS: File uploaded to S3!"
else
    echo "FAILED: HTTP $HTTP_CODE"
    cat /tmp/s3_response.txt
    exit 1
fi
