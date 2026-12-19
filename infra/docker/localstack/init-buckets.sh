#!/bin/sh
set -eu
awslocal s3 mb s3://anexticket-local-partner-docs || true
awslocal s3 mb s3://anexticket-local-ticket-media || true
awslocal s3 mb s3://anexticket-local-exports || true
echo "LocalStack S3 buckets initialized."
