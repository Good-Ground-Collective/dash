import { z } from 'zod';

import type { MessageLine } from '#src/protocol/contracts/chat/message-line.schema.ts';
import { stdinLineSchema } from '#src/protocol/contracts/stdin-line.schema.ts';
import type { LineReader } from '#src/protocol/services/line-reader/line-reader.ts';
import type { LineWriter } from '#src/protocol/services/line-writer/line-writer.ts';
import type { JsonLineParser } from '#src/protocol/services/json-line-parser/json-line-parser.ts';
import { ZodJsonLineParser } from '#src/protocol/services/json-line-parser/zod-json-line-parser.ts';
import type { ChatSession } from '#src/run/services/chat-session/chat-session.ts';
import type { MissionControls } from '#src/run/services/mission-controls/mission-controls.ts';
import type { RunAbort } from '#src/run/services/run-abort/run-abort.ts';
import type { StepMessages } from '#src/run/services/step-messages/step-messages.ts';

const stdinListenerPropsSchema = z.object({
  reader: z.custom<LineReader>().describe('Where the daemon writes its lines.'),
  writer: z
    .custom<LineWriter>()
    .describe('Where diagnostics and acknowledgements go.'),
  stepMessages: z
    .custom<Pick<StepMessages, 'answered'>>()
    .describe('Hears that the messages it asked for have arrived.'),
});

/** Reads the daemon's lines after the start line: cancels the run, and hands chat lines to the chat session. */
export class StdinListener {
  private readonly parser: JsonLineParser = new ZodJsonLineParser();
  private readonly props: z.output<typeof stdinListenerPropsSchema>;

  constructor(props: z.input<typeof stdinListenerPropsSchema>) {
    this.props = stdinListenerPropsSchema.parse(props);
  }

  /**
   * Handles lines until the input ends. `chat` is null for a research run, which takes only
   * `cancel`, and `controls` is null for anything but a mission chat. No line is waited on, so a
   * cancel is acted on as soon as it is read; the chat keeps the other lines in order.
   */
  async listen(props: {
    abort: RunAbort;
    chat: ChatSession | null;
    controls: MissionControls | null;
  }): Promise<void> {
    const { reader, writer } = this.props;
    const { abort, chat, controls } = props;
    for (let line = await reader.next(); line !== null;) {
      const parsed = this.parser.parse(stdinLineSchema, line);
      if (!parsed.success) {
        writer.diagnostic(`Ignored stdin line: ${parsed.reason}`);
      } else if (parsed.data.type === 'cancel') {
        writer.diagnostic(`Cancel requested: ${parsed.data.reason}`);
        abort.cancel();
      } else if (chat === null) {
        writer.diagnostic(
          `Ignored stdin line: ${parsed.data.type} needs a chat session`,
        );
      } else if (parsed.data.type === 'message') {
        void this.deliver({ abort, chat, message: parsed.data });
      } else if (parsed.data.type === 'messages.done') {
        const { askId } = parsed.data;
        void chat.afterEarlierInput().then(() => {
          this.props.stepMessages.answered(askId);
        });
      } else if (
        parsed.data.type === 'pause' ||
        parsed.data.type === 'resume' ||
        parsed.data.type === 'stop'
      ) {
        const { type } = parsed.data;
        void chat.afterEarlierInput().then(() => {
          this.control(type, controls);
        });
      } else {
        void chat.interrupt();
      }
      line = await reader.next();
    }
  }

  /** A message that a cancel or the time limit overtook is not acknowledged. */
  private async deliver(props: {
    abort: RunAbort;
    chat: ChatSession;
    message: MessageLine;
  }): Promise<void> {
    const { writer } = this.props;
    const { abort, chat, message } = props;
    const queued = await chat.receive(message);

    if (!queued) {
      writer.diagnostic(
        `Message ${message.id} not queued: the session is closing`,
      );
    } else if (abort.reason === null) {
      writer.write({ type: 'message.ack', id: message.id });
    } else {
      writer.diagnostic(
        `Message ${message.id} not acknowledged: the run is ${abort.reason}`,
      );
    }
  }

  /** Not awaited, so a slow flight-rules command never holds up a later line. */
  private control(
    type: 'pause' | 'resume' | 'stop',
    controls: MissionControls | null,
  ): void {
    if (controls === null) {
      this.props.writer.diagnostic(
        `Ignored stdin line: ${type} needs a mission chat`,
      );
      return;
    }
    void controls[type]();
  }
}
