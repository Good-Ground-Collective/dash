import { describe, expect, it } from 'vitest';

import { cancelLineSchema } from '#src/protocol/contracts/cancel-line.schema.ts';
import { ZodJsonLineParser } from '#src/protocol/services/json-line-parser/zod-json-line-parser.ts';
import { startLineSchema } from '#src/protocol/contracts/start-line.schema.ts';
import {
  sampleMission,
  StartLines,
} from '#src/protocol/__tests__/support/start-lines.ts';
import type { StartOverrides } from '#src/protocol/__tests__/support/start-lines.ts';

const parser = new ZodJsonLineParser();
const starts = new StartLines();

describe('ZodJsonLineParser', () => {
  it('accepts a valid start line', () => {
    expect(parser.parse(startLineSchema, starts.text())).toMatchObject({
      success: true,
      data: { taskId: 'task-1', timeLimitMs: 1_800_000 },
    });
  });

  it.each<[string, StartOverrides]>([
    ['an empty question', { question: '' }],
    ['a question over 4,000 characters', { question: 'q'.repeat(4001) }],
    ['a deadline that is not a date', { deadline: 'soon' }],
    ['a zero time limit', { timeLimitMs: 0 }],
    ['no claude path', { claudePath: undefined }],
    ['protocol 2', { protocol: 2 }],
    [
      'a mission id that reads as a flag',
      { mission: { scope: 'epic', id: '--resume' } },
    ],
    [
      'a mission id holding a backtick',
      { mission: { scope: 'epic', id: '1197`' } },
    ],
    [
      'a mission id that starts a shell comment',
      { mission: { scope: 'epic', id: '#12' } },
    ],
    [
      'a mission id holding whitespace',
      { mission: { scope: 'epic', id: 'owner/repo #12' } },
    ],
    [
      'a mission id holding a shell expansion',
      { mission: { scope: 'epic', id: 'owner/$HOME#12' } },
    ],
  ])('rejects %s', (_name, overrides) => {
    expect(parser.parse(startLineSchema, starts.text(overrides)).success).toBe(
      false,
    );
  });

  it('rejects text that is not JSON', () => {
    expect(parser.parse(startLineSchema, '{oops')).toEqual({
      success: false,
      reason: 'the line is not valid JSON',
    });
  });

  it('knows the cancel reasons', () => {
    const shutdown = '{"type":"cancel","reason":"shutdown"}';
    const unknown = '{"type":"cancel","reason":"later"}';

    expect(parser.parse(cancelLineSchema, shutdown).success).toBe(true);
    expect(parser.parse(cancelLineSchema, unknown).success).toBe(false);
  });
});

describe('a start line naming a mission', () => {
  it('is accepted', () => {
    const line = starts.text({ kind: 'chat', mission: sampleMission });

    expect(parser.parse(startLineSchema, line)).toMatchObject({
      success: true,
      data: { mission: sampleMission },
    });
  });

  it.each(['1197', 'AB-123', 'owner/repo#12', 'owner/.github#3'])(
    'accepts the mission id %s',
    (id) => {
      const line = starts.text({
        kind: 'chat',
        mission: { scope: 'epic', id },
      });

      expect(parser.parse(startLineSchema, line)).toMatchObject({
        success: true,
        data: { mission: { id } },
      });
    },
  );
});
