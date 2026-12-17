# Database backup and restore

## Status
- Scripts exist and a **local** drill passed on 2026-12-17: `scripts/backup.sh` dumped the development database (73 KB),
  `scripts/restore-check.sh` restored it into a scratch database and every table's row count matched
  (`RESTORE CHECK PASSED`); the scratch database was dropped afterwards.
- **No production backups exist yet**, because there is no production database. The compose file's Postgres has no
  automated backup. This is a go-live blocker until one of the options below is in place *and* a restore has been tested on it.

## Recommended setup
Prefer a managed PostgreSQL 17 (automated daily backups with point-in-time recovery, e.g. 7–30 days). If you self-host with
`compose.prod.yml`, run a nightly dump and copy it off the host:

```bash
# /etc/cron.d/panelura-backup  (runs as a user that can read /etc/panelura/api.env)
15 2 * * * root . /etc/panelura/backup.env && /opt/panelura/scripts/backup.sh /var/backups/panelura && <upload newest file to a separate bucket/account>
```
- Keep 14 daily and 8 weekly copies. Store them in a different account/bucket than production, encrypted at rest.
- The dump contains personal data (emails, names); access to backups is as sensitive as access to the database.

## Restore drill (monthly, and before go-live)
```bash
SOURCE_URL=<owner url of the live db, read-only use> \
ADMIN_URL=<owner url to the postgres maintenance db on a NON-production server> \
PGBIN=/usr/lib/postgresql/17/bin ./scripts/restore-check.sh /var/backups/panelura/panelura-<timestamp>.dump
```
It creates `panelura_restore_check_<epoch>`, restores into it, compares per-table row counts with the source and drops it.
Run it against a separate server, not production. Record the date and result in the go-live checklist.

## Real restore (incident)
1. Put the site in maintenance (stop the `api` service) so no new writes arrive.
2. Restore into a **new** database: `createdb panelura_restored && pg_restore --no-owner --no-privileges -d panelura_restored <dump>`.
3. Re-apply grants for the runtime role: `GRANT USAGE ON SCHEMA public TO panelura_app;` then run
   `prisma migrate deploy` against it (no-op if up to date; the migrations contain the grants and RLS policies).
4. Point `DATABASE_URL`/`DATABASE_URL_MIGRATE` at the restored database, start the API, check `/readyz` and sign in.
5. Payments: replay missed Razorpay webhooks from the Razorpay Dashboard (or reprocess from Admin → Webhooks) so subscriptions catch up.

Never run `prisma migrate reset` or drop a production database. Destructive migrations require a fresh verified backup and explicit authorization.
