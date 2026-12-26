import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { LiveEvent } from '#src/live/contracts/live-event.ts';
import { MembershipCheckedDelivery } from '#src/live/services/membership-checked-delivery/membership-checked-delivery.ts';
import type { WorkspaceMembership } from '#src/workspaces/contracts/workspace.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const userId = '00000000-0000-4000-8000-00000000000a';
const membership: WorkspaceMembership = {
  workspaceId: foundingWorkspaceId,
  userId,
  role: 'member',
  lastUsedAt: null,
};

/** Membership reads that stay unanswered until the test answers them, oldest first. */
class HeldMemberships {
  private readonly held: PromiseWithResolvers<WorkspaceMembership | null>[] =
    [];

  membership = async (): Promise<WorkspaceMembership | null> => {
    const read = Promise.withResolvers<WorkspaceMembership | null>();
    this.held.push(read);
    return read.promise;
  };

  async answer(found: WorkspaceMembership | null): Promise<void> {
    await vi.waitFor(() => expect(this.held).not.toHaveLength(0));
    this.held.shift()?.resolve(found);
    await HeldMemberships.settle();
  }

  async break(error: Error): Promise<void> {
    await vi.waitFor(() => expect(this.held).not.toHaveLength(0));
    this.held.shift()?.reject(error);
    await HeldMemberships.settle();
  }

  private static async settle(): Promise<void> {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

let reads: HeldMemberships;
let written: string[];
let failures: unknown[];
let delivery: MembershipCheckedDelivery;

beforeEach(() => {
  reads = new HeldMemberships();
  written = [];
  failures = [];
  delivery = new MembershipCheckedDelivery({
    userId,
    workspaces: reads,
    write: (event) => written.push(event.type),
    fail: (error) => failures.push(error),
  });
});

/** Events addressed to the stream’s person, named by their type. */
class PersonEvents {
  static ofWorkspace(type: string): LiveEvent {
    const audience = { userId, workspaceId: foundingWorkspaceId };
    return { type, audience: { kind: 'person', ...audience }, data: null };
  }

  static ofNone(type: string): LiveEvent {
    return { type, audience: { kind: 'person', userId }, data: null };
  }
}

describe('MembershipCheckedDelivery', () => {
  it('keeps published order when a later event needs no check', async () => {
    delivery.deliver(PersonEvents.ofNone('first'));
    delivery.deliver(PersonEvents.ofWorkspace('second'));
    delivery.deliver(PersonEvents.ofNone('third'));
    const beforeTheAnswer = [...written];

    await reads.answer(membership);
    delivery.deliver(PersonEvents.ofNone('fourth'));

    expect(beforeTheAnswer).toEqual(['first']);
    expect(written).toEqual(['first', 'second', 'third', 'fourth']);
  });

  it('drops the event of a workspace the person is not in, and writes what follows', async () => {
    delivery.deliver(PersonEvents.ofWorkspace('theirs-no-longer'));
    delivery.deliver(PersonEvents.ofNone('own'));

    await reads.answer(null);

    expect(written).toEqual(['own']);
  });

  it('writes nothing more, and fails once, when a membership can’t be read', async () => {
    const away = new Error('The database is away');
    delivery.deliver(PersonEvents.ofWorkspace('unknown'));
    delivery.deliver(PersonEvents.ofWorkspace('later'));
    delivery.deliver(PersonEvents.ofNone('own'));

    await reads.break(away);
    delivery.deliver(PersonEvents.ofNone('after'));

    expect(written).toEqual([]);
    expect(failures).toEqual([away]);
  });

  it('writes nothing once stopped while a check is under way', async () => {
    delivery.deliver(PersonEvents.ofWorkspace('checked'));
    delivery.deliver(PersonEvents.ofNone('own'));
    await vi.waitFor(() => expect(written).toEqual([]));

    delivery.stop();
    await reads.answer(membership);

    expect(written).toEqual([]);
    expect(failures).toEqual([]);
  });
});
