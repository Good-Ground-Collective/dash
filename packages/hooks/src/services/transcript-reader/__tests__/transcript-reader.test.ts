import { mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { CodexFixtures } from '#src/__tests__/support/codex-fixtures.js';
import { TranscriptReader } from '#src/services/transcript-reader/transcript-reader.js';

/** Transcript files written for one test and removed after it. */
class ScratchTranscripts {
  private readonly directories: string[] = [];

  write(lines: readonly string[]): string {
    const directory = mkdtempSync(path.join(tmpdir(), 'dash-transcript-'));
    this.directories.push(directory);
    const file = path.join(directory, 'transcript.jsonl');
    writeFileSync(file, lines.join('\n'));
    return file;
  }

  async removeAll(): Promise<void> {
    await Promise.all(
      this.directories
        .splice(0)
        .map((directory) => rm(directory, { recursive: true, force: true })),
    );
  }
}

const transcripts = new ScratchTranscripts();

afterEach(async () => {
  await transcripts.removeAll();
});

describe('TranscriptReader with Claude Code transcripts', () => {
  it('reads the last assistant message', () => {
    const file = transcripts.write([
      JSON.stringify({
        type: 'assistant',
        message: { content: [{ type: 'text', text: 'First' }] },
      }),
      JSON.stringify({
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', name: 'Bash' },
            { type: 'text', text: ' Second ' },
          ],
        },
      }),
    ]);

    expect(TranscriptReader.lastAssistantText(file)).toBe('Second');
  });

  it.each([
    ['a missing file', '/nonexistent/rollout.jsonl'],
    ['no path', undefined],
  ])('gives no excerpt for %s', (_name, file) => {
    expect(TranscriptReader.lastAssistantText(file)).toBeUndefined();
  });

  it('gives no excerpt for an unknown format', () => {
    const file = transcripts.write(['{"kind":"other"}', 'not json']);

    expect(TranscriptReader.lastAssistantText(file)).toBeUndefined();
  });
});

describe('TranscriptReader with Codex rollouts', () => {
  it('reads the final answer from a captured rollout', () => {
    expect(
      TranscriptReader.lastAssistantText(CodexFixtures.rolloutPath()),
    ).toBe(
      'Ran `ls` and `cat README.md`; the file contains “hello,” and one subagent confirmed it has 1 word.',
    );
  });

  it('reads an assistant message from a rollout whose turn has not completed', () => {
    const file = transcripts.write([
      JSON.stringify({
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'assistant',
          content: [{ type: 'output_text', text: 'Working on it' }],
        },
      }),
      JSON.stringify({
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: 'Do the thing' }],
        },
      }),
    ]);

    expect(TranscriptReader.lastAssistantText(file)).toBe('Working on it');
  });
});
