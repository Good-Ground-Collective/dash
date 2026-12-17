import { z } from 'zod';

import { HooksConfig } from '#src/config/hooks-config.js';
import { RelayConfig } from '#src/config/relay-config.js';
import {
  MissionControlRefusedKeyError,
  OpenQuestionExpiredError,
} from '#src/errors.js';
import { CachedApiBaseResolver } from '#src/services/api-base-resolver/api-base-resolver.js';
import { BestEffortPresenceRefresh } from '#src/services/heartbeat-relay/presence-refresh.js';
import { FileHookLog, type HookLog } from '#src/services/hook-log/hook-log.js';
import { ReaderLeaseRenewer } from '#src/services/reader-lease/reader-lease-renewer.js';
import {
  MailboxAnswerPoller,
  type AnswerPoller,
} from '#src/services/answer-poller/answer-poller.js';
import {
  MailboxStopPoller,
  type StopPoller,
} from '#src/services/stop-poller/stop-poller.js';
import { MailboxPass } from '#src/services/heartbeat-relay/mailbox-pass.js';
import { MailboxArtifactUploader } from '#src/services/artifact-uploader/mailbox-artifact-uploader.js';
import { FileConfirmedArtifacts } from '#src/services/confirmed-artifacts/confirmed-artifacts.js';
import { MailboxDelivery } from '#src/services/mailbox-delivery/mailbox-delivery.js';
import { MissionControlArtifacts } from '#src/services/mission-control-artifacts/mission-control-artifacts.js';
import { MissionControlIngest } from '#src/services/mission-control-ingest/mission-control-ingest.js';
import { MissionControlMailbox } from '#src/services/mission-control-mailbox/mission-control-mailbox.js';
import { FileMissionScopeStore } from '#src/services/mission-scope/mission-scope-store.js';
import { FlightRulesMissionSource } from '#src/services/mission-status/flight-rules-mission-source.js';
import {
  BestEffortMissionStatusRefresh,
  type MissionStatusRefresher,
} from '#src/services/mission-status/mission-status-refresh.js';
import {
  FileOpenQuestions,
  type OpenQuestions,
} from '#src/services/open-questions/open-questions.js';
import { OutboxDelivery } from '#src/services/outbox-delivery/outbox-delivery.js';
import {
  FilePresenceCache,
  type PresenceCache,
} from '#src/services/presence-cache/presence-cache.js';
import { RelayHaltRecord } from '#src/services/relay-halt-record/relay-halt-record.js';
import { RelayLock } from '#src/services/relay-lock/relay-lock.js';
import { RelayPermission } from '#src/services/relay-permission/relay-permission.js';
import { RelayTakeover } from '#src/services/relay-takeover/relay-takeover.js';
import { FileSessionLedger } from '#src/services/session-ledger/session-ledger.js';

const outboxHeartbeatRelayPropsSchema = z.object({
  config: z.instanceof(HooksConfig),
  relayConfig: z.instanceof(RelayConfig),
  minBackoffMs: z.int().positive().default(1_000),
  maxBackoffMs: z
    .int()
    .positive()
    .default(5 * 60_000)
    .describe(
      'The longest wait between attempts while Mission Control is unreachable. The relay keeps trying for as long as it is.',
    ),
});

export type OutboxHeartbeatRelayProps = z.input<
  typeof outboxHeartbeatRelayPropsSchema
>;

/**
 * How a relay run ended: `drained`, every line delivered and nothing new for the idle period;
 * `halted`, Mission Control refused the key; `busy`, another relay already runs or took the pid
 * file over from this one, which then stopped without touching it; or `deferred`,
 * the bench daemon is the sender, because its service is installed or it asked this relay to hand
 * over, and the relay stopped after saving the cursor of the batch it had in flight.
 */
export type RelayOutcome = 'drained' | 'halted' | 'busy' | 'deferred';

/** Carries heartbeats from the local outbox, and envelopes from session mailboxes, to Mission Control. */
export interface HeartbeatRelay {
  run(): Promise<RelayOutcome>;
}

/**
 * A relay that runs while there is something to send and exits once the outbox has been drained
 * and quiet for the idle period. While a question it delivered is open, its answer unacknowledged, or an
 * artifact it delivered awaits its verdict (for up to two minutes), it never exits idle: it fetches
 * answers and verdicts every `answerPollMs` into the session inboxes. It also
 * refreshes the cached "I'm away" flag every `presencePollMs`. It keeps its reader lease fresh every
 * `leaseRenewMs`, and drops it when it halts or hands over. One runs per state directory. While
 * Mission Control is unreachable it backs off exponentially, with jitter, up to `maxBackoffMs`;
 * mailbox failures back off on their own schedule, so they never slow heartbeats. A 401 or 403
 * stops it until the configuration changes, as does losing permission (`RelayPermission`) or a
 * hand-over request from the bench daemon (`RelayTakeover`), checked between batches.
 */
export class OutboxHeartbeatRelay implements HeartbeatRelay {
  private readonly config: HooksConfig;
  private readonly relayConfig: RelayConfig;
  private readonly minBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly log: HookLog;
  private readonly lock: RelayLock;
  private readonly delivery: OutboxDelivery;
  private readonly mailboxDelivery: MailboxDelivery;
  private readonly openQuestions: OpenQuestions;
  private readonly answerPoller: AnswerPoller;
  private readonly stopPoller: StopPoller;
  private readonly presenceCache: PresenceCache;
  private readonly mailbox: MissionControlMailbox;

  constructor(props: OutboxHeartbeatRelayProps) {
    const valid = outboxHeartbeatRelayPropsSchema.parse(props);

    this.config = valid.config;
    this.relayConfig = valid.relayConfig;
    this.minBackoffMs = valid.minBackoffMs;
    this.maxBackoffMs = valid.maxBackoffMs;
    this.log = new FileHookLog({ logPath: valid.config.relayLogPath });
    this.lock = new RelayLock({ pidPath: valid.config.relayPidPath });
    const resolver = new CachedApiBaseResolver({ config: valid.config });
    this.delivery = new OutboxDelivery({
      config: valid.config,
      ingest: new MissionControlIngest({
        config: valid.relayConfig,
        resolver,
      }),
      log: this.log,
    });
    const mailbox = new MissionControlMailbox({
      config: valid.relayConfig,
      resolver,
    });
    this.mailbox = mailbox;
    this.openQuestions = new FileOpenQuestions({
      filePath: valid.config.openQuestionsPath,
    });
    this.mailboxDelivery = new MailboxDelivery({
      config: valid.config,
      mailbox,
      log: this.log,
      openQuestions: this.openQuestions,
      uploader: new MailboxArtifactUploader({
        config: valid.config,
        artifacts: new MissionControlArtifacts({
          config: valid.relayConfig,
          resolver,
        }),
        confirmed: new FileConfirmedArtifacts({
          filePath: valid.config.confirmedArtifactsPath,
        }),
        log: this.log,
      }),
    });
    this.answerPoller = new MailboxAnswerPoller({
      config: valid.config,
      mailbox,
      openQuestions: this.openQuestions,
      log: this.log,
    });
    this.stopPoller = new MailboxStopPoller({
      config: valid.config,
      mailbox,
      log: this.log,
    });
    this.presenceCache = new FilePresenceCache({
      config: valid.config,
      mailbox,
    });
  }

  /**
   * After letting go of the lock it looks once more: a hook that appended while this relay was
   * exiting saw it still running and didn't start another, so its line would otherwise wait.
   */
  async run(): Promise<RelayOutcome> {
    if (this.isHalted()) {
      return 'halted';
    }
    if (this.mustHandOver()) {
      return 'deferred';
    }
    if (!(await this.lock.acquire())) {
      return 'busy';
    }

    for (;;) {
      let outcome: RelayOutcome;
      try {
        outcome = await this.relayUntilIdle();
      } finally {
        await this.lock.release();
      }

      const more = outcome === 'drained' && (await this.hasUndelivered());
      if (!more || this.mustHandOver() || !(await this.lock.acquire())) {
        return outcome;
      }
    }
  }

  private async relayUntilIdle(): Promise<
    'drained' | 'halted' | 'deferred' | 'busy'
  > {
    let quietSince = Date.now();
    let failures = 0;
    const mailboxPass = this.newMailboxPass();
    const presence = new BestEffortPresenceRefresh({
      cache: this.presenceCache,
      log: this.log,
      intervalMs: this.relayConfig.presencePollMs,
    });
    const missionStatus = this.missionStatusRefresh();
    await this.openQuestions.load();
    const lease = this.startReaderLease();

    try {
      for (;;) {
        if (this.mustHandOver()) {
          await lease.retire();
          return 'deferred';
        }
        if (!this.lock.holdsLock()) {
          return 'busy';
        }

        try {
          await this.expireStaleQuestions();
          const heartbeats = await this.delivery.deliverAll();

          const mailboxActive = await mailboxPass.run();
          await presence.refreshIfDue();
          await missionStatus.refreshIfDue();

          if (heartbeats || mailboxActive) {
            quietSince = Date.now();
          } else if (
            !mailboxPass.failing &&
            !mailboxPass.hasOutstandingAnswers() &&
            Date.now() - quietSince >= this.relayConfig.idleExitMs
          ) {
            await lease.park();
            return 'drained';
          }
          failures = 0;
          await OutboxHeartbeatRelay.sleep(this.relayConfig.pollMs);
        } catch (cause) {
          if (cause instanceof MissionControlRefusedKeyError) {
            await this.halt(cause);
            await lease.retire();
            return 'halted';
          }
          if (failures === 0) {
            this.log.failure({ event: 'relay', cause, now: new Date() });
          }
          failures += 1;
          await OutboxHeartbeatRelay.sleep(this.backoffMs(failures));
        }
      }
    } finally {
      missionStatus.stop();
      await lease.stop();
    }
  }

  private newMailboxPass(): MailboxPass {
    return new MailboxPass({
      relayConfig: this.relayConfig,
      delivery: this.mailboxDelivery,
      answerPoller: this.answerPoller,
      stopPoller: this.stopPoller,
      openQuestions: this.openQuestions,
      log: this.log,
      backoffMs: (failures) => this.backoffMs(failures),
    });
  }

  /** Starts renewing the relay's reader lease on a timer of its own, while the lock is held. */
  private startReaderLease(): ReaderLeaseRenewer {
    return ReaderLeaseRenewer.startForRelay({
      config: this.config,
      relayConfig: this.relayConfig,
      log: this.log,
      holdsLock: () => this.lock.holdsLock(),
    });
  }

  private missionStatusRefresh(): MissionStatusRefresher {
    return new BestEffortMissionStatusRefresh({
      scopes: new FileMissionScopeStore({ config: this.config }),
      ledger: new FileSessionLedger({ config: this.config }),
      source: new FlightRulesMissionSource(),
      mailbox: this.mailbox,
      log: this.log,
      intervalMs: this.relayConfig.missionPollMs,
    });
  }

  private async expireStaleQuestions(): Promise<void> {
    const now = new Date();

    for (const questionId of this.openQuestions.expire()) {
      this.log.failure({
        event: 'relay',
        cause: new OpenQuestionExpiredError({ questionId }),
        now,
      });
    }
    await this.openQuestions.save();
  }

  private async hasUndelivered(): Promise<boolean> {
    return (
      (await this.delivery.hasUndelivered()) ||
      (await this.mailboxDelivery.hasUndelivered())
    );
  }

  private async halt(cause: MissionControlRefusedKeyError): Promise<void> {
    const now = new Date();
    this.log.failure({ event: 'relay', cause, now });
    await RelayHaltRecord.record({
      haltPath: this.config.relayHaltPath,
      fingerprint: this.relayConfig.fingerprint,
      status: cause.status,
      now,
    });
  }

  private mustHandOver(): boolean {
    return (
      !RelayPermission.mayRelay(this.config) ||
      RelayTakeover.isRequested(this.config.relayTakeoverPath)
    );
  }

  private isHalted(): boolean {
    return RelayHaltRecord.isHalted(
      this.config.relayHaltPath,
      this.relayConfig.fingerprint,
    );
  }

  /** Doubles from `minBackoffMs` with each failure in a row, capped, and spread by up to half so relays don't retry in step. */
  private backoffMs(failures: number): number {
    const ceiling = Math.min(
      this.maxBackoffMs,
      this.minBackoffMs * 2 ** Math.min(failures - 1, 30),
    );
    return Math.round(ceiling * (0.5 + Math.random() / 2));
  }

  /** The global `setTimeout`, so tests can drive polls and backoff with fake timers. */
  private static sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }
}
