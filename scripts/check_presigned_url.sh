#!/usr/bin/env bash
set -euo pipefail

# Configuration
HUB_URL="https://backuppulse.yourdomain.com"
API_TOKEN="bkp_xxxxxxxxxxxxxxxxxxxxxxxx"
PROJECT="production-db"
SERVER="$(hostname -f)"

FILENAME="backup_${PROJECT}_$(date +%Y%m%d_%H%M%S).zip"

echo "Requesting S3 Presigned URL..."

RESPONSE=$(curl -fsSL -X POST \
  "${HUB_URL}/api/v1/storage/s3/presigned-url" \
  -H "x-api-key: ${API_TOKEN}" \
  -H "Content-Type: application/json" \
  -d "{
    \"filename\": \"${FILENAME}\",
    \"contentType\": \"application/zip\",
    \"expiresIn\": 1800,
    \"projectName\": \"${PROJECT}\",
    \"serverName\": \"${SERVER}\"
  }")

# Validate API response
PRESIGNED_URL=$(echo "${RESPONSE}" | jq -r '.presignedUrl // empty')
S3_KEY=$(echo "${RESPONSE}" | jq -r '.key // empty')
S3_BUCKET=$(echo "${RESPONSE}" | jq -r '.bucket // empty')

if [[ -z "${PRESIGNED_URL}" || "${PRESIGNED_URL}" == "null" ]]; then
    echo "ERROR: Presigned URL validation failed."
    echo "API Response: ${RESPONSE}"
    exit 1
fi

# Validate URL format and HTTPS scheme
if [[ "${PRESIGNED_URL}" != https://* ]]; then
    echo "ERROR: Invalid presigned URL scheme."
    exit 1
fi

echo "SUCCESS: Presigned URL generated and validated."
echo "S3 Bucket: ${S3_BUCKET}"
echo "S3 Key: ${S3_KEY}"
echo "Presigned URL expiration: 1800 seconds"
