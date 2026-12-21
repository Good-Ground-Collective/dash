import { z } from 'zod';

import type { ResultLine } from '#src/protocol/contracts/result-line.schema.ts';
import type { SdkResultSummary } from '#src/run/definitions/sdk-result-summary/sdk-result-summary.ts';
import type { SessionFacts } from '#src/run/definitions/session-facts/session-facts.ts';
import type { WorkOutcome } from '#src/run/definitions/work-outcome/work-outcome.ts';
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

    return this.fromSummary(base, outcome.summary, facts);
  }

  private fromSummary(
    base: Pick<ResultLine, 'type' | 'sessionId'>,
    summary: SdkResultSummary,
    facts: SessionFacts,
  ): ResultLine {
    const reported = {
      ...base,
      sessionId: summary.sessionId,
      costUsd: summary.costUsd,
      numTurns: summary.numTurns,
      durationMs: summary.durationMs,
    };
    if (summary.succeeded) {
      return {
        ...reported,
        outcome: 'done',
        answer: this.truncate(summary.answer),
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

  private truncate(answer: string): string {
    const bytes = Buffer.from(answer, 'utf8');
    if (bytes.length <= this.answerLimitBytes) {
      return answer;
    }
    let end = this.answerLimitBytes;
    while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) {
      end -= 1;
    }
    return bytes.subarray(0, end).toString('utf8');
  }
}
