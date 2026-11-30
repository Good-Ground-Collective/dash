import { defineConfig, devices } from '@playwright/test';
import { E2ePortOffset } from './src/routes/__tests__/support/projects/e2e-port-offset.ts';
import { StubProjects } from './src/routes/__tests__/support/projects/stub-projects.ts';

const portOffset = E2ePortOffset.resolve({
  explicitOffset: process.env['DASH_E2E_PORT_OFFSET'],
  ci: Boolean(process.env['CI']),
  workspacePath: import.meta.dirname,
});

const shellPort = 4319 + portOffset;
const passkeyPort = 4320 + portOffset;
const stubPort = 4420 + portOffset;
const serviceAccounts = { name: 'service-accounts', port: 4321 + portOffset };
const accountMenu = { name: 'account-menu', port: 4324 + portOffset };
const pairedUiProjects = [
  serviceAccounts,
  { name: 'appearance', port: 4322 + portOffset },
  { name: 'visual', port: 4323 + portOffset },
  accountMenu,
  { name: 'recovery', port: 4325 + portOffset },
  { name: 'recovery-codes', port: 4326 + portOffset },
];
const connectGithubPort = 4327 + portOffset;
const secondPasskeyPort = 4328 + portOffset;
const stubProjects = [
  { name: 'connect-github-settings', port: 4341 + portOffset },
  { name: 'jira-settings', port: 4347 + portOffset },
  { name: 'home', port: 4329 + portOffset },
  { name: 'briefing-card', port: 4337 + portOffset },
  { name: 'github-feed', port: 4330 + portOffset },
  { name: 'github-tabs', port: 4335 + portOffset },
  { name: 'objectives', port: 4331 + portOffset },
  { name: 'objective-orphans', port: 4343 + portOffset },
  { name: 'time-zone', port: 4332 + portOffset },
  { name: 'needs-you', port: 4333 + portOffset },
  { name: 'agents', port: 4334 + portOffset },
  { name: 'since-yesterday', port: 4336 + portOffset },
  { name: 'watched-checks', port: 4338 + portOffset },
  { name: 'bench-settings', port: 4352 + portOffset },
  { name: 'github-ci', port: 4339 + portOffset },
  { name: 'github-ci-failures', port: 4340 + portOffset },
  { name: 'notifications', port: 4345 + portOffset },
  { name: 'summaries', port: 4346 + portOffset },
  { name: 'agent-sprites', port: 4348 + portOffset },
  { name: 'pair', port: 4351 + portOffset },
  { name: 'agent-usage', port: 4353 + portOffset },
];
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
        '**/second-passkey.e2e.test.ts',
        '**/home.e2e.test.ts',
        '**/briefing-card.e2e.test.ts',
        '**/github-feed.e2e.test.ts',
        '**/github-tabs.e2e.test.ts',
        '**/objectives.e2e.test.ts',
        '**/objective-orphans.e2e.test.ts',
        '**/time-zone.e2e.test.ts',
        '**/needs-you.e2e.test.ts',
        '**/agents.e2e.test.ts',
        '**/since-yesterday.e2e.test.ts',
        '**/watched-checks.e2e.test.ts',
        '**/bench-settings.e2e.test.ts',
        '**/github-ci.e2e.test.ts',
        '**/github-ci-failures.e2e.test.ts',
        '**/notifications.e2e.test.ts',
        '**/summaries.e2e.test.ts',
        '**/agent-sprites.e2e.test.ts',
        '**/pair.e2e.test.ts',
        '**/agent-usage.e2e.test.ts',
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
          (project) => project !== serviceAccounts && project !== accountMenu,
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
