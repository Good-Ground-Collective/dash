import { describe, expect, it } from 'vitest';

import { BodyFixtures } from '#src/bodies/__tests__/support/body-fixtures.js';
import { BodyFormatDefinition } from '#src/bodies/body-format-definition.js';
import { layeredBody } from '#src/bodies/layered-body.js';
import { bodyFormatRegistry } from '#src/bodies/registry.js';

const fixtures = await BodyFixtures.load(layeredBody);
const validateFixture = await BodyFixtures.compileJsonSchema(layeredBody);

describe('layeredBody contract', () => {
  it('is listed in the body format registry at 1.0', () => {
    expect(bodyFormatRegistry).toContain(layeredBody);
    expect(layeredBody.version).toBe('1.0');
  });

  it('has a valid and an invalid shared fixture', () => {
    expect(fixtures.some((fixture) => fixture.valid)).toBe(true);
    expect(fixtures.some((fixture) => !fixture.valid)).toBe(true);
  });

  it.each(fixtures)(
    '$file gets the same verdict from Zod and the JSON Schema',
    ({ valid, body }) => {
      expect(layeredBody.schema.safeParse(body).success).toBe(valid);
      expect(validateFixture(body)).toBe(valid);
    },
  );
});

describe('layeredBody', () => {
  it('parses a full ticket body unchanged', () => {
    const full = fixtures.find(
      (fixture) => fixture.file === 'valid/ticket-full.json',
    )?.body;

    expect(layeredBody.schema.parse(full)).toEqual(full);
  });

  it('derives the required sections from text present in the blocks', () => {
    for (const { valid, body } of fixtures) {
      if (!valid) continue;
      const parsed = layeredBody.schema.parse(body);
      const source = parsed.blocks.map((block) => block.markdown).join('');

      expect(source).toContain(parsed.sections.problemStatement);
      expect(source).toContain(parsed.sections.solution);
      expect(source).toContain(parsed.sections.acceptanceCriteria);
    }
  });

  it('keeps an unknown level-2 section as an extra block', () => {
    const extra = fixtures.find(
      (fixture) => fixture.file === 'valid/extra-section-kept.json',
    )?.body;

    expect(
      layeredBody.schema.parse(extra).blocks.map((block) => block.kind),
    ).toContain('extra');
  });

  it('does not require a level', () => {
    const unknown = fixtures.find(
      (fixture) => fixture.file === 'valid/level-unknown.json',
    )?.body;

    expect(layeredBody.schema.parse(unknown).level).toBeUndefined();
  });
});

describe('BodyFormatDefinition', () => {
  it.each(['Layered', 'layered_body', '', '-layered'])(
    'rejects the name %j',
    (name) => {
      expect(
        () =>
          new BodyFormatDefinition({
            name,
            version: '1.0',
            schema: layeredBody.schema,
          }),
      ).toThrow();
    },
  );

  it.each(['1', '1.0.0', 'v1.0', '01.0'])(
    'rejects the version %j',
    (version) => {
      expect(
        () =>
          new BodyFormatDefinition({
            name: 'layered-body',
            version,
            schema: layeredBody.schema,
          }),
      ).toThrow();
    },
  );
});
