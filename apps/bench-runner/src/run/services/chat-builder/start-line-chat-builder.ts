import { z } from 'zod';

import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import { runnerConfig } from '#src/run/definitions/config/runner-config.ts';
import type { SessionFacts } from '#src/run/definitions/session-facts/session-facts.ts';
import type {
  BuiltChat,
  ChatBuilder,
} from '#src/run/services/chat-builder/chat-builder.ts';
import { AsyncChatInputQueue } from '#src/run/services/chat-input-queue/async-chat-input-queue.ts';
import type { ChatInputQueue } from '#src/run/services/chat-input-queue/chat-input-queue.ts';
import type { ChatMessageTranslator } from '#src/run/services/chat-message-translator/chat-message-translator.ts';
import { AgentChatSession } from '#src/run/services/chat-session/agent-chat-session.ts';
import type { ChatSession } from '#src/run/services/chat-session/chat-session.ts';
import { OptionsReportingChatSession } from '#src/run/services/chat-session/options-reporting-chat-session.ts';
import { TrackedChatSettings } from '#src/run/services/chat-settings/tracked-chat-settings.ts';
import type { CommandRunner } from '#src/run/services/command-runner/command-runner.ts';
import { FlightRulesMissionControls } from '#src/run/services/mission-controls/flight-rules-mission-controls.ts';
import { FlightRulesMissionKeeper } from '#src/run/services/mission-keeper/flight-rules-mission-keeper.ts';
import type { MissionKeeper } from '#src/run/services/mission-keeper/mission-keeper.ts';
import type { SdkMessageTranslator } from '#src/run/services/sdk-message-translator/sdk-message-translator.ts';
import { LimitedSessionOptionsLineBuilder } from '#src/run/services/session-options/limited-session-options-line-builder.ts';
import { LineSessionOptionsReporter } from '#src/run/services/session-options/line-session-options-reporter.ts';
import type { SessionOptionsReporter } from '#src/run/services/session-options/session-options-reporter.ts';
import type { StepMessages } from '#src/run/services/step-messages/step-messages.ts';
import type { TaskPrompt } from '#src/run/services/task-prompt/task-prompt.ts';

const startLineChatBuilderPropsSchema = z.object({
  writer: z.custom<LineWriter>().describe('Where protocol lines go.'),
  translator: z
    .custom<ChatMessageTranslator>()
    .describe('Turns SDK messages into chat lines.'),
  sdkTranslator: z
    .custom<SdkMessageTranslator>()
    .describe('Reads what SDK messages say about the commands.'),
  commands: z.custom<CommandRunner>().describe('Runs flight-rules.'),
  prompts: z
    .custom<TaskPrompt>()
    .describe('Writes what a mission chat is sent.'),
  stepMessages: z
    .custom<StepMessages>()
    .describe('Asks for the waiting messages.'),
});

export class StartLineChatBuilder implements ChatBuilder {
  private readonly props: z.output<typeof startLineChatBuilderPropsSchema>;

  constructor(props: z.input<typeof startLineChatBuilderPropsSchema>) {
    this.props = startLineChatBuilderPropsSchema.parse(props);
  }

  build(start: StartLine, facts: SessionFacts): BuiltChat {
    const queue = new AsyncChatInputQueue();
    const keeper = this.missionKeeper(start, queue);
    const chat = new OptionsReportingChatSession({
      chat: this.chatSession(start, queue, keeper),
      sessionOptions: this.sessionOptions(),
    });
    if (keeper === null || start.mission === undefined) {
      return { chat, controls: null };
    }
    const controls = new FlightRulesMissionControls({
      mission: start.mission,
      cwd: start.cwd,
      commands: this.props.commands,
      keeper,
      writer: this.props.writer,
      sessionId: () => facts.sessionId ?? start.resumeSessionId,
      commandTimeoutMs: runnerConfig.missionCommandTimeoutMs,
    });
    return { chat, controls };
  }

  private chatSession(
    start: StartLine,
    queue: ChatInputQueue,
    mission: MissionKeeper | null,
  ): ChatSession {
    return new AgentChatSession({
      writer: this.props.writer,
      translator: this.props.translator,
      queue,
      mission,
      settings: new TrackedChatSettings({
        start,
        writer: this.props.writer,
        timeoutMs: runnerConfig.chatSettingsTimeoutMs,
      }),
      stepMessages: this.props.stepMessages,
      deltaIntervalMs: runnerConfig.textDeltaIntervalMs,
      idleTimeoutMs: start.idleTimeoutMs ?? runnerConfig.defaultIdleTimeoutMs,
      first:
        start.resumeSessionId === undefined
          ? { text: start.question, images: [] }
          : null,
    });
  }

  private sessionOptions(): SessionOptionsReporter {
    return new LineSessionOptionsReporter({
      writer: this.props.writer,
      translator: this.props.sdkTranslator,
      builder: new LimitedSessionOptionsLineBuilder({
        modelLimit: runnerConfig.sessionOptionsModelLimit,
        commandLimit: runnerConfig.sessionOptionsCommandLimit,
        aliasLimit: runnerConfig.sessionOptionsAliasLimit,
        nameLimitBytes: runnerConfig.sessionOptionsNameLimitBytes,
        descriptionLimitBytes: runnerConfig.sessionOptionsDescriptionLimitBytes,
        argumentHintLimitBytes:
          runnerConfig.sessionOptionsArgumentHintLimitBytes,
        lineLimitBytes: runnerConfig.stdoutLineLimitBytes,
      }),
    });
  }

  private missionKeeper(
    start: StartLine,
    queue: ChatInputQueue,
  ): MissionKeeper | null {
    if (start.mission === undefined) {
      return null;
    }
    return new FlightRulesMissionKeeper({
      mission: start.mission,
      cwd: start.cwd,
      commands: this.props.commands,
      queue,
      prompts: this.props.prompts,
      writer: this.props.writer,
      statusTimeoutMs: runnerConfig.missionStatusTimeoutMs,
      statusMaxBytes: runnerConfig.missionStatusMaxBytes,
      minDelayMs: runnerConfig.missionBackoffMinMs,
      maxDelayMs: runnerConfig.missionBackoffMaxMs,
      stopLimitMs: runnerConfig.missionStopLimitMs,
    });
  }
}
