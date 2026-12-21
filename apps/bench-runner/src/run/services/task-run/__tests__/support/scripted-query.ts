import type {
  Options,
  PermissionResult,
  SDKMessage,
} from '@anthropic-ai/claude-agent-sdk/core';

export type ScriptStep =
  | { yield: SDKMessage }
  | { yieldAfterAbort: SDKMessage }
  | { call: { toolName: string; input: Record<string, string> } }
  | { hang: true }
  | { throw: string };

/** A stand-in for the SDK's `query()` that plays a script and honours the abort controller. */
export class ScriptedQuery {
  readonly calls: { prompt: string; options: Options }[] = [];
  readonly decisions: PermissionResult[] = [];
  private readonly steps: ScriptStep[];

  constructor(props: { steps: ScriptStep[] }) {
    this.steps = props.steps;
  }

  readonly query = (params: {
    prompt: string;
    options: Options;
  }): AsyncIterable<SDKMessage> => {
    this.calls.push(params);
    return this.play(params.options);
  };

  private async *play(options: Options): AsyncGenerator<SDKMessage> {
    const controller = options.abortController;

    for (const step of this.steps) {
      if ('call' in step) {
        const decision = await options.canUseTool?.(
          step.call.toolName,
          step.call.input,
          {
            signal: new AbortController().signal,
            toolUseID: 'toolu_1',
            requestId: 'request-1',
          },
        );
        if (decision !== undefined && decision !== null) {
          this.decisions.push(decision);
        }
      } else if ('yield' in step) {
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
