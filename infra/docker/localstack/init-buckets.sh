#!/bin/sh
set -eu
awslocal s3 mb s3://anexticket-local-partner-docs || true
awslocal s3 mb s3://anexticket-local-ticket-media || true
awslocal s3 mb s3://anexticket-local-exports || true

CORS_JSON='{
  "CORSRules": [
    {
      "AllowedOrigins": ["http://localhost:3000", "http://localhost:3001", "http://127.0.0.1:3000", "http://127.0.0.1:3001"],
      "AllowedMethods": ["GET", "POST", "PUT", "HEAD"],
      "AllowedHeaders": ["*"],
      "ExposeHeaders": ["ETag"],
      "MaxAgeSeconds": 3000
    }
  ]
}'

for bucket in anexticket-local-partner-docs anexticket-local-ticket-media anexticket-local-exports; do
  awslocal s3api put-bucket-cors --bucket "$bucket" --cors-configuration "$CORS_JSON"
done
echo "LocalStack S3 buckets and CORS initialized."
