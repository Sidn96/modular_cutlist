# 0003 — Prisma 6.19 rather than 7/8

Status: accepted (2026-12-16)

Prisma 7 changed the client generation and configuration model and 8 is a release candidate. 6.19 is stable, supports `directUrl` (separate migration role) and raw SQL for RLS session settings. Upgrade deliberately, with the tenancy tests as the gate.
