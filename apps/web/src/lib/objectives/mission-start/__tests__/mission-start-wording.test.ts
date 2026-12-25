import { describe, expect, it } from 'vitest';
import { MissionStartWording } from '#lib/objectives/mission-start/mission-start-wording.ts';

describe('MissionStartWording.fix', () => {
  it.each([
    { benchUnassigned: true, href: '/settings/agents/goodie' },
    { benchUnassigned: false, href: '/settings/tasks' },
  ])(
    'sends a failing bench check with unassigned $benchUnassigned to $href',
    ({ benchUnassigned, href }) => {
      const fix = MissionStartWording.fix({
        check: 'bench',
        agentId: 'goodie',
        trackerUrl: 'https://github.com/orchard/sync/issues/41',
        provider: 'github',
        benchUnassigned,
      });

      expect(fix.href).toBe(href);
    },
  );
});
