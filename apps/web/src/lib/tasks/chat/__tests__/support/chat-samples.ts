import type { TranscriptEntry } from '#lib/api/tasks/task-chat-contracts.ts';

export const taskId = '10000000-0000-4000-8000-0000000000c1';
export const threadId = '20000000-0000-4000-8000-0000000000c1';

/** Lines for chat tests: line `seq` is said by the role given, with text naming it. */
export class ChatSamples {
  static entry(
    seq: number,
    role: TranscriptEntry['role'] = 'agent',
  ): TranscriptEntry {
    return {
      id: `40000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
      seq,
      role,
      text: `line ${seq}`,
      toolName: role === 'tool' ? 'Read' : null,
      imageIds: [],
      createdAt: '2026-12-05T10:00:00.000Z',
      deliveredAt: null,
    };
  }
}
