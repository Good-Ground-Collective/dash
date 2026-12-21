import type { ArtifactLine } from '#src/protocol/contracts/artifact-line.schema.ts';
import type { AnswerPublisher } from '#src/run/services/answer-publisher/answer-publisher.ts';

/** An `AnswerPublisher` that remembers the answers it was given and accepts every one. */
export class RecordingAnswerPublisher implements AnswerPublisher {
  readonly answers: string[] = [];

  publish(props: { answer: string }): Promise<ArtifactLine> {
    this.answers.push(props.answer);
    return Promise.resolve({
      type: 'artifact',
      artifactId: 'artifact-1',
      version: 1,
      verdict: 'accepted',
    });
  }
}
