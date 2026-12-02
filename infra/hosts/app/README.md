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

The grant from `tag:ci` to `tag:dash` on port 22 already reaches only tagged boxes. `dash-db` and `dash-spare` also carry `tag:dash`, but they have no `deploy` user and the CI key is not authorised for `dash` there, so narrowing the grant adds nothing yet. Leave the policy as is.
