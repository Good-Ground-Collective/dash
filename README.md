# Dash

A personal dashboard for work life at a glance, meant to grow into a software factory. It's a Good Ground Collective project.

Open questions live in [discussions](./discussions). Each one is a conversation starter for a working session. When a discussion reaches its conclusions, those conclusions become GitHub issues in the Dash project and the discussion file is deleted.

## Layout

```
apps/web              SvelteKit web app
apps/mission-control  Fastify server with Drizzle and DBOS on Postgres
apps/artifact-origin  Fastify service that serves agent-made artifacts in sandboxed frames at artifacts.doublel.studio
apps/ios              Native iOS app (Xcode project, no package.json, so pnpm and turbo skip it); name its Swift folders anything but Logs, Out, Coverage or Dist, which .gitignore matches case-insensitively on macOS
apps/bench-sandbox    Dockerfile for the base image of a bench's sandbox containers (no package.json)
apps/artifact-renderer  Headless Chromium service that draws agent-made artifacts for Mission Control, with no public ingress
apps/jira-app         Atlassian Forge manifest of the Dash app for Jira, which runs no code of its own
packages/standards    Zod message schemas shared between components, published as @good-ground-collective/agentic-communication-standards
packages/hooks        Claude Code hooks that write agent heartbeats to a local outbox, published as @good-ground-collective/dash-hooks
packages/config       Shared tsconfig, ESLint and Stylelint config
plugins/dash-heartbeats  Claude Code plugin that installs and registers the hooks and the Dash tool server; .claude-plugin/marketplace.json lists it
```

The workspace uses pnpm and Turborepo, on Node 24 LTS.

## Setup

1. Use Node 24 (`.nvmrc`), for example `fnm use` or `nvm use`.
2. Enable Corepack, which provides the pnpm version pinned in `package.json`:

   ```sh
   corepack enable
   ```

3. Authenticate to GitHub Packages. The lint rules come from `@good-ground-collective/preflight`, which GitHub Packages serves only to authenticated clients. pnpm ignores credentials in a repository `.npmrc`, so the token goes in your user `~/.npmrc` as an environment reference:

   ```sh
   echo '//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}' >> ~/.npmrc
   export NODE_AUTH_TOKEN=$(gh auth token)
   ```

   Put the `export` line in your shell profile (or a tool such as direnv) so new shells keep the token. Any token with `read:packages` works. The `gh` CLI token has it once you run `gh auth refresh -s read:packages`.

4. Install:

   ```sh
   pnpm install
   ```

## Everyday commands

| Command                                    | What it does                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| `pnpm turbo run lint typecheck test build` | The CI checks, apart from `pnpm format:check`; CI limits pull requests to affected packages           |
| `pnpm lint`                                | ESLint with preflight on the root and each package with a `lint` script, plus Stylelint in `apps/web` |
| `pnpm typecheck`                           | `tsc --noEmit` on the root and each package with a `typecheck` script                                 |
| `pnpm test`                                | Vitest in each package with a `test` script                                                           |
| `pnpm build`                               | Build each package with a `build` script                                                              |
| `pnpm vitest`                              | Vitest across all projects from the root, in watch mode                                               |
| `pnpm format`                              | Prettier, writing changes                                                                             |
| `pnpm format:check`                        | Prettier, check only                                                                                  |

Add `--filter <package>` to run a task in one package, for example `pnpm turbo run test --filter @good-ground-collective/agentic-communication-standards`.

## Web app

`apps/web` is SvelteKit with adapter-node. Start it with `pnpm --filter @dash/web dev`. It calls Mission Control at `API_BASE_URL` (default `https://dash.doublel.studio/mc`); set it to a local Mission Control, for example `API_BASE_URL=http://localhost:3000`. The shell renders without Mission Control.

From 1168 px wide, the main navigation is a sidebar down the left of the window, with the account and Needs you at its foot. It starts collapsed to an icon for each link, a button near its foot expands it to show their names, and the browser remembers the choice. Narrower windows and phones have a top bar. Studio, where you answer a question beside its designs, hides the sidebar to fill the window and links back to Dash.

The theme comes from the `dash-theme` and `dash-mode` cookies (`characters` or `disciplined`; `light` or `dark`), applied to `<html>` during server rendering. Theme tokens live in `apps/web/src/lib/theme/`. Components take colour, type, spacing, radius and shadow from those custom properties.

`pnpm turbo run test:e2e --filter @dash/web` builds the app and runs the Playwright smoke test. Run `pnpm --filter @dash/web exec playwright install chromium` once first.

Every e2e web server and Mission Control stub listens on a fixed port in the 4319 to 4453 range. So that several worktrees can run Playwright on one machine at once, all of those ports move together by one offset. `DASH_E2E_PORT_OFFSET` sets it explicitly, for example `DASH_E2E_PORT_OFFSET=600` puts the shell on 4919. Left unset, the offset is derived from the path of `apps/web`, in steps of 200 chosen to stay off 3000, 5173, 5432, 8080 and the ephemeral range from 49152, so each worktree keeps its own stable block of ports. `DASH_E2E_PORT_OFFSET=0` gives the original ports. When `CI` is set the offset is always 0 and the variable is ignored.

The service accounts e2e (`service-accounts.e2e.test.ts`) runs against its own Mission Control stub and signs in through the stub's `/__stub/sign-in`.

The passkey e2e (`passkeys.e2e.test.ts`) drives setup, passkey settings, sign-out and autofill sign-in with Chromium's virtual authenticator. By default it runs against a small Mission Control stub, because CI has no Postgres. To run it against the real thing, start Mission Control on a fresh database with `DEV_WEB_ORIGIN=http://localhost:4320`, copy the setup token it logs, then run with `DASH_E2E_PORT_OFFSET=0` so the passkey web server stays on 4320:

```sh
DASH_E2E_PORT_OFFSET=0 DASH_E2E_API_BASE_URL=http://localhost:3000 DASH_E2E_SETUP_TOKEN=<token> \
  pnpm --filter @dash/web exec playwright test --project passkeys
```

## Artifact origin

`apps/artifact-origin` serves the artifacts agents hand Dash, each inside a frame wrapper Dash controls, from `https://artifacts.doublel.studio`. `GET /v/:versionId/:variantKey?theme&mode&width&nonce` answers the variant's HTML with the kit (`dash-artifact.css`, Dash's tokens for both themes in light and dark, generated at build time from `apps/web/src/lib/theme/themes`) and the bridge (`window.dash`, which posts proposals to the parent page) inlined at the top of its `<head>`, or an image at its natural size. `GET /t/:sha256.png` streams a thumbnail and `GET /healthz` answers for the proxy.

The service asks Mission Control for a version's variants (`GET /api/artifact-origin/versions/:versionId`, with a key holding `artifact:serve`, remembered for a minute) and reads their bytes from the bucket with a read-only key. Every response carries a CSP whose `sandbox` directive grants `allow-scripts` and never `allow-same-origin`, so whatever is served runs with an opaque origin even when its URL is opened directly, and no response sets or reads a cookie. In the web app, `ArtifactFrame.svelte` frames a version and authenticates the messages it gets by the frame's window and a per-frame nonce, never by origin. `ARTIFACT_ORIGIN` tells the web app where the origin is.

## Artifact renderer

`apps/artifact-renderer` draws the artifacts agents hand Dash, so a card can show a static thumbnail and an artifact that overflows a phone goes back to the agent before anyone sees it. It listens on no port. It asks Mission Control for a render (`POST /api/renderer/jobs/claim`, with a key holding `artifact:render`), loads the document with `page.setContent` in a fresh browser context at 420 px (`compact`, 844 px high) or 1280 px (`wide`, 900 px high) with every request aborted, waits for load (10 seconds) and fonts, measures `scrollWidth - clientWidth` on the document, takes a PNG of the viewport, and posts the result (`POST /api/renderer/jobs/:id/result`): the overflow and the PNG, or why the page could not be drawn. A page that throws while it loads is a failure, and so is one that does not load in time. No variant loads as uploaded: the renderer writes HTML, Markdown and Mermaid variants into the artifact origin's own frame wrapper (`@dash/artifact-origin/frame-wrapping`, with the kit and Mermaid build its `build` writes), so an HTML variant gets the kit, the theme attributes and `window.dash` the origin adds, a Markdown or Mermaid variant shows as the rendered document, and the overflow is the framed page's, at the viewport's width. A Mermaid diagram that fails to draw fails the render. A page that overflows by more than 100000 px is reported as 100000, and a picture over Mission Control's 4 MB limit is reported as a failed render. Thumbnails are always drawn in the default theme in light mode (`characters`, `light`), and the page is self-contained, so the diagram library draws with every request blocked; the renderer waits for each diagram before it measures. The renderer's job from Mission Control carries the variant's `mediaType` for this. The browser is Chromium's headless shell with its sandbox on, run by the unprivileged `node` user.

Mission Control keeps the queue. Intake queues one render for each variant and width a version declares, and the version stays `pending` while they run. A render is held for two minutes, after which another claim may take it, and it is tried three times in all: a failure that comes back, or a claim that goes quiet, counts as an attempt, and a sweep every minute fails the renders that used all three, and the renders no renderer claimed within ten minutes of being queued ("No renderer took it in time."), so a version never waits on a renderer that is not running. The sweep also tells again any settled version whose verdict never reached its question (`artifact_version.verdict_delivered_at` stays null until it has), so a failure after a version settled does not leave its question held. Once every render has ended, the version is `accepted` when each is `ok` with at most a pixel of overflow, and `rejected` with an `overflow` problem naming the width, or a `render-failed` problem, otherwise. Only an accepted version lets its question reach Needs you, so the first `needs-you.opened` already carries `ask.artifacts[].variants[].thumbnails`, URLs of the form `<ARTIFACT_ORIGIN>/t/<sha256>.png`, and a `needs_input` push carries the first variant's compact thumbnail as its `image`, which Chrome and Android show and other browsers ignore. Image variants never reach the browser: Mission Control scales them to a PNG thumbnail itself (or keeps a small PNG as it is) and accepts them. Every other kind (HTML, Markdown and Mermaid) is queued, so each variant gets a thumbnail at each declared width and the same `overflow` and `render-failed` verdicts.

The renderer runs as a Kamal service (`deploy/artifact-renderer.yml`) on `dash-app` with `proxy: false`, a 768 MB memory cap, `--init`, a 256 MB `/dev/shm`, every capability dropped (`cap-drop: ALL`) and none added, and `security-opt: no-new-privileges:true`, as the unprivileged `node` user. By Seth's decision, Chromium runs without its own sandbox (`chromiumSandbox: false`): the hardened container is the boundary, and every request the page makes is blocked. The container uses Docker's default AppArmor and seccomp profiles, so the host needs no setup step. The renderer's `test:e2e` draws fixture pages in a real Chromium, with the pages that fit, overflow, throw and reach for the network and Markdown and Mermaid variants through the origin's frame, and runs with the other end-to-end tests. It needs the artifact origin built (`pnpm --filter @dash/artifact-origin build`, which turbo runs first). The image builds the origin too and runs with `NODE_OPTIONS=--conditions=dash-dist`, like Mission Control, so the origin's type-stripped `dist` loads from `node_modules`. Its `test:image` renders a sample pair with the real image against a stand-in for Mission Control; CI runs it in `renderer-image`.

## Lint gates

ESLint uses preflight's `recommended` config, which includes the blocking `go-no-go` set, and its `layout` config with the module → role → concept layout under `src/`. Packages and the repo root pick the shared config up from `@dash/config/eslint`.

## Mission Control

Mission Control runs on Node 24's built-in TypeScript type stripping, so there is no build step: `node src/main.ts` is the entry point in every environment. The `integrations/*` packages it imports export TypeScript too, but in the image they sit under `node_modules`, where Node won't strip types. Their `build` (`dash-strip-types`, from `@dash/config`) writes type-stripped JavaScript to `dist/`, and the image sets `NODE_OPTIONS=--conditions=dash-dist`, which points their exports and `#src` imports there. Everywhere else they resolve to `src/`. It needs Postgres, which Docker Compose provides locally on port 54329:

```sh
cd apps/mission-control
cp .env.example .env
pnpm db:up
pnpm dev
```

`pnpm dev` applies migrations, then starts the HTTP server and DBOS together and restarts on change. `pnpm dev` at the repository root does the same through Turborepo. Check it with `curl localhost:3000/healthz`.

`/healthz` fails only when the database or workflows probe fails. It also reports gauges for operators, which never fail health: `gauges.strandedWorkflows` counts queued work a deploy stranded, `gauges.unregisteredStrandedWorkflows` counts queued work from other versions that the running version has no workflow for, and `gauges.holdsLatestVersion` is 1 when this container holds the "latest" application version and 0 when it does not (see Rolling back).

| Command            | What it does                                                     |
| ------------------ | ---------------------------------------------------------------- |
| `pnpm db:up`       | Start the local Postgres container                               |
| `pnpm db:down`     | Stop it. The `dash-mission-control-pgdata` volume keeps the data |
| `pnpm db:generate` | Generate a Drizzle migration from the `*-table.ts` files         |
| `pnpm db:migrate`  | Apply pending migrations; deploys run this before `pnpm start`   |
| `pnpm start`       | Start without watching                                           |

Each module under `src/` is a folder with a `module.ts`, and its routes register in their own encapsulated Fastify scope. `src/spend` is the exception: it is a helper-only folder of shared OpenAI spend code that other modules import, so it has no `module.ts` and registers no routes. Preflight's `module-layout` rule sets the folders inside a module.

### Auth

`src/auth` runs [Better Auth](https://www.better-auth.com) under `/api/auth`, stored in Postgres through Drizzle. Better Auth's `user` table holds every principal, and its `kind` column says what it is: `user` for a person, `service` for a bench or agent. A service principal has a `service_profile` row naming the workspace it belongs to and the person who created it, gets a synthetic `svc-<id>@service.invalid` email and can't hold a web session or register a passkey.

Sessions last 30 days and slide forward once a day old. The session cookie is HttpOnly and SameSite=Lax. In production it is also Secure and named `__Host-better-auth.session_token` with `Path=/` and no `Domain`, so only `dash.doublel.studio` can set it and no other host under `doublel.studio` can shadow it. Mission Control is reached on that same host under `/mc`, which is how the web app's server and the browser both send it. Locally it is `better-auth.session_token`, host-only, and works over plain http. Origins in the CORS allowlist are Better Auth's trusted origins.

People sign in only with passkeys. The relying party is the web app: RP ID `dash.doublel.studio` and origin `https://dash.doublel.studio` in production, `localhost` and `DEV_WEB_ORIGIN` locally. Adding, renaming or removing a passkey needs a passkey sign-in from the last 15 minutes, and nobody can remove their last passkey.

The first person signs up with a setup token. While nobody has signed up, every boot logs a new one-time token (a `warn` line with `setupToken`) and stores only its hash. Open `/setup` in the web app, enter the token with your name, email and a workspace name, and enrol a passkey: that creates the account and the workspace, with you as its owner, and signs you in. Setup closes for good once anyone has signed up, and a restart then logs nothing.

#### Recovery

There's no email fallback. Someone who has lost every passkey gets back in with a recovery code or, failing that, the break-glass command. Both end by registering a new passkey, which signs them in.

- **Recovery codes.** A person has 10 one-time codes, formatted `xxxx-xxxx`. `POST /api/auth/recovery-codes/generate` (a passkey sign-in from the last 15 minutes) returns a new pending set and its `setId`, the only time the codes are readable; generating again discards a pending set. `POST /api/auth/recovery-codes/confirm` with `{ "setId" }` makes that set the person's codes and deletes every other set, so the old codes stop working. `GET /api/auth/recovery-codes/status` answers `{ confirmed, remaining }`. The `recovery_code` table keeps only an HMAC of each code, keyed with `BETTER_AUTH_SECRET` and the person's id, so rotating the secret voids every code.
- **Redeeming.** `POST /api/auth/recovery/redeem` with `{ "email", "code" }` answers `{ "enrolment" }`, which the web app passes as the passkey registration `context` with `createSession`, as setup does. Registering spends the code, so a code is used once and an abandoned ceremony keeps it. A wrong code, a used code and an unknown email all get the same 401 `RECOVERY_REJECTED`. Attempts are limited to 5 per email and 100 overall every 15 minutes, counted in memory, and the 429 carries `Retry-After`. That allows about 9,600 guesses a day against roughly 8.5e11 possible codes. The overall limit is shared, so a flood of attempts against any emails suspends code recovery for everyone until its window passes; the break-glass command still works. Either limit logs one warning per window when it first refuses an attempt, without the email or code, so it shows in the app logs (`DASH_DEPLOY_SSH_USER=dash bin/kamal app logs`).
- **Sessions.** Registering a passkey through a code or a break-glass link signs the person out of every other session in the same transaction, in case whoever has the lost passkeys is still signed in.
- **Logs.** Passkey registration sends a setup or recovery enrolment as `?context=`, so Mission Control logs request paths without their query strings. kamal-proxy's access log on `dash-app` still records full URLs, query strings included, so an unspent enrolment can be read there until it expires (10 or 15 minutes). Only someone with host access can read that log, and they can already run the break-glass command. The same log records the callback of the [Jira sign-in for flight-rules](#jira-sign-in-for-flight-rules), with Atlassian's one-time code. The code is useless without the client secret, and flight-rules normally spends it within a second.
- **Break glass.** `dash admin recover <email>`, run in the Mission Control container, prints a link to `/recover/passkey` on the web app that registers a new passkey for that person. It works once and expires after 15 minutes. Shell access to `dash-app` over the tailnet is the root of trust, so the command needs no other proof. See [Deploying by hand](#deploying-by-hand) for how to run it. Locally, `pnpm dash admin recover <email>` runs it against the Compose database.

`BETTER_AUTH_SECRET` (at least 32 characters, for example from `openssl rand -base64 32`) signs the cookies, and `BETTER_AUTH_URL` is Mission Control's public address, an origin plus the `/mc` path prefix kamal-proxy strips. `.env.example` has a placeholder secret for local use only, and production refuses it. In production `BETTER_AUTH_URL` must be https and on `dash.doublel.studio` itself, because the host-only session cookie belongs to that one host.

Mission Control's tests don't need Postgres, and CI runs none: auth tests use Better Auth's memory adapter, and repositories are tested through in-memory fakes. Behaviour that lives in Postgres (transactions, foreign keys, check constraints) is checked by hand against the Compose database when a migration changes it.

### Connections

`src/connections` records `owned` connections: installations of a provider's app, which Dash reads with the app's credentials, and the `guest` connections people add with a token of their own, for GitHub organizations and Jira sites. It is provider-neutral. For each registered integration that offers `connectFlowCapability`, it serves these routes under `/integrations/<provider>`; GitHub offers it once the App is configured (`GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, all six or none; production needs them):

| Route                                  | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /connect?returnTo=/setup/github`  | Signed in: the App's install URL and authorize URL for the web's "Connect GitHub" button, the linked GitHub account (or null) and the owned connections with their repositories.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `GET /accounts?returnTo=/setup/github` | Signed in: the accounts you can connect, read with your own GitHub token: your personal account, and every account the App is installed on that your token can see, with your role there (from `GET /user/memberships/orgs/{org}`). Each has an install state. `installed` has the repository selection (`all` or `selected`), the repository count, and `settingsUrl` to change the selection. The count includes private repositories, so you only see it as an owner or on your own account. `installable` (your personal account) has an `installUrl` that preselects it. `requested` is an organisation you asked to install the App through a link from Dash, with `requestedAt` and a null role. Installations are read five at a time. One whose role or count GitHub fails to give, for example because it rate-limited the request, is still listed, marked `incomplete`. `addAccountUrl` opens GitHub's own account picker. `suggestions` are organisations where your membership is public (`GET /users/{username}/orgs`) that aren't listed yet. Without a usable grant, including one GitHub revoked or that expired, it answers `status: authorize` with the authorize URL. |
| `GET /setup`                           | The App's setup URL. GitHub sends `installation_id` and `setup_action`. `install` and `update` record the installation once the person's own token shows they can manage it; before they've authorized, it sends them to authorize first and finishes in the callback. `request` (a member asked an owner) sends you back with `connect=requested`. GitHub doesn't say which account the request was for, so it's recorded in `install_request` only when the `state` names the account, as a lookup's install link does. A request whose `state` has expired or is missing isn't recorded, and sends you back with `connect=error` and `reason=request-unrecorded`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `GET /accounts/lookup?login=acme`      | Signed in: finds an organisation you name (`GET /users/{username}`) and answers `found` with an entry, or `missing`. The entry is `requestable`, with an `installUrl` targeted at the organisation (`installations/new/permissions?target_id=<id>`) whose state names it, or `requested` if you already asked. The role is null until the App is installed. Without a usable grant it answers `status: authorize`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `GET /callback`                        | The App's OAuth callback. The `state` must be one Mission Control issued to the signed-in person in the last ten minutes. It links the GitHub login to the Dash person and stores their token.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `POST /webhooks`                       | Verifies `X-Hub-Signature-256` over the exact body bytes before anything parses them (bodies over 5 MB get 413), then answers 202. An `installation` or `installation_repositories` event, or any delivery for an installation Dash has a connection for, is recorded once by `X-GitHub-Delivery` in `webhook_delivery` (`status: recorded`, or `duplicate` for a redelivery). Other activity is acknowledged as `ignored` and not stored, because the App is public and any account can install it. Installation events are kept because they can arrive before the setup callback, and they're the only news that an owner approved a requested install. Processing events is the feed's job.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |

A GitHub App user token can't list every organisation you belong to. `GET /user/orgs`, `GET /user/memberships/orgs`, `GET /user/installations` and GraphQL `viewer.organizations` all return only accounts where the App is installed, and octokit's maintainers confirm that's by design ([octokit/octokit.js#2139](https://github.com/octokit/octokit.js/discussions/2139)). Listing the rest would need a classic token with `read:org`. So `GET /accounts` lists what the App's token can see, and `addAccountUrl` covers everything else: GitHub's picker at `https://github.com/apps/<slug>/installations/new` shows your personal account and every organisation you can install the App on or request it for. Installs and requests come back through `GET /setup`. A request made there isn't listed, because GitHub doesn't say which account it was for. The account appears once an owner installs the App.

To ask for an install on an organisation the list can't show, you name it. `GET /accounts/lookup` gives an install link targeted at it, and a request made through that link is listed as `requested` until the installation appears to your token, when the request is cleared. Its role stays null until then, because `GET /user/memberships/orgs/{org}` only answers where the App is installed. A fine-grained token doesn't help either: `GET /user/orgs` answers one with an empty list. Organisations where your membership is public come back as `suggestions` to look up. The link lasts ten minutes, so the web page looks each named organisation up again whenever its tab comes back into view.

Both callbacks end by redirecting to the web app's `returnTo` path with `connect=linked|installed|requested|error`, `provider` and, on error, `reason`.

GitHub gives apps no access to the Projects a personal account owns, so the owner of a personal-account connection can add a classic token with only the `read:project` scope. `GET`, `PUT` and `DELETE /api/connections/:id/projects-token` read, replace and remove it, for the person who made the connection; anyone else gets 404. `PUT` takes `{ "token": "…" }` and checks it with GitHub first (`GET /user` and its `X-OAuth-Scopes` header): it refuses with 422 a token that belongs to another account, a fine-grained token, or one that can't read Projects, and keeps a token with broader scopes, such as `repo`, with a `warning` that suggests one limited to `read:project`. Saving or removing is limited to ten changes per person every fifteen minutes. The token is stored sealed with AES-256-GCM under `PROJECTS_TOKEN_SECRET`, bound to its connection, and deleted with it. The routes answer only whether a token is set, its last four characters and its scopes, and never log it. The tracker lists the account's Projects and their items with the token and reads the issues and sub-issues with the installation, so the token needs no access to repositories. Items GitHub redacts because the token can't see their repository are skipped. When GitHub answers 401 to the token, the connection's read fails with "Your Projects token was rejected; add a new one in Settings › GitHub" and the token stays until its owner replaces or removes it. Without `PROJECTS_TOKEN_SECRET`, outside production, these routes are off.

User tokens are stored sealed: AES in GCM mode, with the row and column as associated data, under a key derived with HKDF from `BETTER_AUTH_SECRET`. The connect state is signed with another key derived the same way. Rotating `BETTER_AUTH_SECRET` therefore asks everyone to authorize GitHub again, and needs no new secret.

#### Jira sites

A person adds an Atlassian site with their account email and an API token, and Dash reads Jira with it (read-only). `GET`, `POST` and `DELETE /api/jira/sites` list, add and remove the signed-in person's sites; another person's site answers 404. `POST` takes `{ "site", "email", "token" }`, where `site` is a name (`example`), an address (`example.atlassian.net`) or a link copied from the browser, and always resolves to `<name>.atlassian.net` so the credentials only go to Atlassian. Dash checks them with `GET /rest/api/3/myself` before keeping anything, never following a redirect, and refuses with 422 `JIRA_SITE_REFUSED` and a message to show: a site that doesn't exist, an email and token Atlassian rejects (401), an account with no Jira access (403 or an inactive account), or a site already added with that email. An Atlassian that gives no usable answer is 502 `JIRA_SITE_UNAVAILABLE`, and nothing is saved. Adding or removing is limited to ten changes per person every fifteen minutes.

Each site is a `guest` connection of the `jira` provider; its address, email and sealed token live in `connection_jira_credential`, which is deleted with the connection, so removing a site removes its credential and anything read through it. The token is stored sealed with AES-256-GCM under `JIRA_TOKEN_SECRET`, bound to its connection. The routes answer only the site, the account's name, that a token is set, its last four characters and when Atlassian last accepted it, and never log the token. Without `JIRA_TOKEN_SECRET`, outside production, these routes are off. Settings › Jira › Sites adds, lists and removes sites.

#### Dash app for Jira

`src/jira-app` takes the calls of the Dash app for Jira, a Forge app a Jira admin installs on a site. It is on when `JIRA_APP_ID` is set (see [One-time deploy setup](#one-time-deploy-setup)); without it the addresses answer 404. An install belongs to a site, not to a workspace.

The app calls `POST /integrations/jira/app/events`, `/token` and `/uninstall`, under `https://dash.doublel.studio/mc`. Each call is checked against Atlassian's published keys before its body is read: the token in `Authorization: Bearer` must be signed by Atlassian, current, made for this app's id and for the environment `JIRA_APP_ENVIRONMENT` names, and name a site and an address on Atlassian. The body is dropped, because the signature doesn't cover it; everything kept comes from the signed token and the app's login in `x-forge-oauth-system`.

| Status | Meaning                                                            |
| ------ | ------------------------------------------------------------------ |
| 204    | The call is verified and what it says is kept.                     |
| 401    | The call is refused. The reason is in Mission Control's log only.  |
| 503    | Atlassian's keys could not be had, so Atlassian should call again. |

Each install is a row of `jira_app_install`, with its site, cloud id, the address its login is used at, and the login sealed with AES-256-GCM under `JIRA_TOKEN_SECRET`. A login that says it expires more than five hours ahead is ignored, since Atlassian's logins last four hours at most and the token's signature doesn't cover the header. A login replaces the stored one only when it expires later, and repeating a call changes nothing. A DBOS workflow then asks Jira which account the app acts as, with the same check (`GET /rest/api/3/myself`) that reads an access token's account elsewhere. An uninstall marks the install removed, and so does a login Jira refuses more than five minutes after the install. A later call with a newer login brings it back.

The same workflow asks which of the permissions Dash needs the app has in none of the site's projects, and keeps the answer with the install (`missing_permissions`, `checked_at`), so every workspace sees the same. A 404 for the account counts as a refusal only while the site still has the install's cloud id.

#### Jira access for agents

An agent reads and writes Jira as the Dash app, or as an Atlassian service account the workspace added, never as a person. `src/jira-agent-access` records which sites have which and is the one place to ask for an agent's login.

Settings › Jira shows and changes this, and an agent's page shows it. The list, which connecting and disconnecting the app answer too, also carries `installUrl`: the app's installation link from `JIRA_APP_INSTALL_URL`, or null without it or without `JIRA_APP_ID`.

An admin of the Jira site connects the app to a workspace, shown by one of their own Jira connections for the site having `ADMINISTER`. The connection is a row of `jira_app_connection`, by workspace and site, with the site's cloud id. It names no install: the site's newest install in use with that cloud id is taken, so installing the app again needs no new connection. Several workspaces can connect one install.

| Route                                     | Who                  | What it does                                                                          |
| ----------------------------------------- | -------------------- | ------------------------------------------------------------------------------------- |
| `GET /api/jira/agent-access`              | every member         | Lists each site with its app and service account, whether it works and what it lacks. |
| `PUT /api/jira/agent-access/:site/app`    | `connections:manage` | Connects the app. The caller must be a Jira admin of the site.                        |
| `DELETE /api/jira/agent-access/:site/app` | `connections:manage` | Disconnects it. The app stays installed in Jira.                                      |
| `…/:site/service-account` (and `…/check`) | members read         | Shows, adds, checks and removes the site's service account.                           |

A login comes from the app while it can give one, otherwise from the service account, and always has at least ten minutes left. With neither, the answer names why: `site-not-connected`, `nothing-connected`, `app-removed`, `app-broken`, `app-login-expired` (Atlassian's next call brings a new one), `service-account-broken`, `service-account-unreadable` or `unavailable`. A broken service account is tried again at most once every five minutes, and on a person's re-check. Removing a Jira site stops both from being handed out, but keeps them, and the list still shows them, so adding the site back restores them. Without `JIRA_TOKEN_SECRET`, outside production, these routes are off.

#### Mentions

`src/mentions` collects the GitHub and Jira text that names a person and judges it with OpenAI's Decisions API (below), so only a mention that asks them something reaches Needs you. GitHub text reaches it two ways. Webhook deliveries of an installation Dash owns are read for issue comments, review comments, reviews and the bodies of issues and pull requests, and credited to the Dash people whose linked GitHub login they name; the App has to be subscribed to `issue_comment` and `pull_request_review_comment` for comments to arrive. Guest organizations are read every 10 minutes with the owner's token, through the guest transport's `get`, which sends only `GET` requests, by searching `mentions:@me` and reading the body, comments and reviews of each item updated since the last read. Each Jira site is read every 10 minutes for comments on issues updated since the last read, matching ADF mention nodes and `[~accountid:…]` text against the Atlassian account the site's credentials act as. A read starts where the last successful one ended, never more than seven days back.

Before anything is kept, the rules in `definitions/mention-rules` drop bots and apps (GitHub `Bot` accounts, `[bot]` logins, Dependabot, Renovate, GitHub Actions, Jira app accounts and Automation for Jira), the person's own text, review-request notices, text that names the person only inside a quote, and anything older than seven days. A mention that survives is stored once in `mention`, keyed by person, provider and the provider's id for the comment, so a comment seen by webhook and by search is one row. Each guest connection's last read is in `mention_sync`.

#### GitHub guest connections

For organizations where the App can't be installed, such as a work organization, a person adds a classic personal access token with the `repo` and `read:org` scopes instead. `GET`, `POST` and `DELETE /api/github/guests` list, add and remove the signed-in person's guest connections; another person's answers 404. `POST` takes `{ "organization", "token" }`, where `organization` is the login in `github.com/<name>`, and checks the token with GitHub before keeping anything. It refuses with 422 `GITHUB_GUEST_REFUSED` and a message to show a token GitHub rejects (401), a fine-grained one, one missing `repo` or `read:org` (the message names it), one the organization's SAML single sign-on hasn't authorized (the message says to authorize it and gives GitHub's link), one the organization refuses with a 403 that is not single sign-on (its token policy or an IP restriction; the message names the organization and GitHub's reason), one that reaches none of the organization's private repositories, and an organization already added. A token with scopes beyond those two is kept, and the `201` carries a `warning` naming them. `GET` opens each stored token to tell its kind, and marks a guest whose stored token is still a fine-grained one with `token.fineGrained`, and Settings asks to replace it. It also answers `reviewAccess` for each guest, `unknown`, `granted` or `missing`, kept in the `review_access` and `review_access_checked_at` columns of `connection_github_guest_credential`. GitHub has no read-only way to read a token's permissions, so a new guest starts `unknown` and Dash learns the answer when a review is tried; removing a token and adding it again starts it `unknown` again. `missing` makes Settings show the review-access notice, which says to check the `repo` scope and single sign-on authorization and to add the token again. A GitHub that gives no usable answer is 502 `GITHUB_GUEST_UNAVAILABLE`, and nothing is saved. Adding or removing is limited to ten changes per person every fifteen minutes.

The checks run on GitHub's own answers. GitHub gives fine-grained tokens no way to read check results, so the token must be classic (`ghp_…`); `repo` reads private repositories and their checks, and `read:org` reads team membership for team review requests. The scopes come from the `X-OAuth-Scopes` header of `GET /user`, and `admin:org` or `write:org` count as `read:org`. Reach is told by listing the organization's private repositories with `type=private` (then `internal`), so an organization with many public repositories is still recognised; an organization with SAML single sign-on answers that list with a 403 and an `X-GitHub-SSO` header until the token is authorized for it. `repo` also grants write access to code and GitHub has no read-only classic scope for private repositories, so what limits Dash is its own transport: the guest GitHub client sends `GET` requests, plus one write, the review you submit (`POST /repos/{owner}/{repo}/pulls/{pull_number}/reviews`), which is posted with your token so GitHub credits it to you. GitHub records no app on a pull request review, so a review posted from Dash, through the App's user token or a guest token, shows on GitHub as you alone, with no "with Dash" badge, and the confirm dialog says so. That write is a purpose-built method that builds its own request and refuses a URL, method or headers of its own, and a test fails if any guest code path sends any other non-`GET` request. A review post is answered as the App's is (404, 422 and rate limits alike), with a 403 for a token missing the `repo` scope (or, for a fine-grained token kept from before, Pull requests: write) reported as a missing permission, a 403 with `X-GitHub-SSO` as a token not yet authorized for the organization's single sign-on, and a 401 as a rejected token. A rate-limited check answers 502 `GITHUB_GUEST_UNAVAILABLE` with the time to retry.

Each guest connection is a `guest` connection of the `github` provider, named for the organization; the sealed token, the account it acts as and when it expires live in `connection_github_guest_credential`, which is deleted with the connection. The token is stored sealed with AES-256-GCM under `GITHUB_GUEST_TOKEN_SECRET`, bound to its connection. The routes answer only the organization, the account, that a token is set, its last four characters, when it expires and when GitHub last accepted it, and never log the token. Without `GITHUB_GUEST_TOKEN_SECRET`, outside production, these routes are off and guest connections are not read.

A guest connection is read through `guestActivityFeedCapability`, with no webhook and nothing installed on the organization. A durable DBOS workflow reads every guest connection every five minutes, on a queue of its own that starts at most ten reads a minute, one at a time; adding a token reads it straight away. A read uses the token's user-scoped issue searches (`review-requested:@me`, `author:@me is:open`, `assignee:@me is:open`, each limited to the organization), then each pull request's head commit for its check runs and statuses, and the workflow runs that failed on the person's own. Every request is conditional: Dash sends the last `ETag` as `If-None-Match` and answers 304 from the answer it remembered, which GitHub doesn't count against the token's rate limit. The remembered answers are in memory, so a restart costs one full read. A guest read has no releases, no default branches and no merges, because they aren't about the person, and no review decision, which isn't on the REST API. When GitHub answers 401 the connection's read fails with "GitHub no longer accepts your token for this organization", and the token stays until its owner replaces or removes it.

A guest connection and an installation can both read the same repositories, so each feed item carries `connectionIds`, every connection that read it. An item both see appears once, and filtering the feed by either account finds it. Settings › GitHub › Guest access adds, lists and removes the tokens, and warns 14 days before one expires.

#### Service accounts and API keys

Benches and agents authenticate with API keys from Better Auth's api-key plugin. Each key belongs to a service principal (`references: "user"`), and through it to that principal's workspace. Any member of a workspace manages its accounts and keys, and another workspace's accounts and keys answer not found. A key carries its account's scopes and bench task routes authorize by the caller's principal, so a member who issues a key on a colleague's bench with `bench:tasks` can claim that colleague's tasks queued to it and fetch their run credentials: the agent's Claude token and a GitHub installation token. That holds until tasks are workspace-shared, when this access will be narrowed. A bench id and an agent name are unique within a workspace, so two workspaces can each hold a bench with the same id, and pairing puts a bench in the workspace the approver was in when they approved it. People manage them at `/settings/service-accounts`, backed by `/api/auth/service-accounts/{list,create,revoke}` and `/api/auth/service-accounts/keys/{create,revoke}`. Creating or revoking needs a passkey sign-in from the last 15 minutes, like passkey changes. The plugin's own `/api/auth/api-key/*` endpoints are closed.

- A **bench** account (`bench_id`, one per machine) may report for any agent on that bench. Agents aren't registered to benches yet, so in practice a bench key may report any agent name, even one that also has an agent account; the heartbeat's `bench_id` tells them apart. Its keys never expire.
- An **agent** account (`agent_name`) may report only as that agent. Its keys expire after 90 days.
- Keys start `dash_live_` in production and `dash_dev_` elsewhere. Only a hash is stored, the key is shown once, and its first characters are kept to recognise it. `last_used_at` updates on every use.
- Scopes live in `src/auth/definitions/api-key-scopes`: `heartbeat:write` and `telemetry:write` so far. They are chosen when an account is created, and every key it is issued, including replacements, gets exactly those.
- Revoking deletes the key, or the account with all its keys, so the next request with it fails.

Agent-facing routes take `auth.agentAuthentication.require(scope)` as an `onRequest` hook, which accepts `Authorization: Bearer dash_…` or `x-api-key`, and read the caller with `agentAuthentication.caller(request)`. The first such route is `POST /api/agents/:reporterName/heartbeats` (`heartbeat:write`), whose body is an `agent.heartbeat` 1.x message from `@good-ground-collective/agentic-communication-standards`. `reporterName` is the name the key reports as, such as the name a laptop's hooks are configured with; it is stored as `reporterName`, while the agent itself is the message's `harness` and `agentId`. A new heartbeat is stored in `agent_heartbeat`, with its `error`, `taskId`, `workspace`, `machine` and `agent`, and answers 201; one whose `(sessionId, seq)` the same key already sent answers 200 with that row and stores nothing, for as long as that row is retained (30 days); a replay after retention stores a new row, though session state never moves backwards. Dedupe is per reporting principal, `(reported_by, session_id, seq)`, so another key sending the same values gets a row of its own and never sees the first. `POST /api/agents/:reporterName/heartbeats/batch` takes up to 100 as `{ "heartbeats": [...] }` and answers one result per heartbeat (`created`, `duplicate` or `invalid` with its issues), so a relay catching up after an outage isn't held back by one bad line.

Each heartbeat moves `agent_session` forward: one row per session and per subagent under it, keyed by `(reported_by, session_id, agent_id)` with `agent_id` empty for the session itself, so a key can only ever move its own sessions. A row keeps the latest `taskId`, `workspace`, `machine` and `agent` reported, and the `error` from its latest heartbeat. A row changes only when the heartbeat's `seq` is higher than any it has seen, in a single conditional upsert, so heartbeats arriving out of order or at the same moment never move it backwards. Each change is published to `/events` as `agent.session.updated`; like the read API, `/events` streams only to a signed-in person and refuses API keys. Signed-in people read the sessions active in the last 24 hours, with subagents nested, from `GET /api/agents/sessions`. Raw `agent_heartbeat` rows are deleted after 30 days by a daily DBOS schedule; `agent_session` rows stay. A DBOS schedule runs every minute and marks a row whose `status` is `working` as `liveness: stale` when its `updated_at`, the database time its last heartbeat was stored, is 10 minutes or more before the scheduled tick time, and as `lost` at 30 minutes or more. A row whose `status` is `waiting`, which has no heartbeats of its own while background work runs, is marked `stale` at 30 minutes and `lost` at 2 hours. The cutoffs come from the tick's scheduled time, not the agent's clock. When the watchdog activates it also deletes the example module's leftover `example-heartbeat-every-30-seconds` schedule, which DBOS would otherwise keep firing. Rows in any other status are never marked, so a session asking a question or blocked stays quiet on purpose. `status` stays what the agent reported; the next heartbeat that moves the row forward sets `liveness` back to `live`. Each row the watchdog marks is published as `agent.session.updated`. The thresholds are named constants in `src/agents/definitions/agent-liveness`.

Each stored mention is judged by `POST /v1/decisions` (model `gpt-6-luna`), which charges input tokens only. The request carries the mention's text, its subject (repository or project and issue title), its author, its kind and the previous comment the person holds on the same thread, at most 4 kB, with fenced code, diff lines and anything that looks like a secret taken out first. It asks two questions: a predicate, whether the message asks the person a question or needs their decision or action, and a score from 1 to 5 for how soon. A mention whose predicate probability is 0.7 or more becomes a Needs you item labelled "Mentioned by <author>", with an excerpt and a link, and mention items are listed most urgent first. Every verdict, with its probabilities, urgency, model and time, is kept in `mention_verdict` and listed in Settings, Filtered mentions, where "Show anyway" and "Hide" override the call; an override outlives any later judgment of an edited mention. The same `OPENAI_API_KEY` as the briefing is used; unset, no call is made and every mention is shown. The calls count against their own monthly budget (`MENTION_MONTHLY_BUDGET_USD`, $5 by default), metered in `mention_spend` and read in Settings, Spend. Once it is used up, mentions are shown unjudged, with a notice, until the next month. A call that fails, times out or is refused leaves the mention shown and is tried again by a DBOS schedule every five minutes after a wait that doubles, up to five attempts; it is never dropped. A mention edited or retracted so it no longer names the person has its item closed.

Every Needs you item that opens, whichever module opened it, also goes out as a browser push notification to each browser its owner subscribed from, so an agent waiting on an answer reaches you away from the screen. Three kinds are never pushed: a lost session (`stopped_responding`), which is on the Agents page the person already checks, an artifact to look at (`artifact_to_look_at`), which asks nothing of them, and the retired `jira_due_issue`. A signed-in person reads the key a browser subscribes with from `GET /api/push/public-key`, then registers the browser with `POST /api/push/subscriptions` (the browser's `PushSubscription` as JSON; registering the same browser again changes nothing) and removes it with `DELETE /api/push/subscriptions` and the `endpoint`. Each notification is a DBOS workflow queued when the item opens, keyed by the item's id so announcing an item twice pushes once; once queued it survives a restart, but an item opened while Mission Control is going down, between the item's commit and the enqueue, may not be pushed. A notification carries the agent's name, the question trimmed to 140 characters, and a link to Dash; an item that resolves sends no notification, and a browser notification already sent is not withdrawn. An iPhone notification is withdrawn on a best-effort basis: when an item resolves (`needs-you.resolved`) or a question closes (`question.closed`), a durable `pushClear` workflow (ID `push-clear:<id>` or `push-clear:question:<id>`, so a repeated event sends once) sends each of the person's iPhones a silent background push (`apns-push-type: background`, priority 5, expiration 0, `content-available: 1`) carrying the item or question ids in a `clear` key, and the app removes the delivered notifications with those collapse ids. Apple throttles these pushes, drops them when the app was force-quit and does not deliver them with Background App Refresh off, so the app's reconcile on coming to the foreground is what guarantees a stale notification goes. Nothing is queued when APNs is not configured. Only the https addresses of the push services (Firebase Cloud Messaging, Mozilla, Windows and Apple) are accepted as a browser's endpoint. A subscription its push service answers 404 or 410 for is deleted. Dash installs as an app from `apps/web/static/manifest.webmanifest`, which iOS needs before it delivers web push at all. The service worker at `apps/web/src/service-worker.ts` shows each push and, on a click, focuses an open Dash window or opens the item's link; it caches no pages. A person turns notifications on per browser in Settings, Notifications, which subscribes with the key from `GET /api/push/public-key` and registers the browser, and says when the browser can't do push or iOS needs Dash on the Home Screen first. Push is on when `WEB_PUSH_VAPID_PUBLIC_KEY`, `WEB_PUSH_VAPID_PRIVATE_KEY` and `WEB_PUSH_SUBJECT` are all set, which production requires. Native push to the iPhone app goes through Apple's Push Notification service (APNs) and is configured separately: it is on when `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_BUNDLE_ID` and `APNS_PRIVATE_KEY` are all set, and off when none is; production does not require it. Mission Control runs with either, both or neither of web push and APNs.

Dash's Needs you count is what Mission Control holds open for a person, less the lost agents and the artifacts to look at. An agent asking a question is in it; review requests and failing checks on the person's own pull requests are not, because they stay on the GitHub page. A session the watchdog marks lost opens its own item so the Agents page can offer Dismiss on it, but Needs you does not count it. A session that stops responding sends no push notification. A workflow that fails on its repository's default branch is a major break when one of the person's watched-check rules matches it: the rule names the repositories it covers (every one, a name or a prefix such as `lps-*`) and the check or workflow name (exact or a prefix). Each GitHub read opens one item per broken workflow, naming the repository, the workflow and the failing run and linking to it, and resolves it when the same workflow next passes on that branch, or the person stops watching it. A workflow that fails again while its item is open adds nothing, and one with no run on the newest commit ends nothing. An artifact to look at is a quiet card for something an agent made for the person without asking a question about it, listed after the other items, with its title and thumbnail, and linking to the artifact's page; it is not counted and never pushed. It opens for the owner of the account that made the artifact when a version of it is accepted with audience `owner` and no question is linked to the artifact; a version kept for the record or with no audience opens nothing. It closes when a question shows its artifact, which the person is told live, or when the person dismisses it with `POST /api/needs-you/:id/dismiss`. An artifact has one card for good: a version sent again or a newer one never brings back a card that closed.

### Jira sign-in for flight-rules

`src/flight-rules-sign-in` lets flight-rules sign a person in to Jira through the browser, and renew that login. The person needs no Dash account, and Dash stores nothing. The service is on when `FLIGHT_RULES_ATLASSIAN_CLIENT_ID`, `FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET` and `FLIGHT_RULES_LOGIN_SECRET` are set (see [One-time deploy setup](#one-time-deploy-setup)). Without them, every route answers 404.

The routes are under `https://dash.doublel.studio/mc/oauth/flight-rules/atlassian`. Every answer of a route carries `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.

1. flight-rules makes a verifier: 43 to 128 characters from `A-Z a-z 0-9 - . _ ~`. It keeps the verifier, and listens on a port of `127.0.0.1`.
2. It opens `GET /start?port=…&challenge=…&state=…` in the browser. `port` is 1024 to 65535. `challenge` is the SHA-256 hash of the verifier in base64url (43 characters). `state` is 22 to 128 characters of your choice. The answer is a 302 to Atlassian.
3. Atlassian sends the browser to `GET /callback` with `state` and either `code` or `error`. The answer is a 302 to `http://127.0.0.1:<port>/callback` with your `state` and either `ticket` or `error`. `error` is `access_denied` or `provider_error`. The person has ten minutes from `start` to reach this step.
4. flight-rules sends `POST /token` with the JSON body `{ "ticket", "verifier" }`, at most 32 KB. The answer is 200 with `{ "accessToken", "expiresAt", "scope", "login" }`. `expiresAt` is an ISO 8601 time, and `scope` is space-separated. `login` is the refresh token, sealed by Dash.
5. An access token lasts an hour. For a new one, flight-rules sends `POST /refresh` with the JSON body `{ "login", "verifier" }`, at most 32 KB. The answer is like `POST /token`'s, and its `login` replaces the one sent. If the answer is lost, send the old login again within 10 minutes of the renewal.

A ticket lasts two minutes. Mission Control exchanges Atlassian's code only at `POST /token`, and renews a login only at `POST /refresh`, once for each call, without a retry. It renews only a login that it sealed for its own Atlassian app.

`start` and `callback` answer a refusal with a short plain text page and the status 400, 429 or 500. `POST /token` and `POST /refresh` answer `{ "statusCode", "code", "message" }`:

| Status   | `code`                  | Meaning                                                                                                                 |
| -------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| 400      | `SIGN_IN_REFUSED`       | A bad body. At `/token`, also a bad ticket or verifier, or Atlassian refused the code: start the sign-in again.         |
| 401      | `SIGN_IN_AGAIN`         | Only `/refresh`. The login or verifier is not accepted, or Atlassian refused to renew. Sign in again.                   |
| 413, 415 | `INVALID_REQUEST`       | The body is too large, or of an unknown media type.                                                                     |
| 429      | `SIGN_IN_RATE_LIMITED`  | A limit is reached. `Retry-After` gives the seconds to wait.                                                            |
| 500      | `INTERNAL_ERROR`        | Mission Control failed.                                                                                                 |
| 502      | `ATLASSIAN_UNAVAILABLE` | Atlassian gave no login. After `/token`, start the sign-in again. After `/refresh`, keep the login and try again later. |

A 429 or 502 from `/refresh` leaves the login usable. A 502 can hide a renewal that Atlassian made but Dash never heard of, and then the old login works for only 10 more minutes.

The limits are counted in memory. Behind the proxy every caller has the same address, so no limit goes by address:

- `start` and `callback`: 120 calls a minute each.
- `POST /token`: 60 calls a minute, and 5 calls for each sign-in, including replays of its `callback`.
- `POST /refresh`: 300 calls a minute, and 10 calls in 15 minutes for each login, counted together with the logins renewed from it. Sign-ins don't count toward these, so a flood of them can't block renewals.

Only a valid call counts: a `callback` needs a `state` that Dash signed, a `POST /token` needs a ticket and its verifier, and a `POST /refresh` needs a login and its verifier. A call that gets a 429 counts toward no limit.

Anyone can make valid calls of their own. A flood of them suspends the sign-in, or renewals, for everyone until the window passes.

### GitHub App permissions and events

The GitHub App's settings are changed by hand, under Developer settings › GitHub Apps › Permissions & events. A webhook does nothing until the App subscribes to it, and a new or raised permission takes effect in an installation only once that installation's owner approves it in their installation settings. Mission Control then reads the new levels as soon as GitHub reports the approval.

Repository permissions:

- [ ] **Metadata: Read-only.** GitHub requires it of every App. It lists the repositories an installation covers.
- [ ] **Contents: Read-only.** The feed reads default branches, their head commits and releases.
- [ ] **Pull requests: Read and write.** The feed, pull request details and diffs read them, and a review submitted from Dash is written with it.
- [ ] **Issues: Read and write.** Objectives read issues, sub-issues and what blocks them. Write is for the ticket actions Dash takes on a person's behalf.
- [ ] **Checks: Read-only.** The feed shows each commit's check runs and suites.
- [ ] **Commit statuses: Read-only.** The feed shows the statuses other CI systems report on a commit.
- [ ] **Actions: Read-only.** The feed reads failed workflow runs and a failing job's log.

Organization permissions:

- [ ] **Members: Read-only.** Connecting an account reads your own role in each organization the App is installed on.
- [ ] **Projects: Read and write.** Objectives read an organization's Projects, their items and fields. Write is for the ticket actions Dash takes on a person's behalf.

Subscribe to events:

- [ ] **Issues** (`issues`): refreshes objectives and the feed, and reads mentions in issue bodies.
- [ ] **Sub issues** (`sub_issues`): refreshes objectives when an epic's or initiative's tickets change.
- [ ] **Issue dependencies** (`issue_dependencies`): refreshes objectives when what blocks a ticket changes.
- [ ] **Projects v2 item** (`projects_v2_item`): refreshes objectives when a Project item or its priority or due date changes. It is in public preview and only fires for Projects an organization owns, so a personal account's Projects are read on the 15-minute schedule.
- [ ] **Pull request** (`pull_request`): refreshes the feed and reads mentions in pull request bodies.
- [ ] **Pull request review** (`pull_request_review`): refreshes the feed and reads mentions in reviews.
- [ ] **Pull request review comment** (`pull_request_review_comment`): reads mentions in comments on a diff.
- [ ] **Issue comment** (`issue_comment`): reads mentions in comments.
- [ ] **Check suite** (`check_suite`): refreshes the feed's checks.
- [ ] **Check run** (`check_run`): refreshes the feed's checks.
- [ ] **Status** (`status`): refreshes the feed's commit statuses.
- [ ] **Workflow run** (`workflow_run`): refreshes the feed when a workflow runs.
- [ ] **Release** (`release`): refreshes the feed's releases.

GitHub sends these two to every App, with nothing to subscribe to:

- `installation`: records that the App was uninstalled, suspended or unsuspended, or that an owner accepted new permissions.
- `installation_repositories`: keeps a connection's repositories current.

## Deploys

Production is one Linode box, `dash-app`, running the apps under [Kamal 2](https://kamal-deploy.org) behind kamal-proxy, which gets Let's Encrypt certificates: web at `https://dash.doublel.studio`, Mission Control on the same host at `https://dash.doublel.studio/mc`, where kamal-proxy routes the `/mc` path prefix to it and strips the prefix, and the artifact origin at `https://artifacts.doublel.studio`. Each app has its own config in `deploy/`. Kamal reaches the box over the tailnet as `deploy`, an unprivileged user with no sudo and no password that the CI key alone can log in as (see [`infra/hosts/app`](infra/hosts/app/README.md)).

Images live on GHCR as `ghcr.io/good-ground-collective/dash-web` and `ghcr.io/good-ground-collective/dash-mission-control`, tagged with the commit SHA and, when CI releases them, with the version (`v1.2.0`). They are built for linux/amd64 with Node 24 slim, run as the `node` user, and get the GitHub Packages token only as a BuildKit secret in a build stage that never ships. `bin/image` builds an app's image, then runs `bin/image-secret-scan`, which fails if the image history, config or filesystem holds a token, a private key, a `.npmrc` or `.env` file, or the value of any production secret. Only then does `--push` publish it, with one more tag per `--tag`. Each image carries `APP_VERSION` (the first `--tag`, or `dev`) and `APP_COMMIT` (the commit SHA) as runtime environment: the web app shows them in the account menu and Mission Control adds them to `/healthz`. `bin/test-image-secret-scan` checks the scan itself against a canary image with planted credentials.

`bin/kamal` runs Kamal from its pinned official image, so you need Docker but not Ruby. Secrets come from the environment through `.kamal/secrets`, which names variables and holds no values. Locally, the wrapper fills unset ones from the `DASH_*` lines of `~/.config/dash/infra.env` and, if `gh` is logged in, from `gh`. Kamal logs the server in to GHCR on every deploy, and the wrapper logs it out afterwards. The box pulls with that login, so it works whether the packages are public or private. Set `KAMAL_REGISTRY_PASSWORD` to a token with only `read:packages` so a broad `gh` token never lands on the box, even briefly. `bin/image --push` uses `GHCR_PUSH_TOKEN` instead, which needs `write:packages` and defaults to the `gh` token.

### Release pipeline

Every push to `main` runs the full CI, then releases and deploys whatever passed:

1. `shellcheck`, `verify` (including every end-to-end test) and `tofu` must all pass.
2. `release` runs [semantic-release](https://semantic-release.gitbook.io) over the conventional commits since the last `vX.Y.Z` tag. `feat` cuts a minor, `fix` and `perf` a patch, and a `!` or `BREAKING CHANGE` footer a major. It pushes the tag and a GitHub release with notes, and commits nothing back to `main`. The whole repository shares one version. Commits that need no release (`docs`, `chore`, `test` and so on) stop the pipeline here.
3. `images` runs in the `production` environment, so its scan can check the production secrets, and builds, scans and pushes the four images with `bin/image --push --tag vX.Y.Z`, using the job's `GITHUB_TOKEN`.
4. `deploy` runs in the `production` environment, one at a time (`concurrency: production`, never cancelled). It runs `bin/deploy-gate` to confirm its version is still the newest release, joins the tailnet as an ephemeral `tag:ci` node, checks `dash-app`'s SSH host key against the pinned `DASH_APP_SSH_HOST_KEY` variable, deploys Mission Control first (it migrates at boot), then web, then the artifact origin and the artifact renderer, which share the `DASH_ARTIFACT_ORIGIN_API_KEY` secret, when it is set (otherwise it posts a notice and skips both), all with `--skip-push --version vX.Y.Z`, then checks each deployed service's `/healthz`. The box logs in to GHCR with the job's `GITHUB_TOKEN`, which expires when the job ends.
5. `jira-app` runs after `deploy`, also in the `production` environment and one at a time (`concurrency: jira-app`). When `FORGE_EMAIL` and `FORGE_API_TOKEN` are set, `deploy` deployed Dash and its version is still the newest release, it deploys the [Jira app](apps/jira-app/README.md) with `bin/deploy-jira-app`, which stops short of a change that needs every site admin's consent. Otherwise it posts a notice and skips.

`packages/standards` has a release line of its own. Once `verify` and `standards-go` pass, `release-standards` runs semantic-release from `packages/standards`, with the config in that package's `package.json`, over only the commits that touch `packages/standards/`. A small local plugin, `packages/standards/release/package-commits.ts`, drops the other commits before the stock commit analyzer and notes generator see them. It tags `standards-vX.Y.Z`, which neither `release`'s `v*` lookup nor `bin/deploy-gate` matches, so a package release never builds images or deploys. It sets the version, builds, runs `pnpm pack` so the `catalog:` and `workspace:` versions are rewritten, publishes the tarball to GitHub Packages as `@good-ground-collective/agentic-communication-standards`, and makes a GitHub release with its own notes. It uses the job's `GITHUB_TOKEN` with `packages: write`, so it needs no environment or secret. A fix to the web app never publishes the package; a `feat(standards)` commit releases the package and, because the repository release counts every commit, the app too.

If publishing or the GitHub release fails after `standards-vX.Y.Z` was pushed, a re-run finds the tag on the commit and releases nothing. Delete the `standards-vX.Y.Z` tag and any GitHub release for it, then re-run `release-standards`.

`packages/hooks` releases the same way as `@good-ground-collective/dash-hooks`, tagged `dash-hooks-vX.Y.Z`, from `release-hooks`, which reuses the standards package's commit filter. It runs after `release-standards`, so a standards release on the same push is tagged first. Before packing, it sets the workspace standards package to the newest `standards-vX.Y.Z` tag, so the published dependency on it reads `^X.Y.Z` rather than the in-repo `0.0.0`. The `dash-heartbeats` plugin pins a `dash-hooks` range in its own `package.json`. To bring a release to plugin users, raise that range and, in the same commit, set `version` in `plugins/dash-heartbeats/.claude-plugin/plugin.json` to the version the range names (or a later patch). Claude Code keeps an installed plugin on its cached copy until that `version` changes, so a raised range on its own never reaches anyone. A test in `packages/hooks` fails when the two drift apart.

The bench sandbox image, `ghcr.io/good-ground-collective/dash-bench-sandbox`, is the base of the containers a bench runs boxed tasks in. It is built from `apps/bench-sandbox/Dockerfile` for linux/amd64 and linux/arm64 and holds Node 24, pnpm, git, `gh`, Claude Code, the flight-rules CLI, and the `flight-rules` and `dash-heartbeats` plugins under `/opt/dash/plugins`, with `dash-hooks` already installed. It holds no bench runner, which the bench daemon mounts at run time, and no credential. It runs as the `sandbox` user by default and works under any uid: `HOME` is `/opt/dash/home`, which anyone can write.

When `release-bench-daemon` tags a `bench-daemon-vX.Y.Z` on the commit, `bench-sandbox-build` builds each architecture on a runner of its own, tests and scans it with `bin/bench-sandbox-image build`, and pushes it as `:<sha>-amd64` or `:<sha>-arm64`. `bench-sandbox-image` then joins the two into one multi-arch image tagged `bench-daemon-vX.Y.Z` and `<sha>`. A push with no daemon release pushes nothing. After a failed image build or publish, re-run the failed jobs, which find the `bench-daemon-vX.Y.Z` tag still on the commit. A change to only the image or its pins doesn't release the bench daemon, so it's published with the next bench-daemon release. The package is public, so a bench pulls it with no login. GHCR creates it private: after the first publish, set it to public once, in the package's settings on GitHub.

A repository adds its own tools by building on it. Installing system packages needs root, and the image must end as `sandbox` again:

```dockerfile
FROM ghcr.io/good-ground-collective/dash-bench-sandbox:bench-daemon-vX.Y.Z
USER root
RUN apt-get update && apt-get install --yes --no-install-recommends make && rm -rf /var/lib/apt/lists/*
USER sandbox
```

Its versions are pinned at the top of `apps/bench-sandbox/Dockerfile`: the Node image (the same `NODE_IMAGE` as the apps), `dash-hooks` (inside the range `plugins/dash-heartbeats/package.json` names), Claude Code (the version the Claude Agent SDK pins) and the flight-rules commit. pnpm follows `packageManager` in the root `package.json`, and `gh` is the newest release in GitHub's apt repository. `bin/image-secret-scan` allows pnpm's native binary by checksum, so a new pnpm version means reviewing what it reports and updating the entry. `gh` and `libgnutls` change with apt updates, so each is allowed while it is unchanged since its package installed it.

Pull requests run `image-check` for each app, so a broken image fails before merge rather than after release. When the pull request touches anything an image is built from (`apps/` other than `apps/ios/`, `apps/bench-sandbox/` and `apps/jira-app/`, `packages/`, `integrations/`, a Dockerfile, `.dockerignore`, the root package and workspace files, the lockfile, `bin/image` or `ci.yml`), it builds the image with `bin/image` without pushing, which runs the same secret scan, then boots it: Mission Control against a throwaway Postgres, with a throwaway GitHub App and a freshly generated key, until `/healthz` answers, and web until its `/healthz` does. Otherwise it posts a notice and skips its steps, so the job still passes and can be a required check. It needs no environment or secrets beyond the job's `GITHUB_TOKEN`, and keeps BuildKit layers in the GitHub Actions cache through `IMAGE_CACHE_FROM` and `IMAGE_CACHE_TO`.

`bench-sandbox-check` does the same for the sandbox image on both architectures. When a pull request touches `apps/bench-sandbox/`, `plugins/dash-heartbeats/`, the sandbox or secret-scan scripts, the root `package.json` or `ci.yml`, it runs `bin/test-image-secret-scan` and `bin/bench-sandbox-image build`, which pushes nothing.

`images` fails until `production` holds `DASH_BETTER_AUTH_SECRET` and `DASH_DATABASE_URL`. It also scans for the GitHub App's secrets when `production` holds them. Until it also holds the Tailscale and SSH secrets below, and the host key variable is set, `deploy` posts a notice and skips; releases and image pushes still happen. To redeploy after a failure, re-run the failed jobs: `release` finds the tag already on the commit and hands the same version on. `deploy` only ships the newest `vX.Y.Z` tag, so re-running an older run posts a notice and skips instead of rolling production back; roll back by hand as below.

### One-time deploy setup

1. In the Tailscale policy, let admins own `tag:ci` and grant it TCP 22 to the application host. Replace `APP_TAILSCALE_IP` with the address in `deploy/web.yml`. When narrowing an existing grant, follow the [console and CI checks](infra/hosts/app/README.md#tailscale-grant).

   ```json
   "tagOwners": { "tag:ci": ["autogroup:admin"] },
   "grants": [{ "src": ["tag:ci"], "dst": ["APP_TAILSCALE_IP"], "ip": ["tcp:22"] }]
   ```

2. Create a Tailscale OAuth client with the `auth_keys` write scope and tag `tag:ci`.
3. Make the deploy key on your laptop, outside the repository: `ssh-keygen -t ed25519 -N '' -C dash-ci-deploy -f dash-ci-deploy`.
4. Authorise its public half for the `deploy` user on `dash-app`. Add the public key to `deploy_ssh_public_keys` in `infra/tofu/variables.tf`, then run `infra/hosts/app/provision.sh` from an admin machine on the tailnet. It creates `deploy` if it is missing and writes the key with the `from` option from `deploy_key_options` in `infra/tofu/main.tf`, which limits it to tailnet addresses. A rebuilt `dash-app` gets the same user from cloud-init. Running boxes ignore the tofu change, so no apply is needed.

   Why `deploy` is in the `docker` group. Kamal runs `docker` directly over SSH, with no `sudo` prefix, so a narrow sudoers entry cannot serve it. Rootless Docker would need `net.ipv4.ip_unprivileged_port_start=80` for kamal-proxy to bind 80 and 443, which lets every user on the box bind them, and it would move the existing containers and the `kamal-proxy-config` volume (which holds the certificates) out of the system daemon. So `deploy` is in the `docker` group, which is still root-equivalent on `dash-app` through the Docker socket. What the change buys: the CI key is not the admin account and has no `sudo`, and it is not on `dash`, so the admin key is the only login with sudo, and CI's key works only from tailnet addresses. It does not remove the root-equivalence, because a container can mount the host filesystem. Treat `DASH_DEPLOY_SSH_KEY` as able to run containers as root on `dash-app`, and keep it that way only until the deploy path can run against a rootless daemon.

5. Under Settings, Environments, create `production` and limit its deployment branches to `main`. Give it all five secrets the pipeline reads, then delete the private key file. `images` runs in the environment too and fails without the two `DASH_*` secrets, because its scan must prove neither leaked into an image:

   ```sh
   gh secret set TS_OAUTH_CLIENT_ID --env production
   gh secret set TS_OAUTH_SECRET --env production
   gh secret set DASH_DEPLOY_SSH_KEY --env production < dash-ci-deploy
   gh secret set DASH_BETTER_AUTH_SECRET --env production
   gh secret set DASH_DATABASE_URL --env production
   ```

6. In each GHCR package's settings, under Manage Actions access, give this repository the Write role, so the workflow's `GITHUB_TOKEN` can push and pull.
7. Pin `dash-app`'s SSH host key in the `DASH_APP_SSH_HOST_KEY` repository variable. It is public, so a variable rather than a secret. Scan it over the tailnet and check the fingerprint against `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the box:

   ```sh
   ssh-keyscan -t ed25519 dash-app | cut -d' ' -f2- | gh variable set DASH_APP_SSH_HOST_KEY
   ```

   The deploy writes it to `known_hosts` and connects with `StrictHostKeyChecking=yes`, so a changed host key stops the deploy. Update the variable after rebuilding `dash-app`.

8. Give `production` the GitHub App's settings, so Mission Control's connect flow and webhook can run. Mission Control refuses to start in production without them. The App ID, slug and client ID are public, so they are variables; the rest are secrets. The deploy passes them to Mission Control as `GITHUB_APP_ID`, `GITHUB_APP_SLUG`, `GITHUB_APP_CLIENT_ID`, `GITHUB_APP_CLIENT_SECRET`, `GITHUB_APP_PRIVATE_KEY` and `GITHUB_WEBHOOK_SECRET`:

   ```sh
   gh variable set DASH_GITHUB_APP_ID --env production
   gh variable set DASH_GITHUB_APP_SLUG --env production
   gh variable set DASH_GITHUB_APP_CLIENT_ID --env production
   gh secret set DASH_GITHUB_APP_CLIENT_SECRET --env production
   gh secret set DASH_GITHUB_APP_PRIVATE_KEY --env production < the-app.private-key.pem
   gh secret set DASH_GITHUB_WEBHOOK_SECRET --env production
   ```

   Kamal's env file turns the key's newlines into literal `\n`; Mission Control turns them back. Locally, `bin/kamal` passes the same `DASH_GITHUB_*` names through from the environment.

   Mission Control encrypts the personal tokens people add to read their personal GitHub Projects with a key of its own, and refuses to start in production without it, or with the auth secret or another token secret in its place. Generate it once; Mission Control reads it as `PROJECTS_TOKEN_SECRET`. Replacing it makes every stored token unreadable, so people add theirs again:

   ```sh
   openssl rand -base64 32 | gh secret set DASH_PROJECTS_TOKEN_SECRET --env production
   ```

   Mission Control encrypts the API tokens people add for their Jira sites with a key of its own too, and refuses to start in production without it, or with the auth secret or another token secret in its place. Generate it once; Mission Control reads it as `JIRA_TOKEN_SECRET`. Replacing it makes every stored Jira token unreadable, so people add their sites again:

   ```sh
   openssl rand -base64 32 | gh secret set DASH_JIRA_TOKEN_SECRET --env production
   ```

   Mission Control encrypts the tokens people add to read their work GitHub organizations as guests with a key of its own too, and refuses to start in production without it, or with the auth secret or another token secret in its place. Generate it once; Mission Control reads it as `GITHUB_GUEST_TOKEN_SECRET`. Replacing it makes every stored guest token unreadable, so people add theirs again:

   ```sh
   openssl rand -base64 32 | gh secret set DASH_GITHUB_GUEST_TOKEN_SECRET --env production
   ```

   Mission Control encrypts the private keys of the GitHub Apps that agents act as with a key of its own too, and refuses to start in production without it, or with the auth secret or another token secret in its place. Generate it once; Mission Control reads it as `AGENT_APP_KEY_SECRET`. Replacing it makes every stored private key unreadable:

   ```sh
   openssl rand -base64 32 | gh secret set DASH_AGENT_APP_KEY_SECRET --env production
   ```

   Mission Control encrypts the Claude tokens engineers add with a key of its own too, and refuses to start in production without it, or with the auth secret or another token secret in its place. Generate it once; Mission Control reads it as `CLAUDE_TOKEN_SECRET`. Replacing it makes every stored Claude token unreadable, so engineers add theirs again:

   ```sh
   openssl rand -base64 32 | gh secret set DASH_CLAUDE_TOKEN_SECRET --env production
   ```

   The AI briefing is optional and Mission Control boots without it. To turn it on, set the OpenAI key as a secret; Mission Control reads it as `OPENAI_API_KEY`:

   ```sh
   gh secret set DASH_OPENAI_API_KEY --env production
   ```

   The model, prices, monthly budget and output ceiling default sensibly (see `apps/mission-control/.env.example`); override them with `BRIEFING_MODEL`, `BRIEFING_INPUT_USD_PER_MTOK`, `BRIEFING_CACHED_INPUT_USD_PER_MTOK`, `BRIEFING_OUTPUT_USD_PER_MTOK`, `BRIEFING_MONTHLY_BUDGET_USD` and `BRIEFING_MAX_OUTPUT_TOKENS` under `env.clear` in `deploy/mission-control.yml` when needed. List more models a workspace may pick, each with its prices, in `BRIEFING_EXTRA_MODELS`.

   The same key powers one-line summaries of an agent's finished turn, which each person turns on in Settings. They have a monthly budget of their own, $5 by default, and fall back to the agent's own words once it is used up. Override it with `SUMMARY_MONTHLY_BUDGET_USD`; `SUMMARY_MODEL`, `SUMMARY_MAX_OUTPUT_TOKENS` and the `SUMMARY_*_USD_PER_MTOK` prices (which follow the briefing's when unset) are tunable the same way.

   Read these lines, which picks the lines of a pull request worth reading, has a monthly budget of its own too, $10 by default; once it is used up, no lines are picked until the next budget month starts. Override it with `REVIEW_PICKS_MONTHLY_BUDGET_USD`. `REVIEW_PICKS_MODEL` and the `REVIEW_PICKS_*_USD_PER_MTOK` prices follow the briefing's when unset; `REVIEW_PICKS_MAX_OUTPUT_TOKENS` (1,000 by default) and `REVIEW_PICKS_MAX_INPUT_BYTES`, the most of a diff sent to the model (120,000 by default), are tunable the same way. Each call is metered in `review_pick_spend`.

   Browser push notifications need a VAPID key pair, and Mission Control refuses to start in production without one. Generate it once with `npx web-push generate-vapid-keys`. The public key is not secret, so it is a variable; the private key is a secret. The deploy passes them as `WEB_PUSH_VAPID_PUBLIC_KEY` and `WEB_PUSH_VAPID_PRIVATE_KEY`, and `deploy/mission-control.yml` sets `WEB_PUSH_SUBJECT`, the contact push services may write to:

   ```sh
   gh variable set DASH_WEB_PUSH_VAPID_PUBLIC_KEY --env production
   gh secret set DASH_WEB_PUSH_VAPID_PRIVATE_KEY --env production
   ```

   Replacing the pair stops pushes to every browser that subscribed with the old key: each one has to subscribe again.

   Native push to the iPhone app needs an APNs authentication key (a `.p8` file) from the Apple Developer account; the one Dash uses is `GF42JVJCXZ`, scoped to Sandbox and Production, so debug builds and TestFlight builds both reach their own APNs host. Set all four values or none; Mission Control starts without them and simply sends no native push. The Key ID, Team ID and bundle ID are public, so they are variables; the key is a secret. Kamal stores the key's newlines as `\n`, and Mission Control restores them:

   ```sh
   gh secret set DASH_APNS_PRIVATE_KEY --env production < AuthKey_GF42JVJCXZ.p8
   gh variable set DASH_APNS_KEY_ID --env production --body GF42JVJCXZ
   gh variable set DASH_APNS_TEAM_ID --env production --body H3AZ4H57FZ
   gh variable set DASH_APNS_BUNDLE_ID --env production --body studio.doublel.dash
   ```

   The Jira sign-in service for flight-rules needs an Atlassian app of its own, apart from any Dash uses, and a secret of its own. Register the app in [Atlassian's developer console](https://developer.atlassian.com/console/myapps/):

   - Create an OAuth 2.0 integration.
   - Under Authorization, set the callback URL to `https://dash.doublel.studio/mc/oauth/flight-rules/atlassian/callback`. An app has one callback, so a test host needs an app of its own.
   - Under Permissions, add the Jira scopes `read:jira-work`, `write:jira-work` and `read:jira-user`, and these Confluence scopes. `offline_access` is needed too, but it is asked for at sign-in rather than added there. Changing the scopes later makes everyone approve the app again.
     - `read:page:confluence` and `write:page:confluence`
     - `read:space:confluence`
     - `read:comment:confluence` and `write:comment:confluence`
     - `read:attachment:confluence` and `write:attachment:confluence`
     - `read:content-details:confluence`

     The Confluence list is the one [flight-rules documents for its Confluence commands](https://github.com/Good-Ground-Collective/flight-rules#confluence-scopes). It hasn't been tried on a real site yet.

   - Under Distribution, turn on sharing, so people other than you can approve the app. Until Atlassian reviews it, they see a warning.

   Then set the three values. The client ID, from the app's Settings, is public, so it is a variable; the client secret and the login secret are secrets. The login secret seals the logins handed to flight-rules users. It needs at least 32 characters and must differ from every other Dash secret, and replacing it signs out everyone who uses the service without touching Dash's own sign-in. Mission Control starts without the three, with the service off, and refuses to start with only some of them set, so all three go in before the next deploy. It reads them without the `DASH_` prefix, as `FLIGHT_RULES_ATLASSIAN_CLIENT_ID`, `FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET` and `FLIGHT_RULES_LOGIN_SECRET`:

   ```sh
   gh variable set DASH_FLIGHT_RULES_ATLASSIAN_CLIENT_ID --env production
   gh secret set DASH_FLIGHT_RULES_ATLASSIAN_CLIENT_SECRET --env production
   openssl rand -base64 32 | gh secret set DASH_FLIGHT_RULES_LOGIN_SECRET --env production
   ```

   Mission Control takes the calls of the [Dash app for Jira](#dash-app-for-jira) once it knows the app's id, `ari:cloud:ecosystem::app/<uuid>`, from the app's `manifest.yml`. The id is public, so it is a variable. Without it the service is off. It needs `JIRA_TOKEN_SECRET`, which production already has. `DASH_JIRA_APP_ENVIRONMENT` is `DEVELOPMENT`, `STAGING` or `PRODUCTION`, and unset means `PRODUCTION`. `DASH_JIRA_APP_INSTALL_URL` is the app's [installation link](apps/jira-app/README.md#one-time-steps), which Settings offers for a site without the app; it must be https, and unset means no link. The deploy passes them to Mission Control as `JIRA_APP_ID`, `JIRA_APP_ENVIRONMENT` and `JIRA_APP_INSTALL_URL`:

   ```sh
   gh variable set DASH_JIRA_APP_ID --env production
   gh variable set DASH_JIRA_APP_INSTALL_URL --env production
   ```

   Mission Control keeps artifacts in the private `dash-artifacts` bucket (see `infra/tofu/README.md`), and refuses to start in production without it. `deploy/mission-control.yml` sets `ARTIFACT_S3_ENDPOINT`, `ARTIFACT_S3_REGION`, `ARTIFACT_S3_BUCKET` and `ARTIFACT_ORIGIN`, and the read-write key arrives as the `ARTIFACT_S3_ACCESS_KEY_ID` and `ARTIFACT_S3_SECRET_ACCESS_KEY` secrets. All six are set or none are, and outside production none means artifacts have nowhere to be stored.

   The artifact origin (`deploy/artifact-origin.yml`) reads the bucket with a read-only key, the `ARTIFACT_ORIGIN_S3_ACCESS_KEY_ID` and `ARTIFACT_ORIGIN_S3_SECRET_ACCESS_KEY` secrets, and asks Mission Control which versions it may serve with `ARTIFACT_ORIGIN_API_KEY`: a service account key with the `artifact:serve` scope, which the New service account dialog offers and bench pairing never grants. Create the account on the service accounts page, then `gh secret set DASH_ARTIFACT_ORIGIN_API_KEY --env production`. Until that secret is set, `deploy` leaves the artifact origin undeployed. Once it is, `artifacts.doublel.studio` carries its own certificate, and its DNS record already points at `dash-app` (see `infra/tofu`).

   The artifact renderer (`deploy/artifact-renderer.yml`) takes render jobs from Mission Control with the artifact origin's key: `.kamal/secrets` passes `DASH_ARTIFACT_ORIGIN_API_KEY` to it as `ARTIFACT_RENDERER_API_KEY`, so there is no separate renderer secret. Add the `artifact:render` scope to that service account on the service accounts page; bench pairing never grants it. Until `DASH_ARTIFACT_ORIGIN_API_KEY` is set, `deploy` leaves the renderer undeployed along with the origin, and a render nobody claims fails after ten minutes ("No renderer took it in time."), which rejects the artifact. The service has no proxy, no port and no bucket key, and only calls out to `https://dash.doublel.studio/mc`.

9. Delete the repository-level `DASH_BETTER_AUTH_SECRET` and `DASH_DATABASE_URL` secrets, so only `main` deploys can read them: `gh secret delete DASH_BETTER_AUTH_SECRET` and `gh secret delete DASH_DATABASE_URL`.

### Deploying by hand

From the repository root:

```sh
bin/image web --push
DASH_DEPLOY_SSH_USER=dash bin/kamal deploy -c deploy/web.yml --skip-push --version "$(git rev-parse HEAD)"

bin/image mission-control --push
DASH_DEPLOY_SSH_USER=dash bin/kamal deploy -c deploy/mission-control.yml --skip-push --version "$(git rev-parse HEAD)"
```

`deploy/*.yml` connect as `deploy`, whose only key is CI's. To deploy by hand with your own key as `dash`, set `DASH_DEPLOY_SSH_USER=dash` in the environment, for example `DASH_DEPLOY_SSH_USER=dash bin/kamal deploy -c deploy/web.yml ...`. It is the same Kamal app as CI's (same service, container names, labels and `.kamal/secrets`), so a hand deploy replaces the CI-deployed containers. Only the SSH user changes. Kamal keeps its deploy lock and app state in the SSH user's `~/.kamal`, so a hand deploy as `dash` uses `dash`'s own `~/.kamal` and its lock is separate from CI's: do not run the two at the same time. The first deploy to a fresh box is `kamal setup` instead of `kamal deploy`, which also boots kamal-proxy; cloud-init installs Docker first, because a user without sudo cannot. `DASH_DEPLOY_SSH_USER=dash bin/kamal app logs -c deploy/mission-control.yml` shows the logs, including the first boot's setup token.

If someone has lost every passkey and every recovery code, print them a one-time sign-in link from the running container. Open it on the device that should get the new passkey within 15 minutes:

```sh
DASH_DEPLOY_SSH_USER=dash bin/kamal app exec -c deploy/mission-control.yml --interactive --reuse 'dash admin recover you@example.com'
```

The prefix connects as `dash` with your own key; without it Kamal connects as `deploy`, which only CI's key can log in as.

Mission Control migrates its database as the container boots, before it listens. kamal-proxy moves traffic to a new container only once its `/healthz` reports the database and workflows ok, so a failed migration leaves the old container serving. Migrations must therefore stay compatible with the version still running. Server-Sent Events on `/events` pass through kamal-proxy unbuffered: it stops buffering `text/event-stream` responses, and its 30-second response timeout covers only the wait for headers.

#### Rolling back

Mission Control's workflow runtime never takes the "latest" application version marker from a version created after its own, so a rolled-back or restarted old container leaves the scheduler and the stranded-work sweep targeting a version that no longer runs unless you force the claim.

1. Add `DASH_CLAIM_LATEST_VERSION: force` under `env.clear` in `deploy/mission-control.yml`.
2. Deploy the older version the same way, for example `--version v1.1.0`. After a deploy that failed its health check, deploy the version still running, which restarts it.
3. Once the rollback is healthy, remove the line and deploy the same version again. Kamal applies `env.clear` only when it creates a container, so removing the line does nothing to the running one: until a deploy replaces it, that container keeps `force` and claims "latest" on every restart, including one during the next deploy's overlap.

The switch is needed after a failed deploy too: the new container claims "latest" at launch, before it listens, so when Kamal keeps the old container because the new one failed its health check, the old one no longer holds the marker and a plain restart will not reclaim it. With the switch set the container claims "latest" at launch regardless; without it, the container logs that it left the marker alone.

## CI

`.github/workflows/ci.yml` runs shellcheck on the host and deploy scripts, tests `bin/deploy-gate` with `bin/test-deploy-gate` and `bin/deploy-jira-app` with `bin/__tests__/deploy-jira-app.test.sh`, lints the workflows with `bin/check-runner-labels` (tested by `bin/__tests__/check-runner-labels.test.sh`), and runs `tofu fmt` and `tofu validate` on `infra/tofu`. The label lint keeps the Blacksmith runners, and the account's monthly macOS minutes, for the iOS build in `ios.yml`. The `verify` job installs with the workflow's `GITHUB_TOKEN` (`packages: read`), checks formatting, then runs lint, typecheck, test and build. It then installs Chromium (cached by Playwright version) and runs `test:e2e`. Pull requests run only the packages Turborepo marks as affected; pushes to `main` run everything, then release and deploy as described under [Release pipeline](#release-pipeline). Each job gets only the permissions it needs: `release` can push tags, `release-standards` and `release-hooks` can push tags and publish their packages, `images`, `bench-sandbox-build` and `bench-sandbox-image` can write packages, and the rest read. The repository needs Actions read access to the preflight package, granted in the package's settings.

To cut a TestFlight build, run the `ios` workflow from `main` (Actions, ios, Run workflow, or `gh workflow run ios.yml --ref main`). Its `testflight` job runs only for a manual run on `main`, in the `testflight` environment (restrict that environment to `main`). It archives with one stored Apple Development certificate imported into a temporary keychain, so no run mints a new development certificate, then exports with cloud-managed distribution signing and uploads to App Store Connect. The build number is the workflow run number. Before the first run, create the app record for bundle ID `studio.doublel.dash` in App Store Connect, since `xcodebuild` can't, and add these secrets to the `testflight` environment; a missing one fails the job with an error naming it:

- `APP_STORE_CONNECT_API_KEY_P8`, `APP_STORE_CONNECT_KEY_ID` and `APP_STORE_CONNECT_ISSUER_ID`: a Team key with the Admin role, from the Team Keys tab (individual keys can't use the provisioning endpoints, and cloud-managed distribution certificates need Admin).
- `IOS_DEV_CERT_P12_BASE64` and `IOS_DEV_CERT_P12_PASSWORD`: one Apple Development certificate exported from Keychain Access with its private key as a `.p12`, base64-encoded (`base64 -i dev.p12 | pbcopy`), and its password.

If the export fails with a 403 on cloud-managed certificates (ResultCode 7495), the fix is with Apple Developer Technical Support. The fallback is manual signing with a distribution `.p12` and an App Store profile.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org), since they decide the next version.

Dependabot updates npm packages and GitHub Actions weekly. It skips major updates of `conventional-changelog-conventionalcommits`, because 10.x needs a newer changelog writer than semantic-release's notes generator ships; `bin/test-release-notes`, run in `verify`, fails if the two drift apart again. To resolve preflight it reads GitHub Packages with the `DEPENDABOT_PACKAGES_TOKEN` Dependabot secret, a token with `read:packages`.

## Tickets

Work is tracked in GitHub issues on this repo and the Dash project. `.claude/settings.json` points the flight-rules CLI at this repo's issues, so tickets can be broken down and executed with flight-rules.
