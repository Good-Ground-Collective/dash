import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

class LiveStreamDownError extends Error {
  override name = 'LiveStreamDownError';
}

/** Live events whose every publish throws, as a broken stream would, counting the attempts. */
export class FailingLiveEvents implements LiveEvents {
  attempts = 0;

  publish(): void {
    this.attempts += 1;
    throw new LiveStreamDownError('The live stream is down');
  }

  subscribe(): () => void {
    return () => undefined;
  }
}
