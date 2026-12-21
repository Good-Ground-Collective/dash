import type { ArtifactLine } from '#src/protocol/contracts/artifact-line.schema.ts';
import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';

export interface AnswerPublisher {
  /** Puts the answer in Dash as a document for the owner and reports what Dash decided. */
  publish(props: {
    start: StartLine;
    sessionId: string;
    answer: string;
    signal: AbortSignal;
  }): Promise<ArtifactLine>;
}
