/** The hook was run with a subcommand that names no Claude Code hook event. */
export class UnknownHookEventError extends Error {
  override name = 'UnknownHookEventError';

  constructor(props: { command: string }) {
    super(`'${props.command}' is not a hook event dash-hooks handles`);
  }
}

/** Another hook process held the session's lock for longer than a heartbeat may wait. */
export class SessionLockTimeoutError extends Error {
  override name = 'SessionLockTimeoutError';

  constructor(props: { lockPath: string; waitedMs: number }) {
    super(
      `Gave up on the session lock ${props.lockPath} after ${props.waitedMs} ms`,
    );
  }
}

/** A heartbeat stayed over the outbox line limit even after every trimming step. */
export class HeartbeatTooLargeError extends Error {
  override name = 'HeartbeatTooLargeError';

  constructor(props: { bytes: number; limit: number }) {
    super(
      `The heartbeat is ${props.bytes} bytes after trimming; outbox lines must stay under ${props.limit}`,
    );
  }
}

/** Retention could not delete some expired outbox or session files; the rest were still pruned. */
export class OutboxRetentionError extends Error {
  override name = 'OutboxRetentionError';

  constructor(props: { failures: { file: string; cause: unknown }[] }) {
    super(
      `Could not delete ${props.failures.length} expired file(s): ${props.failures
        .map(
          ({ file, cause }) =>
            `${file} (${cause instanceof Error ? cause.message : String(cause)})`,
        )
        .join('; ')}`,
    );
  }
}

/** The relay's configuration file can be read by other users, so the key in it is not used. */
export class RelayConfigExposedError extends Error {
  override name = 'RelayConfigExposedError';

  constructor(props: { configPath: string; mode: number }) {
    super(
      `${props.configPath} holds an API key but has mode ${(props.mode & 0o777).toString(8)}; run chmod 600 on it`,
    );
  }
}

/** `dash-hooks relay` ran with no configuration file and no `DASH_API_*` variables. */
export class RelayNotConfiguredError extends Error {
  override name = 'RelayNotConfiguredError';

  constructor(props: { configPath: string }) {
    super(
      `The relay has nowhere to send heartbeats: create ${props.configPath} with apiUrl, apiKey and reporterName`,
    );
  }
}

/** The relay's configuration is missing a setting or has one that doesn't parse. Names the fields, never their values. */
export class RelayConfigInvalidError extends Error {
  override name = 'RelayConfigInvalidError';

  constructor(props: { configPath: string; fields: string[] }) {
    super(
      `The relay configuration (${props.configPath} and DASH_* variables) has missing or invalid fields: ${props.fields.join(', ')}`,
    );
  }
}

/** Mission Control refused the relay's API key. Retrying can't help until the key, URL or reporter name changes. */
export class MissionControlRefusedKeyError extends Error {
  override name = 'MissionControlRefusedKeyError';
  readonly status: number;

  constructor(props: { status: number }) {
    super(
      `Mission Control answered ${props.status} to the relay's API key; the relay stopped and starts again once the key, URL or reporter name changes`,
    );
    this.status = props.status;
  }
}

/** Mission Control couldn't take a batch right now: unreachable, failing, or answering something unexpected. The relay retries. */
export class MissionControlUnavailableError extends Error {
  override name = 'MissionControlUnavailableError';
  readonly detail: string;

  constructor(props: { detail: string; cause?: unknown }) {
    super(`Mission Control could not take heartbeats: ${props.detail}`, {
      cause: props.cause,
    });
    this.detail = props.detail;
  }
}

/** Mission Control refused a mailbox request for being over its size limit. Sending the envelopes one at a time finds which one is too large. */
export class MailboxRequestTooLargeError extends Error {
  override name = 'MailboxRequestTooLargeError';

  constructor() {
    super('Mission Control answered HTTP 413 to a mailbox request');
  }
}

/** A mailbox envelope too large for Mission Control even alone. The relay renames it aside rather than retry it. */
export class OversizedMailboxFileError extends Error {
  override name = 'OversizedMailboxFileError';

  constructor(props: { file: string; movedTo: string }) {
    super(
      `${props.file} is larger than Mission Control accepts; moving it to ${props.movedTo}`,
    );
  }
}

/** Mission Control answered `invalid` for one heartbeat. The relay skips past it so it can't hold up the rest. */
export class HeartbeatRejectedError extends Error {
  override name = 'HeartbeatRejectedError';

  constructor(props: {
    outboxPath: string;
    seq: number | undefined;
    issues: { path: string; message: string }[];
  }) {
    super(
      `Mission Control rejected seq ${props.seq ?? '?'} from ${props.outboxPath}: ${props.issues
        .map(({ path, message }) => `${path || '(root)'} ${message}`)
        .join('; ')}`,
    );
  }
}

/** An outbox line that isn't JSON. The relay skips it rather than sending it. */
export class UnreadableOutboxLineError extends Error {
  override name = 'UnreadableOutboxLineError';

  constructor(props: { outboxPath: string; offset: number }) {
    super(
      `Skipped a line of ${props.outboxPath} at byte ${props.offset} that is not JSON`,
    );
  }
}

/** Mission Control answered `invalid` for one mailbox envelope. The relay deletes the file so it can't be sent again for nothing. */
export class MailboxEnvelopeRejectedError extends Error {
  override name = 'MailboxEnvelopeRejectedError';

  constructor(props: {
    file: string;
    reason: string;
    issues: { path: string; message: string }[];
  }) {
    super(
      `Mission Control rejected ${props.file} as ${props.reason}${props.issues
        .map(({ path, message }) => `; ${path || '(root)'} ${message}`)
        .join('')}`,
    );
  }
}

/** A mailbox outbox file that isn't JSON. The relay renames it aside rather than retry it. */
export class UnreadableMailboxFileError extends Error {
  override name = 'UnreadableMailboxFileError';

  constructor(props: {
    file: string;
    movedTo: string;
    reason?: string | undefined;
  }) {
    const why =
      props.reason === undefined
        ? 'is not JSON'
        : `could not be read (${props.reason})`;
    super(`${props.file} ${why}; moving it to ${props.movedTo}`);
  }
}

/** An upstream refused the tee's credentials. Exports bound for it stay buffered and are retried, since a key can be fixed while the laptop runs. */
export class MetricsUpstreamRefusedError extends Error {
  override name = 'MetricsUpstreamRefusedError';
  readonly status: number;

  constructor(props: { host: string; status: number }) {
    super(`${props.host} answered ${props.status} to the tee's credentials`);
    this.status = props.status;
  }
}

/** An upstream couldn't take an export right now: unreachable, failing or slow. The export is worth retrying. */
export class MetricsUpstreamUnavailableError extends Error {
  override name = 'MetricsUpstreamUnavailableError';

  constructor(props: { host: string; detail: string }) {
    super(`${props.host} could not take a metrics export: ${props.detail}`);
  }
}

/** An upstream answered that it will never accept this export. The tee drops it so it can't hold up the exports behind it. */
export class MetricsUpstreamRejectedError extends Error {
  override name = 'MetricsUpstreamRejectedError';
  readonly status: number;

  constructor(props: { host: string; status: number }) {
    super(`${props.host} rejected a metrics export with HTTP ${props.status}`);
    this.status = props.status;
  }
}

/** The tee's settings in hooks.json don't parse. Names the fields, never their values, because headers hold secrets. */
export class TeeConfigInvalidError extends Error {
  override name = 'TeeConfigInvalidError';

  constructor(props: { configPath: string; fields: string[] }) {
    super(
      `The "tee" section of ${props.configPath} has missing or invalid fields: ${props.fields.join(', ')}`,
    );
  }
}

/** `dash-hooks tee` ran without Dash configured or without a `tee` section in hooks.json. */
export class TeeNotConfiguredError extends Error {
  override name = 'TeeNotConfiguredError';

  constructor() {
    super(
      'The tee has nothing to run: configure the relay and add a "tee" section to hooks.json',
    );
  }
}

/** Another process already listens on the tee's port, so Claude Code's exports would reach it instead. */
export class TeePortInUseError extends Error {
  override name = 'TeePortInUseError';

  constructor(props: { port: number }) {
    super(
      `The tee can't listen on 127.0.0.1:${props.port}: the port is in use`,
    );
  }
}

/** A buffered export that can't be read back, such as a file cut short by a full disk. The tee discards it. */
export class UnreadableMetricsExportError extends Error {
  override name = 'UnreadableMetricsExportError';

  constructor(props: { exportPath: string }) {
    super(
      `Discarded the buffered metrics export ${props.exportPath}: it is not readable`,
    );
  }
}

/** `dash-hooks away` was run with anything but `on`, `off` or nothing. */
export class AwayUsageError extends Error {
  override name = 'AwayUsageError';

  constructor() {
    super('Usage: dash-hooks away [on|off]');
  }
}

/** `dash-hooks away` could not read the flag from Mission Control and the cache has no usable copy. */
export class AwayUnknownError extends Error {
  override name = 'AwayUnknownError';

  constructor(props: { cause: unknown }) {
    super(
      'Mission Control could not be reached and there is no cached "I\'m away" flag',
      { cause: props.cause },
    );
  }
}

/** `dash-hooks await` was run without a question ID that is a UUID, or with a timeout that is not a positive number of seconds. */
export class AwaitUsageError extends Error {
  override name = 'AwaitUsageError';

  constructor(props: { detail: string }) {
    super(
      `${props.detail}. Usage: dash-hooks await <questionId> [--timeout <seconds>]`,
    );
  }
}

/** The file at a question's answer path is not an `agent.answer` for that question: it is not JSON, does not match the schema, or settles a different question. */
export class UnreadableAnswerError extends Error {
  override name = 'UnreadableAnswerError';

  constructor(props: { file: string; detail: string }) {
    super(`The answer file ${props.file} is not usable: ${props.detail}`);
  }
}

/** An inbox item Mission Control handed over that is not a valid answer, `artifact.status` or `artifact.comment`. The relay acknowledges it when it can name its id, so it is not handed over again. */
export class InvalidInboxItemError extends Error {
  override name = 'InvalidInboxItemError';

  constructor(props: { ackId: string | undefined; issues: string[] }) {
    super(
      `Mission Control sent an invalid inbox item${props.ackId === undefined ? '' : ` ${props.ackId}`}: ${props.issues.join('; ')}`,
    );
  }
}

/** An inbox item arrived for a session whose mailbox folder no longer exists. The relay acknowledges it and writes nothing. */
export class InboxSessionGoneError extends Error {
  override name = 'InboxSessionGoneError';

  constructor(props: { fileName: string; sessionId: string }) {
    super(
      `Inbox file ${props.fileName} dropped: session ${props.sessionId} has no mailbox folder any more`,
    );
  }
}

/** An inbox item whose file name or session does not fit its envelope, so writing it could put a file where no reader looks. The relay acknowledges it and writes nothing. */
export class UnexpectedInboxFileError extends Error {
  override name = 'UnexpectedInboxFileError';

  constructor(props: { fileName: string; sessionId: string; detail: string }) {
    super(
      `Inbox file ${JSON.stringify(props.fileName)} for session ${JSON.stringify(props.sessionId)} dropped: ${props.detail}`,
    );
  }
}

/** Mission Control answered 409 to a mailbox request: an envelope names artifact content or an artifact it does not hold yet. The relay keeps every file and sends the batch again. */
export class MailboxContentMissingError extends Error {
  override name = 'MailboxContentMissingError';
  readonly hashes: string[];
  readonly artifactIds: string[];

  constructor(props: { hashes: string[]; artifactIds: string[] }) {
    super(
      `Mission Control lacks content (${props.hashes.length} hashes) or artifacts (${props.artifactIds.length}) the batch names; keeping the files to send again`,
    );
    this.hashes = props.hashes;
    this.artifactIds = props.artifactIds;
  }
}

/** An `agent.artifact` that cannot be delivered: its content is missing locally or Mission Control refused it. The relay writes the reason into the session's inbox as an `artifact.status` and deletes the envelope. */
export class ArtifactRejectedError extends Error {
  override name = 'ArtifactRejectedError';

  constructor(props: { file: string; code: string; message: string }) {
    super(`${props.file} rejected as ${props.code}: ${props.message}`);
  }
}

/** A question stayed open past the await timeout plus its margin with no answer, so the relay stopped waiting for it. */
export class OpenQuestionExpiredError extends Error {
  override name = 'OpenQuestionExpiredError';

  constructor(props: { questionId: string }) {
    super(
      `Question ${props.questionId} dropped: no answer came within the await timeout, so no agent is still waiting`,
    );
  }
}

/** No `flight-rules` executable is on the relay's PATH, so no mission status is read on this machine. */
export class FlightRulesNotInstalledError extends Error {
  override name = 'FlightRulesNotInstalledError';

  constructor() {
    super('flight-rules is not installed, so mission status is not reported');
  }
}

/** `flight-rules mission status` gave nothing a snapshot can be made of: it failed, timed out, or printed JSON that is not the v1 status. */
export class MissionStatusUnreadableError extends Error {
  override name = 'MissionStatusUnreadableError';

  constructor(props: {
    kind: string;
    id: string;
    detail: string;
    cause?: unknown;
  }) {
    super(
      `flight-rules mission status ${props.kind} ${props.id} gave no report: ${props.detail}`,
      { cause: props.cause },
    );
  }
}
