import { describe, expect, it } from 'vitest';
import type { TranscriptRole } from '#lib/api/tasks/task-chat-contracts.ts';
import type { ChatTranscriptItem } from '#lib/tasks/chat/chat-transcript-items.ts';
import { ChatTurns } from '#lib/tasks/chat/stream/chat-turns.ts';

class Line {
  static of(id: string, role: TranscriptRole): ChatTranscriptItem {
    return {
      kind: 'line',
      key: id,
      entry: {
        id,
        seq: 1,
        role,
        text: id,
        toolName: role === 'tool' ? 'Read' : null,
        imageIds: [],
        createdAt: '2026-12-20T10:00:00Z',
        deliveredAt: null,
      },
    };
  }
}

const card: ChatTranscriptItem = {
  kind: 'artifact',
  key: 'plan',
  card: {
    id: 'plan',
    title: 'Plan',
    meta: 'Document',
    href: '/artifacts/plan',
    thumbnailUrl: null,
    publishedAt: new Date('2026-12-20T10:00:00Z'),
    questionId: null,
    variantKey: 'default',
    kind: 'document',
    widths: ['compact'],
  },
};

describe('ChatTurns', () => {
  const speakersAndLines = (turns: ReturnType<typeof ChatTurns.of>) =>
    turns.map(({ speaker, items }) => [speaker, items.map(({ key }) => key)]);

  it('keeps what the agent said, ran and published in a row in one turn', () => {
    const turns = ChatTurns.of({
      items: [
        Line.of('ask', 'owner'),
        Line.of('look', 'agent'),
        Line.of('read', 'tool'),
        card,
        Line.of('found', 'agent'),
        Line.of('thanks', 'owner'),
        Line.of('run', 'tool'),
      ],
      unsent: [],
      streaming: '',
    });

    expect(speakersAndLines(turns)).toEqual([
      ['owner', ['ask']],
      ['agent', ['look', 'read', 'plan', 'found']],
      ['owner', ['thanks']],
      ['agent', ['run']],
    ]);
  });

  it('puts messages on their way and the text being written after the stored lines', () => {
    const turns = ChatTurns.of({
      items: [Line.of('look', 'agent')],
      unsent: [{ key: 1, text: 'Wait', imageUrls: [] }],
      streaming: 'Waiting',
    });

    expect(speakersAndLines(turns)).toEqual([
      ['agent', ['look']],
      ['owner', ['unsent-1']],
      ['agent', ['streaming']],
    ]);
  });

  it('adds the text being written to the agent turn already open', () => {
    const turns = ChatTurns.of({
      items: [Line.of('look', 'agent')],
      unsent: [],
      streaming: 'More',
    });

    expect(speakersAndLines(turns)).toEqual([['agent', ['look', 'streaming']]]);
  });
});

describe('ChatTurns keys', () => {
  const keys = (items: ChatTranscriptItem[]) =>
    ChatTurns.of({ items, unsent: [], streaming: '' }).map(({ key }) => key);

  it('keeps the reply’s key when the owner message before it is stored', () => {
    const sending = ChatTurns.of({
      items: [Line.of('look', 'agent')],
      unsent: [{ key: 1, text: 'Wait', imageUrls: [] }],
      streaming: 'Waiting',
    });
    const stored = ChatTurns.of({
      items: [Line.of('look', 'agent'), Line.of('wait', 'owner')],
      unsent: [],
      streaming: 'Waiting',
    });

    expect(stored.at(-1)?.key).toBe(sending.at(-1)?.key);
  });

  it('keeps later agent turns’ keys when a card splits an earlier owner turn', () => {
    const asked = [Line.of('ask', 'owner'), Line.of('also', 'owner')];
    const replied = [
      Line.of('found', 'agent'),
      Line.of('thanks', 'owner'),
      Line.of('run', 'tool'),
    ];
    const before = keys([...asked, ...replied]);
    const after = keys([asked[0]!, card, asked[1]!, ...replied]);

    expect(after.slice(-3)).toEqual(before.slice(-3));
    expect(new Set(after).size).toBe(after.length);
  });

  it('keeps an agent turn’s key when a line joins it at the front', () => {
    const before = [Line.of('ask', 'owner'), Line.of('found', 'agent')];
    const after = [Line.of('ask', 'owner'), card, Line.of('found', 'agent')];

    expect(keys(after)).toEqual(keys(before));
  });
});
