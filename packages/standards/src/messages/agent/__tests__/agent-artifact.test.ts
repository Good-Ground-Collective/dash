import { describe, expect, it } from 'vitest';

import { MessageContract } from '#src/messages/__tests__/support/message-contract.js';
import {
  type AgentArtifact,
  agentArtifact,
  agentArtifactKinds,
  agentArtifactMediaTypes,
  agentArtifactWidths,
} from '#src/messages/agent/agent-artifact.js';

await MessageContract.describe(agentArtifact);

type Payload = AgentArtifact['payload'];
type Variant = Payload['variants'][number];

const variant: Variant = {
  key: 'main',
  label: 'Settings page',
  content: {
    sha256: 'a'.repeat(64),
    bytes: 1024,
    mediaType: 'text/html',
  },
};

const message = {
  schemaVersion: '1.0',
  kind: 'agent.artifact',
  id: '9d2e4b6a-1c3f-4a5b-8e7d-0f1a2b3c4d5e',
  emittedAt: '2026-11-27T09:30:00Z',
  payload: {
    sessionId: '3b7e9f20-5c4a-4d1e-8a6b-2f9c0d1e3a4b',
    artifactId: '6c1f8a42-7d3b-4e95-9a10-5b2e4c7d8f01',
    version: 1,
    title: 'Widget cache settings page',
    kind: 'html',
    widths: ['compact'],
    variants: [variant],
  },
};

/** Builds messages for the tests: a valid base with one part replaced. */
class ArtifactMessages {
  static withPayload(changes: Partial<Payload>) {
    return { ...message, payload: { ...message.payload, ...changes } };
  }

  static withVariant(changes: Partial<Variant>) {
    return ArtifactMessages.withPayload({
      variants: [{ ...variant, ...changes }],
    });
  }

  static withContent(changes: Partial<Variant['content']>) {
    return ArtifactMessages.withVariant({
      content: { ...variant.content, ...changes },
    });
  }

  static accepts(candidate: ReturnType<typeof ArtifactMessages.withPayload>) {
    return agentArtifact.schema.safeParse(candidate).success;
  }
}

const { withPayload, withVariant, withContent, accepts } = ArtifactMessages;

describe('agentArtifact', () => {
  it('lists its enums', () => {
    expect(agentArtifactKinds).toEqual([
      'html',
      'image',
      'markdown',
      'document',
      'mermaid',
    ]);
    expect(agentArtifactWidths).toEqual(['compact', 'wide']);
    expect(agentArtifactMediaTypes).toHaveLength(7);
  });

  it('parses a full message', () => {
    const full = withPayload({
      agentId: 'a1b2c3d4',
      links: { repository: 'example/widgets', ticket: '#12' },
      widths: ['compact', 'wide'],
      variants: [{ ...variant, description: 'The dense layout' }],
      addresses: ['b7a3d5f1-2c4e-4968-8b0a-1e3f5d7c9a2b'],
    });

    expect(agentArtifact.schema.parse(full)).toEqual(full);
  });

  it.each(agentArtifactMediaTypes)('accepts the media type %s', (mediaType) => {
    expect(accepts(withContent({ mediaType }))).toBe(true);
  });

  it.each([
    { field: 'sha256', value: 'a'.repeat(63) },
    { field: 'sha256', value: 'A'.repeat(64) },
    { field: 'bytes', value: 1.5 },
  ])('rejects $field $value', ({ field, value }) => {
    expect(accepts(withContent({ [field]: value }))).toBe(false);
  });

  it.each(['has space', 'dot.ted', ''])('rejects the variant key %j', (key) => {
    expect(accepts(withVariant({ key }))).toBe(false);
  });

  it('requires an artifactId that is a UUID', () => {
    expect(accepts(withPayload({ artifactId: 'not-a-uuid' }))).toBe(false);
  });

  it('rejects an address that is not a UUID', () => {
    expect(accepts(withPayload({ addresses: ['not-a-uuid'] }))).toBe(false);
  });
});

describe('agentArtifact counts', () => {
  const variants = (count: number) =>
    Array.from({ length: count }, (_, index) => ({
      ...variant,
      key: `variant-${index}`,
    }));
  const addresses = (count: number) =>
    Array.from(
      { length: count },
      (_, index) =>
        `b7a3d5f1-2c4e-4968-8b0a-${String(index).padStart(12, '0')}`,
    );

  it.each([
    { count: 0, success: false },
    { count: 1, success: true },
    { count: 4, success: true },
    { count: 5, success: false },
  ])('accepts $count variants: $success', ({ count, success }) => {
    expect(accepts(withPayload({ variants: variants(count) }))).toBe(success);
  });

  it.each<{ widths: Payload['widths']; success: boolean }>([
    { widths: [], success: false },
    { widths: ['wide'], success: true },
    { widths: ['compact', 'wide'], success: true },
    { widths: ['compact', 'wide', 'wide'], success: false },
  ])('accepts widths $widths: $success', ({ widths, success }) => {
    expect(accepts(withPayload({ widths }))).toBe(success);
  });

  it.each([
    { count: 0, success: true },
    { count: 50, success: true },
    { count: 51, success: false },
  ])('accepts $count addresses: $success', ({ count, success }) => {
    expect(accepts(withPayload({ addresses: addresses(count) }))).toBe(success);
  });
});

describe('agentArtifact numeric limits', () => {
  it.each([
    {
      field: 'version',
      min: 1,
      max: 999,
      build: (value: number) => withPayload({ version: value }),
    },
    {
      field: 'content.bytes',
      min: 1,
      max: 2097152,
      build: (value: number) => withContent({ bytes: value }),
    },
  ])(
    'accepts $field from $min to $max and rejects one outside',
    ({ min, max, build }) => {
      expect(accepts(build(min))).toBe(true);
      expect(accepts(build(max))).toBe(true);
      expect(accepts(build(min - 1))).toBe(false);
      expect(accepts(build(max + 1))).toBe(false);
    },
  );
});

describe('agentArtifact text limits', () => {
  it.each([
    {
      field: 'title',
      limit: 200,
      build: (text: string) => withPayload({ title: text }),
    },
    {
      field: 'variants[].key',
      limit: 32,
      build: (text: string) => withVariant({ key: text }),
    },
    {
      field: 'variants[].label',
      limit: 200,
      build: (text: string) => withVariant({ label: text }),
    },
    {
      field: 'variants[].description',
      limit: 500,
      build: (text: string) => withVariant({ description: text }),
    },
  ])(
    'accepts $field at $limit characters and rejects one more',
    ({ limit, build }) => {
      expect(accepts(build('x'.repeat(limit)))).toBe(true);
      expect(accepts(build('x'.repeat(limit + 1)))).toBe(false);
    },
  );
});

describe('agentArtifact identifier and link limits', () => {
  it.each([
    {
      field: 'sessionId',
      limit: 256,
      build: (text: string) => withPayload({ sessionId: text }),
    },
    {
      field: 'agentId',
      limit: 256,
      build: (text: string) => withPayload({ agentId: text }),
    },
    {
      field: 'links.repository',
      limit: 256,
      build: (text: string) => withPayload({ links: { repository: text } }),
    },
    {
      field: 'links.branch',
      limit: 256,
      build: (text: string) => withPayload({ links: { branch: text } }),
    },
    {
      field: 'links.ticket',
      limit: 512,
      build: (text: string) => withPayload({ links: { ticket: text } }),
    },
    {
      field: 'links.pullRequest',
      limit: 512,
      build: (text: string) => withPayload({ links: { pullRequest: text } }),
    },
  ])(
    'accepts $field at $limit characters and rejects one more',
    ({ limit, build }) => {
      expect(accepts(build('x'.repeat(limit)))).toBe(true);
      expect(accepts(build('x'.repeat(limit + 1)))).toBe(false);
    },
  );

  it('rejects an empty title, label and description', () => {
    expect(accepts(withPayload({ title: '' }))).toBe(false);
    expect(accepts(withVariant({ label: '' }))).toBe(false);
    expect(accepts(withVariant({ description: '' }))).toBe(false);
  });
});
