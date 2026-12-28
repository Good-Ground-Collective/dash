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
