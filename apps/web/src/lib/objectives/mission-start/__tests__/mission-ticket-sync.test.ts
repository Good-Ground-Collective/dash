import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectiveSyncCooldownError } from '#lib/api/objective-sync/objective-sync-cooldown-error.ts';
import { RecordedObjectiveSync } from '#lib/objectives/mission-start/__tests__/support/recorded-objective-sync.ts';
import { OnceMissionTicketSync } from '#lib/objectives/mission-start/mission-ticket-sync.ts';

class TicketSyncs {
  static of(refusal: Error | null = null) {
    const sync = new RecordedObjectiveSync({ refusal });
    return {
      sync,
      tickets: new OnceMissionTicketSync({ sync, objectiveId: 'E_1' }),
    };
  }
}

afterEach(() => vi.restoreAllMocks());

describe('OnceMissionTicketSync.ask', () => {
  it('asks for the objective’s sync once, however often it is called', async () => {
    const { sync, tickets } = TicketSyncs.of();

    await tickets.ask();
    await tickets.ask();

    expect(sync.asked).toEqual(['E_1']);
  });

  it('says nothing of a refusal by the cooldown', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { tickets } = TicketSyncs.of(
      new ObjectiveSyncCooldownError({
        path: 'objectives/E_1/sync',
        retryAfterSeconds: 42,
      }),
    );

    await expect(tickets.ask()).resolves.toBeUndefined();

    expect(warn).not.toHaveBeenCalled();
  });

  it('logs any other failure without rejecting', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { tickets } = TicketSyncs.of(new Error('down'));

    await expect(tickets.ask()).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledExactlyOnceWith(
      'Mission Control did not start a sync: Error: down',
    );
  });
});
