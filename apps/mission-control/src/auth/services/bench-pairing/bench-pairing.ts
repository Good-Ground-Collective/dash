import {
  type AuthContext,
  type GenericEndpointContext,
  getCurrentAdapter,
} from 'better-auth';
import { redeemDeviceCode } from 'better-auth/plugins/device-authorization';
import { z } from 'zod';

import {
  type BenchApproval,
  benchApprovalSchema,
  displayedUserCodeSchema,
  type PairedBench,
  type PairedBenchAccount,
  type PairingLookup,
  type PairingRequest,
  userCodeSchema,
} from '#src/auth/contracts/bench-pairing.ts';
import { agentIdentifierSchema } from '#src/auth/contracts/service-account.ts';
import { ServiceAccountTakenError } from '#src/auth/errors.ts';
import {
  BenchPairingAlreadyDecidedError,
  BenchPairingApproverLeftError,
  BenchPairingClientRejectedError,
  BenchPairingCodeExpiredError,
  BenchPairingCodeUnknownError,
  BenchPairingIdTakenError,
  BenchPairingNotApprovedError,
} from '#src/auth/services/bench-pairing/bench-pairing-errors.ts';
import type { BenchPairingRepository } from '#src/auth/repositories/bench-pairings/bench-pairing-repository.ts';
import type { PairedBenches } from '#src/auth/services/paired-benches/paired-benches.ts';

/** The fields Dash adds to a device code when a person approves it. */
const approvedDeviceCodeSchema = z.object({
  userId: z.uuid(),
  workspaceId: z.uuid(),
  benchId: agentIdentifierSchema,
  harnessUpdate: z
    .boolean()
    .nullish()
    .transform((value) => value ?? false),
  tasks: z
    .boolean()
    .nullish()
    .transform((value) => value ?? false),
});

/** A bench that asked to pair, a person who vouches for it, and the key the bench receives. The key is issued when the bench collects it, never when the person approves, so it is never stored or shown to anyone else. */
export interface BenchPairing {
  /** The request behind a code the person typed. The first person to claim a pending code owns it, and only they can approve or deny it. Another person's claimed code answers `BenchPairingCodeUnknownError`, as an unknown one does. */
  claim(props: {
    context: AuthContext;
    personId: string;
    userCode: string;
  }): Promise<PairingLookup>;
  /** Approves the person's claimed request for a bench in their workspace. The caller has already checked that their sign-in is fresh. Rejects with `ServiceAccountTakenError` when the workspace has an account another person created for the bench id. */
  approve(props: {
    context: AuthContext;
    personId: string;
    workspaceId: string;
    input: BenchApproval;
  }): Promise<void>;
  deny(props: {
    context: AuthContext;
    personId: string;
    userCode: string;
  }): Promise<void>;
  /** Clears the requests whose code has expired, whether or not a bench ever polled them. */
  clearExpired(props: { context: AuthContext }): Promise<void>;
  /** Collects the key for an approved code, once: the code is spent, the bench is paired into the workspace it was approved for, the bench's old keys are revoked and a new key is issued. Failures answer in the OAuth device flow's error shape, such as `authorization_pending`. No key is issued once the person who approved the code has left that workspace: leaving deletes the code, which then answers `invalid_grant`, and a code whose approval was stored after they left answers `access_denied`. */
  redeem(props: {
    endpoint: GenericEndpointContext;
    deviceCode: string;
    clientId: string;
  }): Promise<PairedBench>;
}

export class OwnedBenchPairing implements BenchPairing {
  private readonly repository: BenchPairingRepository;
  private readonly pairedBenches: PairedBenches;

  constructor(props: {
    repository: BenchPairingRepository;
    pairedBenches: PairedBenches;
  }) {
    this.repository = props.repository;
    this.pairedBenches = props.pairedBenches;
  }

  async clearExpired(props: { context: AuthContext }): Promise<void> {
    await this.repository.deleteExpired(props);
  }

  async claim(props: {
    context: AuthContext;
    personId: string;
    userCode: string;
  }): Promise<PairingLookup> {
    const request = await this.claimedRequest(props);
    return {
      userCode: displayedUserCodeSchema.parse(request.userCode),
      status: request.status,
      expiresAt: request.expiresAt.toISOString(),
    };
  }

  async approve(props: {
    context: AuthContext;
    personId: string;
    workspaceId: string;
    input: BenchApproval;
  }): Promise<void> {
    const input = benchApprovalSchema.parse(props.input);
    const request = await this.pendingRequest({ ...props, ...input });
    await this.pairedBenches.assertPairable({
      ownerUserId: props.personId,
      workspaceId: props.workspaceId,
      benchId: input.benchId,
    });

    const decided = await this.repository.decide({
      context: props.context,
      requestId: request.id,
      personId: props.personId,
      decision: {
        status: 'approved',
        benchId: input.benchId,
        workspaceId: props.workspaceId,
        harnessUpdate: input.harnessUpdate,
        tasks: input.tasks,
      },
    });
    if (!decided) {
      throw new BenchPairingAlreadyDecidedError();
    }
  }

  async deny(props: {
    context: AuthContext;
    personId: string;
    userCode: string;
  }): Promise<void> {
    const request = await this.pendingRequest(props);
    const decided = await this.repository.decide({
      context: props.context,
      requestId: request.id,
      personId: props.personId,
      decision: { status: 'denied' },
    });
    if (!decided) {
      throw new BenchPairingAlreadyDecidedError();
    }
  }

  async redeem(props: {
    endpoint: GenericEndpointContext;
    deviceCode: string;
    clientId: string;
  }): Promise<PairedBench> {
    const { claimedDeviceCode } = await redeemDeviceCode({
      ctx: props.endpoint,
      deviceCode: props.deviceCode,
      authorizeRedemption: async (record) => {
        if (record.clientId !== props.clientId) {
          throw new BenchPairingClientRejectedError();
        }
        const approvedRecord = approvedDeviceCodeSchema.safeParse(record);
        if (approvedRecord.success) {
          await this.assertApproverIsMember({
            context: props.endpoint.context,
            ...approvedRecord.data,
          });
          await this.assertBenchPairable(approvedRecord.data);
        }
        return {
          ownershipWhere: { field: 'clientId', value: props.clientId },
          context: undefined,
        };
      },
      prepareRedemption: () => undefined,
    });

    const approved = approvedDeviceCodeSchema.safeParse(claimedDeviceCode);
    if (!approved.success) {
      throw new BenchPairingNotApprovedError();
    }
    let paired: PairedBenchAccount;
    try {
      paired = await this.pairedBenches.pair({
        context: props.endpoint.context,
        ownerUserId: approved.data.userId,
        workspaceId: approved.data.workspaceId,
        benchId: approved.data.benchId,
        harnessUpdate: approved.data.harnessUpdate,
        tasks: approved.data.tasks,
      });
    } catch (error) {
      throw error instanceof ServiceAccountTakenError
        ? new BenchPairingIdTakenError()
        : error;
    }
    return {
      apiKey: paired.apiKey.secret,
      benchId: approved.data.benchId,
      scopes: paired.scopes,
      rotated: paired.rotated,
    };
  }

  /** Refuses in the device flow's shape, before the code is spent, when the person who approved it is no longer in the workspace they approved it for. */
  private async assertApproverIsMember(props: {
    context: AuthContext;
    userId: string;
    workspaceId: string;
  }): Promise<void> {
    const adapter = await getCurrentAdapter(props.context.adapter);
    const memberships = await adapter.count({
      model: 'workspaceMember',
      where: [
        { field: 'userId', value: props.userId },
        { field: 'workspaceId', value: props.workspaceId },
      ],
    });
    if (memberships === 0) {
      throw new BenchPairingApproverLeftError();
    }
  }

  /** Refuses in the device flow's shape, before the code is spent, when the approved workspace has an account another person created for the bench id. */
  private async assertBenchPairable(props: {
    userId: string;
    workspaceId: string;
    benchId: string;
  }): Promise<void> {
    try {
      await this.pairedBenches.assertPairable({
        ownerUserId: props.userId,
        workspaceId: props.workspaceId,
        benchId: props.benchId,
      });
    } catch (error) {
      throw error instanceof ServiceAccountTakenError
        ? new BenchPairingIdTakenError()
        : error;
    }
  }

  /** The request for a typed code that is still open: it exists and hasn't expired. */
  private async openRequest(props: {
    context: AuthContext;
    userCode: string;
  }): Promise<PairingRequest> {
    const code = userCodeSchema.safeParse(props.userCode);
    const request = code.success
      ? await this.repository.findByUserCode({
          context: props.context,
          userCode: code.data,
        })
      : null;
    if (request === null) {
      throw new BenchPairingCodeUnknownError();
    }
    if (request.expiresAt.getTime() <= Date.now()) {
      throw new BenchPairingCodeExpiredError();
    }
    return request;
  }

  /** The open request, claimed for the person if nobody had claimed it. Someone else's claim answers as an unknown code. */
  private async claimedRequest(props: {
    context: AuthContext;
    personId: string;
    userCode: string;
  }): Promise<PairingRequest> {
    let request = await this.openRequest(props);
    if (request.claimedBy === null) {
      await this.repository.claim({
        context: props.context,
        requestId: request.id,
        personId: props.personId,
      });
      request = await this.openRequest(props);
    }
    if (request.claimedBy !== props.personId) {
      throw new BenchPairingCodeUnknownError();
    }
    return request;
  }

  private async pendingRequest(props: {
    context: AuthContext;
    personId: string;
    userCode: string;
  }): Promise<PairingRequest> {
    const request = await this.claimedRequest(props);
    if (request.status !== 'pending') {
      throw new BenchPairingAlreadyDecidedError();
    }
    return request;
  }
}
