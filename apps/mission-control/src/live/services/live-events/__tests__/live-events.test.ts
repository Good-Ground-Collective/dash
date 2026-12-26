import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';

import { InProcessLiveEvents } from '#src/live/services/live-events/live-events.ts';

describe('InProcessLiveEvents', () => {
  it('rejects an event type that would break the SSE frame', () => {
    const liveEvents = new InProcessLiveEvents();

    expect(() =>
      liveEvents.publish({
        type: 'a\ndata: x',
        audience: { kind: 'workspace', workspaceId: foundingWorkspaceId },
        data: null,
      }),
    ).toThrow(ZodError);
  });

  it('rejects an event with no audience', () => {
    const liveEvents = new InProcessLiveEvents();

    // @ts-expect-error The type requires an audience; this proves the runtime check too.
    expect(() => liveEvents.publish({ type: 'heartbeat', data: null })).toThrow(
      ZodError,
    );
  });
});
