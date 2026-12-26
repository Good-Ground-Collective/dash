import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import PermissionAnswerBar from '#lib/questions-ui/PermissionAnswerBar.svelte';
import PermissionCard from '#lib/questions-ui/PermissionCard.svelte';
import { Asking } from '#lib/questions/answering/__tests__/support/asking.ts';
import { QuestionDraftSvelte } from '#lib/questions/answering/draft/question-draft.svelte.ts';
import { PermissionWording } from '#lib/questions/permission/permission-wording.ts';

describe('PermissionWording', () => {
  it('names the card and its request after the agent and the tool', () => {
    expect(PermissionWording.label('otter')).toBe(
      'Permission request from otter',
    );
    expect(PermissionWording.heading({ agent: 'otter', tool: 'Bash' })).toBe(
      'otter wants to run Bash',
    );
  });

  it('offers no choice beyond the one run', () => {
    expect([PermissionWording.ALLOW, PermissionWording.DENY]).toEqual([
      'Allow once',
      'Deny',
    ]);
    expect(PermissionWording.SCOPE).toContain('one run only');
  });

  it('sums up the choice so far', () => {
    expect(PermissionWording.summary(null)).toBe('Choose Allow once or Deny.');
    expect(PermissionWording.summary('allow')).toBe('Allow once');
    expect(PermissionWording.summary('deny')).toBe('Deny');
  });
});

class Bar {
  /** The bar under an open ask, as the server renders it. */
  static html(answerable: boolean): string {
    const { ask } = Asking.permission({
      expiresAt: new Date('2099-01-01'),
    });
    const nothing = () => undefined;
    return render(PermissionAnswerBar, {
      props: {
        draft: new QuestionDraftSvelte({ ask }),
        closing: null,
        onSend: nothing,
        onLater: nothing,
        onMoveOn: nothing,
        answerable,
      },
    }).body;
  }
}

describe('the words on the bar under a permission ask', () => {
  it('offer Allow once and Deny to someone who may decide the ask', () => {
    const body = Bar.html(true);

    expect(body).toContain(PermissionWording.ALLOW);
    expect(body).toContain(PermissionWording.DENY);
  });

  it('offer only Later to someone who may not', () => {
    const body = Bar.html(false);

    expect(body).toContain('Later');
    expect(body.match(/<button/gu)).toHaveLength(1);
  });
});

class Card {
  /** The card of an open ask, as the server renders it. */
  static html(mayAnswer: boolean): string {
    const { item, ask } = Asking.permission({
      expiresAt: new Date('2099-01-01'),
    });
    const now = new Date('2026-12-04T12:00:00.000Z');
    return render(PermissionCard, {
      props: {
        question: { item, ask: { ...ask, mayAnswer } },
        now,
        clock: now,
      },
    }).body;
  }
}

describe('the line under a permission card about what allowing does', () => {
  it('is there for someone who may decide the ask', () => {
    expect(Card.html(true)).toContain(PermissionWording.SCOPE);
  });

  it('is left out for someone who may not, with the command still shown', () => {
    const body = Card.html(false);

    expect(body).not.toContain(PermissionWording.SCOPE);
    expect(body).toContain('pnpm test');
  });
});
