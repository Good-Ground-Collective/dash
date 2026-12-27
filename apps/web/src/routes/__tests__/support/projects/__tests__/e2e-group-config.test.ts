import { describe, expect, it } from 'vitest';
import { E2eGroupConfig } from '#support/projects/e2e-group-config.ts';
import {
  E2eUnclaimedServerError,
  E2eUnknownProjectError,
  E2eUnmatchedServerError,
} from '#support/projects/e2e-group-errors.ts';

class SuiteFixture {
  static server(url: string) {
    return { command: `serve ${url}`, url };
  }
}

const shell = SuiteFixture.server('http://127.0.0.1:4319');
const web = SuiteFixture.server('http://localhost:4320');
const stub = SuiteFixture.server('http://localhost:4420/api/auth/setup/status');

const config = {
  reporter: 'github',
  projects: [
    { name: 'chromium', use: { baseURL: 'http://127.0.0.1:4319' } },
    {
      name: 'passkeys',
      metadata: { missionControlUrl: 'http://localhost:4420', live: false },
      use: { baseURL: 'http://localhost:4320' },
    },
  ],
  webServer: [shell, web, stub],
};

describe('E2eGroupConfig', () => {
  it('keeps only the named projects and the servers they run against', () => {
    const narrowed = E2eGroupConfig.narrow(config, ['passkeys']);

    expect(narrowed.projects?.map(({ name }) => name)).toEqual(['passkeys']);
    expect(narrowed.webServer).toEqual([web, stub]);
    expect(narrowed.reporter).toBe('github');
    expect(E2eGroupConfig.narrow(config, ['chromium']).webServer).toEqual([
      shell,
    ]);
  });

  it('adds a JSON report beside the reporter when a report file is given', () => {
    expect(
      E2eGroupConfig.narrow(config, ['chromium'], '/tmp/run.json').reporter,
    ).toEqual([['github'], ['json', { outputFile: '/tmp/run.json' }]]);
  });

  it('needs no server for a live Mission Control', () => {
    const live = {
      projects: [
        {
          name: 'passkeys',
          metadata: {
            missionControlUrl: 'https://mission.example.com',
            live: true,
          },
          use: { baseURL: 'http://localhost:4320' },
        },
      ],
      webServer: [web],
    };

    expect(E2eGroupConfig.narrow(live, ['passkeys']).webServer).toEqual([web]);
  });
});

describe('E2eGroupConfig mismatches', () => {
  it.each([
    ['its web server', [shell, stub]],
    ['its stub', [shell, web]],
  ])('fails when a project is missing %s', (_, webServer) => {
    expect(() =>
      E2eGroupConfig.narrow({ ...config, webServer }, ['chromium']),
    ).toThrow(E2eUnmatchedServerError);
  });

  it('fails when no project points at a server', () => {
    expect(() =>
      E2eGroupConfig.narrow(
        {
          ...config,
          webServer: [
            shell,
            web,
            stub,
            SuiteFixture.server('http://localhost:4999'),
          ],
        },
        ['chromium'],
      ),
    ).toThrow(E2eUnclaimedServerError);
  });

  it('fails when a group names a project the config does not have', () => {
    expect(() => E2eGroupConfig.narrow(config, ['absent'])).toThrow(
      E2eUnknownProjectError,
    );
  });
});
