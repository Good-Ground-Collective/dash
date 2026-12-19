import { z } from 'zod';

const textSchema = z.string().optional().catch(undefined);

const blockingQuestionSchema = z.looseObject({
  question: z.string(),
  options: z
    .array(
      z.looseObject({
        label: z.string(),
        description: z.string().optional(),
      }),
    )
    .optional(),
});

const deferredQuestionSchema = z
  .looseObject({
    title: z.string(),
    options: z.array(z.string()).optional(),
  })
  .transform((asked) => ({
    question: asked.title,
    options: asked.options?.map((label) => ({
      label,
      description: undefined,
    })),
  }));

const exitCodeSchema = z.number().optional().catch(undefined);
const flagSchema = z.boolean().optional().catch(undefined);

const askedQuestionSchema = z.union([
  blockingQuestionSchema,
  deferredQuestionSchema,
]);

class ToolOutcome {
  /** Whether a tool response reports a non-zero exit code or an error flag; absent fields mean it did not. */
  static failed(
    response:
      | {
          exit_code?: number | undefined;
          exitCode?: number | undefined;
          is_error?: boolean | undefined;
          isError?: boolean | undefined;
        }
      | undefined,
  ): boolean {
    const exitCode = response?.exit_code ?? response?.exitCode;

    return (
      (exitCode !== undefined && exitCode !== 0) ||
      response?.is_error === true ||
      response?.isError === true
    );
  }
}

/**
 * The JSON a Claude Code or Codex hook receives on stdin, across every event dash-hooks handles.
 * Both harnesses send the same fields under the same names. Fields that only some events carry are
 * optional, unknown fields are ignored, and a malformed optional field is dropped rather than
 * failing the heartbeat.
 */
export const hookInputSchema = z
  .looseObject({
    session_id: z.string().min(1),
    transcript_path: textSchema,
    cwd: textSchema,
    agent_id: textSchema,
    agent_type: textSchema,
    source: textSchema,
    model: textSchema,
    tool_name: textSchema,
    tool_use_id: textSchema,
    tool_input: z
      .looseObject({
        questions: z.array(askedQuestionSchema).optional().catch(undefined),
        command: textSchema,
        description: textSchema,
      })
      .optional()
      .catch(undefined),
    message: textSchema,
    notification_type: textSchema,
    last_assistant_message: textSchema,
    agent_transcript_path: textSchema,
    error: textSchema,
    error_details: textSchema,
    tool_response: z
      .looseObject({
        status: textSchema,
        agentId: textSchema,
        exit_code: exitCodeSchema,
        exitCode: exitCodeSchema,
        is_error: flagSchema,
        isError: flagSchema,
        answers: z
          .record(z.string(), z.string())
          .optional()
          .catch(undefined)
          .describe(
            'What an `AskUserQuestion` was answered with: each question text to the label chosen or the free text typed, which look alike.',
          ),
      })
      .optional()
      .catch(undefined),
    background_tasks: z.array(z.unknown()).optional().catch(undefined),
  })
  .transform((input) => ({
    sessionId: input.session_id,
    transcriptPath: input.transcript_path,
    cwd: input.cwd,
    agentId: input.agent_id,
    agentType: input.agent_type,
    source: input.source,
    model: input.model,
    toolName: input.tool_name,
    toolUseId: input.tool_use_id,
    questions: input.tool_input?.questions,
    toolCommand: input.tool_input?.command,
    toolDescription: input.tool_input?.description,
    message: input.message,
    notificationType: input.notification_type,
    lastAssistantMessage: input.last_assistant_message,
    agentTranscriptPath: input.agent_transcript_path,
    error: input.error,
    errorDetails: input.error_details,
    toolResponseStatus: input.tool_response?.status,
    toolFailed: ToolOutcome.failed(input.tool_response),
    toolAnswers: input.tool_response?.answers,
    launchedAgentId: input.tool_response?.agentId,
    backgroundTaskCount: input.background_tasks?.length,
  }));

export type HookInput = z.output<typeof hookInputSchema>;
