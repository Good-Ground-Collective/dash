import { describe, expect, it } from 'vitest';
import { MissionStartWording } from '#lib/objectives/mission-start/mission-start-wording.ts';

describe('MissionStartWording.fix', () => {
  it.each([
    { benchUnassigned: true, href: '/settings/agents/goodie' },
    { benchUnassigned: false, href: '/settings/tasks' },
  ])(
    'sends a failing bench or host check with unassigned $benchUnassigned to $href',
    ({ benchUnassigned, href }) => {
      const [bench, host] = (['bench', 'host'] as const).map((check) =>
        MissionStartWording.fix({
          check,
          agentId: 'goodie',
          trackerUrl: 'https://github.com/orchard/sync/issues/41',
          provider: 'github',
          benchUnassigned,
        }),
      );

      expect(bench?.href).toBe(href);
      expect(host).toEqual(bench);
    },
  );
});

describe('MissionStartWording.fix for other checks', () => {
  const fixOf = (check: string) =>
    MissionStartWording.fix({
      check,
      agentId: 'goodie',
      trackerUrl: 'https://orchard.atlassian.net/browse/SYNC-1',
      provider: 'jira',
      benchUnassigned: false,
    });

  it('sends a Jira check to Jira settings, on a warning too', () => {
    expect(fixOf('jira')).toEqual({
      label: 'Jira settings',
      href: '/settings/integrations/jira',
      external: false,
      onWarning: true,
    });
  });

  it.each(['quota', 'constructor', '__proto__'])(
    'has none for the unknown check %s',
    (check) => {
      expect(fixOf(check)).toBeNull();
    },
  );
});

describe('MissionStartWording.checkText', () => {
  it.each([
    {
      id: 'jira',
      status: 'pass',
      detail: null,
      text: 'The agent can work in Jira',
    },
    { id: 'jira', status: 'warn', detail: null, text: 'Jira' },
    { id: 'github', status: 'fail', detail: '', text: 'GitHub' },
    {
      id: 'quota',
      status: 'warn',
      detail: 'The quota is spent.',
      text: 'The quota is spent.',
    },
    {
      id: 'jira-permission',
      status: 'warn',
      detail: null,
      text: 'Jira permission',
    },
    { id: 'constructor', status: 'warn', detail: null, text: 'Constructor' },
    { id: '__proto__', status: 'warn', detail: null, text: 'Proto' },
    { id: '', status: 'warn', detail: null, text: 'Unnamed check' },
    { id: 'toString', status: 'warn', detail: '', text: 'ToString' },
  ] as const)(
    'writes $text for a $status $id with detail $detail',
    ({ id, status, detail, text }) => {
      expect(MissionStartWording.checkText({ id, status, detail }, 'UTC')).toBe(
        text,
      );
    },
  );
});
