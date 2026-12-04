import { FakeGuestTokens } from '#src/github-feed/__tests__/support/guest-github-support.ts';

/** Guest tokens that also record what a review attempt taught about the token's review access, or fail to. */
export class RecordingGuestTokens extends FakeGuestTokens {
  readonly recorded: { connectionId: string; access: 'granted' | 'missing' }[] =
    [];
  recordFailure: Error | null = null;

  async recordReviewAccess(props: {
    connectionId: string;
    access: 'granted' | 'missing';
  }): Promise<void> {
    await Promise.resolve();
    if (this.recordFailure !== null) {
      throw this.recordFailure;
    }
    this.recorded.push(props);
  }
}
