# Moving production XL from PostgreSQL 13 to 16

This is a separate maintenance operation. Merging the branch changes the devcontainer database only. For local upgrades and student staging, see [database setup](database.md). There is no new Alembic revision.

| Service | Role during the move |
| --- | --- |
| `postgresql` | Existing XL source. Keep its credentials and PVC intact for rollback. |
| `xl-db16` | New XL instance. One pod, a new 1 GiB claim, database and owner `csxl`. |
| `csxl-pg16` | Existing **Hydra** instance. Leave its database, keys, volume and configuration untouched. |

The steady configuration is [one database manifest](../deploy/postgres/xl-db16.yaml) and [one XL Deployment patch](../deploy/postgres/cutover.patch.yaml). The [copy script](../deploy/postgres/copy.sh) runs once on the operator's machine. No sidecar, migration job, new application dependency or background synchronization is needed.

## Prepare before the window

1. Record the running XL image, revision, replica count, Secret references and source database settings. Confirm the expected `csxl` database, `public` schema, encoding, extensions, role privileges and Alembic head. Review any custom grants separately. The copy assigns objects to the new owner and skips ACLs. Preserve application IDs, including the user IDs used for OAuth.
2. Check `oc describe quota`, disk usage and growth, including WAL and index builds. In January 2027 the source database was about 56 MiB. During overlap, the three database pods plus XL, Shibboleth and Hydra would reserve 6 of 10 pod slots, 8 of 10 Services, 3 of 5 GiB storage, and limits of 2.7 of 4 CPUs and 4,718 of 8,192 MiB. Recheck before provisioning. Confirm the supported PostgreSQL 16 image digest, service CA, certificate rotation and backup arrangements.
3. Rehearse a recent, approved restricted backup on an isolated disposable 16 server. Use the restore options in the script, compare the inventories, check the application with external effects disabled and time the operation. Keep production data out of development, staging, Git and CI. Retain a verified recovery copy.
4. Choose a window, a rollback owner and a way to hold traffic at maintenance. Pause builds and automated rollouts during the window. Inventory all writers, including scripts, scheduled tasks and XL's offer expiry worker.

Run from the repository root using Bash with `oc` logged into CloudApps. The commands below use the production namespace. For the initial install provision a fresh 32-byte hex password as the single key `POSTGRES_PASSWORD` in Secret `xl-db16`. Use the approved secret store. If using a protected password file, it must contain just the hex value without a trailing newline.

```bash
set -eo pipefail
context=$(oc config current-context)
xl_oc() { oc --context="$context" -n dept-experiencelabs "$@"; }
test "$(xl_oc whoami --show-server)" = https://api.cloudapps.unc.edu:6443
xl_oc create secret generic xl-db16 --from-file=POSTGRES_PASSWORD="${PASSWORD_FILE:?}"
xl_oc create -f deploy/postgres/xl-db16.yaml
xl_oc rollout status deployment/xl-db16
xl_oc patch deployment csxl-unc-edu --type=strategic \
  --patch-file deploy/postgres/cutover.patch.yaml --dry-run=server -o name
```

Check the actual service certificate, hostname and database login before taking XL offline. This passes only the public CA bundle through the operator's shell. The password stays in the database container.

```bash
xl_oc get configmap openshift-service-ca.crt -o 'jsonpath={.data.service-ca\.crt}' |
  xl_oc exec -i deployment/xl-db16 -- sh -ec '
    ca=$(mktemp)
    trap "rm -f $ca" EXIT
    cat > "$ca"
    PGPASSWORD="$POSTGRESQL_PASSWORD" PGSSLMODE=verify-full PGSSLROOTCERT="$ca" \
      psql -X -v ON_ERROR_STOP=1 -h xl-db16.dept-experiencelabs.svc -U csxl -d csxl \
      -c "SELECT current_user, current_database(), ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()"
  '
```

Expect `csxl`, `csxl` and TLS. The server permits network access only to this database and role over TLS. Both XL and Alembic use libpq's `PGSSLMODE=verify-full` and the independently mounted OpenShift CA.

## Maintenance window

Hold public traffic, stop other writers and confirm the existing application still points to `postgresql`. The copy requires Bash, `oc`, `shasum` and an existing private backup directory outside the checkout. Use approved encrypted storage. The archive itself is compressed, not encrypted.

```bash
: "${BACKUP_DIR:?Set BACKUP_DIR to the private backup directory}"
revision=$(xl_oc get deployment csxl-unc-edu -o 'jsonpath={.metadata.annotations.deployment\.kubernetes\.io/revision}')
replicas=$(xl_oc get deployment csxl-unc-edu -o 'jsonpath={.spec.replicas}')
echo "Rollback revision $revision and replica count $replicas"
xl_oc scale deployment/csxl-unc-edu --replicas=0
xl_oc wait --for=delete pod -l deployment=csxl-unc-edu --timeout=180s
bash deploy/postgres/copy.sh "$BACKUP_DIR"
```

The script requires an idle 13 source and an empty 16 target. It takes a **fresh** custom-format dump, records SHA-256, restores it in one transaction as `csxl`, analyzes XL tables and compares before/after row counts, sequences, indexes, constraints and Alembic revisions. It leaves XL stopped. On any failure, stop and investigate. Never force a second restore over a populated database. A committed restore followed by a failed comparison needs review.

After the inventories agree, review the recorded head and check the source has stayed quiet. Switching the connection is a separate step.

```bash
xl_oc patch deployment csxl-unc-edu --type=strategic --patch-file deploy/postgres/cutover.patch.yaml
xl_oc scale deployment/csxl-unc-edu --replicas="$replicas"
xl_oc rollout status deployment/csxl-unc-edu
xl_oc exec deployment/csxl-unc-edu -- python -m alembic current
xl_oc exec deployment/csxl-unc-edu -- python -c '
from backend.database import engine
from sqlalchemy import text
with engine.connect() as c:
    print(c.execute(text("SELECT current_user, current_database(), ssl, version FROM pg_stat_ssl WHERE pid = pg_backend_pid()")).one())
'
```

Confirm the same Alembic revision, XL owner and TLS. Check health, UNC login, profile, Developer Mode, a known application, the OAuth consent flow and hiring/coworking reads before reopening. Watch connection counts, errors, latency and disk growth. Resume builds and jobs. Verify a new backup restores. Reload PostgreSQL after service certificate renewal and verify a fresh connection. Retire the old server and PVC only after the rollback window and separate approval.

## Rollback

Before changing the Deployment, restoring the recorded replica count brings XL back on the original connection. If the patch was applied but no target writes occurred, keep XL stopped, undo the patch with `xl_oc rollout undo deployment/csxl-unc-edu --to-revision="$revision"`, check that the template again points to `postgresql`, restore the recorded replica count and verify health.

**Starting XL can trigger background writes even behind maintenance controls.** If any target writes may have occurred, pause writers again, preserve both databases and reconcile the changes before deciding to switch back. A blind rollback can lose data. Hydra is independent throughout.

PostgreSQL references cover [major upgrades](https://www.postgresql.org/docs/16/upgrading.html), [logical backup](https://www.postgresql.org/docs/16/app-pgdump.html), [restore options](https://www.postgresql.org/docs/16/app-pgrestore.html) and [TLS verification](https://www.postgresql.org/docs/16/libpq-ssl.html).
