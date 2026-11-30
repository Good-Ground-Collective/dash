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
const connectGithubStubPort = 4427;
const secondPasskeyPort = 4328;
const secondPasskeyStubPort = 4428;
const homePort = 4329;
const homeStubPort = 4429;
const feedPort = 4330;
const feedStubPort = 4430;
const objectivesPort = 4331;
const objectivesStubPort = 4431;
const timeZonePort = 4332;
const timeZoneStubPort = 4432;
const needsYouPort = 4333;
const needsYouStubPort = 4433;
const agentsPort = 4334;
const agentsStubPort = 4434;
const githubTabsPort = 4335;
const githubTabsStubPort = 4435;
const sinceYesterdayPort = 4336;
const sinceYesterdayStubPort = 4436;
const briefingCardPort = 4337;
const briefingCardStubPort = 4437;
const watchedChecksPort = 4338;
const watchedChecksStubPort = 4438;
const githubCiPort = 4339;
const githubCiStubPort = 4439;
const githubCiFailuresPort = 4340;
const githubCiFailuresStubPort = 4440;
const connectSettingsPort = 4341;
const connectSettingsStubPort = 4441;
const orphansPort = 4343;
const benchSettingsPort = 4352;
const benchSettingsStubPort = 4452;
const jiraSettingsPort = 4347;
const jiraSettingsStubPort = 4447;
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
        missionControlUrl: `http://localhost:${connectGithubStubPort}`,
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
        missionControlUrl: `http://localhost:${secondPasskeyStubPort}`,
      },
      use: {
        ...devices['Desktop Chrome'],
        baseURL: `http://localhost:${secondPasskeyPort}`,
      },
    },
    StubProjects.of(
      'connect-github-settings',
      connectSettingsPort,
      connectSettingsStubPort,
    ),
    StubProjects.of('jira-settings', jiraSettingsPort, jiraSettingsStubPort),
    StubProjects.of('home', homePort, homeStubPort),
    StubProjects.of('briefing-card', briefingCardPort, briefingCardStubPort),
    StubProjects.of('github-feed', feedPort, feedStubPort),
    StubProjects.of('github-tabs', githubTabsPort, githubTabsStubPort),
    StubProjects.of('objectives', objectivesPort, objectivesStubPort),
    StubProjects.of('objective-orphans', orphansPort, orphansPort + 100),
    StubProjects.of('time-zone', timeZonePort, timeZoneStubPort),
    StubProjects.of('needs-you', needsYouPort, needsYouStubPort),
    StubProjects.of('agents', agentsPort, agentsStubPort),
    StubProjects.of(
      'since-yesterday',
      sinceYesterdayPort,
      sinceYesterdayStubPort,
    ),
    StubProjects.of('watched-checks', watchedChecksPort, watchedChecksStubPort),
    StubProjects.of('bench-settings', benchSettingsPort, benchSettingsStubPort),
    StubProjects.of('github-ci', githubCiPort, githubCiStubPort),
    StubProjects.of(
      'github-ci-failures',
      githubCiFailuresPort,
      githubCiFailuresStubPort,
    ),
    StubProjects.of('notifications', 4345, 4445),
    StubProjects.of('summaries', 4346, 4446),
    StubProjects.of('agent-sprites', 4348, 4448),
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
      { port: connectGithubPort, stubPort: connectGithubStubPort },
      { port: secondPasskeyPort, stubPort: secondPasskeyStubPort },
      { port: homePort, stubPort: homeStubPort },
      { port: feedPort, stubPort: feedStubPort },
      { port: objectivesPort, stubPort: objectivesStubPort },
      { port: orphansPort, stubPort: orphansPort + 100 },
      { port: timeZonePort, stubPort: timeZoneStubPort },
      { port: needsYouPort, stubPort: needsYouStubPort },
      { port: agentsPort, stubPort: agentsStubPort },
      { port: githubTabsPort, stubPort: githubTabsStubPort },
      { port: sinceYesterdayPort, stubPort: sinceYesterdayStubPort },
      { port: briefingCardPort, stubPort: briefingCardStubPort },
      { port: watchedChecksPort, stubPort: watchedChecksStubPort },
      { port: benchSettingsPort, stubPort: benchSettingsStubPort },
      { port: githubCiPort, stubPort: githubCiStubPort },
      { port: githubCiFailuresPort, stubPort: githubCiFailuresStubPort },
      { port: connectSettingsPort, stubPort: connectSettingsStubPort },
      { port: jiraSettingsPort, stubPort: jiraSettingsStubPort },
      ...StubProjects.paired([4345, 4346, 4348]),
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
