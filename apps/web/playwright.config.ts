import { defineConfig, devices } from '@playwright/test';
import { StubProjects } from './src/routes/__tests__/support/projects/stub-projects.ts';

const shellPort = 4319;
const passkeyPort = 4320;
const stubPort = 4420;
const serviceAccountsPort = 4321;
const serviceAccountsStubPort = 4421;
const serviceAccountsWebUrl = `http://localhost:${serviceAccountsPort}`;
const serviceAccountsStubUrl = `http://localhost:${serviceAccountsStubPort}`;
const appearancePort = 4322;
const appearanceStubPort = 4422;
const appearanceWebUrl = `http://localhost:${appearancePort}`;
const appearanceStubUrl = `http://localhost:${appearanceStubPort}`;
const visualPort = 4323;
const visualStubPort = 4423;
const visualWebUrl = `http://localhost:${visualPort}`;
const visualStubUrl = `http://localhost:${visualStubPort}`;
const accountMenuPort = 4324;
const accountMenuStubPort = 4424;
const accountMenuWebUrl = `http://localhost:${accountMenuPort}`;
const accountMenuStubUrl = `http://localhost:${accountMenuStubPort}`;
const recoveryPort = 4325;
const recoveryStubPort = 4425;
const recoveryWebUrl = `http://localhost:${recoveryPort}`;
const recoveryStubUrl = `http://localhost:${recoveryStubPort}`;
const recoveryCodesPort = 4326;
const recoveryCodesStubPort = 4426;
const recoveryCodesWebUrl = `http://localhost:${recoveryCodesPort}`;
const recoveryCodesStubUrl = `http://localhost:${recoveryCodesStubPort}`;
const connectGithubPort = 4327;
const secondPasskeyPort = 4328;
const homePort = 4329;
const feedPort = 4330;
const objectivesPort = 4331;
const timeZonePort = 4332;
const needsYouPort = 4333;
const agentsPort = 4334;
const githubTabsPort = 4335;
const sinceYesterdayPort = 4336;
const briefingCardPort = 4337;
const watchedChecksPort = 4338;
const githubCiPort = 4339;
const githubCiFailuresPort = 4340;
const connectSettingsPort = 4341;
const orphansPort = 4343;
const benchSettingsPort = 4352;
const jiraSettingsPort = 4347;
const pairedProjects = {
  notifications: 4345,
  summaries: 4346,
  'agent-sprites': 4348,
};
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
    {
      name: 'service-accounts',
      testMatch: '**/service-accounts.e2e.test.ts',
      metadata: { missionControlUrl: serviceAccountsStubUrl },
      use: { ...devices['Desktop Chrome'], baseURL: serviceAccountsWebUrl },
    },
    {
      name: 'appearance',
      testMatch: '**/appearance.e2e.test.ts',
      metadata: { missionControlUrl: appearanceStubUrl },
      use: { ...devices['Desktop Chrome'], baseURL: appearanceWebUrl },
    },
    {
      name: 'visual',
      testMatch: '**/visual.e2e.test.ts',
      metadata: { missionControlUrl: visualStubUrl },
      use: { ...devices['Desktop Chrome'], baseURL: visualWebUrl },
    },
    {
      name: 'account-menu',
      testMatch: '**/account-menu.e2e.test.ts',
      metadata: { missionControlUrl: accountMenuStubUrl },
      use: { ...devices['Desktop Chrome'], baseURL: accountMenuWebUrl },
    },
    {
      name: 'recovery',
      testMatch: '**/recovery.e2e.test.ts',
      metadata: { missionControlUrl: recoveryStubUrl },
      use: { ...devices['Desktop Chrome'], baseURL: recoveryWebUrl },
    },
    {
      name: 'recovery-codes',
      testMatch: '**/recovery-codes.e2e.test.ts',
      metadata: { missionControlUrl: recoveryCodesStubUrl },
      use: { ...devices['Desktop Chrome'], baseURL: recoveryCodesWebUrl },
    },
    {
      name: 'connections',
      testMatch: '**/connect-github.e2e.test.ts',
      metadata: {
        missionControlUrl: `http://localhost:${connectGithubPort + 100}`,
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
        missionControlUrl: `http://localhost:${secondPasskeyPort + 100}`,
      },
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${secondPasskeyPort}`,
      },
    },
    StubProjects.of(
      'connect-github-settings',
      connectSettingsPort,
      connectSettingsPort + 100,
    ),
    StubProjects.of('jira-settings', jiraSettingsPort, jiraSettingsPort + 100),
    StubProjects.of('home', homePort, homePort + 100),
    StubProjects.of('briefing-card', briefingCardPort, briefingCardPort + 100),
    StubProjects.of('github-feed', feedPort, feedPort + 100),
    StubProjects.of('github-tabs', githubTabsPort, githubTabsPort + 100),
    StubProjects.of('objectives', objectivesPort, objectivesPort + 100),
    StubProjects.of('objective-orphans', orphansPort, orphansPort + 100),
    StubProjects.of('time-zone', timeZonePort, timeZonePort + 100),
    StubProjects.of('needs-you', needsYouPort, needsYouPort + 100),
    StubProjects.of('agents', agentsPort, agentsPort + 100),
    StubProjects.of(
      'since-yesterday',
      sinceYesterdayPort,
      sinceYesterdayPort + 100,
    ),
    StubProjects.of(
      'watched-checks',
      watchedChecksPort,
      watchedChecksPort + 100,
    ),
    StubProjects.of(
      'bench-settings',
      benchSettingsPort,
      benchSettingsPort + 100,
    ),
    StubProjects.of('github-ci', githubCiPort, githubCiPort + 100),
    StubProjects.of(
      'github-ci-failures',
      githubCiFailuresPort,
      githubCiFailuresPort + 100,
    ),
    ...Object.entries(pairedProjects).map(([name, port]) =>
      StubProjects.of(name, port, port + 100),
    ),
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
      url: serviceAccountsWebUrl,
      reuseExistingServer: false,
      env: {
        HOST: 'localhost',
        PORT: String(serviceAccountsPort),
        API_BASE_URL: serviceAccountsStubUrl,
      },
    },
    {
      command: `node src/routes/__tests__/support/serve-mission-control-stub.ts ${serviceAccountsStubPort} ${serviceAccountsWebUrl}`,
      url: `${serviceAccountsStubUrl}/api/auth/setup/status`,
      reuseExistingServer: false,
    },
    {
      command: 'node build',
      url: accountMenuWebUrl,
      reuseExistingServer: false,
      env: {
        HOST: 'localhost',
        PORT: String(accountMenuPort),
        API_BASE_URL: accountMenuStubUrl,
        APP_VERSION: 'v1.1.1',
        APP_COMMIT: '7615036f0c2b9a8e1d4f5a6b7c8d9e0f1a2b3c4d',
      },
    },
    {
      command: `node src/routes/__tests__/support/serve-mission-control-stub.ts ${accountMenuStubPort} ${accountMenuWebUrl}`,
      url: `${accountMenuStubUrl}/api/auth/setup/status`,
      reuseExistingServer: false,
    },
    ...StubProjects.servers([
      { port: appearancePort, stubPort: appearanceStubPort },
      { port: visualPort, stubPort: visualStubPort },
      { port: recoveryPort, stubPort: recoveryStubPort },
      { port: recoveryCodesPort, stubPort: recoveryCodesStubPort },
      { port: connectGithubPort, stubPort: connectGithubPort + 100 },
      { port: secondPasskeyPort, stubPort: secondPasskeyPort + 100 },
      { port: homePort, stubPort: homePort + 100 },
      { port: feedPort, stubPort: feedPort + 100 },
      { port: objectivesPort, stubPort: objectivesPort + 100 },
      { port: orphansPort, stubPort: orphansPort + 100 },
      { port: timeZonePort, stubPort: timeZonePort + 100 },
      { port: needsYouPort, stubPort: needsYouPort + 100 },
      { port: agentsPort, stubPort: agentsPort + 100 },
      { port: githubTabsPort, stubPort: githubTabsPort + 100 },
      { port: sinceYesterdayPort, stubPort: sinceYesterdayPort + 100 },
      { port: briefingCardPort, stubPort: briefingCardPort + 100 },
      { port: watchedChecksPort, stubPort: watchedChecksPort + 100 },
      { port: benchSettingsPort, stubPort: benchSettingsPort + 100 },
      { port: githubCiPort, stubPort: githubCiPort + 100 },
      { port: githubCiFailuresPort, stubPort: githubCiFailuresPort + 100 },
      { port: connectSettingsPort, stubPort: connectSettingsPort + 100 },
      { port: jiraSettingsPort, stubPort: jiraSettingsPort + 100 },
      ...StubProjects.paired(Object.values(pairedProjects)),
    ]),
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
