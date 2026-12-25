import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';

import type { ConnectListener } from '#src/connections/contracts/connect-listener.ts';
import { ListenerConnectAnnouncements } from '#src/connections/services/connect-announcements/connect-announcements.ts';
import { otherWorkspaceId } from '#src/objectives/__tests__/support/objectives-fixtures.ts';

const userId = '00000000-0000-4000-8000-00000000000a';
const workspaceId = otherWorkspaceId;

class RecordingListener implements ConnectListener {
  readonly told: Parameters<ConnectListener['connected']>[0][] = [];
  failure: Error | null = null;

  async connected(
    props: Parameters<ConnectListener['connected']>[0],
  ): Promise<void> {
    this.told.push(props);
    if (this.failure !== null) {
      throw this.failure;
    }
  }

  async reinstated(): Promise<void> {
    await Promise.resolve();
  }
}

describe('ListenerConnectAnnouncements', () => {
  it('logs a listener’s failure and still tells the others', async () => {
    const listener = new RecordingListener();
    const other = new RecordingListener();
    listener.failure = new Error('queue unavailable');
    const { log } = Fastify();
    const error = vi.spyOn(log, 'error');
    const announcements = new ListenerConnectAnnouncements({
      provider: 'github',
      listeners: [listener, other],
    });

    await announcements.announce({ log, userId, workspaceId });

    expect(other.told).toEqual([{ provider: 'github', userId, workspaceId }]);
    expect(error).toHaveBeenCalledWith(
      { provider: 'github', error: 'Error: queue unavailable' },
      'Starting a read after connecting failed',
    );
  });
});
