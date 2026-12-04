import { describe, expect, it } from 'vitest';

import { ConnectableReviewRequestWatch } from '#src/github-feed/services/review-request-watch/connectable-review-request-watch.ts';
import type { ReviewRequestWatch } from '#src/github-feed/services/review-request-watch/review-request-watch.ts';

const heard = {
  userId: 'ada',
  connectionId: 'acme',
  pullRequestNodeIds: ['PR_1'],
};

class RecordingWatch implements ReviewRequestWatch {
  readonly calls: Parameters<ReviewRequestWatch['seen']>[0][] = [];

  async seen(props: Parameters<ReviewRequestWatch['seen']>[0]): Promise<void> {
    this.calls.push(props);
  }
}

describe('ConnectableReviewRequestWatch', () => {
  it('does nothing until it is connected', async () => {
    await expect(
      new ConnectableReviewRequestWatch().seen(heard),
    ).resolves.toBeUndefined();
  });

  it('passes what it hears to the watch it is connected to', async () => {
    const watch = new ConnectableReviewRequestWatch();
    const recording = new RecordingWatch();
    watch.connect(recording);

    await watch.seen(heard);

    expect(recording.calls).toEqual([heard]);
  });
});
