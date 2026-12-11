import { describe, expect, it } from 'vitest';
import { TwinEpicMissions } from '#lib/objectives/__tests__/support/twin-epic-missions.ts';

describe('MissionEpicMatch with epics numbered alike holding tickets', () => {
  it.each(['foreign-first', 'local-first'] as const)(
    'marks only the mission repository epic Now for a bare epicInFlight, listed %s',
    (order) => {
      const labels = TwinEpicMissions.labels(
        TwinEpicMissions.mission({ order, epicInFlight: '11' }),
      );

      expect(labels['local']).toBe('Now');
      expect(labels['foreign']).not.toBe('Now');
    },
  );

  it.each(['foreign-first', 'local-first'] as const)(
    'marks only the epic a qualified epicInFlight names Now, listed %s',
    (order) => {
      const labels = TwinEpicMissions.labels(
        TwinEpicMissions.mission({ order, epicInFlight: 'acme/api#11' }),
      );

      expect(labels['foreign']).toBe('Now');
      expect(labels['local']).not.toBe('Now');
    },
  );
});
