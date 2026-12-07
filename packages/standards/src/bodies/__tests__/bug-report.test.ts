import { describe, expect, it } from 'vitest';

import { BodyFixtures } from '#src/bodies/__tests__/support/body-fixtures.js';
import { bugReport } from '#src/bodies/bug-report.js';
import { bodyFormatRegistry } from '#src/bodies/registry.js';

const fixtures = await BodyFixtures.load(bugReport);
const validateFixture = await BodyFixtures.compileJsonSchema(bugReport);

const byFile = new Map(fixtures.map((fixture) => [fixture.file, fixture.body]));

describe('bugReport contract', () => {
  it('is listed in the body format registry at 1.0', () => {
    expect(bodyFormatRegistry).toContain(bugReport);
    expect(bugReport.version).toBe('1.0');
  });

  it('has a valid and an invalid shared fixture', () => {
    expect(fixtures.some((fixture) => fixture.valid)).toBe(true);
    expect(fixtures.some((fixture) => !fixture.valid)).toBe(true);
  });

  it.each(fixtures)(
    '$file gets the same verdict from Zod and the JSON Schema',
    ({ valid, body }) => {
      expect(bugReport.schema.safeParse(body).success).toBe(valid);
      expect(validateFixture(body)).toBe(valid);
    },
  );
});

describe('bugReport', () => {
  it('parses a full bug report unchanged', () => {
    const full = byFile.get('valid/full.json');

    expect(bugReport.schema.parse(full)).toEqual(full);
  });

  it('requires Symptom, Steps To Reproduce, Expected vs Actual and Fixed When', () => {
    for (const file of [
      'invalid/missing-symptom.json',
      'invalid/missing-steps-to-reproduce.json',
      'invalid/missing-expected-vs-actual.json',
      'invalid/missing-fixed-when.json',
    ]) {
      expect(bugReport.schema.safeParse(byFile.get(file)).success).toBe(false);
    }
  });

  it('leaves Environment, Root Cause, Evidence and Reproduction Notes optional', () => {
    const parsed = bugReport.schema.parse(
      byFile.get('valid/required-only.json'),
    );

    expect(parsed.sections.environment).toBeUndefined();
    expect(parsed.sections.rootCause).toBeUndefined();
    expect(parsed.sections.evidence).toBeUndefined();
    expect(parsed.sections.reproductionNotes).toBeUndefined();
  });

  it('derives the required sections from text present in the blocks', () => {
    for (const { valid, body } of fixtures) {
      if (!valid) continue;
      const parsed = bugReport.schema.parse(body);
      const source = parsed.blocks.map((block) => block.markdown).join('');

      expect(source).toContain(parsed.sections.symptom);
      expect(source).toContain(parsed.sections.stepsToReproduce);
      expect(source).toContain(parsed.sections.expectedVsActual);
      expect(source).toContain(parsed.sections.fixedWhen);
    }
  });

  it('keeps an unknown level-2 section as an extra block', () => {
    const kinds = bugReport.schema
      .parse(byFile.get('valid/metadata-and-extra.json'))
      .blocks.map((block) => block.kind);

    expect(kinds).toContain('extra');
  });
});
