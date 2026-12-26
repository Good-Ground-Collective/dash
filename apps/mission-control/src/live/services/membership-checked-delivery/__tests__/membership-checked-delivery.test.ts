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

  /** Waits until a read is under way. */
  async asked(): Promise<void> {
    await vi.waitFor(() => expect(this.held).not.toHaveLength(0));
  }

  async answer(found: WorkspaceMembership | null): Promise<void> {
    await this.asked();
    this.held.shift()?.resolve(found);
    await HeldMemberships.settle();
  }

  async break(error: Error): Promise<void> {
    await this.asked();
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
let overflows: number;
let unreadBytes: number;
let delivery: MembershipCheckedDelivery;

const maxBufferedBytes = 20;

beforeEach(() => {
  reads = new HeldMemberships();
  written = [];
  failures = [];
  overflows = 0;
  unreadBytes = 0;
  delivery = new MembershipCheckedDelivery({
    userId,
    workspaces: reads,
    format: (event) => event.type,
    write: (frame) => written.push(frame),
    unreadBytes: () => unreadBytes,
    maxBufferedBytes,
    overflow: () => {
      overflows += 1;
    },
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

describe('MembershipCheckedDelivery behind a slow membership read', () => {
  it('overflows, once, when the waiting frames pass the limit, and writes nothing more', async () => {
    delivery.deliver(PersonEvents.ofWorkspace('twelve-bytes'));
    delivery.deliver(PersonEvents.ofNone('eight-by'));
    const atTheLimit = overflows;
    await reads.asked();

    delivery.deliver(PersonEvents.ofNone('x'));
    delivery.deliver(PersonEvents.ofNone('after'));
    await reads.answer(membership);

    expect(atTheLimit).toBe(0);
    expect(overflows).toBe(1);
    expect(written).toEqual([]);
    expect(failures).toEqual([]);
  });

  it('counts what the client has yet to read towards the same limit', () => {
    unreadBytes = 15;

    delivery.deliver(PersonEvents.ofWorkspace('six-by'));

    expect(overflows).toBe(1);
  });

  it('measures a frame in bytes, not characters', () => {
    delivery.deliver(PersonEvents.ofWorkspace('é'.repeat(11)));

    expect(overflows).toBe(1);
  });

  it('stops counting a frame once its turn has passed', async () => {
    for (const found of [membership, null, membership]) {
      delivery.deliver(PersonEvents.ofWorkspace('twelve-bytes'));
      await reads.answer(found);
    }

    expect(overflows).toBe(0);
    expect(written).toEqual(['twelve-bytes', 'twelve-bytes']);
  });
});
