import { randomUUID } from 'node:crypto';

import { missionStatus } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import {
  FlightRulesNotInstalledError,
  MissionControlRefusedKeyError,
} from '#src/errors.js';
import type { HookLog } from '#src/services/hook-log/hook-log.js';
import type { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import type { MissionScopeRecord } from '#src/services/mission-scope/mission-scope-record.js';
import type { MissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import type { MissionSource } from '#src/services/mission-status/flight-rules-mission-source.js';
import type { SessionLedger } from '#src/services/session-ledger/session-ledger.js';

const missionStatusRefreshPropsSchema = z.object({
  scopes: z.custom<MissionScopeStore>(),
  ledger: z.custom<SessionLedger>(),
  source: z.custom<MissionSource>(),
  mailbox: z.custom<MissionControlMailbox>(),
  log: z.custom<HookLog>(),
  intervalMs: z.int().positive(),
});

export type MissionStatusRefreshProps = z.input<
  typeof missionStatusRefreshPropsSchema
>;

/** Reports the status of the missions running on this machine from inside the relay's pass. */
export interface MissionStatusRefresher {
  /**
   * Starts a pass over the missions when `intervalMs` has passed since the last one began, and
   * returns without waiting for it, so a slow `flight-rules` never delays a heartbeat. Throws
   * only a refused key, found by a pass that has since finished.
   */
  refreshIfDue(): Promise<void>;
  /** Abandons the pass in flight and starts no other, so the relay can exit. */
  stop(): void;
}

/**
 * A `MissionStatusRefresher` for which a snapshot is best-effort, as presence is: the next one is
 * fresher, so a failure is logged, once per relay run, and dropped. A pass reads each distinct
 * mission once among the sessions that have not ended and posts what `flight-rules` printed.
 * Without `flight-rules` on the PATH it does nothing beyond a single notice. A refused key
 * propagates, as it is refused for every route.
 */
export class BestEffortMissionStatusRefresh implements MissionStatusRefresher {
  private readonly scopes: MissionScopeStore;
  private readonly ledger: SessionLedger;
  private readonly source: MissionSource;
  private readonly mailbox: MissionControlMailbox;
  private readonly log: HookLog;
  private readonly intervalMs: number;
  private readonly cancellation = new AbortController();
  private nextPassAt = 0;
  private readonly readableAt = new Map<string, number>();
  private running: Promise<void> | undefined;
  private refusal: MissionControlRefusedKeyError | undefined;
  private flightRulesMissing = false;
  private failureLogged = false;

  constructor(props: MissionStatusRefreshProps) {
    const valid = missionStatusRefreshPropsSchema.parse(props);

    this.scopes = valid.scopes;
    this.ledger = valid.ledger;
    this.source = valid.source;
    this.mailbox = valid.mailbox;
    this.log = valid.log;
    this.intervalMs = valid.intervalMs;
  }

  refreshIfDue(): Promise<void> {
    if (this.refusal !== undefined) {
      return Promise.reject(this.refusal);
    }
    const idle =
      this.running === undefined &&
      !this.flightRulesMissing &&
      !this.cancellation.signal.aborted;
    if (idle && Date.now() >= this.nextPassAt) {
      this.running = this.pass().finally(() => {
        this.running = undefined;
      });
    }

    return Promise.resolve();
  }

  stop(): void {
    this.cancellation.abort();
  }

  private async pass(): Promise<void> {
    try {
      const live = await this.liveScopes();
      this.forgetEndedMissions(live);

      for (const [mission, scope] of live) {
        if (this.flightRulesMissing || this.cancellation.signal.aborted) {
          return;
        }
        if (Date.now() >= (this.readableAt.get(mission) ?? 0)) {
          this.readableAt.set(mission, Date.now() + this.intervalMs);
          await this.report(scope);
        }
      }
    } catch (cause) {
      this.dropped(cause);
    } finally {
      this.nextPassAt = Math.min(
        Date.now() + this.intervalMs,
        ...this.readableAt.values(),
      );
    }
  }

  private forgetEndedMissions(live: Map<string, MissionScopeRecord>): void {
    for (const mission of this.readableAt.keys()) {
      if (!live.has(mission)) {
        this.readableAt.delete(mission);
      }
    }
  }

  private async report(scope: MissionScopeRecord): Promise<void> {
    try {
      const status = await this.source.read(
        { kind: scope.kind, id: scope.id, cwd: scope.cwd },
        this.cancellation.signal,
      );
      const envelope = missionStatus.schema.parse({
        schemaVersion: missionStatus.version,
        kind: missionStatus.kind,
        id: randomUUID(),
        emittedAt: new Date().toISOString(),
        payload: {
          sessionId: scope.sessionId,
          harness: scope.harness,
          repository: scope.repository,
          scope: { kind: scope.kind, id: scope.id },
          status,
        },
      });

      await this.mailbox.sendMissionStatus(envelope, this.cancellation.signal);
    } catch (cause) {
      if (cause instanceof MissionControlRefusedKeyError) {
        this.refusal = cause;
        this.cancellation.abort();
      } else if (cause instanceof FlightRulesNotInstalledError) {
        this.flightRulesMissing = true;
        this.log.notice({
          event: 'relay',
          message: cause.message,
          now: new Date(),
        });
      } else {
        this.dropped(cause);
      }
    }
  }

  /** One scope record per distinct mission, keyed by repository, kind and id, taken from a session that has not ended. */
  private async liveScopes(): Promise<Map<string, MissionScopeRecord>> {
    const chosen = new Map<string, MissionScopeRecord>();

    for (const record of await this.scopes.list()) {
      const mission = `${record.repository ?? record.cwd}\n${record.kind}\n${record.id}`;
      if (!chosen.has(mission) && !(await this.hasEnded(record.sessionId))) {
        chosen.set(mission, record);
      }
    }

    return chosen;
  }

  private hasEnded(sessionId: string): Promise<boolean> {
    return this.ledger.underLock(sessionId, ({ ended }) =>
      Promise.resolve(ended),
    );
  }

  private dropped(cause: unknown): void {
    if (this.cancellation.signal.aborted || this.failureLogged) {
      return;
    }
    this.failureLogged = true;
    this.log.failure({ event: 'relay', cause, now: new Date() });
  }
}
