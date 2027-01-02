import { defineConfig, devices } from '@playwright/test';
import { E2eGroupConfig } from './src/routes/__tests__/support/projects/e2e-group-config.ts';
import { E2ePortOffset } from './src/routes/__tests__/support/projects/e2e-port-offset.ts';
import { baseStubProjects } from './src/routes/__tests__/support/projects/base-stub-projects.ts';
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

const suite = defineConfig({
  testDir: 'src',
  testMatch: '**/__tests__/*.e2e.test.ts',
  forbidOnly: Boolean(process.env['CI']),
  reporter: process.env['CI'] ? 'github' : 'list',
  projects: [
    {
      name: 'chromium',
      testIgnore: [
        '**/passkeys.e2e.test.ts',
        '**/workspace-settings.e2e.test.ts',
        '**/connection-controls.e2e.test.ts',
        '**/service-accounts.e2e.test.ts',
        '**/appearance.e2e.test.ts',
        '**/visual.e2e.test.ts',
        '**/account-menu.e2e.test.ts',
        '**/recovery.e2e.test.ts',
        '**/recovery-codes.e2e.test.ts',
        '**/connect-github.e2e.test.ts',
        '**/connect-github-settings.e2e.test.ts',
        '**/github-unlink.e2e.test.ts',
        '**/jira-settings.e2e.test.ts',
        '**/github-guests.e2e.test.ts',
        '**/jira-follows.e2e.test.ts',
        '**/jira-agent-access.e2e.test.ts',
        '**/github-follows.e2e.test.ts',
        '**/second-passkey.e2e.test.ts',
        '**/home.e2e.test.ts',
        '**/briefing-card.e2e.test.ts',
        '**/github-feed.e2e.test.ts',
        '**/github-tabs.e2e.test.ts',
        '**/objectives.e2e.test.ts',
        '**/objective-sync.e2e.test.ts',
        '**/objective-{orphans,detail,profile,mission,mission-chat,mission-window,mission-decision,mission-decisions,mission-unlisted,mission-initiative,mission-waves,mission-start,mission-bench,mission-host,mission-local-network,mission-tickets,mission-preparation,mission-repository,activity,notes,tabs,overview,overview-attention}.e2e.test.ts',
        '**/artifact-{frame,sheet,live}.e2e.test.ts',
        '**/artifacts.e2e.test.ts',
        '**/objectives-{page,progress,remembered-filter,filter,jira,collapse}.e2e.test.ts',
        '**/tracker-mappings.e2e.test.ts',
        '**/settings-phone.e2e.test.ts',
        '**/time-zone.e2e.test.ts',
        '**/needs-you.e2e.test.ts',
        '**/needs-you-agreement.e2e.test.ts',
        '**/needs-you-dismiss-request.e2e.test.ts',
        '**/needs-you-artifact-cards.e2e.test.ts',
        '**/question-{stack,answering,artifacts,closing,permission}.e2e.test.ts',
        '**/question-studio*.e2e.test.ts',
        '**/agents.e2e.test.ts',
        '**/agents-waiting.e2e.test.ts',
        '**/agents-subagent-order.e2e.test.ts',
        '**/since-yesterday.e2e.test.ts',
        '**/watched-checks.e2e.test.ts',
        '**/bench-settings.e2e.test.ts',
        '**/claude-token-settings.e2e.test.ts',
        '**/github-ci.e2e.test.ts',
        '**/github-ci-failures.e2e.test.ts',
        '**/notifications.e2e.test.ts',
        '**/summaries.e2e.test.ts',
        '**/mentions.e2e.test.ts',
        '**/needs-you-diagnostics.e2e.test.ts',
        '**/agent-sprites.e2e.test.ts',
        '**/home-agents.e2e.test.ts',
        '**/home-benches.e2e.test.ts',
        '**/pair{,-containers}.e2e.test.ts',
        '**/agent-usage.e2e.test.ts',
        '**/benches.e2e.test.ts',
        '**/bench-containers.e2e.test.ts',
        '**/bench-updates.e2e.test.ts',
        '**/bench-outdated-sessions.e2e.test.ts',
        '**/pull-view.e2e.test.ts',
        '**/pull-view-markdown.e2e.test.ts',
        '**/pull-view-panels.e2e.test.ts',
        '**/pull-view-picks.e2e.test.ts',
        '**/pull-view-picks-in-app.e2e.test.ts',
        '**/review-picks-spend.e2e.test.ts',
        '**/pull-view-tickets.e2e.test.ts',
        '**/pull-review.e2e.test.ts',
        '**/pull-review-hazards.e2e.test.ts',
        '**/review-queue*.e2e.test.ts',
        '**/review-bots.e2e.test.ts',
        '**/ticket-links.e2e.test.ts',
        '**/devices.e2e.test.ts',
        '**/tasks{,-local-network}.e2e.test.ts',
        '**/task-settings.e2e.test.ts',
        '**/task-chat{,-waiting,-options}.e2e.test.ts',
        '**/task-chat-{images,image-sending,artifacts}.e2e.test.ts',
        '**/objective-research.e2e.test.ts',
        '**/shell-sidebar{,-collapsed}.e2e.test.ts',
        '**/shell-width-sweep.e2e.test.ts',
        '**/agent-settings.e2e.test.ts',
        '**/agent-claude-tokens.e2e.test.ts',
        '**/agent-identity.e2e.test.ts',
        '**/workspace-menu.e2e.test.ts',
        '**/workspace-link.e2e.test.ts',
        '**/agents-notice.e2e.test.ts',
        '**/artifacts-notice.e2e.test.ts',
        '**/invite{,-session}.e2e.test.ts',
        '**/workspace-invites.e2e.test.ts',
        '**/workspace-budgets.e2e.test.ts',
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
    ...stubProjects.map(({ name, port, ...overrides }) => ({
      ...StubProjects.of(name, port),
      ...overrides,
    })),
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
        APPLE_APP_IDS: 'ABCDE12345.studio.doublel.dash',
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

const group = process.env['DASH_E2E_GROUP'];

export default group === undefined
  ? suite
  : E2eGroupConfig.narrow(
      suite,
      group.split(','),
      process.env['DASH_E2E_GROUP_REPORT'],
    );
