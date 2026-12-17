import { describe, expect, it } from 'vitest';

import { VerdictKey } from '#src/services/open-questions/verdict-key.js';

const artifactId = '2d8b4c5a-7e3f-4a0c-9b49-5f6e7d8c9a03';

describe('VerdictKey', () => {
  it('names an artifact version as its status file does', () => {
    expect(VerdictKey.of(artifactId, 2)).toBe(`${artifactId}.v2`);
  });

  it('finds the key of a status file name', () => {
    expect(VerdictKey.ofStatusFile(`${artifactId}.v12.status.json`)).toBe(
      `${artifactId}.v12`,
    );
  });

  it.each([
    `${artifactId}.answer.json`,
    `${artifactId}.comment.json`,
    `${artifactId}.v0.status.json`,
    `${artifactId}.v1.status.json.bak`,
    'not-an-artifact.v1.status.json',
    '../escape.v1.status.json',
  ])('finds no key in %s', (fileName) => {
    expect(VerdictKey.ofStatusFile(fileName)).toBeUndefined();
  });
});
