import type { PermissionResult } from '@anthropic-ai/claude-agent-sdk/core';
import {
  AskRedirectReason,
  type TaskPermissionAsk,
  type TaskPermissionResult,
} from '@good-ground-collective/dash-hooks/task-runtime';
import { z } from 'zod';

import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { TaskPermissions } from '#src/run/services/task-permissions/task-permissions.ts';

const ownerTaskPermissionsPropsSchema = z.object({
  ask: z
    .custom<TaskPermissionAsk>()
    .describe('Puts a permission prompt in front of the owner in Dash.'),
  writer: z
    .custom<LineWriter>()
    .describe('Where the waiting and settled lines go.'),
  mailboxRoot: z
    .string()
    .startsWith('/')
    .describe("The folder holding every session's mailbox."),
  deadlineMarginMs: z
    .number()
    .int()
    .nonnegative()
    .describe('How long before the task deadline a prompt must have ended.'),
});

const toolInputSchema = z.record(z.string(), z.json());

interface AskedPrompt {
  questionId: string | undefined;
}

interface Decision {
  start: StartLine;
  sessionId: string | undefined;
  toolName: string;
  input: unknown;
  toolUseId: string;
  signal: AbortSignal;
}

/**
 * `TaskPermissions` that sends every call reaching it to the owner in Needs you and waits for the
 * answer, never past the task deadline less a margin. `AskUserQuestion` is not asked: it is denied
 * with the text that sends the agent to `ask_human`.
 */
export class OwnerTaskPermissions implements TaskPermissions {
  private readonly props: z.output<typeof ownerTaskPermissionsPropsSchema>;
  private readonly open = new Set<Promise<PermissionResult>>();

  constructor(props: z.input<typeof ownerTaskPermissionsPropsSchema>) {
    this.props = ownerTaskPermissionsPropsSchema.parse(props);
  }

  async decide(props: Decision): Promise<PermissionResult> {
    const pending = this.decision(props);
    this.open.add(pending);

    try {
      return await pending;
    } finally {
      this.open.delete(pending);
    }
  }

  async idle(): Promise<void> {
    await Promise.allSettled([...this.open]);
  }

  private async decision(props: Decision): Promise<PermissionResult> {
    if (props.toolName === 'AskUserQuestion') {
      return { behavior: 'deny', message: AskRedirectReason.text() };
    }

    const asked: AskedPrompt = { questionId: undefined };

    try {
      const input = toolInputSchema.parse(props.input);
      const expiresAt = this.expiresAt(props.start);
      const result = await this.props.ask.ask({
        mailboxRoot: this.props.mailboxRoot,
        sessionId: this.sessionId(props),
        toolName: props.toolName,
        input,
        toolUseId: props.toolUseId,
        expiresAt,
        cwd: props.start.cwd,
        signal: props.signal,
        onWaiting: (questionId) => {
          asked.questionId = questionId;
          this.props.writer.write({
            type: 'permission.waiting',
            questionId,
            toolName: props.toolName,
            expiresAt: expiresAt.toISOString(),
          });
        },
      });

      return this.answered(input, result);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      this.props.writer.diagnostic(
        `Permission prompt for ${props.toolName} failed: ${message}`,
      );
      if (asked.questionId !== undefined) {
        this.settled(asked.questionId, 'deny');
      }
      return { behavior: 'deny', message };
    }
  }

  private answered(
    input: z.output<typeof toolInputSchema>,
    result: TaskPermissionResult,
  ): PermissionResult {
    if (result.questionId !== undefined) {
      this.settled(result.questionId, result.decision);
    }
    if (result.decision === 'allow') {
      return { behavior: 'allow', updatedInput: input };
    }
    if (result.decision === 'expired') {
      return {
        behavior: 'deny',
        message: 'Nobody answered the permission prompt in time.',
      };
    }
    return {
      behavior: 'deny',
      message: result.message ?? 'The owner denied this call.',
    };
  }

  private settled(
    questionId: string,
    decision: TaskPermissionResult['decision'],
  ): void {
    this.props.writer.write({
      type: 'permission.settled',
      questionId,
      decision,
    });
  }

  private sessionId(props: Decision): string {
    if (props.sessionId === undefined) {
      throw new Error('The session has not started, so no prompt can be asked');
    }
    return props.sessionId;
  }

  private expiresAt(start: StartLine): Date {
    return new Date(
      Math.min(
        Date.now() + start.permissionTimeoutMs,
        Date.parse(start.deadline) - this.props.deadlineMarginMs,
      ),
    );
  }
}
