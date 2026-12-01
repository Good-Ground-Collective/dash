import { randomUUID } from 'node:crypto';

import type { BenchCommandRecord } from '#src/benches/contracts/bench-command.ts';
import type {
  BenchCommandEnding,
  BenchCommandRepository,
} from '#src/benches/repositories/bench-commands/bench-command-repository.ts';

interface StoredCommand {
  principalId: string;
  record: BenchCommandRecord;
}

/** Harness updates held in memory, with the same rules as the Postgres repository. */
export class InMemoryBenchCommands implements BenchCommandRepository {
  readonly stored: StoredCommand[] = [];

  async request(props: {
    principalId: string;
    harnessId: string;
    requestedByUserId: string;
    requestedAt: Date;
    abandonedBefore: Date;
  }): Promise<BenchCommandRecord> {
    for (const command of this.stored) {
      if (
        command.principalId === props.principalId &&
        command.record.harnessId === props.harnessId &&
        InMemoryBenchCommands.isUnfinished(command.record) &&
        new Date(command.record.requestedAt) < props.abandonedBefore
      ) {
        command.record = {
          ...command.record,
          status: 'failed',
          outputTail: 'The bench never answered this update.',
          completedAt: props.requestedAt.toISOString(),
        };
      }
    }

    const unfinished = this.stored.find(
      (command) =>
        command.principalId === props.principalId &&
        command.record.harnessId === props.harnessId &&
        InMemoryBenchCommands.isUnfinished(command.record),
    );
    if (unfinished !== undefined) {
      return unfinished.record;
    }

    const record: BenchCommandRecord = {
      commandId: randomUUID(),
      harnessId: props.harnessId,
      status: 'pending',
      requestedAt: props.requestedAt.toISOString(),
      completedAt: null,
      exitStatus: null,
      outputTail: null,
      versionAfter: null,
    };
    this.stored.push({ principalId: props.principalId, record });
    return record;
  }

  async claimUnfinished(props: {
    principalId: string;
  }): Promise<BenchCommandRecord[]> {
    const unfinished = this.stored.filter(
      (command) =>
        command.principalId === props.principalId &&
        InMemoryBenchCommands.isUnfinished(command.record),
    );
    for (const command of unfinished) {
      command.record = { ...command.record, status: 'running' };
    }
    return unfinished.map((command) => command.record);
  }

  async complete(props: {
    principalId: string;
    commandId: string;
    harnessId: string;
    ending: BenchCommandEnding;
    exitStatus: number | null;
    outputTail: string;
    versionAfter: string | null;
    completedAt: Date;
  }): Promise<BenchCommandRecord | null> {
    const command = this.stored.find(
      (candidate) =>
        candidate.principalId === props.principalId &&
        candidate.record.commandId === props.commandId &&
        candidate.record.harnessId === props.harnessId &&
        InMemoryBenchCommands.isUnfinished(candidate.record),
    );
    if (command === undefined) {
      return null;
    }

    command.record = {
      ...command.record,
      status: props.ending,
      exitStatus: props.exitStatus,
      outputTail: props.outputTail,
      versionAfter: props.versionAfter,
      completedAt: props.completedAt.toISOString(),
    };
    return command.record;
  }

  async latestPerHarness(props: {
    principalId: string;
  }): Promise<BenchCommandRecord[]> {
    const latest = new Map<string, BenchCommandRecord>();
    for (const command of this.stored) {
      if (command.principalId === props.principalId) {
        latest.set(command.record.harnessId, command.record);
      }
    }
    return [...latest.values()];
  }

  private static isUnfinished(record: BenchCommandRecord): boolean {
    return record.status === 'pending' || record.status === 'running';
  }
}
