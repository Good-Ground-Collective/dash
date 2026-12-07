# Dash infrastructure

OpenTofu for Dash's production hosts in Linode's Atlanta region (`us-southeast`), the artifact bucket and its keys, and the Dash records in Cloudflare. Issue #42 has the decisions behind it.

## What it manages

| Resource                                              | What                                                                                                      |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `linode_instance.host["app"]`                         | `dash-app`, Linode 2 GB, Ubuntu 24.04. Runs web and Mission Control.                                      |
| `linode_instance.host["db"]`                          | `dash-db`, Nanode, Ubuntu 24.04. Postgres 18 lands in a later PR.                                         |
| `linode_instance.host["spare"]`                       | `dash-spare`, Nanode, Ubuntu 24.04. Base config only.                                                     |
| `linode_firewall.public`                              | Attached to `dash-app`. Inbound TCP 80 and 443, UDP 41641; everything else dropped.                       |
| `linode_firewall.private`                             | Attached to `dash-db` and `dash-spare`. Inbound UDP 41641 only.                                           |
| `cloudflare_dns_record.app`                           | A and AAAA for `dash.doublel.studio`, `api.dash.doublel.studio` and `artifacts.doublel.studio`, DNS-only. |
| `linode_object_storage_bucket.artifacts`              | `dash-artifacts`, private, `us-southeast`. Durable artifact storage.                                      |
| `linode_object_storage_key.artifacts_mission_control` | Read-write on `dash-artifacts` only. Mission Control writes artifacts.                                    |
| `linode_object_storage_key.artifacts_origin`          | Read-only on `dash-artifacts` only. The artifact origin reads them.                                       |

Nothing else in the `doublel.studio` zone is managed here. Atlanta has no Linode VPCs and its 192.168 private network is shared with other customers, so the boxes talk to each other over Tailscale. SSH is only reachable over the tailnet.

Each box boots from `templates/host.yaml.tftpl` through Linode metadata. Cloud-init creates the `dash` sudo user with the keys in `admin_ssh_public_keys`. On `dash-app` it also installs Docker and creates `deploy`, a user with no sudo and no password in the `docker` group, authorised only for the keys in `deploy_ssh_public_keys` (tailnet addresses only); `infra/hosts/app` does the same for the running box. It turns off root and password SSH, enables unattended security upgrades, then installs Tailscale and joins the tailnet as `tag:dash`. It runs once, at first boot. Later edits to the template or to `admin_ssh_public_keys` do not touch or replace running boxes; add keys to a running box over the tailnet.

The Linode provider refuses to create a box from an image unless it has `authorized_keys`, `root_pass` or `authorized_users`, so the same keys are also passed as `authorized_keys`. Linode puts them on root, but root SSH is off and port 22 is closed publicly, so they only matter for Linode's recovery tooling.

## Secrets

Nothing secret lives in this directory. `tofu.sh` loads the files below and runs `tofu` with them, so the values never need to be in your interactive shell.

| Variable                                                                                            | Used for                                                | Where it lives                 |
| --------------------------------------------------------------------------------------------------- | ------------------------------------------------------- | ------------------------------ |
| `LINODE_TOKEN` (or `LINODE_API_KEY`)                                                                | Linode provider, `bootstrap.sh`                         | Your shell or `~/.zsh/secrets` |
| `CLOUDFLARE_API_TOKEN` (or `CLOUDFLARE_API_KEY` holding a scoped API token, not the Global API Key) | Cloudflare provider; needs DNS edit on `doublel.studio` | Your shell or `~/.zsh/secrets` |
| `LINODE_OBJ_ACCESS_KEY`, `LINODE_OBJ_SECRET_KEY`                                                    | State bucket key, written by `bootstrap.sh`             | `~/.config/dash/infra.env`     |
| `TF_VAR_tailscale_auth_key`                                                                         | Tailscale join at first boot                            | `~/.config/dash/infra.env`     |

The Tailscale key is written into each box's user data, so it also ends up in the Linode metadata service and in OpenTofu state. Keep it pre-authorized, tagged `tag:dash` and short-lived (a day is plenty). After the first apply it is only needed again when a box is created or replaced, so in between any `tskey-` value other than the bootstrap placeholder satisfies the variable, even an expired one.

## Artifact storage

`dash-artifacts` is a private bucket on the same Linode S3 endpoint as the state bucket (`https://us-southeast-1.linodeobjects.com`; region `us-southeast` in the Linode API, `us-southeast-1` for SigV4). Two keys are scoped to that bucket alone: `artifacts_mission_control` is `read_write` and is the only writer, and `artifacts_origin` is `read_only` for the artifact origin. `artifacts.doublel.studio` is an A and AAAA record pair pointing at `dash-app`, DNS-only, in the existing `doublel.studio` zone. Nothing serves content there yet.

The key ids are plain outputs (`artifacts_mission_control_key_id`, `artifacts_origin_key_id`). Linode returns each key's secret only at creation, so the access and secret keys live in OpenTofu state, which sits in the private, versioned `dash-tfstate` bucket. They are sensitive outputs, so `./tofu.sh output` hides them. Read a value without printing it by piping it straight to the secret store, for example:

```sh
./tofu.sh output -raw artifacts_mission_control_secret_key | gh secret set DASH_ARTIFACT_S3_SECRET_ACCESS_KEY
```

| GitHub Actions secret                       | Output                                 |
| ------------------------------------------- | -------------------------------------- |
| `DASH_ARTIFACT_S3_ACCESS_KEY_ID`            | `artifacts_mission_control_access_key` |
| `DASH_ARTIFACT_S3_SECRET_ACCESS_KEY`        | `artifacts_mission_control_secret_key` |
| `DASH_ARTIFACT_ORIGIN_S3_ACCESS_KEY_ID`     | `artifacts_origin_access_key`          |
| `DASH_ARTIFACT_ORIGIN_S3_SECRET_ACCESS_KEY` | `artifacts_origin_secret_key`          |

The secrets reach the containers as `ARTIFACT_S3_*` and `ARTIFACT_ORIGIN_S3_*` through `.kamal/secrets`. Mission Control reads the `ARTIFACT_S3_*` ones; nothing reads `ARTIFACT_ORIGIN_S3_*` yet.

## Bootstrap order

1. `LINODE_TOKEN=... ./bootstrap.sh` creates the `dash-tfstate` bucket with versioning, plus an access key limited to that bucket, and writes the key to `~/.config/dash/infra.env` (mode 600). It is safe to re-run. If the key exists in Linode but not in the env file, revoke it and run the script again.
2. Create the Tailscale auth key and put it in `~/.config/dash/infra.env` as `TF_VAR_tailscale_auth_key`.
3. Plan and apply as below.

The first apply also used a one-off `imports.tf`, which mapped the three old DoubleL boxes onto their successors so that apply replaced them. It was deleted once they were gone. Imports are not part of the normal flow.

## Stage the standby firewall

For a standby HTTPS rehearsal, set `TF_VAR_standby_https_tester` to a JSON object containing the tester's public egress addresses, for example `{"ipv4":"192.0.2.10/32","ipv6":"2001:db8::10/128"}`. Use the real tester addresses for the rehearsal. With this input, the plan should add one **unattached** `dash-standby-preflight` firewall. Review the complete plan for changes to existing hosts, firewalls and DNS before applying. An unset input omits the staging firewall.

Linode supports one firewall per service. In the pinned provider, changing the instance's `firewall_id` replaces the VPS. Moving the standalone firewall device instead replaces the association and opens a gap between detach and attach. Keep the spare on its existing private firewall until a separately reviewed attachment procedure verifies a guest firewall on both address families, operator recovery, and a way to restore the private attachment if the new attach fails. See the [Linode firewall limits](https://techdocs.akamai.com/cloud-computing/docs/cloud-firewall) and [provider instance schema](https://github.com/linode/terraform-provider-linode/blob/v3.14.1/linode/instance/schema_resource.go#L528-L534).

While the staged firewall is unattached, removing the input should plan only its deletion. If a later cutover attaches it, restore and verify the spare's private attachment before removing the input. The [standby ingress preflight](../hosts/app/README.md#check-public-ingress-before-a-host-handoff) covers the certificate and external client checks.

## State

State lives in Linode Object Storage, in the `dash-tfstate` bucket in `us-southeast`. OpenTofu reaches it through Linode's S3-compatible API at `https://us-southeast-1.linodeobjects.com`, which is why the backend block says `"s3"`. No AWS account is involved. The backend only reads its credentials from `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, so `tofu.sh` copies the Linode keys into those names for the `tofu` process alone. The bucket is versioned, and a lock file in the bucket guards concurrent runs (`use_lockfile`).

## Plan and apply

```sh
./tofu.sh init
./tofu.sh plan -out=dash.tfplan
./tofu.sh apply dash.tfplan
```

A saved plan file holds the Tailscale key in plain text. Keep it out of the repo (`*.tfplan` is ignored) and delete it after the apply. CI runs shellcheck on `bootstrap.sh` and `tofu.sh`, then `tofu fmt -check` and `tofu validate`; plans and applies run by hand.
