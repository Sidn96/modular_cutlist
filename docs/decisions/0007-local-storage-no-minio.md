# 0007 — Local file storage in development; S3-compatible in production

Status: accepted (2026-12-16)

The MinIO image could not be pulled in the development environment. Development and tests use the `local` storage driver (files under `apps/api/storage/`, with path-traversal checks). Production requires `STORAGE_DRIVER=s3` (enforced at startup) — Cloudflare R2 or AWS S3, downloads via 5-minute presigned URLs. The S3 driver is written against the AWS SDK but **has not been run against a real bucket yet**.
