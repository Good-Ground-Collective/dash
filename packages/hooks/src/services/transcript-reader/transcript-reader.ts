import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

import { z } from 'zod';

import { jsonLineSchema } from '#src/contracts/json-line.js';

const contentBlocksSchema = z.array(
  z.looseObject({ type: z.string(), text: z.string().optional() }),
);

const claudeCodeTextSchema = contentBlocksSchema.transform((blocks) =>
  blocks
    .flatMap((block) =>
      block.type === 'text' && block.text ? [block.text] : [],
    )
    .join('\n'),
);

const codexTextSchema = contentBlocksSchema.transform((blocks) =>
  blocks
    .flatMap((block) =>
      block.type === 'output_text' && block.text ? [block.text] : [],
    )
    .join('\n'),
);

const claudeCodeEntrySchema = z
  .looseObject({
    type: z.literal('assistant'),
    message: z.looseObject({ content: claudeCodeTextSchema }),
  })
  .transform((entry) => entry.message.content);

const codexMessageEntrySchema = z
  .looseObject({
    type: z.literal('response_item'),
    payload: z.looseObject({
      type: z.literal('message'),
      role: z.literal('assistant'),
      content: codexTextSchema,
    }),
  })
  .transform((entry) => entry.payload.content);

const codexTurnCompleteEntrySchema = z
  .looseObject({
    type: z.literal('event_msg'),
    payload: z.looseObject({
      type: z.literal('task_complete'),
      last_agent_message: z.string(),
    }),
  })
  .transform((entry) => entry.payload.last_agent_message);

const transcriptLineSchema = jsonLineSchema
  .pipe(
    z.union([
      claudeCodeEntrySchema,
      codexMessageEntrySchema,
      codexTurnCompleteEntrySchema,
    ]),
  )
  .transform((text) => text.trim() || undefined);

/** Reads the last thing the agent said from a Claude Code transcript or a Codex rollout, each a JSONL file of conversation entries. A format it does not know yields nothing. */
export class TranscriptReader {
  /** Only the end of the file is read, so a long session's transcript costs the same as a short one's. */
  static readonly TAIL_BYTES = 256 * 1024;

  /** A cheap filter so lines that cannot hold the agent's words are never parsed. */
  private static readonly MAY_HOLD_ASSISTANT_TEXT =
    /"assistant"|"last_agent_message"/;

  /** The text of the last assistant entry, or `undefined` when the transcript is missing, unreadable or has none. */
  static lastAssistantText(
    transcriptPath: string | undefined,
  ): string | undefined {
    if (transcriptPath === undefined) {
      return undefined;
    }

    try {
      const lines = TranscriptReader.readTail(transcriptPath).split('\n');
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        const text = TranscriptReader.assistantText(lines[index] ?? '');
        if (text !== undefined) {
          return text;
        }
      }
    } catch {
      return undefined;
    }

    return undefined;
  }

  private static readTail(transcriptPath: string): string {
    const descriptor = openSync(transcriptPath, 'r');
    try {
      const { size } = fstatSync(descriptor);
      const length = Math.min(size, TranscriptReader.TAIL_BYTES);
      const buffer = Buffer.alloc(length);
      readSync(descriptor, buffer, 0, length, size - length);
      return buffer.toString('utf8');
    } finally {
      closeSync(descriptor);
    }
  }

  private static assistantText(line: string): string | undefined {
    if (!TranscriptReader.MAY_HOLD_ASSISTANT_TEXT.test(line)) {
      return undefined;
    }

    const parsed = transcriptLineSchema.safeParse(line);
    if (!parsed.success) {
      return undefined;
    }

    return parsed.data;
  }
}
