import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { envelopeSchema } from '#src/envelope/envelope-schema.js';
import { MessageDefinition } from '#src/envelope/message-definition.js';

const payload = z.object({});

describe('MessageDefinition', () => {
  it('pins schemaVersion to the major of its version', () => {
    const { schema } = new MessageDefinition({
      kind: 'bench.status',
      version: '12.3',
      payload,
    });
    const readsVersion = (schemaVersion: string) =>
      schema.safeParse({
        schemaVersion,
        kind: 'bench.status',
        id: '0f8fad5b-d9cb-469f-a165-70867728950e',
        emittedAt: '2026-11-27T09:30:00Z',
        payload: {},
      }).success;

    expect(readsVersion('12.0')).toBe(true);
    expect(readsVersion('1.0')).toBe(false);
    expect(readsVersion('120.0')).toBe(false);
  });

  it('refuses a kind that is not a dotted name', () => {
    expect(
      () => new MessageDefinition({ kind: 'ping', version: '1.0', payload }),
    ).toThrow();
  });

  it('refuses a version that is not major.minor', () => {
    expect(
      () =>
        new MessageDefinition({ kind: 'example.ping', version: '1', payload }),
    ).toThrow();
  });
});

describe('envelopeSchema', () => {
  it('builds without a version and leaves no example in its JSON Schema', () => {
    const schema = envelopeSchema({
      kind: 'example.ping',
      major: '1',
      payload,
    });
    const json = JSON.stringify(z.toJSONSchema(schema));

    expect(json).not.toContain('"examples"');
    expect(json).not.toContain('null');
  });

  it('keeps the version as the schemaVersion example when given', () => {
    const schema = envelopeSchema({
      kind: 'example.ping',
      major: '1',
      version: '1.4',
      payload,
    });

    expect(z.toJSONSchema(schema)).toMatchObject({
      properties: { schemaVersion: { examples: ['1.4'] } },
    });
  });
});
