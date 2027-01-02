# Future CSXL migration from PostgreSQL 13 to 16

This is a plan for a separate maintenance window. The OAuth deployment leaves CSXL on the original `postgresql` Service. Only the Developer Mode Alembic revision belongs in that database during the OAuth rollout.

## Starting point

The XL project has two independent database servers. The original server hosts `csxl`. The new [PostgreSQL 16 deployment](../deploy/hydra/postgresql16.yaml) hosts only `hydra`, with its own Service, owner, credentials, service certificate and 1 GiB claim. Its network access rules currently admit only the Hydra database and user over TLS. Keep Hydra online during the XL migration. Never point an XL restore, script or Alembic command at `hydra`.

At the January 2027 rollout, the original XL database was about 56 MiB. Both database pods, XL, Shibboleth and Hydra together used 5 of 10 pod slots, 2.2 of 4 CPU limits, 3,694 of 8,192 MiB of memory limits and 2 of 5 GiB of volume quota. Time-limited builds have a separate CPU and memory quota. These are quota allocations, not measurements of load. Recheck `oc describe quota`, volume utilization, database growth, backups, connections and peak workloads before deciding to share the new instance. Leave headroom for WAL, index construction and vacuum. A shared server means a shared outage and resource budget.

## Prepare and rehearse

1. Confirm a maintenance window and rollback owner. Record the running image, deployment revision, replicas, Secret references and database settings without copying credential values into tickets. Identify every writer, including background offer expiry, scheduled jobs and scripts. Inventory extensions, encodings, collations, role memberships, schemas, privileges, sequence ownership and the current Alembic revision.
2. Test a logical restore into a **disposable, isolated PostgreSQL 16 instance** first. Use a fresh custom-format dump of only the source `csxl` database and a compatible PostgreSQL 16 client. Keep production archives in approved restricted storage outside Git and student environments. Record SHA-256, inspect the archive with `pg_restore --list`, restore with `--exit-on-error --single-transaction` and measure the duration. Avoid copying cluster-wide roles or server configuration. A checksum alone does not verify a restore.
3. On the target, create a new `csxl` database and a distinct non-superuser XL owner with credentials in a dedicated Secret. Map ownership deliberately with `--no-owner --no-acl --role=<xl-owner>` and reapply reviewed grants. Restrict database and schema access for both owners. Confirm neither can read, create objects in or migrate the other's database. Do not change the container's initial Hydra owner variables to create the XL account.
4. Extend only the new server's host rules with an explicit `hostssl` entry for the XL database and role before the final reject. Review the rendered configuration, reload PostgreSQL, inspect `pg_hba_file_rules`, and verify both clients. Mount the OpenShift service CA on the XL app and migration runner. Use `csxl-pg16.dept-experiencelabs.svc`, `PGSSLMODE=verify-full` and `PGSSLROOTCERT` pointing to that CA. Verify the active session in `pg_stat_ssl`. Rehearse certificate rotation and reloads.
5. Test a copy of the deployed XL build against the rehearsal database, with external notifications and scheduled mutations disabled. Compare per-table counts, constraints, indexes, sequence values, representative relationships and the Alembic head. Run ANALYZE. Check private profiles, ordinary login, Developer Mode, authorization and hiring/coworking reads. Preserve user IDs exactly. Hydra owners and consent subjects depend on those IDs.

## Cut over later

1. Check current backups of **both** databases and the Hydra keys. Confirm the restore timing still fits the window. Pause builds and automated rollouts, put XL in maintenance mode, stop all writers and confirm no writing sessions remain. Keep the original database, credentials and volume intact.
2. Take and checksum a new final dump from the quiesced source. Record counts and revision in the same window. Restore to the empty XL target using the rehearsed procedure. Do not use a previous live dump as the final copy. Repeat the data and TLS checks before accepting traffic.
3. Change only the XL database connection, CA mount and Secret references. Keep the existing XL signing secret, SSO configuration, user IDs, Hydra issuer, database and pairwise salt stable. Start one XL replica behind maintenance controls. Check health, verified TLS, schema revision and read-only smoke tests. Confirm Hydra remains healthy. Schedule any schema changes separately.
4. Reopen traffic and resume jobs once the checks pass. Monitor login failures, connection saturation, latency, disk and WAL growth, and application errors. Capture a new backup and verify it restores. Retain the original volume until the agreed rollback window ends and the owner separately approves retirement.

## Rollback boundary

Before target writes, stop the new XL instance, restore the recorded source configuration and replicas, and verify health before reopening. Account for background writes as soon as the new application starts. After any target writes, pause writers again and preserve both databases. Reconcile the delta under review before switching back. A blind rollback at that point can lose new data. Never roll back the Hydra database to recover XL.

See PostgreSQL's [major upgrade guidance](https://www.postgresql.org/docs/16/upgrading.html), [logical backup](https://www.postgresql.org/docs/16/backup-dump.html), [restore options](https://www.postgresql.org/docs/16/app-pgrestore.html) and [TLS client verification](https://www.postgresql.org/docs/16/libpq-ssl.html).
