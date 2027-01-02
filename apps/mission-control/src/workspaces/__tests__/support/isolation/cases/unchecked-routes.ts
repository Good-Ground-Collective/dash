/** Person-facing routes that return and change nothing of a workspace, each with why. */
export const personalRoutes = {
  'GET /healthz': 'liveness, with no data',
  'GET /oauth/flight-rules/atlassian/start':
    'the Jira sign-in for flight-rules needs no Dash account and stores nothing',
  'GET /oauth/flight-rules/atlassian/callback':
    'the Jira sign-in for flight-rules needs no Dash account and stores nothing',
  'POST /oauth/flight-rules/atlassian/token':
    'the Jira sign-in for flight-rules needs no Dash account and stores nothing',
  'POST /oauth/flight-rules/atlassian/refresh':
    'the Jira sign-in for flight-rules needs no Dash account and stores nothing',
  'POST /api/people/me/time-zone': 'the person’s own time zone',
  'GET /api/push/public-key': 'the deployment’s public key',
  'POST /api/push/subscriptions': 'the person’s own push channel',
  'DELETE /api/push/subscriptions': 'the person’s own push channel',
  'PUT /api/push/apns': 'the device’s own push channel',
  'DELETE /api/push/apns': 'the device’s own push channel',
  'GET /api/github/webhook':
    'the deployment’s GitHub App and its last delivery, the same in every workspace',
  'POST /api/claude-tokens': 'Claude tokens belong to the person',
  'DELETE /api/claude-tokens/:id': 'Claude tokens belong to the person',
  'DELETE /api/connections/github/link':
    'the person’s own linked account and their own runs, in every workspace',
  'GET /api/workspaces/mine': 'the person’s own memberships',
  'POST /api/workspaces': 'makes a new, empty workspace',
} satisfies Readonly<Record<string, string>>;

const agentKey =
  'an agent’s API key, whose service profile holds its workspace';
const benchKey = 'a bench’s API key, whose service profile holds its workspace';

/** Routes no person calls, each with what binds it to a workspace. */
export const machineRoutes = {
  'GET /api/agents/:reporterName/inbox': agentKey,
  'POST /api/agents/:reporterName/inbox/ack': agentKey,
  'POST /api/agents/:reporterName/mailbox': agentKey,
  'GET /api/agents/:reporterName/mailbox/answers': agentKey,
  'POST /api/agents/:reporterName/mailbox/answers/ack': agentKey,
  'GET /api/agents/:reporterName/mailbox/stops': agentKey,
  'POST /api/agents/:reporterName/mailbox/stops/ack': agentKey,
  'POST /api/agents/:reporterName/missions': agentKey,
  'GET /api/agents/:reporterName/missions/memory': agentKey,
  'GET /api/agents/:reporterName/presence': agentKey,
  'PUT /api/agents/:reporterName/presence': agentKey,
  'PUT /api/agents/:reporterName/artifacts/:sha256': agentKey,
  'POST /api/agents/:reporterName/heartbeats': agentKey,
  'POST /api/agents/:reporterName/heartbeats/batch': agentKey,
  'POST /api/agents/otlp/v1/metrics': agentKey,
  'GET /api/benches/:benchId/commands': benchKey,
  'POST /api/benches/:benchId/commands/results': benchKey,
  'GET /api/benches/:benchId/config': benchKey,
  'POST /api/benches/:benchId/info': benchKey,
  'POST /api/benches/:benchId/metrics': benchKey,
  'POST /api/benches/:benchId/harnesses': benchKey,
  'POST /api/benches/:benchId/processes': benchKey,
  'GET /api/benches/:benchId/tasks': benchKey,
  'GET /api/benches/:benchId/tasks/:taskId/images/:sha256': benchKey,
  'GET /api/benches/:benchId/tasks/:taskId/messages': benchKey,
  'POST /api/benches/:benchId/tasks/:taskId/messages/ack': benchKey,
  'POST /api/benches/:benchId/tasks/:taskId/claim': benchKey,
  'POST /api/benches/:benchId/tasks/:taskId/deltas': benchKey,
  'POST /api/benches/:benchId/tasks/:taskId/lease': benchKey,
  'POST /api/benches/:benchId/tasks/:taskId/result': benchKey,
  'PUT /api/benches/:benchId/tasks/:taskId/session-options': benchKey,
  'POST /api/benches/:benchId/tasks/:taskId/run-credentials': benchKey,
  'POST /api/benches/:benchId/tasks/:taskId/transcript': benchKey,
  'POST /api/benches/:benchId/tasks/:taskId/updates': benchKey,
  'POST /api/renderer/jobs/claim':
    'the renderer’s deployment-wide key; a job names its artifact version',
  'POST /api/renderer/jobs/:id/result':
    'the renderer’s deployment-wide key; a job names its artifact version',
  'GET /api/artifact-origin/versions/:versionId':
    'the artifact origin’s deployment-wide key; the web origin decides who reads',
  'POST /integrations/jira/webhooks/:hookId':
    'Jira’s signature under the hook’s secret; the hook’s record holds its workspace',
  'POST /integrations/jira/app/events':
    'Atlassian’s signed token; an install belongs to a site, not to a workspace',
  'POST /integrations/jira/app/token':
    'Atlassian’s signed token; an install belongs to a site, not to a workspace',
  'POST /integrations/jira/app/uninstall':
    'Atlassian’s signed token; an install belongs to a site, not to a workspace',
  'POST /integrations/github/webhooks':
    'GitHub’s signature; the installation’s connection holds its workspace',
} satisfies Readonly<Record<string, string>>;

const claudeTokenTests =
  'its answer names only the active workspace’s agents: claude-token-routes.test.ts';
const inviteTests =
  'the invite token is issued by one workspace: workspaces/__tests__/module.integration.test.ts';
const githubRedirectTests =
  'a redirect from GitHub, bound by signed state and the active workspace: connect-routes.test.ts';

/** Served routes the suite covers some other way than by a row in its table. */
export const coveredElsewhere = {
  'GET /events': 'the live event suite opens real streams',
  'PATCH /api/claude-tokens/:id': claudeTokenTests,
  'PUT /api/claude-tokens/:id/value': claudeTokenTests,
  'POST /api/workspaces/invites/preview': inviteTests,
  'POST /api/workspaces/invites/join': inviteTests,
  'GET /integrations/github/setup': githubRedirectTests,
  'GET /integrations/github/callback': githubRedirectTests,
  'GET /api/auth/*': 'the auth endpoints are listed one by one',
  'POST /api/auth/*': 'the auth endpoints are listed one by one',
  'PATCH /api/auth/*': 'the auth endpoints are listed one by one',
} satisfies Readonly<Record<string, string>>;

const ownSignIn = 'the person’s own sign-in, sessions or profile';
const ownDevices = 'the person’s own devices';

/** Better Auth's endpoints that return and change nothing of a workspace, by method and path under `/api/auth`. */
export const personalAuthEndpoints = {
  'GET /api/auth/account-info': ownSignIn,
  'GET /api/auth/delete-user/callback': ownSignIn,
  'GET /api/auth/error': ownSignIn,
  'GET /api/auth/list-accounts': ownSignIn,
  'GET /api/auth/list-sessions': ownSignIn,
  'GET /api/auth/ok': ownSignIn,
  'GET /api/auth/passkey/generate-authenticate-options': ownSignIn,
  'GET /api/auth/passkey/generate-register-options': ownSignIn,
  'GET /api/auth/passkey/list-user-passkeys': ownSignIn,
  'GET /api/auth/recovery-codes/status': ownSignIn,
  'GET /api/auth/reset-password/:token': ownSignIn,
  'GET /api/auth/setup/status': ownSignIn,
  'GET /api/auth/verify-email': ownSignIn,
  'GET /api/auth/callback/:id': ownSignIn,
  'POST /api/auth/callback/:id': ownSignIn,
  'GET /api/auth/get-session': ownSignIn,
  'POST /api/auth/get-session': ownSignIn,
  'POST /api/auth/appearance/update': ownSignIn,
  'POST /api/auth/change-email': ownSignIn,
  'POST /api/auth/change-password': ownSignIn,
  'POST /api/auth/delete-user': ownSignIn,
  'POST /api/auth/get-access-token': ownSignIn,
  'POST /api/auth/link-social': ownSignIn,
  'POST /api/auth/refresh-token': ownSignIn,
  'POST /api/auth/request-password-reset': ownSignIn,
  'POST /api/auth/revoke-other-sessions': ownSignIn,
  'POST /api/auth/revoke-session': ownSignIn,
  'POST /api/auth/revoke-sessions': ownSignIn,
  'POST /api/auth/send-verification-email': ownSignIn,
  'POST /api/auth/sign-in/email': ownSignIn,
  'POST /api/auth/sign-in/social': ownSignIn,
  'POST /api/auth/sign-out': ownSignIn,
  'POST /api/auth/sign-up/email': ownSignIn,
  'POST /api/auth/unlink-account': ownSignIn,
  'POST /api/auth/update-user': ownSignIn,
  'POST /api/auth/verify-password': ownSignIn,
  'POST /api/auth/passkey/delete-passkey': ownSignIn,
  'POST /api/auth/passkey/update-passkey': ownSignIn,
  'POST /api/auth/passkey/verify-authentication': ownSignIn,
  'POST /api/auth/passkey/verify-registration': ownSignIn,
  'POST /api/auth/recovery-codes/confirm': ownSignIn,
  'POST /api/auth/recovery-codes/generate': ownSignIn,
  'POST /api/auth/recovery/redeem': ownSignIn,
  'POST /api/auth/reset-password': ownSignIn,
  'GET /api/auth/device-tokens/list': ownDevices,
  'POST /api/auth/device-tokens/mint': ownDevices,
  'POST /api/auth/device-tokens/revoke': ownDevices,
  'POST /api/auth/device-tokens/sign-out': ownDevices,
  'POST /api/auth/device/code':
    'asks for a pairing code, which names nothing until a person approves it',
  'POST /api/auth/bench-pairing/key':
    'the device code a bench holds from its own pairing',
  'POST /api/auth/invites/begin': 'the invite token, issued by one workspace',
  'POST /api/auth/setup/begin':
    'makes the deployment’s first account, and is closed once one exists',
  'POST /api/auth/setup/check':
    'makes the deployment’s first account, and is closed once one exists',
} satisfies Readonly<Record<string, string>>;

/** A pairing code belongs to no workspace until it is approved, which the pairing suite calls from outside. */
export const pairingAuthEndpoints = {
  'POST /api/auth/bench-pairing/claim':
    'ties an unapproved code to the person, and no workspace holds it',
  'POST /api/auth/bench-pairing/approve':
    'binds the code to the caller’s active workspace; checked by the pairing suite',
  'POST /api/auth/bench-pairing/deny':
    'closes an unapproved code, which no workspace holds',
} satisfies Readonly<Record<string, string>>;
