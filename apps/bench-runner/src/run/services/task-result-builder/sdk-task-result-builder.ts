import { z } from 'zod';

import type { ArtifactLine } from '#src/protocol/contracts/artifact-line.schema.ts';
import type { ResultLine } from '#src/protocol/contracts/result-line.schema.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';
import type { SessionFacts } from '#src/run/definitions/session-facts/session-facts.ts';
import type { WorkOutcome } from '#src/run/definitions/work-outcome/work-outcome.ts';
import type { TextTruncator } from '#src/run/services/text-truncator/text-truncator.ts';
import { Utf8TextTruncator } from '#src/run/services/text-truncator/utf8-text-truncator.ts';
import type { TaskResultBuilder } from '#src/run/services/task-result-builder/task-result-builder.ts';

const sdkTaskResultBuilderPropsSchema = z.object({
  answerLimitBytes: z
    .number()
    .int()
    .positive()
    .describe('The most bytes of the answer a result line carries.'),
});

export class SdkTaskResultBuilder implements TaskResultBuilder {
  private readonly answerLimitBytes: number;
  private readonly truncator: TextTruncator = new Utf8TextTruncator();

  constructor(props: z.input<typeof sdkTaskResultBuilderPropsSchema>) {
    this.answerLimitBytes =
      sdkTaskResultBuilderPropsSchema.parse(props).answerLimitBytes;
  }

  build(props: {
    outcome: WorkOutcome;
    facts: SessionFacts;
    elapsedMs: number;
  }): ResultLine {
    const { outcome, facts, elapsedMs } = props;

    const base = {
      type: 'result' as const,
      sessionId: facts.sessionId,
      durationMs: elapsedMs,
    };

    if (outcome.kind === 'aborted') {
      return { ...base, outcome: outcome.reason, errors: [] };
    }

    if (outcome.kind === 'mission-ended') {
      return {
        ...base,
        outcome: 'done',
        sessionId: outcome.sessionId ?? facts.sessionId,
        costUsd: outcome.costUsd,
        numTurns: outcome.numTurns,
        errors: [],
      };
    }

    if (outcome.kind === 'failed') {
      return {
        ...base,
        outcome: 'failed',
        failureCode: outcome.failureCode,
        errors: outcome.errors,
      };
    }

    if (outcome.summary === null) {
      return {
        ...base,
        outcome: 'failed',
        failureCode: this.failureCode(facts),
        errors: [
          ...this.pluginErrors(facts),
          'The agent ended without a result',
        ],
      };
    }

    return this.fromSummary({
      base,
      summary: outcome.summary,
      artifact: outcome.artifact,
      facts,
    });
  }

  private fromSummary(props: {
    base: Pick<ResultLine, 'type' | 'sessionId'>;
    summary: SdkResultSummary;
    artifact: ArtifactLine | null;
    facts: SessionFacts;
  }): ResultLine {
    const { summary, artifact, facts } = props;
    const reported = {
      ...props.base,
      sessionId: summary.sessionId,
      costUsd: summary.costUsd,
      numTurns: summary.numTurns,
      durationMs: summary.durationMs,
    };
    if (summary.succeeded && artifact?.verdict === 'rejected') {
      return {
        ...reported,
        outcome: 'failed',
        failureCode: 'artifact_refused',
        errors: [
          `artifact_refused: Dash refused version ${artifact.version} of artifact ${artifact.artifactId}`,
        ],
      };
    }
    if (summary.succeeded) {
      return {
        ...reported,
        outcome: 'done',
        answer: this.truncator.truncate(summary.answer, this.answerLimitBytes),
        artifactId: artifact?.artifactId,
        version: artifact?.version,
        errors: [],
      };
    }
    return {
      ...reported,
      outcome: 'failed',
      failureCode: this.failureCode(facts),
      errors: [...this.pluginErrors(facts), ...summary.errors],
    };
  }

  private failureCode(facts: SessionFacts): string {
    return facts.pluginErrors.length > 0 ? 'plugin_error' : 'runner_error';
  }

  private pluginErrors(facts: SessionFacts): string[] {
    return facts.pluginErrors.map(
      (error) => `Plugin ${error.plugin} failed to load: ${error.message}`,
    );
  }
}
