import type { ArtifactLine } from '#src/protocol/contracts/artifact-line.schema.ts';
import type { AnswerPublisher } from '#src/run/services/answer-publisher/answer-publisher.ts';

/** An `AnswerPublisher` whose promise the test settles: by hand, or the moment the publish signal aborts. */
export class ControlledAnswerPublisher implements AnswerPublisher {
  readonly started: Promise<void>;
  private readonly startedSignal = Promise.withResolvers<void>();
  private readonly pending = Promise.withResolvers<ArtifactLine>();
  private settleOnAbortWith: ArtifactLine | null = null;

  constructor() {
    this.started = this.startedSignal.promise;
  }

  publish(props: { signal: AbortSignal }): Promise<ArtifactLine> {
    props.signal.addEventListener('abort', () => {
      if (this.settleOnAbortWith !== null) {
        this.pending.resolve(this.settleOnAbortWith);
      }
    });
    this.startedSignal.resolve();
    return this.pending.promise;
  }

  /** Settles the publish now. */
  settle(verdict: ArtifactLine['verdict']): void {
    this.pending.resolve(ControlledAnswerPublisher.line(verdict));
  }

  /** Settles the publish in the same tick the signal aborts, as `MailboxTaskArtifactPublisher` does with `queued`. */
  settleWhenAborted(verdict: ArtifactLine['verdict']): void {
    this.settleOnAbortWith = ControlledAnswerPublisher.line(verdict);
  }

  private static line(verdict: ArtifactLine['verdict']): ArtifactLine {
    return { type: 'artifact', artifactId: 'artifact-1', version: 1, verdict };
  }
}
