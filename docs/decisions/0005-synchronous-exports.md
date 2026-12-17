# 0005 — Exports run synchronously in the request (no job queue yet)

Status: accepted (2026-12-16)

The engine plans a cabinet in milliseconds and the PDF renders in well under a second. A queue (BullMQ/Redis) would add infrastructure with no user-visible benefit. The `exports` table already has a `status` column so a worker can be introduced later without an API change. Revisit when room-scale projects (many cabinets) arrive or p95 export time exceeds 2 s.
