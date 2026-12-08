import { describe, expect, it } from 'vitest';

import { BodyFixtures } from '#src/bodies/__tests__/support/body-fixtures.js';
import {
  maxChangeLineLength,
  maxChangeLines,
  pullRequestBody,
} from '#src/bodies/pull-request-body.js';
import { bodyFormatRegistry } from '#src/bodies/registry.js';

const fixtures = await BodyFixtures.load(pullRequestBody);
const validateFixture = await BodyFixtures.compileJsonSchema(pullRequestBody);

const byFile = new Map(fixtures.map((fixture) => [fixture.file, fixture.body]));

describe('pullRequestBody contract', () => {
  it('is listed in the body format registry at 1.0', () => {
    expect(bodyFormatRegistry).toContain(pullRequestBody);
    expect(pullRequestBody.version).toBe('1.0');
  });

  it('has a valid and an invalid shared fixture', () => {
    expect(fixtures.some((fixture) => fixture.valid)).toBe(true);
    expect(fixtures.some((fixture) => !fixture.valid)).toBe(true);
  });

  it.each(fixtures)(
    '$file gets the same verdict from Zod and the JSON Schema',
    ({ valid, body }) => {
      expect(pullRequestBody.schema.safeParse(body).success).toBe(valid);
      expect(validateFixture(body)).toBe(valid);
    },
  );
});

describe('pullRequestBody', () => {
  it('parses a full body unchanged', () => {
    const full = byFile.get('valid/full.json');

    expect(pullRequestBody.schema.parse(full)).toEqual(full);
  });

  it('keeps the bullet budget at one to five items of 256 characters', () => {
    expect(maxChangeLines).toBe(5);
    expect(maxChangeLineLength).toBe(256);
  });

  it('rejects six bullets and accepts five', () => {
    expect(
      pullRequestBody.schema.safeParse(byFile.get('invalid/six-bullets.json'))
        .success,
    ).toBe(false);
    expect(
      pullRequestBody.schema.safeParse(byFile.get('valid/five-bullets.json'))
        .success,
    ).toBe(true);
  });

  it('rejects a 257-character bullet and accepts 256', () => {
    expect(
      pullRequestBody.schema.safeParse(
        byFile.get('invalid/bullet-at-257-characters.json'),
      ).success,
    ).toBe(false);
    expect(
      pullRequestBody.schema.safeParse(
        byFile.get('valid/bullet-at-256-characters.json'),
      ).success,
    ).toBe(true);
  });

  it('requires Why Was It Changed and leaves OTS Materials and the ticket optional', () => {
    const minimal = pullRequestBody.schema.parse(
      byFile.get('valid/minimal.json'),
    );

    expect(minimal.otsMaterials).toBeUndefined();
    expect(minimal.ticket).toBeUndefined();
    expect(
      pullRequestBody.schema.safeParse(
        byFile.get('invalid/why-was-it-changed-missing.json'),
      ).success,
    ).toBe(false);
  });

  it('accepts a ticket with only an id or only a url', () => {
    for (const file of [
      'valid/ticket-id-only.json',
      'valid/ticket-url-only.json',
    ]) {
      expect(pullRequestBody.schema.safeParse(byFile.get(file)).success).toBe(
        true,
      );
    }
  });

  it('keeps a section added on GitHub as an extra block', () => {
    const kinds = pullRequestBody.schema
      .parse(byFile.get('valid/section-added-on-github.json'))
      .blocks.map((block) => block.kind);

    expect(kinds).toContain('extra');
  });
});
