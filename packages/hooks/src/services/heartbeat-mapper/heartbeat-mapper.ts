import type { HookEvent } from '#src/contracts/hook-event.js';
import type { HookHarness } from '#src/contracts/hook-harness.js';
import type { HookInput } from '#src/contracts/hook-input.js';
import type {
  HeartbeatDraft,
  HeartbeatPayload,
  HeartbeatPlan,
} from '#src/services/heartbeat-mapper/heartbeat-plan.js';
import { TextTrimmer } from '#src/services/text-trimmer/text-trimmer.js';
import { TranscriptReader } from '#src/services/transcript-reader/transcript-reader.js';
import { WorkspaceProbe } from '#src/services/workspace-probe/workspace-probe.js';

type Status = HeartbeatPayload['status'];

type Question = NonNullable<HeartbeatPayload['question']>;

/** What the mapper needs besides the hook's own input. */
export interface HeartbeatContext {
  event: HookEvent;
  harness: HookHarness;
  input: HookInput;
  machine?: string | undefined;
  plugin?: HeartbeatPayload['plugin'] | undefined;
  /** The task this session serves, which every heartbeat then carries. */
  taskId?: string | undefined;
}

/** Decides which heartbeat, if any, a harness hook event becomes. */
export class HeartbeatMapper {
  /** The tools each harness asks the person a question with and waits for. Their finishing is the answer. */
  static readonly ASK_TOOLS = {
    'claude-code': new Set(['AskUserQuestion']),
    codex: new Set(['request_user_input']),
  } satisfies Record<HookHarness, ReadonlySet<string>>;

  /** The tools that ask a question and return at once, so the person's next prompt is the answer and the tool call finishing is not. */
  static readonly DEFERRED_ASK_TOOLS = {
    'claude-code': new Set<string>(),
    codex: new Set(['request_user_input_async']),
  } satisfies Record<HookHarness, ReadonlySet<string>>;

  /** Notifications that mean Claude Code is waiting on the person. The idle prompt isn't one: `Stop` already said the turn is complete. */
  static readonly NEEDS_INPUT_NOTIFICATIONS: ReadonlySet<string> = new Set([
    'permission_prompt',
    'elicitation_dialog',
    'elicitation_url_dialog',
  ]);

  /** The tools that launch a subagent; older Claude Code versions call it `Task`. */
  static readonly LAUNCH_TOOLS: ReadonlySet<string> = new Set([
    'Agent',
    'Task',
  ]);

  static readonly ASYNC_LAUNCHED = 'async_launched';

  /** The `SessionStart` sources that begin a new session; `resume` and `compact` continue one, and an unknown or missing source is not treated as new. */
  static readonly NEW_SESSION_SOURCES: ReadonlySet<string> = new Set([
    'startup',
    'clear',
  ]);

  static plan(context: HeartbeatContext): HeartbeatPlan | undefined {
    const { event, input } = context;

    if (event === 'SessionStart') {
      return {
        draft: HeartbeatMapper.draft(
          context,
          input.source === 'compact' ? 'working' : 'complete',
        ),
        condition: 'always',
        sessionModel: TextTrimmer.trim(input.model, 100),
        clearsAwaitingPrompt:
          input.source !== undefined &&
          HeartbeatMapper.NEW_SESSION_SOURCES.has(input.source),
        raisesDeferredQuestion: input.source === 'resume',
      };
    }
    if (event === 'SessionEnd') {
      return {
        ...HeartbeatMapper.unconditionalPlan(context, 'complete'),
        endsSession: true,
        clearsAwaitingPrompt: true,
      };
    }
    if (event === 'UserPromptSubmit') {
      return {
        ...HeartbeatMapper.unconditionalPlan(context, 'working'),
        clearsAwaitingPrompt: true,
      };
    }
    if (event === 'PostToolUse') {
      const launchedChild = HeartbeatMapper.launchedChild(input);
      if (launchedChild !== undefined) {
        return {
          draft: HeartbeatMapper.draft(context, 'working'),
          condition: 'liveness',
          launchedChild,
        };
      }

      return HeartbeatMapper.isAskTool(context, HeartbeatMapper.ASK_TOOLS)
        ? {
            draft: HeartbeatMapper.draft(context, 'working'),
            condition: 'answer',
            toolUseId: input.toolUseId,
          }
        : {
            draft: HeartbeatMapper.draft(context, 'working'),
            condition: 'liveness',
          };
    }
    if (event === 'PreToolUse') {
      return HeartbeatMapper.askedQuestion(context);
    }
    if (event === 'Notification') {
      return HeartbeatMapper.notification(context);
    }
    if (event === 'PermissionRequest') {
      return HeartbeatMapper.permissionRequest(context);
    }

    return HeartbeatMapper.turnEnd(context);
  }

  private static turnEnd(context: HeartbeatContext): HeartbeatPlan | undefined {
    const { event, input } = context;

    if (event === 'PostToolUseFailure') {
      return undefined;
    }
    if (event === 'Stop') {
      const reported = input.backgroundTaskCount;
      const hasBackgroundTasks = (reported ?? 0) > 0;
      return {
        draft: {
          ...HeartbeatMapper.draft(
            context,
            hasBackgroundTasks ? 'waiting' : 'complete',
          ),
          summary: HeartbeatMapper.summary(
            input.lastAssistantMessage,
            input.transcriptPath,
          ),
        },
        condition: 'unless-awaiting-prompt',
        waitsOnRecordedChildren: reported === undefined,
        reportedBackgroundTasks: reported,
      };
    }
    if (event === 'StopFailure') {
      const kind = TextTrimmer.trim(input.error, 100) ?? 'unknown';
      const message = input.errorDetails || input.lastAssistantMessage || kind;
      return {
        draft: {
          ...HeartbeatMapper.draft(context, 'error'),
          error: { kind, message: TextTrimmer.trim(message, 2000) ?? kind },
        },
        condition: 'always',
        clearsAwaitingPrompt: true,
      };
    }
    if (input.agentId === undefined || input.agentId === '') {
      return undefined;
    }
    if (event === 'SubagentStart') {
      return HeartbeatMapper.unconditionalPlan(context, 'working');
    }

    return {
      draft: {
        ...HeartbeatMapper.draft(context, 'complete'),
        summary: HeartbeatMapper.summary(
          input.lastAssistantMessage,
          input.agentTranscriptPath,
        ),
      },
      condition: 'known-subagent',
      waitsOnRecordedChildren: true,
      clearsAwaitingPrompt: true,
    };
  }

  /** The background subagent a finished Agent tool call started, if it was launched asynchronously. */
  private static launchedChild(input: HookInput): string | undefined {
    const isLaunch =
      input.toolName !== undefined &&
      HeartbeatMapper.LAUNCH_TOOLS.has(input.toolName);
    if (
      !isLaunch ||
      input.toolResponseStatus !== HeartbeatMapper.ASYNC_LAUNCHED ||
      !input.launchedAgentId
    ) {
      return undefined;
    }

    return input.launchedAgentId;
  }

  /** A question tool such as AskUserQuestion can ask several questions at once; their texts are joined, and options are kept only when there is one. */
  private static askedQuestion(
    context: HeartbeatContext,
  ): HeartbeatPlan | undefined {
    const asked = (context.input.questions ?? []).filter(
      (item) => item.question !== '',
    );
    const deferred = HeartbeatMapper.isAskTool(
      context,
      HeartbeatMapper.DEFERRED_ASK_TOOLS,
    );
    if (
      !(
        deferred ||
        HeartbeatMapper.isAskTool(context, HeartbeatMapper.ASK_TOOLS)
      ) ||
      asked.length === 0
    ) {
      return undefined;
    }

    const options = asked.length === 1 ? (asked[0]?.options ?? []) : [];
    const kept = options.slice(0, 10).flatMap((option) => {
      const label = TextTrimmer.trim(option.label, 200);
      return label === undefined
        ? []
        : [{ label, description: TextTrimmer.trim(option.description, 500) }];
    });

    return {
      ...HeartbeatMapper.question(context, {
        text: asked.map((item) => item.question).join('\n'),
        options: kept.length > 0 ? kept : undefined,
      }),
      awaitsAnswer: true,
      awaitsPrompt: deferred,
      toolUseId: context.input.toolUseId,
    };
  }

  private static isAskTool(
    context: HeartbeatContext,
    tools: Readonly<Record<HookHarness, ReadonlySet<string>>>,
  ): boolean {
    const { toolName } = context.input;
    return toolName !== undefined && tools[context.harness].has(toolName);
  }

  /** Claude Code's `permission_prompt` yields to a routed ask that has not yielded to one yet, whose own card opens the Needs you item; the other needs-input notifications always report. */
  private static notification(
    context: HeartbeatContext,
  ): HeartbeatPlan | undefined {
    const type = context.input.notificationType ?? '';
    if (!HeartbeatMapper.NEEDS_INPUT_NOTIFICATIONS.has(type)) {
      return undefined;
    }

    return {
      ...HeartbeatMapper.question(context, {
        text: context.input.message || type,
      }),
      yieldsToRoutedAsk:
        context.harness === 'claude-code' && type === 'permission_prompt',
    };
  }

  /**
   * Codex's counterpart of a Claude Code permission prompt: the harness's own explanation when it
   * gives one, else the tool and its command. Claude Code's `PermissionRequest` makes none, since
   * its `permission_prompt` notification reports the prompt once it has waited some seconds, and a
   * prompt answered at the terminal at once then never reaches Dash.
   */
  private static permissionRequest(
    context: HeartbeatContext,
  ): HeartbeatPlan | undefined {
    if (context.harness === 'claude-code') {
      return undefined;
    }
    const { toolName, toolCommand, toolDescription } = context.input;
    const subject = [toolName ?? 'a tool', toolCommand]
      .filter((part) => part !== undefined && part !== '')
      .join(': ');

    return HeartbeatMapper.question(context, {
      text: toolDescription || `Approval needed for ${subject}`,
    });
  }

  private static question(
    context: HeartbeatContext,
    question: Question,
  ): HeartbeatPlan {
    return {
      draft: {
        ...HeartbeatMapper.draft(context, 'question'),
        question: {
          ...question,
          text: TextTrimmer.trim(question.text, 2000) ?? question.text,
        },
      },
      condition: 'always',
    };
  }

  private static unconditionalPlan(
    context: HeartbeatContext,
    status: Status,
  ): HeartbeatPlan {
    return {
      draft: HeartbeatMapper.draft(context, status),
      condition: 'always',
    };
  }

  private static draft(
    context: HeartbeatContext,
    status: Status,
  ): HeartbeatDraft {
    const { input, machine, harness, plugin, taskId } = context;
    const agentType = TextTrimmer.trim(input.agentType, 100);

    return {
      sessionId: input.sessionId,
      agentId: TextTrimmer.trim(input.agentId, 256),
      agent: agentType === undefined ? undefined : { type: agentType },
      harness,
      status,
      workspace: WorkspaceProbe.describe(input.cwd),
      machine,
      taskId,
      plugin,
    };
  }

  /** The last assistant message from the hook input, else from the transcript; an unreadable transcript just leaves it out. */
  private static summary(
    message: string | undefined,
    transcriptPath: string | undefined,
  ): string | undefined {
    const text =
      message?.trim() || TranscriptReader.lastAssistantText(transcriptPath);
    return TextTrimmer.trim(text, 500);
  }
}
