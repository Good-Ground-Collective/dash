import { z } from 'zod';

import type {
  Options,
  PermissionResult,
  SDKMessage,
  SDKUserMessage,
} from '@anthropic-ai/claude-agent-sdk/core';

import type {
  AgentQuery,
  AgentQueryHandle,
} from '#src/run/definitions/agent-query/agent-query.ts';

const streamSchema = z.custom<AsyncIterable<SDKUserMessage>>(
  (prompt) => Symbol.asyncIterator in Object(prompt),
);

export type ScriptStep =
  | { yield: SDKMessage }
  | { yieldAfterAbort: SDKMessage }
  | { call: { toolName: string; input: Record<string, string> } }
  | { awaitMessage: true }
  | { readAhead: true }
  | { awaitInterrupt: true }
  | { awaitInputEnd: true }
  | { awaitRelease: true }
  | { hang: true }
  | { throw: string };

/** A stand-in for the SDK's `query()` that plays a script and honours the abort controller. */
export class ScriptedQuery {
  readonly calls: {
    prompt: string | AsyncIterable<SDKUserMessage>;
    options: Options;
  }[] = [];
  readonly decisions: PermissionResult[] = [];
  readonly userMessages: SDKUserMessage[] = [];
  interrupts = 0;
  private readonly interrupted = Promise.withResolvers<void>();
  private permits = 0;
  private readonly waiters: (() => void)[] = [];
  private drain: Promise<void> | null = null;
  private readonly steps: ScriptStep[];
  private readonly interruptError: string | undefined;

  constructor(props: { steps: ScriptStep[]; interruptError?: string }) {
    this.steps = props.steps;
    this.interruptError = props.interruptError;
  }

  /** Lets a script waiting on `awaitRelease` go on; each call frees one such step. */
  release(): void {
    const waiter = this.waiters.shift();
    if (waiter === undefined) {
      this.permits += 1;
    } else {
      waiter();
    }
  }

  /** Lets stream callbacks run, without moving the faked clock, until `count` interrupts reached the SDK. */
  async untilInterrupts(count: number): Promise<void> {
    for (let turn = 0; turn < 200 && this.interrupts < count; turn += 1) {
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    }
  }

  readonly query: AgentQuery = (params): AgentQueryHandle => {
    this.calls.push(params);
    return {
      [Symbol.asyncIterator]: () => this.play(params),
      interrupt: () => {
        this.interrupts += 1;
        this.interrupted.resolve();
        return this.interruptError === undefined
          ? Promise.resolve(undefined)
          : Promise.reject(new Error(this.interruptError));
      },
    };
  };

  private async *play(params: {
    prompt: string | AsyncIterable<SDKUserMessage>;
    options: Options;
  }): AsyncGenerator<SDKMessage> {
    const { options } = params;
    const controller = options.abortController;
    const stream = streamSchema.safeParse(params.prompt);
    const input = stream.success ? stream.data[Symbol.asyncIterator]() : null;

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
      } else if ('awaitMessage' in step) {
        const next = await input?.next();
        if (next?.done === false) {
          this.userMessages.push(next.value);
        }
      } else if ('readAhead' in step) {
        this.drain = this.readAll(input);
      } else if ('awaitInterrupt' in step) {
        await this.interrupted.promise;
      } else if ('awaitInputEnd' in step) {
        if (this.drain === null) {
          while ((await input?.next())?.done === false) {
            continue;
          }
        } else {
          await this.drain;
        }
      } else if ('awaitRelease' in step) {
        await this.acquire();
      } else if ('throw' in step) {
        throw new Error(step.throw);
      } else {
        await this.untilAborted(controller);
        throw new Error('The operation was aborted');
      }
    }
  }

  /** Reads every prompt message at once, as the SDK does when it writes each one to the CLI as it is yielded. */
  private async readAll(
    input: AsyncIterator<SDKUserMessage> | null,
  ): Promise<void> {
    for (;;) {
      const next = await input?.next();
      if (next?.done !== false) {
        return;
      }
      this.userMessages.push(next.value);
    }
  }

  private acquire(): Promise<void> {
    if (this.permits > 0) {
      this.permits -= 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.waiters.push(resolve);
    });
  }

  private untilAborted(controller: AbortController | undefined): Promise<void> {
    return new Promise<void>((resolve) => {
      controller?.signal.addEventListener('abort', () => {
        resolve();
      });
    });
  }
}
