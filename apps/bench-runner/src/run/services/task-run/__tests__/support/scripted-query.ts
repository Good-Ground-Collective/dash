import type { Options, SDKMessage } from '@anthropic-ai/claude-agent-sdk/core';

export type ScriptStep =
  | { yield: SDKMessage }
  | { yieldAfterAbort: SDKMessage }
  | { hang: true }
  | { throw: string };

/** A stand-in for the SDK's `query()` that plays a script and honours the abort controller. */
export class ScriptedQuery {
  readonly calls: { prompt: string; options: Options }[] = [];
  private readonly steps: ScriptStep[];

  constructor(props: { steps: ScriptStep[] }) {
    this.steps = props.steps;
  }

  readonly query = (params: {
    prompt: string;
    options: Options;
  }): AsyncIterable<SDKMessage> => {
    this.calls.push(params);
    return this.play(params.options.abortController);
  };

  private async *play(
    controller: AbortController | undefined,
  ): AsyncGenerator<SDKMessage> {
    for (const step of this.steps) {
      if ('yield' in step) {
        yield step.yield;
      } else if ('yieldAfterAbort' in step) {
        await this.untilAborted(controller);
        yield step.yieldAfterAbort;
      } else if ('throw' in step) {
        throw new Error(step.throw);
      } else {
        await this.untilAborted(controller);
        throw new Error('The operation was aborted');
      }
    }
  }

  private untilAborted(controller: AbortController | undefined): Promise<void> {
    return new Promise<void>((resolve) => {
      controller?.signal.addEventListener('abort', () => {
        resolve();
      });
    });
  }
}
