# CloudApps rollout for Sign in with CSXL

Merging the code leaves the feature off. Apply these resources separately in the production project. The main image build and default Compose file stay unchanged. Development and staging need no Hydra configuration.

## CSXL database upgrade

Apply Alembic revision [`d9c74b28f613`](../../backend/migrations/versions/d9c74b28f613_user_developer_mode.py) to each existing Alembic-managed CSXL database before deploying this version, even if Hydra stays disabled. From the repository root with the target CSXL database configured, run `uv run --project backend alembic upgrade head`. This adds a non-null boolean `user.developer_mode` with a database default of false for existing and new accounts. The Hydra migration container only manages the separate issuer database.

Disabling OAuth preserves the preference. For a code rollback, the older application can ignore this column. Downgrading the migration removes the stored preferences, so only do so after rolling back the application.

## Design

* Hydra owns authorization codes, PKCE, clients, secret hashes, grants, opaque tokens, signing keys and discovery. The app database is never opened by Hydra. One issuer must be dedicated to this CSXL instance.
* A separate Deployment runs one Hydra process and a small Caddy proxy. Only the proxy can reach the loopback listeners. The re-encrypt Route selects port `public` (8443). The private HTTPS listener on 8445 requires a separate service credential for admin requests. The two probe paths are unauthenticated. There is no admin Route. Same-project network policies can be additive, so port isolation alone would be insufficient.
* The existing CSXL /auth and Shibboleth path handles sign-in. Only an opaque challenge in the current browser tab survives the fixed return to /connect/resume. CSXL uses registered_user for management, login and consent. FastAPI checks the current account, callback and displayed registration again on submission. At UserInfo it introspects an access token, then loads the current profile and returns only the documented fields.
* The registered developer's CSXL ID is Hydra's owner. Developer Mode is an account preference returned only on the private profile. A signed-in user can change their own setting with `PATCH /api/profile`. Ordinary profile edits preserve it. Anyone with a registered CSXL account can use the registration API when enabled. The normal limit is 20 clients per owner, checked before creation. This check is not an atomic abuse quota. Only the owner may edit or reset. A different user must have `oauth.delete` on `oauth/<client UUID>` to take down an app with `DELETE /api/oidc/apps/{client_id}`. No new grants or roles are seeded.
* The Hydra pod requests 130m CPU and 160 MiB, with limits of 700m and 640 MiB. A daily janitor pod temporarily adds requests of 60m and 64 MiB, limits of 250m and 256 MiB. The separate PostgreSQL 16 pod requests 100m CPU and 256 MiB, with limits of 500m and 1 GiB and its own 1 GiB PVC. These are starting allocations, not load-test results. A single replica with Recreate means brief OAuth downtime on restart. An issuer outage leaves regular CSXL login independent.

## Preflight

1. Confirm UNC authorization for sharing names, emails, PIDs, Onyens and GitHub usernames with student-controlled apps. Agree on acceptable use, incident reporting, takedown, retention and rate limits. The consent screen shows the developer's profile name and app's declared purpose. Neither proves that an application is trustworthy.
2. Verify the [existing SSO deployment requirements](../../docs/auth.md) with the platform owner. Confirm there is no path around the trusted proxy to the CSXL backend's /auth, including direct Routes and untrusted in-project clients. Preserve the Authorization header on /api/oidc/userinfo and allow its bearer-only CORS preflight. Keep challenges, callback query strings, headers, secrets, bodies and profile fields out of logs and analytics. Review both ingress and application access logs.
3. Reserve the issuer `https://csxl-oauth-dept-experiencelabs.apps.cloudapps.unc.edu` and confirm wildcard TLS coverage. If changing it, update `hydra.env`, `hydra.yaml` and `enable.patch.yaml` together before registering clients. Changes to the issuer or pairwise salt can break account matching.
4. Use the dedicated server described below, or provision an empty database named `hydra` with a dedicated non-superuser owner allowed to migrate only that database, on a supported, backed-up PostgreSQL server. Check available storage, connections, TLS trust and restore procedures. Do not grant the role rights on CSXL tables. Set a pool budget such as `max_conns=10&max_idle_conns=2` in the DSN and allow for cleanup jobs. Prefer verified TLS. If your database uses a private CA, arrange trust in all three database consumers before rollout.
5. Provision these OpenShift Secrets through the project's secure credential workflow. Generate independent, high-entropy values, for example 32 random bytes encoded as hex for each key. Keep recoverable encrypted backups of the database and stable keys. Do not store generated values in this repository or share them with student environments.

| Secret | Required keys | Consumer |
| --- | --- | --- |
| `hydra-db` | `POSTGRESQL_PASSWORD` and `DSN` with the same password | PostgreSQL receives only the password. Hydra, migration and janitor receive only the DSN |
| `hydra-keys` | `SECRETS_SYSTEM`, `OIDC_SUBJECT_IDENTIFIERS_PAIRWISE_SALT` | Hydra only |
| `hydra-admin` | `HYDRA_ADMIN_TOKEN` | FastAPI and the private proxy |

The service certificate and CA ConfigMap are managed by [OpenShift service certificates](https://docs.redhat.com/en/documentation/openshift_container_platform/4.22/html/security_and_compliance/configuring-certificates). Confirm the router trusts the service CA for re-encryption and the selected SCC assigns non-root UIDs. Check image admission, version support and security advisories for both pinned digests. See [Ory production guidance](https://www.ory.com/docs/hydra/self-hosted/production).

## Dedicated PostgreSQL 16 server

The production target is [a separate OpenShift PostgreSQL 16 deployment](postgresql16.yaml). It initializes an empty volume with database and owner `hydra`. The `csxl-pg16` Service is dedicated to Hydra. XL has a [separate PostgreSQL 16 migration](../../docs/postgresql16-migration.md) to `xl-db16` with its own volume and credentials.

Generate a random 32-byte hex password. The DSN template below uses a placeholder. Configure the actual value only in the Secret.

```text
postgres://hydra:<password>@csxl-pg16.dept-experiencelabs.svc:5432/hydra?sslmode=verify-full&sslrootcert=/etc/hydra-ca/service-ca.crt&max_conns=10&max_idle_conns=2
```

For the initial installation, create the resources once after provisioning the Secret. The database manifest is separate from Hydra Kustomize so that issuer rollouts never recreate the database. Keep the PVC through upgrades and rollbacks. Check the current supported OpenShift image digest and schedule regular backups, restore tests and certificate renewal checks.

```sh
oc -n dept-experiencelabs create -f deploy/hydra/postgresql16.yaml
oc -n dept-experiencelabs rollout status deployment/csxl-pg16
oc -n dept-experiencelabs exec deployment/csxl-pg16 -- psql -X -d hydra -c 'SHOW ssl'
```

After starting Hydra, verify the active database connection in `pg_stat_ssl`. Reload the database server after its mounted certificate rotates and verify a fresh client connection.

## Install and verify before enabling

Run from the repository root after reviewing the rendered resources. Back up the database before upgrades. The init container applies pending Hydra migrations automatically.

```sh
oc kustomize deploy/hydra
oc -n dept-experiencelabs diff -k deploy/hydra
oc -n dept-experiencelabs apply -k deploy/hydra
oc -n dept-experiencelabs rollout status deployment/hydra
oc -n dept-experiencelabs get route csxl-oauth
```

Verify discovery, signing keys and exact issuer. Confirm the public host returns a 404 for /admin/clients. Check that the private listener rejects unauthenticated requests with 403 and only the authenticated backend can read clients. Confirm the health probes and injected CA. Review the existing CSXL deployment for the expected container name and any conflicting environment or volume entries. Save its current revision for rollback.

The following strategic merge patch is **outside Kustomize**. Apply only after the CSXL code is deployed and the above checks are complete.

```sh
oc -n dept-experiencelabs patch deployment csxl-unc-edu \
  --type=strategic --patch-file deploy/hydra/enable.patch.yaml
oc -n dept-experiencelabs rollout status deployment/csxl-unc-edu
```

Verify the [developer flow](../../docs/oauth.md) using approved test accounts. Test UNC login with and without an existing CSXL session, consent refusal, a server app and a browser app. Verify the ID token and UserInfo subject match, wrong scopes fail, another account cannot edit, reset invalidates the previous secret, and revoke stops further reads. Check ordinary CSXL login and a staging delegated login separately.

## Operations and rollback

Monitor token errors, latency, database capacity, backups, the daily janitor and certificate expiry. Restart the proxy Deployment after service certificate renewal so it reloads the mounted pair. Rotate the proxy token in a coordinated restart of Hydra and CSXL. Follow the pinned Hydra release's key-rotation procedure for system secrets. Keep the pairwise salt stable.

To disable OAuth, remove the four feature variables from the CSXL deployment and verify the rollout. This disables registration, login, consent and UserInfo, including for outstanding access tokens. Apps may retain their own sessions and prior copies. Remove the dedicated volume and mount before retiring the CA ConfigMap. For immediate issuer shutdown, also withdraw the public Route. Preserve Hydra data and keys for recovery.

```sh
oc -n dept-experiencelabs set env deployment/csxl-unc-edu \
  HYDRA_ADMIN_URL- HYDRA_ISSUER_URL- HYDRA_ADMIN_CA- HYDRA_ADMIN_TOKEN-
oc -n dept-experiencelabs rollout status deployment/csxl-unc-edu
```

If a Hydra upgrade needs rollback, restore a compatible database backup and matching image and keys. Do not assume a previous image can use a migrated schema.
