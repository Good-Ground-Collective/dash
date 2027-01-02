import { z } from 'zod';

import type {
  Options,
  PermissionResult,
  SDKControlInitializeResponse,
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

/** A change of model or effort the runner made on the session. */
export type SettingsCall =
  { model: string | undefined } | { effortLevel: string | null | undefined };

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

const scriptedQueryPropsSchema = z.object({
  steps: z.custom<ScriptStep[]>().describe('The script the session plays.'),
  interruptError: z
    .string()
    .optional()
    .describe('What an interrupt is rejected with; absent means it succeeds.'),
  onSettings: z
    .custom<(call: SettingsCall) => Promise<void>>()
    .default(() => () => Promise.resolve())
    .describe('How the session answers a change; by default at once.'),
  initialization: z
    .custom<() => Promise<SDKControlInitializeResponse>>()
    .default(() => () => new Promise<SDKControlInitializeResponse>(() => {}))
    .describe('What answers for the lists of the session; by default never.'),
});

/** A stand-in for the SDK's `query()` that plays a script and honours the abort controller. */
export class ScriptedQuery {
  readonly calls: {
    prompt: string | AsyncIterable<SDKUserMessage>;
    options: Options;
  }[] = [];
  readonly decisions: PermissionResult[] = [];
  readonly userMessages: SDKUserMessage[] = [];
  interrupts = 0;
  /** How many messages had been read when each interrupt reached the SDK. */
  readonly readAtInterrupts: number[] = [];
  readonly settingsCalls: SettingsCall[] = [];
  private readonly interrupted = Promise.withResolvers<void>();
  private permits = 0;
  private readonly waiters: (() => void)[] = [];
  private drain: Promise<void> | null = null;
  private readonly steps: ScriptStep[];
  private readonly interruptError: string | undefined;
  private readonly onSettings: (call: SettingsCall) => Promise<void>;

  private readonly initialization: () => Promise<SDKControlInitializeResponse>;

  constructor(props: z.input<typeof scriptedQueryPropsSchema>) {
    const { steps, interruptError, onSettings, initialization } =
      scriptedQueryPropsSchema.parse(props);
    this.initialization = initialization;
    this.steps = steps;
    this.interruptError = interruptError;
    this.onSettings = onSettings;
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
        this.readAtInterrupts.push(this.userMessages.length);
        this.interrupted.resolve();
        return this.interruptError === undefined
          ? Promise.resolve(undefined)
          : Promise.reject(new Error(this.interruptError));
      },
      setModel: (model) => this.settingsCall({ model }),
      applyFlagSettings: ({ effortLevel }) =>
        this.settingsCall({ effortLevel }),
      initializationResult: () => this.initialization(),
    };
  };

  private settingsCall(call: SettingsCall): Promise<void> {
    this.settingsCalls.push(call);
    return this.onSettings(call);
  }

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
