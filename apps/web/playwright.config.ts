import { defineConfig, devices } from '@playwright/test';
import { E2ePortOffset } from './src/routes/__tests__/support/projects/e2e-port-offset.ts';
import { StubProjects } from './src/routes/__tests__/support/projects/stub-projects.ts';

const baseSingles = {
  shell: 4319,
  passkey: 4320,
  stub: 4420,
  connectGithub: 4327,
  secondPasskey: 4328,
};
const baseServiceAccounts = { name: 'service-accounts', port: 4321 };
const baseAccountMenu = { name: 'account-menu', port: 4324 };
const basePairedUiProjects = [
  baseServiceAccounts,
  { name: 'appearance', port: 4322 },
  { name: 'visual', port: 4323 },
  baseAccountMenu,
  { name: 'recovery', port: 4325 },
  { name: 'recovery-codes', port: 4326 },
];
const baseStubProjects = [
  { name: 'connect-github-settings', port: 4341 },
  { name: 'jira-settings', port: 4347 },
  { name: 'github-guests', port: 4380 },
  { name: 'jira-follows', port: 4358 },
  { name: 'github-follows', port: 4364 },
  { name: 'home', port: 4329 },
  { name: 'briefing-card', port: 4337 },
  { name: 'github-feed', port: 4330 },
  { name: 'github-tabs', port: 4335 },
  { name: 'objectives', port: 4331 },
  { name: 'objective-orphans', port: 4343 },
  { name: 'objectives-page', port: 4363 },
  { name: 'objective-detail', port: 4403 },
  { name: 'objective-mission', port: 4404 },
  { name: 'objectives-progress', port: 4382 },
  { name: 'objectives-remembered-filter', port: 4365 },
  { name: 'objectives-filter', port: 4367 },
  { name: 'objectives-jira', port: 4368 },
  { name: 'status-mapping', port: 4381 },
  { name: 'settings-phone', port: 4366 },
  { name: 'time-zone', port: 4332 },
  { name: 'needs-you', port: 4333 },
  { name: 'needs-you-agreement', port: 4357 },
  { name: 'question-stack', port: 4342 },
  { name: 'question-answering', port: 4402 },
  { name: 'agents', port: 4334 },
  { name: 'agents-waiting', port: 4401 },
  { name: 'since-yesterday', port: 4336 },
  { name: 'watched-checks', port: 4338 },
  { name: 'bench-settings', port: 4352 },
  { name: 'github-ci', port: 4339 },
  { name: 'github-ci-failures', port: 4340 },
  { name: 'notifications', port: 4345 },
  { name: 'summaries', port: 4346 },
  { name: 'away', port: 4400 },
  { name: 'mentions', port: 4383 },
  { name: 'needs-you-diagnostics', port: 4396 },
  { name: 'agent-sprites', port: 4348 },
  { name: 'home-agents', port: 4356 },
  { name: 'home-benches', port: 4369 },
  { name: 'pair', port: 4351 },
  { name: 'agent-usage', port: 4353 },
  { name: 'benches', port: 4354 },
  { name: 'bench-updates', port: 4355 },
  { name: 'pull-view', port: 4384 },
  { name: 'pull-view-markdown', port: 4390 },
  { name: 'pull-view-panels', port: 4392 },
  { name: 'pull-view-picks', port: 4398 },
  { name: 'pull-view-picks-in-app', port: 4397 },
  { name: 'review-picks-spend', port: 4399 },
  { name: 'pull-view-tickets', port: 4393 },
  { name: 'pull-review', port: 4394 },
  { name: 'pull-review-hazards', port: 4395 },
  { name: 'review-queue', port: 4385 },
  { name: 'review-queue-snooze', port: 4386 },
  { name: 'review-queue-swipe', port: 4387 },
  { name: 'review-queue-dependency-updates', port: 4388 },
  { name: 'review-bots', port: 4389 },
  { name: 'ticket-links', port: 4391 },
];
const basePorts = [
  ...Object.values(baseSingles),
  ...[...basePairedUiProjects, ...baseStubProjects].flatMap(({ port }) => [
    port,
    StubProjects.stubPortOf(port),
  ]),
];

const portOffset = E2ePortOffset.resolve({
  basePorts,
  explicitOffset: process.env['DASH_E2E_PORT_OFFSET'],
  ci: Boolean(process.env['CI']),
  workspacePath: import.meta.dirname,
});
const shellPort = E2ePortOffset.shiftPort(portOffset, baseSingles.shell);
const passkeyPort = E2ePortOffset.shiftPort(portOffset, baseSingles.passkey);
const stubPort = E2ePortOffset.shiftPort(portOffset, baseSingles.stub);
const connectGithubPort = E2ePortOffset.shiftPort(
  portOffset,
  baseSingles.connectGithub,
);
const secondPasskeyPort = E2ePortOffset.shiftPort(
  portOffset,
  baseSingles.secondPasskey,
);
const serviceAccounts = E2ePortOffset.shiftProject(
  portOffset,
  baseServiceAccounts,
);
const accountMenu = E2ePortOffset.shiftProject(portOffset, baseAccountMenu);
const pairedUiProjects = basePairedUiProjects.map((project) =>
  E2ePortOffset.shiftProject(portOffset, project),
);
const stubProjects = baseStubProjects.map((project) =>
  E2ePortOffset.shiftProject(portOffset, project),
);
const passkeyWebUrl = `http://localhost:${passkeyPort}`;
const liveMissionControl = process.env['DASH_E2E_API_BASE_URL'];
const passkeyApiBaseUrl = liveMissionControl ?? `http://localhost:${stubPort}`;
const setupToken = process.env['DASH_E2E_SETUP_TOKEN'] ?? 'stub-setup-token';

export default defineConfig({
  testDir: 'src',
  testMatch: '**/__tests__/*.e2e.test.ts',
  forbidOnly: Boolean(process.env['CI']),
  reporter: process.env['CI'] ? 'github' : 'list',
  projects: [
    {
      name: 'chromium',
      testIgnore: [
        '**/passkeys.e2e.test.ts',
        '**/service-accounts.e2e.test.ts',
        '**/appearance.e2e.test.ts',
        '**/visual.e2e.test.ts',
        '**/account-menu.e2e.test.ts',
        '**/recovery.e2e.test.ts',
        '**/recovery-codes.e2e.test.ts',
        '**/connect-github.e2e.test.ts',
        '**/connect-github-settings.e2e.test.ts',
        '**/jira-settings.e2e.test.ts',
        '**/github-guests.e2e.test.ts',
        '**/jira-follows.e2e.test.ts',
        '**/github-follows.e2e.test.ts',
        '**/second-passkey.e2e.test.ts',
        '**/home.e2e.test.ts',
        '**/briefing-card.e2e.test.ts',
        '**/github-feed.e2e.test.ts',
        '**/github-tabs.e2e.test.ts',
        '**/objectives.e2e.test.ts',
        '**/objective-{orphans,detail,mission}.e2e.test.ts',
        '**/objectives-{page,progress}.e2e.test.ts',
        '**/objectives-remembered-filter.e2e.test.ts',
        '**/objectives-{filter,jira}.e2e.test.ts',
        '**/status-mapping.e2e.test.ts',
        '**/settings-phone.e2e.test.ts',
        '**/time-zone.e2e.test.ts',
        '**/needs-you.e2e.test.ts',
        '**/needs-you-agreement.e2e.test.ts',
        '**/question-{stack,answering}.e2e.test.ts',
        '**/agents.e2e.test.ts',
        '**/agents-waiting.e2e.test.ts',
        '**/since-yesterday.e2e.test.ts',
        '**/watched-checks.e2e.test.ts',
        '**/bench-settings.e2e.test.ts',
        '**/github-ci.e2e.test.ts',
        '**/github-ci-failures.e2e.test.ts',
        '**/notifications.e2e.test.ts',
        '**/summaries.e2e.test.ts',
        '**/away.e2e.test.ts',
        '**/mentions.e2e.test.ts',
        '**/needs-you-diagnostics.e2e.test.ts',
        '**/agent-sprites.e2e.test.ts',
        '**/home-agents.e2e.test.ts',
        '**/home-benches.e2e.test.ts',
        '**/pair.e2e.test.ts',
        '**/agent-usage.e2e.test.ts',
        '**/benches.e2e.test.ts',
        '**/bench-updates.e2e.test.ts',
        '**/pull-view.e2e.test.ts',
        '**/pull-view-markdown.e2e.test.ts',
        '**/pull-view-panels.e2e.test.ts',
        '**/pull-view-picks.e2e.test.ts',
        '**/pull-view-picks-in-app.e2e.test.ts',
        '**/review-picks-spend.e2e.test.ts',
        '**/pull-view-tickets.e2e.test.ts',
        '**/pull-review.e2e.test.ts',
        '**/pull-review-hazards.e2e.test.ts',
        '**/review-queue.e2e.test.ts',
        '**/review-queue-snooze.e2e.test.ts',
        '**/review-queue-swipe.e2e.test.ts',
        '**/review-queue-dependency-updates.e2e.test.ts',
        '**/review-bots.e2e.test.ts',
        '**/ticket-links.e2e.test.ts',
      ],
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://127.0.0.1:${shellPort}`,
      },
    },
    {
      name: 'passkeys',
      testMatch: '**/passkeys.e2e.test.ts',
      metadata: {
        missionControlUrl: passkeyApiBaseUrl,
        setupToken,
        live: liveMissionControl !== undefined,
      },
      use: { ...devices['Desktop Chrome'], baseURL: passkeyWebUrl },
    },
    ...pairedUiProjects.map(({ name, port }) => StubProjects.of(name, port)),
    {
      name: 'connections',
      testMatch: '**/connect-github.e2e.test.ts',
      metadata: {
        missionControlUrl: `http://localhost:${StubProjects.stubPortOf(connectGithubPort)}`,
      },
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${connectGithubPort}`,
      },
    },
    {
      name: 'second-passkey',
      testMatch: '**/second-passkey.e2e.test.ts',
      metadata: {
        missionControlUrl: `http://localhost:${StubProjects.stubPortOf(secondPasskeyPort)}`,
      },
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${secondPasskeyPort}`,
      },
    },
    ...stubProjects.map(({ name, port }) => StubProjects.of(name, port)),
  ],
  webServer: [
    {
      command: 'node build',
      url: `http://127.0.0.1:${shellPort}`,
      reuseExistingServer: false,
      env: {
        HOST: '127.0.0.1',
        PORT: String(shellPort),
        API_BASE_URL: 'http://127.0.0.1:59999',
      },
    },
    {
      command: 'node build',
      url: passkeyWebUrl,
      reuseExistingServer: false,
      env: {
        HOST: 'localhost',
        PORT: String(passkeyPort),
        API_BASE_URL: passkeyApiBaseUrl,
      },
    },
    {
      command: 'node build',
      url: StubProjects.webUrl(serviceAccounts.port),
      reuseExistingServer: false,
      env: {
        HOST: 'localhost',
        PORT: String(serviceAccounts.port),
        API_BASE_URL: StubProjects.stubUrl(serviceAccounts.port),
      },
    },
    StubProjects.stubServer(serviceAccounts.port),
    {
      command: 'node build',
      url: StubProjects.webUrl(accountMenu.port),
      reuseExistingServer: false,
      env: {
        HOST: 'localhost',
        PORT: String(accountMenu.port),
        API_BASE_URL: StubProjects.stubUrl(accountMenu.port),
        APP_VERSION: 'v1.1.1',
        APP_COMMIT: '7615036f0c2b9a8e1d4f5a6b7c8d9e0f1a2b3c4d',
      },
    },
    StubProjects.stubServer(accountMenu.port),
    ...StubProjects.servers(
      StubProjects.paired([
        ...pairedUiProjects.filter(
          ({ name }) =>
            name !== baseServiceAccounts.name && name !== baseAccountMenu.name,
        ),
        { port: connectGithubPort },
        { port: secondPasskeyPort },
        ...stubProjects,
      ]),
    ),
    ...(liveMissionControl === undefined
      ? [
          {
            command: `node src/routes/__tests__/support/serve-mission-control-stub.ts ${stubPort} ${passkeyWebUrl}`,
            url: `http://localhost:${stubPort}/api/auth/setup/status`,
            reuseExistingServer: false,
          },
        ]
      : []),
  ],
});
