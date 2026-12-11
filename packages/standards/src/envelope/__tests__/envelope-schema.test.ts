import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { envelopeSchema } from '#src/envelope/envelope-schema.js';

const payload = z.object({});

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
