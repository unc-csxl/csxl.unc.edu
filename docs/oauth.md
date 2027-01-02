# Sign in with CSXL

This is an optional OpenID Connect provider for student applications. Normal development and staging require no Hydra configuration or extra service. Existing CSXL databases need the standard Alembic upgrade for the new `user.developer_mode` column, even when Hydra is off. Fresh demo databases include it automatically. The existing UNC login, GitHub linking and delegated staging authentication still work independently.

## Register your app

1. On an enabled CSXL site, open **Profile → Developer Mode**. This setting defaults to off. Turning it on adds **Other → Developer** whenever you sign in to your CSXL account, including on other browsers and devices. Refresh an already open tab to pick up the change.
2. Select **New application**. Pick a name and explain why you need the profile. Both appear on the consent page.
3. Choose **Web server** for a confidential backend. Save the one-time secret in your server's secret store. **Browser** is for a public client that cannot keep a secret. Both require PKCE.
4. Register one to five exact HTTPS callbacks on the same origin, each with a path. Omit query strings, fragments and wildcards. For local apps, use a separate registration with an explicit port such as `http://localhost:8765/callback`. Only enter endpoints you control.
5. Copy the client ID and use the issuer and scopes shown under **Applications**. Edit the description or callbacks without changing the secret. Reset replaces it immediately. Delete retires the client and revokes its tokens. To change client type, create another app.

| [Enable Developer Mode](images/oidc/profile.png) | [Manage applications](images/oidc/apps.png) |
| --- | --- |
| ![Developer Mode in profile and navigation](images/oidc/profile.png) | ![Application list with issuer and scopes](images/oidc/apps.png) |
| [Register an app](images/oidc/register.png) | [Save the secret once](images/oidc/credentials.png) |
| ![New application form](images/oidc/register.png) | ![Masked one-time credentials](images/oidc/credentials.png) |
| [Update, reset or delete](images/oidc/manage.png) | [Review consent](images/oidc/consent.png) |
| ![Application settings](images/oidc/manage.png) | ![Consent screen with the developer, purpose and profile fields](images/oidc/consent.png) |

See also [mobile layout](images/oidc/mobile.png) and [connected apps](images/oidc/connected.png). Screenshots use disposable local accounts and clients.

## Use a standard OIDC client

Configure discovery at `{issuer}/.well-known/openid-configuration`. Use the exact issuer shown in the Developer page. Keep it fixed in the app's configuration.

| Setting | Value |
| --- | --- |
| Response type and grant | `code` and `authorization_code` |
| Scope string | `openid csxl.profile.read` |
| Client authentication | `client_secret_basic` for servers, `none` for browser apps |
| Request binding | Fresh random `state`, `nonce` and PKCE verifier per login, with `S256` challenge |
| Lifetime | Two-minute authorization code and five-minute access token |

Send the browser to the discovered authorization endpoint with the exact registered redirect URI. CSXL uses its normal sign-in when needed and checks the account’s grant for this application. A denial returns `access_denied`. At the callback, check state and exchange the code with the same redirect URI and PKCE verifier. Use a form-encoded POST to the token endpoint. Let the library validate the ID token signature against the discovered keys and check issuer, audience, expiry and nonce.

Fetch the discovered UserInfo endpoint with `Authorization: Bearer <access_token>`. Require its `sub` to match the ID token. Key accounts by the issuer and subject. Profile fields can change and email is user-editable. A typical response looks like this.

```json
{
  "sub": "opaque-pairwise-subject",
  "name": "Sally Student",
  "email": "user@unc.edu",
  "pid": "111111111",
  "onyen": "sally",
  "github": null
}
```

PID is a nine-digit string. GitHub is a linked username or null. Treat all five fields as personal information. Pairwise subjects cannot prevent correlation through these identifiers. Collect only what you need, explain retention and delete data when it is no longer needed.

## Consent across sign-ins

On first use, the [consent screen](images/oidc/consent.png) identifies the app and its developer, explains why it requests access and shows the signed-in user's name, email, PID and ONYEN. The GitHub username appears only when linked. The [mobile view](images/oidc/consent-mobile.png) shows the same information. CSXL validates the registered callback without displaying its URL.

**Allow access** grants this account’s permission to this client until revoked. A different account or client needs its own approval. Approvals from before remembered consent was enabled need one fresh approval.

- **Returning users** still start a new authorization code flow with fresh state, nonce and PKCE. CSXL [checks the existing approval](images/oidc/consent-loading.png) and continues automatically when it covers the request. The app receives a new short-lived token. The previous approval can carry across browsers and devices. Signing out of CSXL or your app leaves permission in place. End the app’s own session on logout.
- **Request another approval** with the OIDC parameter `prompt=consent`. Leave it out during ordinary sign-in. If a supported request needs scopes beyond the existing grant, the user must approve the expanded access. CSXL currently accepts exactly `openid csxl.profile.read`. Unsupported scopes, resources and audiences are rejected.
- **Revoke access** in **Profile → Connected apps**, even with Developer Mode off. This removes the grant and invalidates outstanding access tokens for that account and app. Stop using a token when UserInfo returns 401. The next sign-in requires approval. Revocation cannot erase data a client already saved or end its own session.

### How CSXL handles consent

Hydra [stores the approval](https://www.ory.com/docs/network/hydra/reference/api/accept-o-auth-2-consent-request) with `remember: true` and `remember_for: 0` (no expiry). CSXL keeps login at `remember: false`. Each time, the backend validates the signed-in account, authorization request, current client and registered callback before honoring [Hydra’s per-request skip decision](https://www.ory.com/docs/oauth2-oidc/custom-login-consent/flow). It never trusts a browser-supplied skip flag. `POST /api/oidc/consent` returns either the preview for an explicit decision or a validated `redirect_to` for an existing grant. [Revocation](https://www.ory.com/docs/oauth2-oidc/revoke-consent) targets the Hydra consent sessions for the subject and client together. CSXL stores no separate grant records.

Only interactive code flow is supported. Do not request refresh tokens, offline access, silent or forced login, other scopes or device grants even if the underlying discovery document advertises additional capabilities. CSXL access tokens work only at UserInfo. An app never needs a CSXL session token, UNC credentials or the Hydra admin endpoint.

References include [OpenID Connect Core](https://openid.net/specs/openid-connect-core-1_0.html) and [OAuth security best current practice](https://www.rfc-editor.org/rfc/rfc9700.html).

## Work on the provider locally

Skip this section for all other features. Start your normal devcontainer and demo database. From the host at the repo root, find the existing Compose project name with `docker compose ls`. Supply that name as `PROJECT`. The optional override only starts Hydra. It publishes the public listener on loopback and keeps the admin listener inside Docker.

```sh
export PROJECT=your_existing_devcontainer_project
export HYDRA_DEV_SECRET="$(openssl rand -hex 32)"
docker compose -p "$PROJECT" -f .devcontainer/docker-compose.yml \
  -f .devcontainer/hydra.yml up -d hydra
```

Run the usual process manager inside the devcontainer with two temporary settings.

```sh
HYDRA_ADMIN_URL=http://hydra:4445 HYDRA_ISSUER_URL=http://localhost:4444 \
  uv run --project backend honcho start
```

Use `http://localhost:1560/auth/as/sally/111111111` with demo data. The browser must be able to reach both localhost ports 1560 and 4444. Use synthetic data on an isolated local Docker network only. Local Hydra runs in development mode with in-memory storage and permissive public CORS. Do not point development at production credentials, storage or admin services.

Test both app types with a local OIDC library. Check denial and approval, matching subjects, editing a callback, rejecting an old secret after reset, and a 401 at UserInfo after revocation. Run `uv run --project backend pytest backend/test/oidc_test.py backend/test/static_files_test.py` without Hydra to exercise the policy and HTTP tests.

With the local override running, run the real issuer tests inside the devcontainer. They exercise browser and server clients, fresh login sessions, scope expansion, an explicit prompt, switching accounts, revocation and reapproval. The default test suite skips these two cases. Restarting this in-memory issuer clears its grants.

```sh
HYDRA_ADMIN_URL=http://hydra:4445 HYDRA_ISSUER_URL=http://localhost:4444 \
  uv run --project backend pytest backend/test/oidc_hydra_test.py
```

To return to ordinary development, stop Honcho and restart it without the two overrides. In the same host shell, stop only the disposable issuer. Its registrations will disappear.

```sh
docker compose -p "$PROJECT" -f .devcontainer/docker-compose.yml \
  -f .devcontainer/hydra.yml stop hydra
unset HYDRA_DEV_SECRET
```

Production operators should use the [CloudApps rollout guide](../deploy/hydra/README.md).
