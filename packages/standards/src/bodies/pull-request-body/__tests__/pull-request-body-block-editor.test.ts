import { describe, expect, it } from 'vitest';

import { buildPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-builder.js';
import { parsePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-parser.js';
import { renderPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-renderer.js';

const sibling =
  '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nA\n\n</details>\n\nProse.\n\n<details><summary>More</summary>\n\nB\n\n</details>\n';
const nested =
  '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nA\n\n<details><summary>Inner</summary>\n\nI\n\n</details>\n\nTail.\n\n</details>\n\nAfter the wrapper.\n';

describe('the OTS Materials wrapper is matched to its own closing tag', () => {
  it('reads and edits only the first wrapper when another follows the prose', () => {
    const parsed = parsePullRequestBody(sibling);

    expect(parsed.otsMaterials).toBe('A');
    expect(renderPullRequestBody(parsed)).toBe(sibling);

    parsed.otsMaterials = 'Z';

    expect(renderPullRequestBody(parsed)).toBe(
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nZ\n\n</details>\n\nProse.\n\n<details><summary>More</summary>\n\nB\n\n</details>\n',
    );
  });

  it('reads a nested block verbatim and keeps prose after the outer close', () => {
    const parsed = parsePullRequestBody(nested);
    const read = parsed.otsMaterials;

    expect(read).toBe(
      'A\n\n<details><summary>Inner</summary>\n\nI\n\n</details>\n\nTail.',
    );
    expect(renderPullRequestBody(parsed)).toBe(nested);

    parsed.otsMaterials = read;

    expect(renderPullRequestBody(parsed)).toBe(nested);

    parsed.otsMaterials = 'Z';

    expect(renderPullRequestBody(parsed)).toBe(
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nZ\n\n</details>\n\nAfter the wrapper.\n',
    );
  });
});

describe('the OTS Materials wrapper ignores tags inside code', () => {
  const head =
    '## What Was Changed\n\n- x\n\n## Why Was It Changed\n\nBecause.\n\n## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n';
  const tail = '\n\n</details>';

  const cases: { name: string; ots: string }[] = [
    { name: 'a backticked open tag', ots: 'Skips `<details>` blocks.' },
    { name: 'a backticked close tag', ots: 'close it with `</details>`' },
    {
      name: 'a fenced close tag',
      ots: '```html\n</details>\n```\n\nProof text.',
    },
    { name: 'a fenced open tag', ots: '```html\n<details>\n```\n\nProof.' },
  ];

  for (const { name, ots } of cases) {
    it(`builds, reads back and edits with ${name}`, () => {
      const built = buildPullRequestBody({
        whatWasChanged: ['x'],
        whyWasItChanged: 'Because.',
        otsMaterials: ots,
      });
      const source = `${head}${ots}${tail}`;

      expect(renderPullRequestBody(built)).toBe(source);

      const parsed = parsePullRequestBody(source);

      expect(parsed.otsMaterials).toBe(ots);
      expect(renderPullRequestBody(parsed)).toBe(source);

      parsed.otsMaterials = 'New proof.';

      expect(renderPullRequestBody(parsed)).toBe(`${head}New proof.${tail}`);
    });
  }

  it('matches the real close after a fence holding a literal close tag', () => {
    const source =
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n```html\n</details>\n```\n\nProof text.\n\n</details>\n\nAfter.\n';
    const parsed = parsePullRequestBody(source);

    expect(parsed.otsMaterials).toBe('```html\n</details>\n```\n\nProof text.');
    expect(renderPullRequestBody(parsed)).toBe(source);

    parsed.otsMaterials = 'Z';

    expect(renderPullRequestBody(parsed)).toBe(
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nZ\n\n</details>\n\nAfter.\n',
    );
  });

  it('falls back to the last close tag when the tags never balance', () => {
    const source =
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n<details>\n\nProof.\n\n</details>\n';
    const parsed = parsePullRequestBody(source);

    expect(parsed.otsMaterials).toBe('<details>\n\nProof.');
    expect(renderPullRequestBody(parsed)).toBe(source);
  });

  it('scans a large hostile input of unmatched backtick runs and open tags', () => {
    const runs = Array.from({ length: 600 }, (_unused, index) =>
      '`'.repeat(index + 1),
    ).join(' ');
    const hostile = `${runs} ${'<details '.repeat(20000)}`;
    const source = `## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n${hostile}\n\n</details>\n`;
    const parsed = parsePullRequestBody(source);

    expect(parsed.otsMaterials).toBe(hostile.trim());
    expect(renderPullRequestBody(parsed)).toBe(source);
  }, 30000);
});
