import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const expectedManifest = {
  app: {
    id: 'ari:cloud:ecosystem::app/7a3324dd-90fc-4c05-8f6a-9b6736bc5b98',
    runtime: { name: 'nodejs24.x' },
  },
  permissions: {
    scopes: [
      'read:app-system-token',
      'read:jira-user',
      'read:jira-work',
      'write:jira-work',
    ],
  },
  remotes: [
    {
      key: 'mission-control',
      baseUrl: 'https://dash.doublel.studio/mc',
      operations: ['storage', 'compute'],
      storage: { inScopeEUD: true },
    },
  ],
  modules: {
    trigger: [
      {
        key: 'app-changed',
        endpoint: 'app-events',
        events: ['avi:forge:installed:app', 'avi:forge:upgraded:app'],
      },
      {
        key: 'issue-changed',
        endpoint: 'app-events',
        events: [
          'avi:jira:created:issue',
          'avi:jira:updated:issue',
          'avi:jira:deleted:issue',
          'avi:jira:commented:issue',
          'avi:jira:deleted:comment',
        ],
      },
    ],
    scheduledTrigger: [
      { key: 'hourly-token', endpoint: 'app-token', interval: 'hour' },
    ],
    preUninstall: [{ key: 'before-uninstall', endpoint: 'app-uninstall' }],
    endpoint: [
      {
        key: 'app-events',
        remote: 'mission-control',
        route: { path: '/integrations/jira/app/events' },
        auth: { appSystemToken: { enabled: true } },
      },
      {
        key: 'app-token',
        remote: 'mission-control',
        route: { path: '/integrations/jira/app/token' },
        auth: { appSystemToken: { enabled: true } },
      },
      {
        key: 'app-uninstall',
        remote: 'mission-control',
        route: { path: '/integrations/jira/app/uninstall' },
        auth: { appSystemToken: { enabled: true } },
      },
    ],
  },
};

describe('the Jira app manifest', () => {
  it('asks for, sends and reaches exactly what is listed here', () => {
    const manifest: unknown = parse(
      readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8'),
    );

    expect(manifest).toStrictEqual(expectedManifest);
  });
});
