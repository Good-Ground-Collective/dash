# dash-app: the CI deploy user

Scripts for the unprivileged user CI deploys as on `dash-app`. Issue #57 has the decisions behind it; `infra/tofu` creates the box and its cloud-init gives a rebuilt box the same user.

`deploy` has no sudo and no password, and belongs to the `docker` group so Kamal can run `docker` directly. Its only key is the CI deploy key, with the `from=` tailnet restriction from `deploy_key_options` in `infra/tofu/main.tf`. provision.sh makes its `~/.ssh/authorized_keys` root-owned, which only guards against casual edits: `deploy` owns its home directory and can replace `~/.ssh`, and Docker access makes it root-equivalent anyway, so this is not a security boundary. The root README explains why it is in the `docker` group rather than using sudoers or rootless Docker.

## Running it

Run these from an admin machine on the tailnet, with SSH as `dash` to `dash-app`. Set `DASH_APP_HOST` to use another host name.

1. `infra/hosts/app/provision.sh` creates `deploy`, locks its password, puts it in `docker`, writes its `authorized_keys` from `deploy_ssh_public_keys` in `infra/tofu/variables.tf`, and checks that it has no sudo rights. It is safe to re-run and safe to run while CI still deploys as `dash`, because it never touches `dash`'s keys. Run it before the pull request that switches `deploy/*.yml` to `ssh.user: deploy` merges.
2. Merge, and let CI deploy as `deploy`. Kamal starts its own `.kamal` directory in `deploy`'s home. kamal-proxy keeps running with its `kamal-proxy-config` volume, so certificates and ports 80 and 443 are unchanged.
3. `infra/hosts/app/revoke-dash-ci-key.sh` removes the CI key from `dash`. Run it only after step 2 succeeded; it refuses unless `deploy` already holds the key. Check afterwards that the CI key cannot log in as `dash` and that `sudo -n true` fails for `deploy`.

The old `~dash/.kamal` directory is no longer used by CI and can stay; a hand deploy with `DASH_DEPLOY_SSH_USER=dash` still uses it.

## Tailscale grant

The CI runner needs TCP 22 to the application host listed in `deploy/web.yml`. Before narrowing an existing grant, sign in to the application's provider console, run `hostname` and verify administrative access there. Keep a fresh operator SSH session open. The console must work independently of the tailnet.

Replace the existing CI-to-all-Dash SSH grant with the single application IP in the [deploy setup](../../../README.md#one-time-deploy-setup). Tailscale grants are additive. In the same policy edit, add a TCP policy test with `tag:ci` as its source, the app IP on port 22 under `accept`, and the database and spare IPs on port 22 under `deny`. Obtain all addresses from the current tailnet inventory.

Set the production environment variables `DASH_DB_TAILSCALE_IP` and `DASH_SPARE_TAILSCALE_IP` to those hosts' Tailscale IPv4 addresses. Verify that each SSH listener answers an operator, then dispatch **Check deploy SSH** on `main`. It uses a fresh CI node to authenticate to the pinned app and check that both other listeners time out. Confirm both listeners still answer the operator afterward. Save the CI run with the policy test results. A timeout alone can also mean a host is down.

CI's OpenSSH preflight requires hybrid key exchange. The subsequent Kamal commands use the pinned image's Net::SSH client, which still uses classical exchange. The Dash deploy operator owns the migration. Test a released client's overlap with the app server and repeat both real deployments before recording Kamal as hybrid. [Net::SSH hybrid exchange support](https://github.com/net-ssh/net-ssh/pull/1005)

## Mission Control database identity

Before the first verified deploy and after rebuilding the app host, run
`infra/hosts/app/stage-db-trust.sh` from an administrator's machine with the
database and app SSH host keys already pinned. It reads PostgreSQL's public
self-signed server certificate over SSH, verifies its DNS identity, and installs
the public certificate and name under `/etc/dash/db-tls` on the app host.
Re-running checks the installed files. A conflict requires operator review.

Kamal mounts that directory read-only. Mission Control uses its DNS name and
trust anchor for PostgreSQL connections, including migrations, DBOS and the
admin CLI. Verify the name resolves from the app container before deploying.
Keep the original container serving until the new version passes its database
and workflow health checks. Use the matching previous deploy configuration and follow the root README's
DBOS rollback procedure if the deployment fails. This step only changes the client side of the connection.

If clients use the hybrid endpoint, first follow its
[certificate rotation procedure](../db/README.md#hybrid-tls-endpoint), which
returns them to direct connections before PostgreSQL changes certificates.

For renewal, authenticate the successor certificate through the database host's
pinned SSH identity and verify its name and expiry. Atomically replace
`server.pem` in the mounted directory with a PEM bundle containing both public
certificates. Roll the app so every pool trusts both. Then reload PostgreSQL
with the new key and certificate and verify fresh connections from Mission
Control. Keep the old server identity available for rollback until verification
passes. Remove the old certificate from the bundle and roll the app again.
For a rebuilt database with a different DNS name, stage and test its identity
before directing traffic there.

The optional hybrid endpoint and its rolling switch and rollback are documented
in the [database host runbook](../db/README.md#hybrid-tls-endpoint). An absent
`transport` marker preserves the existing connection URL behavior; an invalid
marker stops the application rather than silently selecting a transport.
