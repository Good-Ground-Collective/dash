import { type ExecFileException, execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';

import {
  type MissionLocalPathRedactor,
  missionLocalPathRedactor,
  missionStatus,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';
import {
  FlightRulesNotInstalledError,
  MissionStatusUnreadableError,
} from '#src/errors.js';

const printedStatusSchema = jsonLineSchema.pipe(
  // eslint-disable-next-line preflight/no-shape-in-symbol-names -- `shape` is Zod's accessor for an object schema's fields, not a name chosen here
  missionStatus.payload.shape.status,
);

/** The v1 JSON `flight-rules mission status` prints. */
export type PrintedMissionStatus = z.output<typeof printedStatusSchema>;

const flightRulesMissionSourcePropsSchema = z.object({
  timeoutMs: z.int().positive().default(30_000),
  maxOutputBytes: z
    .int()
    .positive()
    .default(4 * 1024 * 1024),
});

export type FlightRulesMissionSourceProps = z.input<
  typeof flightRulesMissionSourcePropsSchema
>;

/** The mission a snapshot is asked for, and the directory flight-rules reads its tracker configuration from. */
export interface MissionScopeRequest {
  kind: string;
  id: string;
  cwd: string;
}

/** Where a mission's current status comes from. */
export interface MissionSource {
  /**
   * The mission's status as the v1 snapshot. Throws `FlightRulesNotInstalledError` when the
   * command is missing, and `MissionStatusUnreadableError` for anything else that leaves no
   * snapshot, including `signal` aborting.
   */
  read(
    request: MissionScopeRequest,
    signal?: AbortSignal,
  ): Promise<PrintedMissionStatus>;
}

/**
 * A `MissionSource` that runs `flight-rules mission status <kind> <id>` in the mission's
 * directory, without a shell, and replaces every local path in its free text (reason
 * details, repository warnings, warnings, settle reasons and cross-epic justifications),
 * because candidate clone paths must not leave the machine. A non-zero exit still counts
 * when stdout is the v1 JSON, because flight-rules prints the status and then exits
 * non-zero when it finds a dependency cycle. An older flight-rules without the verb prints
 * no JSON and so leaves no snapshot.
 */
export class FlightRulesMissionSource implements MissionSource {
  private readonly timeoutMs: number;
  private readonly maxOutputBytes: number;
  private readonly pathRedactor: MissionLocalPathRedactor =
    missionLocalPathRedactor;

  constructor(props: FlightRulesMissionSourceProps = {}) {
    const valid = flightRulesMissionSourcePropsSchema.parse(props);

    this.timeoutMs = valid.timeoutMs;
    this.maxOutputBytes = valid.maxOutputBytes;
  }

  async read(
    request: MissionScopeRequest,
    signal?: AbortSignal,
  ): Promise<PrintedMissionStatus> {
    const stdout = await this.stdoutOf(request, signal);
    const parsed = printedStatusSchema.safeParse(stdout);
    if (!parsed.success) {
      throw new MissionStatusUnreadableError({
        ...request,
        detail: 'stdout is not a version 1 mission status',
        cause: parsed.error,
      });
    }

    return this.pathRedactor.redactStatus(parsed.data);
  }

  private async stdoutOf(
    request: MissionScopeRequest,
    signal: AbortSignal | undefined,
  ): Promise<string> {
    const outcome = await new Promise<{
      failure: ExecFileException | null;
      stdout: string;
    }>((resolve) => {
      execFile(
        'flight-rules',
        ['mission', 'status', request.kind, request.id],
        {
          cwd: request.cwd,
          timeout: this.timeoutMs,
          maxBuffer: this.maxOutputBytes,
          shell: false,
          signal,
          encoding: 'utf8',
        },
        (failure, stdout) => {
          resolve({ failure, stdout });
        },
      );
    });
    if (outcome.failure !== null) {
      await this.refuseUnusableFailure(request, outcome.failure);
    }

    return outcome.stdout;
  }

  /** Returns for a plain non-zero exit, whose stdout may still be the status; throws for every other failure. */
  private async refuseUnusableFailure(
    request: MissionScopeRequest,
    failure: ExecFileException,
  ): Promise<void> {
    const { code } = failure;

    if (code === 'ENOENT') {
      const directoryExists = await stat(request.cwd).then(
        () => true,
        () => false,
      );
      if (directoryExists) {
        throw new FlightRulesNotInstalledError();
      }
      throw new MissionStatusUnreadableError({
        ...request,
        detail: 'the mission directory no longer exists',
        cause: failure,
      });
    }
    if (code === 'ABORT_ERR') {
      throw new MissionStatusUnreadableError({
        ...request,
        detail: 'it was stopped',
        cause: failure,
      });
    }
    if (code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      throw new MissionStatusUnreadableError({
        ...request,
        detail: `it printed more than ${this.maxOutputBytes} bytes`,
        cause: failure,
      });
    }
    if (failure.killed === true) {
      throw new MissionStatusUnreadableError({
        ...request,
        detail: `it did not finish within ${this.timeoutMs} ms`,
        cause: failure,
      });
    }
  }
}
