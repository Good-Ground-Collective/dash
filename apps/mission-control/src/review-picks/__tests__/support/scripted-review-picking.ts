import type { ReviewPickJudgment } from '#src/review-picks/contracts/review-pick-judgment.ts';
import type { ReviewPicking } from '#src/review-picks/services/review-picking/review-picking.ts';

type Call = {
  userId: string;
  workspaceId: string;
  nodeId: string;
  now: Date;
};
type Settling = Omit<Call, 'workspaceId'> & { judgment: ReviewPickJudgment };

/** Judges as it is told, and keeps what it was asked, so a test sees how often the workflow called it and with what. A held judgment waits until `release`. */
export class ScriptedReviewPicking implements ReviewPicking {
  readonly judged: Call[] = [];
  readonly settled: Settling[] = [];
  private readonly answers: (ReviewPickJudgment | Error)[] = [];
  private readonly settleFailures: Error[] = [];
  private hold: PromiseWithResolvers<undefined> | null = null;

  judgedOf(nodeId: string): Call[] {
    return this.judged.filter((call) => call.nodeId === nodeId);
  }

  answer(judgment: ReviewPickJudgment | Error): this {
    this.answers.push(judgment);
    return this;
  }

  failSettlingOnce(error: Error): this {
    this.settleFailures.push(error);
    return this;
  }

  holdJudging(): this {
    this.hold = Promise.withResolvers<undefined>();
    return this;
  }

  release(): void {
    this.hold?.resolve(undefined);
  }

  async judge(props: Call): Promise<ReviewPickJudgment> {
    this.judged.push(props);
    await this.hold?.promise;
    const answer = this.answers.shift();
    if (answer === undefined) {
      throw new Error('No judgment scripted');
    }
    if (answer instanceof Error) {
      throw answer;
    }
    return answer;
  }

  async settle(props: Settling): Promise<void> {
    this.settled.push(props);
    const failure = this.settleFailures.shift();
    if (failure !== undefined) {
      throw failure;
    }
  }
}
