import { describe, expect, it } from 'vitest';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import {
  type ArtifactComment,
  artifactComment,
} from '#src/messages/artifact-comment.js';

await MessageContract.describe(artifactComment);

type Payload = ArtifactComment['payload'];
type Anchor = NonNullable<Payload['anchor']>;
type TextAnchor = NonNullable<Payload['textAnchor']>;

const anchor: Anchor = {
  selector: 'main > button',
  textSnippet: 'Save',
  box: { x: 0, y: 10.5, width: 120, height: 40 },
  viewportWidth: 390,
};

const textAnchor: TextAnchor = {
  quote: 'Entries are evicted when the cache is full.',
  prefix: '## Eviction\n\n',
  suffix: '\n\nThe cache holds',
  sourceLines: { start: 42, end: 43 },
};

const message = {
  schemaVersion: '1.0',
  kind: 'artifact.comment',
  id: 'c4e8a1d2-3b5f-4a79-8c6e-7d9f0a1b2c3d',
  emittedAt: '2026-11-27T10:15:00Z',
  payload: {
    sessionId: '3b7e9f20-5c4a-4d1e-8a6b-2f9c0d1e3a4b',
    artifactId: '6c1f8a42-7d3b-4e95-9a10-5b2e4c7d8f01',
    artifactVersion: 1,
    body: 'Make it bigger.',
    author: { displayName: 'Dana' },
  },
};

/** Builds messages for the tests: a valid base with one part replaced. */
class CommentMessages {
  static withPayload(changes: Partial<Payload>) {
    return { ...message, payload: { ...message.payload, ...changes } };
  }

  static withAnchor(changes: Partial<Anchor>) {
    return CommentMessages.withPayload({ anchor: { ...anchor, ...changes } });
  }

  static withTextAnchor(changes: Partial<TextAnchor>) {
    return CommentMessages.withPayload({
      textAnchor: { ...textAnchor, ...changes },
    });
  }

  static accepts(candidate: ReturnType<typeof CommentMessages.withPayload>) {
    return artifactComment.schema.safeParse(candidate).success;
  }
}

const { withPayload, withAnchor, withTextAnchor, accepts } = CommentMessages;

describe('artifactComment', () => {
  it('parses a general and a pinned comment', () => {
    expect(accepts(withPayload({}))).toBe(true);
    const pinned = withPayload({
      questionId: '9d2e4b6a-1c3f-4a5b-8e7d-0f1a2b3c4d5e',
      variantKey: 'dense',
      anchor,
    });
    expect(artifactComment.schema.parse(pinned)).toEqual(pinned);
  });

  it.each([
    { artifactVersion: 0 },
    { artifactVersion: 1000 },
    { artifactVersion: 1.5 },
    { artifactId: 'not-a-uuid' },
    { questionId: 'not-a-uuid' },
    { variantKey: '' },
    { variantKey: 'a'.repeat(33) },
    { body: '' },
    { body: 'a'.repeat(4001) },
    { author: { displayName: '' } },
    { author: { displayName: 'a'.repeat(201) } },
  ])('rejects %j', (changes) => {
    expect(accepts(withPayload(changes))).toBe(false);
  });

  it('accepts a body of exactly 4000 characters', () => {
    expect(accepts(withPayload({ body: 'a'.repeat(4000) }))).toBe(true);
  });

  it.each([
    { selector: '' },
    { selector: 'a'.repeat(1001) },
    { textSnippet: 'a'.repeat(501) },
    { viewportWidth: 199 },
    { viewportWidth: 4001 },
    { viewportWidth: 390.5 },
    { box: { ...anchor.box, x: -1 } },
    { box: { ...anchor.box, y: -0.5 } },
    { box: { ...anchor.box, width: 100001 } },
    { box: { ...anchor.box, height: 100001 } },
  ])('rejects the anchor change %j', (changes) => {
    expect(accepts(withAnchor(changes))).toBe(false);
  });

  it.each([
    { textSnippet: '' },
    { selector: 'a'.repeat(1000) },
    { viewportWidth: 200 },
    { viewportWidth: 4000 },
    { box: { x: 0, y: 0, width: 0, height: 0 } },
    { box: { x: 100000, y: 100000, width: 100000, height: 100000 } },
  ])('accepts the anchor change %j', (changes) => {
    expect(accepts(withAnchor(changes))).toBe(true);
  });
});

describe('artifactComment text anchor', () => {
  it('parses a text-anchored comment unchanged', () => {
    const anchored = withPayload({ textAnchor });
    expect(artifactComment.schema.parse(anchored)).toEqual(anchored);
  });

  it('accepts a quote on one line and context at the edges of the source', () => {
    expect(
      accepts(
        withTextAnchor({
          prefix: '',
          suffix: '',
          sourceLines: { start: 1, end: 1 },
        }),
      ),
    ).toBe(true);
  });

  it.each([
    { quote: '' },
    { quote: 'a'.repeat(2001) },
    { prefix: 'a'.repeat(201) },
    { suffix: 'a'.repeat(201) },
    { sourceLines: { start: 0, end: 1 } },
    { sourceLines: { start: 1.5, end: 2 } },
    { sourceLines: { start: 1, end: 2097153 } },
    { sourceLines: { start: 5, end: 4 } },
  ])('rejects the text anchor change %j', (changes) => {
    expect(accepts(withTextAnchor(changes))).toBe(false);
  });

  it('rejects a comment with both an element anchor and a text anchor', () => {
    expect(accepts(withPayload({ anchor, textAnchor }))).toBe(false);
  });
});
