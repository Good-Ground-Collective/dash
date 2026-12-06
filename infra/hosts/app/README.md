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

## The artifact renderer service

`deploy/artifact-renderer.yml` runs the artifact renderer on `dash-app` as a second
service beside the proxied apps. It has `proxy: false`, so kamal-proxy never routes to it
and it publishes no port: it only calls out, to Mission Control at
`https://dash.doublel.studio/mc`. It runs with a 768 MB memory cap and no swap, `--init`,
a 256 MB `/dev/shm`, every capability dropped (`cap-drop: ALL`) except `CAP_SYS_ADMIN`
(`cap-add`), which Chromium needs to create the user namespace its sandbox is built on under
Docker's default seccomp profile, and `no-new-privileges`; the process itself is the
unprivileged `node` user, and Chromium's sandbox stays on. If the host's memory looks tight
beside Mission Control and web, watch `docker stats dash-artifact-renderer` while an
artifact with several variants is rendered and move the cap in the deploy file.

Ubuntu 24.04 restricts unprivileged user namespaces through AppArmor, and Docker's
`docker-default` profile does not allow them. The renderer container therefore runs under
its own profile, `apparmor/dash-artifact-renderer`: `docker-default` as moby generates it
plus one `userns,` rule (`security-opt: apparmor=dash-artifact-renderer`). Every other
container stays on `docker-default`, and the host-wide
`kernel.apparmor_restrict_unprivileged_userns` stays on. A second profile,
`apparmor/dash-chrome-headless-shell`, grants `userns` to the headless shell binary when it
runs outside a container, as in CI's end-to-end tests. Install and load both before the
first renderer deploy, and again whenever either changes:

```sh
infra/hosts/app/install-apparmor.sh
```

CI loads the headless shell profile before the renderer's end-to-end tests and the container
profile before its image test.

It shares the artifact origin's key: `.kamal/secrets` passes the production
`DASH_ARTIFACT_ORIGIN_API_KEY` to the renderer as `ARTIFACT_RENDERER_API_KEY`, so there
is no separate renderer secret. That service account needs `artifact:render` beside its
`artifact:serve` scope; add it on the service accounts page before the renderer can take
jobs (a key without it gets 403 from the render routes). `deploy` skips the renderer
whenever it skips the artifact origin, because the secret is missing. A render nobody claims within ten
minutes fails with "No renderer took it in time.", so Mission Control rejects the artifact
and its question goes back to the agent instead of waiting.

## Check public ingress before a host handoff

From a machine with IPv4, IPv6, Python 3 and curl, run the command once with
the serving host's public addresses and once with the standby's public addresses.
It connects directly to each supplied address on port 443 while preserving the
production hostname for TLS and HTTP. Mission Control answers on the web
app's hostname under `/mc`. It makes six GET requests and leaves
all public DNS records and application routing in place.

```sh
python3 infra/hosts/app/check_standby_ingress.py "$PUBLIC_IPV4" "$PUBLIC_IPV6"
```

All six rows must say `OK`. Each connection must present a certificate curl
trusts for the public hostname and return HTTP 200. Web must return `ok`, and
Mission Control's `/mc/healthz` must report healthy database and workflow
checks. The artifact origin (`artifacts.doublel.studio`) must present a trusted
certificate. Its probe passes on any HTTP response, including a redirect, and
fails only on a connection, timeout or TLS error. Until the proxy serves a
certificate for that name (#675), the two artifact rows fail with a TLS error
and the command exits nonzero. For the web and Mission Control rows, a timeout,
redirect, wrong response, or TLS failure returns a nonzero exit status.

To stage a standby while the primary serves traffic, install a certificate for
both production names (`dash.doublel.studio` and `artifacts.doublel.studio`) on the standby. A separate key can be issued through
DNS-01 using challenge TXT records while the traffic records still point to the
primary. Kamal supports supplying that certificate and key to the proxy. Limit
ingress on the standby's dedicated firewall to the tester's IPv4 and IPv6
addresses for the rehearsal. Keep the database host's shared firewall private. See the
[ACME challenge guide](https://letsencrypt.org/docs/challenge-types/#dns-01-challenge)
and [Kamal proxy SSL settings](https://kamal-deploy.org/docs/configuration/proxy/#custom-ssl-certificate).

Before switching traffic, open TCP 443 on the standby's dedicated firewall to
the intended public IPv4 and IPv6 clients. From a dual-stack network outside
the rehearsal allowlist, run the preflight against the standby's addresses.
Keep traffic on the primary until all six requests pass from that network.

From that same external network, check both names over IPv4 and IPv6 through
public DNS during handoff, during failback and after routing returns to the
primary. Verify an authenticated session, a bench heartbeat and a completed
workflow. Drain the outgoing host before maintenance. If handoff fails, restore
routing to the healthy primary. Keep both hosts serving public clients until
cached routes and existing connections have drained, then restore the standby's
private ingress policy and recheck public access to the primary.
