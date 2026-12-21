import type { ArtifactLine } from '#src/protocol/contracts/artifact-line.schema.ts';
import type { AnswerPublisher } from '#src/run/services/answer-publisher/answer-publisher.ts';

/** An `AnswerPublisher` that remembers the answers it was given and reports one fixed verdict. */
export class RecordingAnswerPublisher implements AnswerPublisher {
  readonly answers: string[] = [];

  private readonly verdict: ArtifactLine['verdict'];

  constructor(verdict: ArtifactLine['verdict'] = 'accepted') {
    this.verdict = verdict;
  }

  publish(props: { answer: string }): Promise<ArtifactLine> {
    this.answers.push(props.answer);
    return Promise.resolve({
      type: 'artifact',
      artifactId: 'artifact-1',
      version: 1,
      verdict: this.verdict,
    });
  }
}
