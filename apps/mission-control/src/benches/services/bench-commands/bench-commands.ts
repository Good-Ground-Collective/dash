import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import type { AgentCaller } from '#src/auth/contracts/service-account.ts';
import type {
  BenchCommandMessage,
  BenchCommandRecord,
  BenchCommandResultMessage,
} from '#src/benches/contracts/bench-command.ts';
import type { BenchHarnessesPayload } from '#src/benches/contracts/bench-state.ts';
import { benchUpdateActions } from '#src/benches/definitions/bench-update-actions/bench-update-actions.ts';
import { BenchCommandNotFoundError } from '#src/benches/errors.ts';
import type { BenchCommandRepository } from '#src/benches/repositories/bench-commands/bench-command-repository.ts';
import type { BenchStateRepository } from '#src/benches/repositories/bench-states/bench-state-repository.ts';
import { BenchCallers } from '#src/benches/services/bench-callers/bench-callers.ts';
import type { LiveEvents } from '#src/live/services/live-events/live-events.ts';

const callerCheckedBenchCommandsPropsSchema = z.object({
  commands: z.custom<BenchCommandRepository>(),
  states: z.custom<BenchStateRepository>(),
  liveEvents: z.custom<LiveEvents>(),
});

const endings = {
  updated: 'succeeded',
  failed: 'failed',
  deferred: 'deferred',
} as const;

export interface BenchCommands {
  /** The updates this bench was asked for and has not reported on, oldest first, as `bench.command` messages that name the harness and nothing else. Fetching marks pending updates as running. */
  pending(props: {
    caller: AgentCaller;
    benchId: string;
  }): Promise<BenchCommandMessage[]>;
  /** Ends the update the result answers. A result with a `versionAfter` also sets that harness's version in the bench's state, unless it answers a `bench-daemon` or `claude-plugins` action. Rejects with `BenchCommandNotFoundError` when the bench has no unfinished update with that id for that harness. */
  recordResult(props: {
    caller: AgentCaller;
    benchId: string;
    message: BenchCommandResultMessage;
  }): Promise<BenchCommandRecord>;
}

/** Hands a bench only its own updates, and takes results only from the key of the bench they are for. Another bench's key answers `BenchMismatchError`. */
export class CallerCheckedBenchCommands implements BenchCommands {
  private readonly commands: BenchCommandRepository;
  private readonly states: BenchStateRepository;
  private readonly liveEvents: LiveEvents;

  constructor(props: z.input<typeof callerCheckedBenchCommandsPropsSchema>) {
    const parsed = callerCheckedBenchCommandsPropsSchema.parse(props);
    this.commands = parsed.commands;
    this.states = parsed.states;
    this.liveEvents = parsed.liveEvents;
  }

  async pending(props: {
    caller: AgentCaller;
    benchId: string;
  }): Promise<BenchCommandMessage[]> {
    BenchCallers.checkIsBench(props);
    const unfinished = await this.commands.claimUnfinished({
      workspaceId: props.caller.workspaceId,
      principalId: props.caller.principalId,
    });
    return unfinished.map((command) => ({
      schemaVersion: '1.0',
      kind: 'bench.command',
      id: randomUUID(),
      emittedAt: new Date().toISOString(),
      payload: {
        commandId: command.commandId,
        harnessId: command.harnessId,
      },
    }));
  }

  async recordResult(props: {
    caller: AgentCaller;
    benchId: string;
    message: BenchCommandResultMessage;
  }): Promise<BenchCommandRecord> {
    BenchCallers.checkIsBench(props);
    const { payload } = props.message;

    const record = await this.commands.complete({
      workspaceId: props.caller.workspaceId,
      principalId: props.caller.principalId,
      commandId: payload.commandId,
      harnessId: payload.harnessId,
      ending: endings[payload.outcome],
      exitStatus: payload.exitStatus ?? null,
      outputTail: payload.outputTail.replaceAll('\u0000', ''),
      versionAfter: payload.versionAfter ?? null,
      completedAt: new Date(),
    });
    if (record === null) {
      throw new BenchCommandNotFoundError({
        commandId: payload.commandId,
        harnessId: payload.harnessId,
      });
    }

    if (
      payload.versionAfter !== undefined &&
      !benchUpdateActions.has(payload.harnessId)
    ) {
      await this.storeVersion({
        caller: props.caller,
        benchId: props.benchId,
        harnessId: payload.harnessId,
        version: payload.versionAfter,
      });
    }
    return record;
  }

  private async storeVersion(props: {
    caller: AgentCaller;
    benchId: string;
    harnessId: string;
    version: string;
  }): Promise<void> {
    const current = await this.states.find({
      workspaceId: props.caller.workspaceId,
      benchId: props.benchId,
    });
    const known = current?.harnesses?.harnesses ?? [];
    const harnesses: BenchHarnessesPayload['harnesses'] = [
      ...known.filter((harness) => harness.id !== props.harnessId),
      { id: props.harnessId, version: props.version },
    ];

    const state = await this.states.update({
      workspaceId: props.caller.workspaceId,
      principalId: props.caller.principalId,
      reportedAt: new Date(),
      change: { harnesses: { harnesses } },
    });
    this.liveEvents.publish({
      type: 'bench.updated',
      audience: { kind: 'workspace', workspaceId: props.caller.workspaceId },
      data: z.json().parse(state),
    });
  }
}
