#!/usr/bin/env bash
# One-time copy during maintenance. Never scales, patches or drops anything.
set -euo pipefail
umask 077

stop() { echo "$*" >&2; exit 1; }
[[ $# == 1 && -d "$1" ]] || stop "Supply an existing private backup directory outside the repository."
backup=$(cd "$1" && pwd -P)
root=$(cd "$(dirname "$0")/../.." && pwd -P)
[[ "$backup/" != "$root/"* ]] || stop "Keep database copies outside the repository."
command -v shasum >/dev/null || stop "Install shasum before starting."
context=$(oc config current-context)
cluster() { oc --context="$context" -n dept-experiencelabs "$@"; }
[[ $(cluster whoami --show-server) == https://api.cloudapps.unc.edu:6443 ]] || stop "Wrong cluster."
source_pod=$(cluster get pods -l name=postgresql -o name)
[[ "$source_pod" == pod/postgresql-* && "$source_pod" != *$'\n'* ]] || stop "Expected one legacy XL pod."
target=deployment/xl-db16

query() {
  cluster exec -i "$1" -- psql -XqAt -v ON_ERROR_STOP=1 -U "$2" -d csxl
}

check_source() {
  [[ $(cluster get deployment csxl-unc-edu -o jsonpath='{.spec.replicas}') == 0 ]] ||
    stop "Stop XL and all writers before copying."
  [[ $(query "$source_pod" postgres <<'SQL'
SELECT current_setting('server_version_num')::int / 10000 = 13
   AND to_regclass('public.alembic_version') IS NOT NULL
   AND to_regclass('public.user') IS NOT NULL
   AND NOT EXISTS (SELECT FROM pg_tables WHERE schemaname NOT IN ('pg_catalog','public','information_schema'))
   AND NOT EXISTS (SELECT FROM pg_stat_activity WHERE datname = current_database()
                   AND backend_type = 'client backend' AND pid <> pg_backend_pid());
SQL
  ) == t ]] || stop "Expected an idle PostgreSQL 13 XL source."
}

check_source
[[ $(query "$target" csxl <<'SQL'
SELECT current_setting('server_version_num')::int / 10000 = 16
   AND current_setting('ssl') = 'on'
   AND pg_get_userbyid(datdba) = current_user
   AND NOT (SELECT rolsuper OR rolcreatedb OR rolcreaterole FROM pg_roles WHERE rolname = current_user)
   AND NOT EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace)
FROM pg_database WHERE datname = current_database();
SQL
) == t ]] || stop "Expected an empty TLS-enabled PostgreSQL 16 database owned by csxl."

# Compare only schema metadata and aggregate counts. Do not write profile rows to logs.
inventory() {
  query "$1" "$2" <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT pg_encoding_to_char(encoding), datcollate, datctype FROM pg_database WHERE datname = current_database();
SELECT version_num FROM public.alembic_version ORDER BY 1;
SELECT format('SELECT %L, count(*) FROM public.%I', tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename COLLATE "C"
\gexec
SELECT format('SELECT %L, last_value, is_called FROM public.%I', sequencename, sequencename)
FROM pg_sequences WHERE schemaname = 'public' ORDER BY sequencename COLLATE "C"
\gexec
SELECT c.relname, i.indisvalid FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
WHERE c.relnamespace = 'public'::regnamespace ORDER BY c.relname COLLATE "C";
SELECT conrelid::regclass, conname, convalidated FROM pg_constraint
WHERE connamespace = 'public'::regnamespace ORDER BY conrelid::regclass::text COLLATE "C", conname COLLATE "C";
COMMIT;
SQL
}

dir=$(mktemp -d "$backup/csxl-cutover.XXXXXXXX")
echo "Private archive and verification files in $dir"
cd "$dir"
inventory "$source_pod" postgres > before.txt
cluster exec "$source_pod" -- pg_dump -U postgres -d csxl -Fc -Z 9 > csxl.dump
shasum -a 256 csxl.dump > csxl.dump.sha256
shasum -a 256 -c csxl.dump.sha256
check_source
cluster exec -i "$target" -- pg_restore --exit-on-error --single-transaction \
  --no-owner --no-acl -U csxl -d csxl < csxl.dump 2>restore.log ||
  stop "Restore failed. Inspect the private restore.log before retrying."
query "$target" csxl <<'SQL'
SELECT format('ANALYZE public.%I', tablename) FROM pg_tables WHERE schemaname = 'public'
\gexec
SQL
inventory "$target" csxl > after.txt
inventory "$source_pod" postgres > source-final.txt
check_source
diff -u before.txt source-final.txt
diff -u before.txt after.txt
echo "Copy verified. XL is still stopped. Review the inventories before cutover."
