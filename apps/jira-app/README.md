# Dash app for Jira

An [Atlassian Forge](https://developer.atlassian.com/platform/forge/) app that a Jira site admin installs, which gives agents an account of their own on that site. It runs no code: `manifest.yml` is the whole app, and Atlassian calls Mission Control directly.

The app id is `ari:cloud:ecosystem::app/7a3324dd-90fc-4c05-8f6a-9b6736bc5b98`. Its `development` environment is for the sandbox site, and `production` is for real sites.

## What Mission Control receives

Each call carries the app's own login. The addresses are under `https://dash.doublel.studio/mc`.

| Address                            | Receives                                                                                                                |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `/integrations/jira/app/events`    | the app being installed or upgraded, issues being created, updated, deleted or commented on, and comments being deleted |
| `/integrations/jira/app/token`     | a call every hour, which keeps the app's login fresh                                                                    |
| `/integrations/jira/app/uninstall` | a last call before the app is uninstalled                                                                               |

## Deploys

The `jira-app` job in `.github/workflows/ci.yml` deploys to `production` with a Dash release, after Dash itself is deployed, using `bin/deploy-jira-app`. It posts a notice and skips without both deploy secrets, when Dash itself was not deployed, or when a newer release exists.

The Forge CLI's version is pinned in `forge-cli/package.json`, and its dependencies in the lockfile beside it. Before upgrading it, check that:

- `npm ci --ignore-scripts` works in `forge-cli`, because npm can leave an optional dependency out of a new lockfile
- the new version still prints "Could not perform some linting actions" when a lint check can't run, because `bin/deploy-jira-app` stops on exactly that text

## One-time steps

1. **Deploy token.** As the app's owner, create an [Atlassian API token with scopes](https://id.atlassian.com/manage-profile/security/api-tokens) for Forge. Store it with the owner's login email:

   ```sh
   gh secret set FORGE_EMAIL --env production
   gh secret set FORGE_API_TOKEN --env production
   ```

   The token expires on the date chosen when it was made. Replace it before then, or deploys fail.

2. **Icon.** In the [developer console](https://developer.atlassian.com/console/myapps/), open the app, then Settings, and upload `icon.png` as its icon.

3. **Install link.** This needs a first production deploy. In the console, open the app, then Distribution, then Distribution controls, and choose Edit. Pick "Sharing" (anyone with the link) or "Sharing within organization", fill in the details, pick Jira, save, and copy the installation link. Whoever installs must be an admin of their Jira site. "Generate new link" disables the old link for good. Give Dash the link, so Settings can offer it: `gh variable set DASH_JIRA_APP_INSTALL_URL --env production`, then deploy.

## When a deploy stops

The job stops before deploying when `forge lint` fails, or when one of its checks could not run. The job's log says which. For a check that could not run, re-run the failed job.

Some changes make a new major version, and each site stays on its old version until its admin agrees:

- adding, changing or removing a permission
- adding a remote, changing its `baseUrl`, or turning `inScopeEUD` on (it is on already, because Dash stores ticket titles and text)
- changing the endpoint entries

Such a change fails the lint until a person approves it. The first production deploy may ask for the same approval. To approve:

1. Make a clean checkout of the released tag.
2. On a Node version the Forge CLI accepts (on Node 24, that is `^24.22.1`), run `npm ci --ignore-scripts` in `apps/jira-app/forge-cli`.
3. In `apps/jira-app`, log in with `forge-cli/node_modules/.bin/forge login`, then run `forge-cli/node_modules/.bin/forge deploy -e production --approve MAJOR_VERSION_RULE`.
4. Re-run the failed job.
