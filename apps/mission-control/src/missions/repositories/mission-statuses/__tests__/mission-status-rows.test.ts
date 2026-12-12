import { describe, expect, it } from 'vitest';

import { MissionStatusFixtures } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { MissionStatusRows } from '#src/missions/repositories/mission-statuses/mission-status-rows.ts';
import type { missionStatusTable } from '#src/missions/repositories/mission-statuses/mission-statuses-table.ts';

type Row = typeof missionStatusTable.$inferSelect;

const detail = 'has no single local clone: /Users/a/x, /Users/a/y';

class RowBuilder {
  static row(message: Row['message']): Row {
    return {
      id: '00000000-0000-4000-8000-000000000001',
      ownerUserId: '00000000-0000-4000-8000-0000000000c0',
      reportedBy: 'desk-bench',
      repository: 'example/widgets',
      scopeKind: 'epic',
      scopeId: '662',
      sessionId: MissionStatusFixtures.SESSION,
      harness: 'claude-code',
      message,
      emittedAt: new Date('2026-12-05T10:00:00Z'),
      receivedAt: new Date('2026-12-05T10:00:01Z'),
    };
  }

  static withDetail(): Row['message'] {
    const message = MissionStatusFixtures.message();
    const [first] = message.payload.status.startable;
    const reason = { code: 'repository-ambiguous-clone', detail };

    return {
      ...message,
      payload: {
        ...message.payload,
        status: {
          ...message.payload.status,
          startable: [{ ...first!, reasons: [reason] }],
        },
      },
    };
  }
}

describe('MissionStatusRows', () => {
  it('reads back a stored path in a reason detail as a placeholder', () => {
    const record = MissionStatusRows.record(
      RowBuilder.row(RowBuilder.withDetail()),
    );

    expect(record.message.payload.status.startable[0]?.reasons[0]?.detail).toBe(
      'has no single local clone: [local path], [local path]',
    );
  });

  it('reads a message without repositories or a run', () => {
    const message = MissionStatusFixtures.message();
    const {
      repositories: _repositories,
      run: _run,
      ...status
    } = {
      ...message.payload.status,
      repositories: undefined,
      run: undefined,
    };
    const record = MissionStatusRows.record(
      RowBuilder.row({
        ...message,
        payload: { ...message.payload, status },
      }),
    );

    expect(record.message.payload.status.repositories).toBeUndefined();
    expect(record.message.payload.status.run).toBeUndefined();
    expect(record.message.payload.status.startable).toHaveLength(1);
  });
});
