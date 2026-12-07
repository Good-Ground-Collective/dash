import { parseArgs } from 'node:util';

import {
  agentAnswer,
  type AgentAnswer,
} from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import { AwaitConfig } from '#src/config/await-config.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import { AwaitUsageError, UnreadableAnswerError } from '#src/errors.js';
import { MailboxAnswerWaiter } from '#src/services/answer-waiter/answer-waiter.js';
import { FileHookLog } from '#src/services/hook-log/hook-log.js';
import type { QuestionIssue } from '#src/services/question-refusals/question-issue.js';
import { awaitTimeoutMs } from '#src/services/open-questions/open-question-lifetime.js';

const maxTimeoutSeconds = awaitTimeoutMs / 1000;

const awaitArgumentsSchema = z.object({
  questionId: z.uuid(),
  timeoutSeconds: z.coerce
    .number()
    .positive()
    .max(maxTimeoutSeconds)
    .default(maxTimeoutSeconds),
});

/**
 * `dash-hooks await <questionId> [--timeout <seconds>]`: waits for the answer to a non-blocking
 * question, prints what it found, and exits. Run it as a background command; its exit wakes the
 * session. The woken agent sees only the exit code and the output file's path, so the code alone
 * says what happened: 0 answered, 2 timed out, 3 bad arguments, 4 the question was withdrawn or
 * cancelled so there is no reply, 5 Dash refused the question, so it never reached the user (the issues are
 * printed, and the question has to be asked again, corrected), 1 anything else, which goes to `hooks.log`. A file that is not
 * an `agent.answer` for this question is "anything else". The answer file is left for the agent
 * to read and delete. It waits at most the await timeout, the default and the largest `--timeout`,
 * because the relay stops fetching a question's answer soon after.
 */
export class AwaitCommand {
  static readonly EXIT_ANSWERED = 0;
  static readonly EXIT_FAILED = 1;
  static readonly EXIT_TIMED_OUT = 2;
  static readonly EXIT_BAD_ARGUMENTS = 3;
  static readonly EXIT_NOT_ANSWERED = 4;
  static readonly EXIT_REFUSED = 5;

  static async main(args: readonly string[]): Promise<void> {
    try {
      const { questionId, timeoutSeconds } = AwaitCommand.parse(args);
      const config = AwaitConfig.fromEnvironment();
      const waiter = new MailboxAnswerWaiter({
        mailboxRoot: config.mailboxRoot,
        sessionId: config.sessionId,
      });

      const outcome = await waiter.wait({
        questionId,
        timeoutMs: timeoutSeconds * 1000,
      });

      if (outcome.status === 'refused') {
        process.stdout.write(
          `Question ${questionId} was refused by Dash:${AwaitCommand.describeIssues(outcome.issues)}\nIt never reached the user, so there is no reply. Details are in ${outcome.file}; read it, then delete it. Ask the question again, corrected.\n${outcome.content.trim()}\n`,
        );
        process.exitCode = AwaitCommand.EXIT_REFUSED;
      } else if (outcome.status === 'answered') {
        const answer = AwaitCommand.readAnswer(
          questionId,
          outcome.file,
          outcome.content,
        );
        const json = outcome.content.trim();

        if (answer.outcome === 'answered') {
          process.stdout.write(
            `Answer to question ${questionId} received. It is the user's reply, in ${outcome.file}; read it, then delete it.\n${json}\n`,
          );
          process.exitCode = AwaitCommand.EXIT_ANSWERED;
        } else {
          const reason =
            answer.reason === undefined ? '' : ` (reason: ${answer.reason})`;

          process.stdout.write(
            `Question ${questionId} was ${answer.outcome}${reason}, so there is no reply from the user. Details are in ${outcome.file}; read it, then delete it.\n${json}\n`,
          );
          process.exitCode = AwaitCommand.EXIT_NOT_ANSWERED;
        }
      } else {
        process.stdout.write(
          `No answer to question ${questionId} within ${timeoutSeconds} seconds.\n`,
        );
        process.exitCode = AwaitCommand.EXIT_TIMED_OUT;
      }
    } catch (cause) {
      AwaitCommand.fail(cause);
    }
  }

  private static describeIssues(issues: QuestionIssue[]): string {
    return issues.length === 0
      ? ' no reason was given.'
      : issues
          .map(
            ({ path, message }) =>
              `\n- ${path || '(whole question)'}: ${message}`,
          )
          .join('');
  }

  private static readAnswer(
    questionId: string,
    file: string,
    content: string,
  ): AgentAnswer['payload'] {
    let json: unknown;

    try {
      json = JSON.parse(content);
    } catch {
      throw new UnreadableAnswerError({ file, detail: 'it is not JSON' });
    }

    const parsed = agentAnswer.schema.safeParse(json);

    if (!parsed.success) {
      throw new UnreadableAnswerError({
        file,
        detail: 'it is not an agent.answer message',
      });
    }
    if (parsed.data.payload.questionId !== questionId) {
      throw new UnreadableAnswerError({
        file,
        detail: `it settles question ${parsed.data.payload.questionId}`,
      });
    }

    return parsed.data.payload;
  }

  private static parse(
    args: readonly string[],
  ): z.infer<typeof awaitArgumentsSchema> {
    try {
      const { values, positionals } = parseArgs({
        args: args.slice(1),
        allowPositionals: true,
        options: { timeout: { type: 'string' } },
      });
      const parsed = awaitArgumentsSchema.safeParse({
        questionId: positionals[0],
        timeoutSeconds: values.timeout,
      });

      if (!parsed.success || positionals.length !== 1) {
        throw new AwaitUsageError({
          detail: `Give exactly one question ID that is a UUID, and a --timeout that is a positive number of seconds up to ${maxTimeoutSeconds}`,
        });
      }

      return parsed.data;
    } catch (cause) {
      if (cause instanceof AwaitUsageError) {
        throw cause;
      }
      throw new AwaitUsageError({ detail: 'Unrecognised arguments' });
    }
  }

  private static fail(cause: unknown): void {
    if (cause instanceof AwaitUsageError) {
      process.stderr.write(`${cause.message}\n`);
      process.exitCode = AwaitCommand.EXIT_BAD_ARGUMENTS;
      return;
    }

    try {
      new FileHookLog({
        logPath: HooksConfig.fromEnvironment().logPath,
      }).failure({ event: 'await', cause, now: new Date() });
    } catch {
      process.stderr.write('dash-hooks await failed\n');
      process.exitCode = AwaitCommand.EXIT_FAILED;
      return;
    }

    process.stderr.write('dash-hooks await failed; details are in hooks.log\n');
    process.exitCode = AwaitCommand.EXIT_FAILED;
  }
}
