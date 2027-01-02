import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import type { MissionReadinessCheck } from '#lib/api/objective-missions/objective-mission-contracts.ts';
import MissionReadinessRow from '#lib/objectives-ui/mission-start/MissionReadinessRow.svelte';
import { MissionStartWording } from '#lib/objectives/mission-start/mission-start-wording.ts';

class Drawn {
  static row(id: string, status: MissionReadinessCheck['status']): string {
    return render(MissionReadinessRow, {
      props: {
        row: { id, check: { id, status, detail: null } },
        fix: MissionStartWording.fix({
          check: id,
          agentId: 'goodie',
          trackerUrl: 'https://github.com/orchard/sync/issues/41',
          provider: 'github',
          benchUnassigned: false,
        }),
        timeZone: 'UTC',
        host: { confirmed: false, checking: false, confirm: () => undefined },
        bench: { benches: null, picked: '', pick: () => undefined },
        preparation: null,
        repository: {
          workspaceId: null,
          repositories: ['orchard/app'],
          suggested: [],
          picked: '',
          pick: () => undefined,
        },
      },
    }).body;
  }
}

describe('MissionReadinessRow', () => {
  it.each([
    { id: 'github', drawn: true },
    { id: 'claude', drawn: false },
  ])('draws the repository list in $id: $drawn', ({ id, drawn }) => {
    expect(Drawn.row(id, 'pass').includes('name="repository"')).toBe(drawn);
  });

  it.each([
    { id: 'jira', status: 'warn', linked: true },
    { id: 'jira', status: 'fail', linked: true },
    { id: 'jira', status: 'pass', linked: false },
    { id: 'github', status: 'warn', linked: false },
    { id: 'github', status: 'fail', linked: true },
    { id: 'quota', status: 'fail', linked: false },
  ] as const)(
    'links a fix for $id on $status: $linked',
    ({ id, status, linked }) => {
      expect(Drawn.row(id, status).includes('<a ')).toBe(linked);
    },
  );
});
