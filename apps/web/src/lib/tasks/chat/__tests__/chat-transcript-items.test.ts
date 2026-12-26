import { describe, expect, it } from 'vitest';
import { ChatTranscriptDrawing } from '#lib/tasks/chat/__tests__/support/chat-transcript-drawing.ts';

describe('ChatTranscriptItems', () => {
  it('puts a card published before the first line ahead of it', () => {
    expect(ChatTranscriptDrawing.order(['2026-12-06T09:00:00Z'])).toEqual([
      'A1',
      'L1',
      'L2',
      'L3',
    ]);
  });

  it('puts a card between the lines it was published between', () => {
    expect(
      ChatTranscriptDrawing.order([
        '2026-12-06T09:02:30Z',
        '2026-12-06T09:01:30Z',
      ]),
    ).toEqual(['L1', 'A2', 'L2', 'A1', 'L3']);
  });

  it('puts a card published after the last line at the end', () => {
    expect(ChatTranscriptDrawing.order(['2026-12-06T09:09:00Z'])).toEqual([
      'L1',
      'L2',
      'L3',
      'A1',
    ]);
  });

  it('puts a card after a line stored at the same time, and cards sharing a place oldest first', () => {
    expect(
      ChatTranscriptDrawing.order([
        '2026-12-06T09:02:10Z',
        '2026-12-06T09:02:00Z',
      ]),
    ).toEqual(['L1', 'L2', 'A2', 'A1', 'L3']);
  });

  it('draws every card, however many there are', () => {
    const times = Array.from({ length: 12 }, () => '2026-12-06T09:01:30Z');

    expect(ChatTranscriptDrawing.order(times)).toHaveLength(
      ChatTranscriptDrawing.LINES.length + 12,
    );
  });

  it('draws the cards of a chat with no lines yet', () => {
    expect(ChatTranscriptDrawing.order(['2026-12-06T09:00:00Z'], [])).toEqual([
      'A1',
    ]);
  });

  it('puts each question after the line it was asked after, among the artifacts by time', () => {
    expect(
      ChatTranscriptDrawing.order(
        ['2026-12-06T09:01:40Z'],
        ChatTranscriptDrawing.LINES,
        [
          '2026-12-06T09:09:00Z',
          '2026-12-06T09:01:30Z',
          '2026-12-06T09:00:00Z',
        ],
      ),
    ).toEqual(['Q3', 'L1', 'Q2', 'A1', 'L2', 'L3', 'Q1']);
  });
});
