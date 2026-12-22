import { describe, expect, it } from 'vitest';

import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import { WebPushPayload } from '#src/push/services/push-sender/web-push-payload.ts';

class Enrichment {
  static for(base: PushNotification): PushNotification {
    return {
      ...base,
      itemId: 'item-1',
      questionId: 'question-1',
      kind: 'x',
      category: 'QUESTION_SINGLE_SELECT',
      threadId: 'reporter:session',
      collapseId: 'item-1',
      expiresAt: '2026-11-27T09:45:00.000Z',
      answer: { questionId: 'question-1', options: ['Yes', 'No'] },
    };
  }
}

describe('WebPushPayload', () => {
  it.each([
    [
      'needs_input with an image',
      {
        title: 'Studio Mac',
        body: 'Which database?',
        url: 'https://dash.example.com/?needsYou=open',
        image: 'https://artifacts.example.com/t/a.png',
      },
      '{"title":"Studio Mac","body":"Which database?","url":"https://dash.example.com/?needsYou=open","image":"https://artifacts.example.com/t/a.png"}',
    ],
    [
      'permission',
      {
        title: 'Studio Mac wants to run Bash',
        body: 'pnpm test',
        url: 'https://dash.example.com/?needsYou=open&permissionAsk=q',
      },
      '{"title":"Studio Mac wants to run Bash","body":"pnpm test","url":"https://dash.example.com/?needsYou=open&permissionAsk=q"}',
    ],
    [
      'major_break',
      {
        title: 'Workflow failing',
        body: 'acme/api · Deploy',
        url: 'https://dash.example.com/?needsYou=open',
      },
      '{"title":"Workflow failing","body":"acme/api · Deploy","url":"https://dash.example.com/?needsYou=open"}',
    ],
    [
      'mention',
      {
        title: 'Mentioned by Grace',
        body: 'Could you review?',
        url: 'https://dash.example.com/?needsYou=open',
      },
      '{"title":"Mentioned by Grace","body":"Could you review?","url":"https://dash.example.com/?needsYou=open"}',
    ],
    [
      'the fallback',
      {
        title: 'Dash',
        body: 'Something needs you',
        url: 'https://dash.example.com/?needsYou=open',
      },
      '{"title":"Dash","body":"Something needs you","url":"https://dash.example.com/?needsYou=open"}',
    ],
  ])(
    'is byte for byte the same for %s when fully enriched',
    (_kind, base, golden) => {
      expect(WebPushPayload.of(Enrichment.for(base))).toBe(golden);
    },
  );
});
