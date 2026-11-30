import { describe, expect, it } from 'vitest';

import {
  FollowUpObjectiveRefreshRun,
  type ObjectiveRead,
  type ObjectiveReadStarter,
} from '#src/objectives/services/objective-refresh-run/objective-refresh-run.ts';

class FakeReads implements ObjectiveReadStarter {
  readonly started: string[] = [];
  readonly order: string[] = [];
  settledCount = 0;
  private readonly existing: { workflowID: string; status: string } | null;

  constructor(props: {
    existing: { workflowID: string; status: string } | null;
  }) {
    this.existing = props.existing;
  }

  async untilReadable(): Promise<void> {
    this.order.push('untilReadable');
  }

  async start(props: { workflowID: string }): Promise<ObjectiveRead> {
    const existing = this.started.length === 0 ? this.existing : null;
    this.started.push(props.workflowID);
    this.order.push(`start ${props.workflowID}`);
    const workflowID = existing?.workflowID ?? props.workflowID;
    const status = existing?.status ?? 'ENQUEUED';
    return {
      workflowID,
      status: async () => status,
      settled: async () => {
        this.settledCount += 1;
        this.order.push('settled');
      },
    };
  }
}

describe('FollowUpObjectiveRefreshRun', () => {
  const run = new FollowUpObjectiveRefreshRun();

  it('starts one read when no other read holds the connection', async () => {
    const reads = new FakeReads({ existing: null });

    await run.run({ refreshId: 'refresh', reads });

    expect(reads.started).toEqual(['refresh-read-1']);
    expect(reads.order).toEqual(['untilReadable', 'start refresh-read-1']);
  });

  it('waits until the connection may be read again before the one more read', async () => {
    const reads = new FakeReads({
      existing: { workflowID: 'earlier', status: 'PENDING' },
    });

    await run.run({ refreshId: 'refresh', reads });

    expect(reads.order).toEqual([
      'untilReadable',
      'start refresh-read-1',
      'settled',
      'untilReadable',
      'start refresh-read-2',
    ]);
  });

  it.each(['ENQUEUED', 'DELAYED'])(
    'attaches to a read that is %s and starts nothing more',
    async (status) => {
      const reads = new FakeReads({
        existing: { workflowID: 'earlier', status },
      });

      await run.run({ refreshId: 'refresh', reads });

      expect(reads.started).toEqual(['refresh-read-1']);
      expect(reads.settledCount).toBe(0);
    },
  );

  it.each(['PENDING', 'SUCCESS', 'ERROR'])(
    'starts one more read after a read that is %s at check time',
    async (status) => {
      const reads = new FakeReads({
        existing: { workflowID: 'earlier', status },
      });

      await run.run({ refreshId: 'refresh', reads });

      expect(reads.started).toEqual(['refresh-read-1', 'refresh-read-2']);
      expect(reads.settledCount).toBe(1);
    },
  );
});
