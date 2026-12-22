import { describe, expect, it } from 'vitest';

import type { PushNotification } from '#src/push/contracts/push-notification.ts';
import { apnsPayloadByteLimit } from '#src/push/definitions/push-limits/push-limits.ts';
import { ApnsPayloadBudget } from '#src/push/services/push-sender/apns-payload-budget.ts';

const askWithLongOptions: PushNotification = {
  title: 'Studio Mac',
  body: 'Which database?',
  url: 'https://dash.example.com/agents?needsYou=open',
  image: `https://artifacts.example.com/t/${'a'.repeat(1800)}.png`,
  itemId: crypto.randomUUID(),
  questionId: crypto.randomUUID(),
  kind: 'needs_input',
  category: 'QUESTION_SINGLE_SELECT',
  threadId: 'reporter:session',
  collapseId: crypto.randomUUID(),
  answer: {
    questionId: 'q',
    options: ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(200)),
  },
};

class Sized {
  static bytes(notification: PushNotification) {
    const options = ApnsPayloadBudget.optionsOf(notification);
    return Buffer.byteLength(
      JSON.stringify({ aps: { alert: options.alert }, ...options.data }),
    );
  }
}

describe('ApnsPayloadBudget.optionsOf', () => {
  it('marks content mutable for an image or an answer only', () => {
    const plain = { title: 't', body: 'b', url: 'https://x.example.com/' };

    expect(ApnsPayloadBudget.optionsOf(plain).mutableContent).toBe(false);
    expect(
      ApnsPayloadBudget.optionsOf({
        ...plain,
        image: 'https://x.example.com/i',
      }).mutableContent,
    ).toBe(true);
    expect(
      ApnsPayloadBudget.optionsOf({
        ...plain,
        answer: { questionId: 'q', options: ['Yes'] },
      }).mutableContent,
    ).toBe(true);
  });
});

describe('ApnsPayloadBudget.fit', () => {
  it('leaves a notification that fits as it is', () => {
    const { image: _image, ...withoutImage } = askWithLongOptions;
    const small: PushNotification = {
      ...withoutImage,
      answer: { questionId: 'q', options: ['Yes', 'No'] },
    };

    expect(ApnsPayloadBudget.fit(small)).toEqual(small);
  });

  it('drops the image first', () => {
    const fitted = ApnsPayloadBudget.fit({
      ...askWithLongOptions,
      image: `https://artifacts.example.com/t/${'a'.repeat(4000)}.png`,
      answer: { questionId: 'q', options: ['Yes', 'No'] },
    });

    expect(fitted).not.toHaveProperty('image');
    expect(fitted.answer).toBeDefined();
    expect(fitted.threadId).toBeDefined();
  });

  it('drops the answer next, for a four-option ask of 200-character labels', () => {
    const { image: _image, ...withoutImage } = askWithLongOptions;
    const heavy: PushNotification = {
      ...withoutImage,
      answer: {
        questionId: 'q',
        options: ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(1200)),
      },
    };

    const fitted = ApnsPayloadBudget.fit(heavy);

    expect(fitted).not.toHaveProperty('answer');
    expect(fitted.category).toBe('NEEDS_YOU');
    expect(fitted.threadId).toBe('reporter:session');
    expect(Sized.bytes(fitted)).toBeLessThanOrEqual(apnsPayloadByteLimit);
  });
});

describe('ApnsPayloadBudget.fit categories and limits', () => {
  it('keeps a PERMISSION_ASK category when trimming drops the answer', () => {
    const { image: _image, ...withoutImage } = askWithLongOptions;
    const fitted = ApnsPayloadBudget.fit({
      ...withoutImage,
      category: 'PERMISSION_ASK',
      answer: {
        questionId: 'q',
        options: ['a', 'b'].map((letter) => letter.repeat(2500)),
      },
    });

    expect(fitted).not.toHaveProperty('answer');
    expect(fitted.category).toBe('PERMISSION_ASK');
  });

  it('counts bytes, not characters', () => {
    const { image: _image, ...withoutImage } = askWithLongOptions;
    const fitted = ApnsPayloadBudget.fit({
      ...withoutImage,
      answer: {
        questionId: 'q',
        options: ['é'.repeat(1200), '🙂'.repeat(700)],
      },
    });

    expect(fitted).not.toHaveProperty('answer');
  });

  it('drops the thread only after the image and answer, and never the item, question or link', () => {
    const fitted = ApnsPayloadBudget.fit({
      ...askWithLongOptions,
      threadId: 't'.repeat(5000),
    });

    expect(fitted).not.toHaveProperty('image');
    expect(fitted).not.toHaveProperty('answer');
    expect(fitted).not.toHaveProperty('threadId');
    expect(fitted).toMatchObject({
      itemId: askWithLongOptions.itemId,
      questionId: askWithLongOptions.questionId,
      url: askWithLongOptions.url,
    });
  });
});
