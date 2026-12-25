import type { AuthContext } from 'better-auth';

import {
  type PairingRequest,
  storedPairingRequestSchema,
} from '#src/auth/contracts/bench-pairing.ts';

const deviceCodeModel = 'deviceCode';

/** What a person decides about a bench's request. */
export type PairingDecision =
  | {
      status: 'approved';
      benchId: string;
      workspaceId: string;
      harnessUpdate: boolean;
      tasks: boolean;
    }
  | { status: 'denied' };

/** Benches' requests to pair: the device codes the device-authorization plugin issues. A request is claimed by the first person who looks it up, and only that person can decide it. */
export interface BenchPairingRepository {
  /** The request with this normalized user code, or `null`. Expired and decided requests are returned as they are. */
  findByUserCode(props: {
    context: AuthContext;
    userCode: string;
  }): Promise<PairingRequest | null>;
  /** Gives an unclaimed pending request to the person. `false` when someone else got there first or it is no longer pending. */
  claim(props: {
    context: AuthContext;
    requestId: string;
    personId: string;
  }): Promise<boolean>;
  /** Records the claiming person's decision on a pending request that hasn't expired. `false` when it was already decided, expired, or claimed by someone else. */
  decide(props: {
    context: AuthContext;
    requestId: string;
    personId: string;
    decision: PairingDecision;
  }): Promise<boolean>;
  /** Removes requests whose code has expired, so abandoned ones don't pile up when no bench ever polls them. */
  deleteExpired(props: { context: AuthContext }): Promise<void>;
}

/** Pairing requests through Better Auth's adapter, so the guarded transitions run as one atomic update in Postgres. */
export class BetterAuthBenchPairingRepository implements BenchPairingRepository {
  async findByUserCode(props: {
    context: AuthContext;
    userCode: string;
  }): Promise<PairingRequest | null> {
    const row = await props.context.adapter.findOne({
      model: deviceCodeModel,
      where: [{ field: 'userCode', value: props.userCode }],
    });
    return row === null ? null : storedPairingRequestSchema.parse(row);
  }

  async claim(props: {
    context: AuthContext;
    requestId: string;
    personId: string;
  }): Promise<boolean> {
    const claimed = await props.context.adapter.incrementOne({
      model: deviceCodeModel,
      where: [
        { field: 'id', value: props.requestId },
        { field: 'status', value: 'pending' },
        { field: 'userId', operator: 'eq', value: null },
      ],
      increment: {},
      set: { userId: props.personId },
    });
    return claimed !== null;
  }

  async decide(props: {
    context: AuthContext;
    requestId: string;
    personId: string;
    decision: PairingDecision;
  }): Promise<boolean> {
    const decided = await props.context.adapter.incrementOne({
      model: deviceCodeModel,
      where: [
        { field: 'id', value: props.requestId },
        { field: 'status', value: 'pending' },
        { field: 'userId', value: props.personId },
        { field: 'expiresAt', operator: 'gt', value: new Date() },
      ],
      increment: {},
      set: props.decision,
    });
    return decided !== null;
  }

  async deleteExpired(props: { context: AuthContext }): Promise<void> {
    await props.context.adapter.deleteMany({
      model: deviceCodeModel,
      where: [{ field: 'expiresAt', operator: 'lt', value: new Date() }],
    });
  }
}
