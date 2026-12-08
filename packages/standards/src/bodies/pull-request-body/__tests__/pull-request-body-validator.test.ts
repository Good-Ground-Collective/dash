import { describe, expect, it } from 'vitest';

import { BodyFixtures } from '#src/bodies/__tests__/support/body-fixtures.js';
import { pullRequestBody } from '#src/bodies/pull-request-body.js';
import { parsePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-parser.js';
import { validatePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-validator.js';

const fixtures = await BodyFixtures.load(pullRequestBody);

const required =
  '## What Was Changed\n\n- One.\n\n## Why Was It Changed\n\nA reason.\n';

class ParsedProblems {
  static of(markdown: string) {
    return validatePullRequestBody(parsePullRequestBody(markdown)).problems;
  }
}

describe('validatePullRequestBody', () => {
  it('accepts a body with the required sections', () => {
    expect(validatePullRequestBody(parsePullRequestBody(required))).toEqual({
      ok: true,
      problems: [],
    });
  });

  it('accepts every valid fixture', () => {
    for (const { file, body } of fixtures.filter((fixture) => fixture.valid)) {
      const source = pullRequestBody.schema
        .parse(body)
        .blocks.map((block) => block.markdown)
        .join('');

      expect(
        validatePullRequestBody(parsePullRequestBody(source)),
        file,
      ).toEqual({ ok: true, problems: [] });
    }
  });

  it('names more than five What Was Changed bullets', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => `- ${x}\n`).join('');

    expect(
      ParsedProblems.of(
        `## What Was Changed\n\n${six}\n## Why Was It Changed\n\nr\n`,
      ),
    ).toEqual([
      {
        section: 'whatWasChanged',
        message:
          'The What Was Changed section has 6 bullets; at most 5 are allowed.',
      },
    ]);
  });

  it('accepts exactly five bullets', () => {
    const five = ['a', 'b', 'c', 'd', 'e'].map((x) => `- ${x}\n`).join('');

    expect(
      ParsedProblems.of(
        `## What Was Changed\n\n${five}\n## Why Was It Changed\n\nr\n`,
      ),
    ).toEqual([]);
  });
});

describe('validatePullRequestBody bullet size', () => {
  it('names a bullet of 257 characters and accepts 256', () => {
    const at = (length: number) =>
      ParsedProblems.of(
        `## What Was Changed\n\n- ${'x'.repeat(length)}\n\n## Why Was It Changed\n\nr\n`,
      );

    expect(at(256)).toEqual([]);
    expect(at(257)).toEqual([
      {
        section: 'whatWasChanged',
        message:
          'Bullet 1 of What Was Changed has 257 characters; at most 256 are allowed.',
      },
    ]);
  });

  it('names an empty bullet and a section with no bullets', () => {
    expect(
      ParsedProblems.of(
        '## What Was Changed\n\n-\n\n## Why Was It Changed\n\nr\n',
      ),
    ).toEqual([
      {
        section: 'whatWasChanged',
        message: 'Bullet 1 of What Was Changed is empty.',
      },
    ]);
    expect(
      ParsedProblems.of(
        '## What Was Changed\n\nProse only.\n\n## Why Was It Changed\n\nr\n',
      ),
    ).toEqual([
      {
        section: 'whatWasChanged',
        message: expect.stringContaining('no bullets'),
      },
    ]);
  });

  it('names a non-string reason under its own section', () => {
    const body = parsePullRequestBody(required);

    // SAFETY: the test feeds a value the type forbids on purpose.
    body.whyWasItChanged = 42 as never;

    const result = validatePullRequestBody(body);

    expect(result.ok).toBe(false);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0]?.section).toBe('whyWasItChanged');
  });

  it('names each missing required section', () => {
    expect(
      ParsedProblems.of('## Ticket Link\n\n- ref-1\n').map(
        ({ section }) => section,
      ),
    ).toEqual(['whatWasChanged', 'whyWasItChanged']);
  });
});

describe('validatePullRequestBody other sections', () => {
  it('names an empty Why Was It Changed', () => {
    expect(
      ParsedProblems.of(
        '## What Was Changed\n\n- One.\n\n## Why Was It Changed\n\n',
      ),
    ).toEqual([
      {
        section: 'whyWasItChanged',
        message: 'The required section "Why Was It Changed" is empty.',
      },
    ]);
  });

  it('names an empty OTS Materials and an empty Ticket Link', () => {
    expect(
      ParsedProblems.of(
        `${required}\n## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n</details>\n\n## Ticket Link\n\n`,
      ).map(({ section }) => section),
    ).toEqual(['otsMaterials', 'ticket']);
  });
});

describe('validatePullRequestBody edits and other bodies', () => {
  it('names a ticket url that is not a url', () => {
    expect(
      ParsedProblems.of(`${required}\n## Ticket Link\n\n- [ref-1](nope)\n`),
    ).toEqual([{ section: 'ticket', message: 'url: Invalid URL' }]);
  });

  it('judges an edited field as the markdown it would become', () => {
    const body = parsePullRequestBody(required);

    body.whatWasChanged = ['a', 'b', 'c', 'd', 'e', 'f'];

    expect(
      validatePullRequestBody(body).problems.map(({ section }) => section),
    ).toEqual(['whatWasChanged']);
  });

  it('reports a body written before the format as problems, not an exception', () => {
    const result = validatePullRequestBody(
      parsePullRequestBody('Fixes it.\n\n## Testing\n\nRan it.\n'),
    );

    expect(result.ok).toBe(false);
    expect(result.problems.length).toBeGreaterThan(0);
  });

  it('never throws on a value that is not a body', () => {
    for (const value of [null, undefined, 3, 'text', [], {}, { blocks: 4 }]) {
      // SAFETY: the test feeds values the type forbids on purpose.
      const result = validatePullRequestBody(value as never);

      expect(result.ok).toBe(false);
      expect(result.problems.length).toBeGreaterThan(0);
    }
  });
});

describe('validatePullRequestBody with nested bullets', () => {
  it('counts only top-level bullets toward the limit of five', () => {
    const items = ['a', 'b', 'c']
      .map((name) => `- ${name}\n  - ${name} one\n  - ${name} two\n`)
      .join('');

    expect(
      validatePullRequestBody(
        parsePullRequestBody(
          `## What Was Changed\n\n${items}\n## Why Was It Changed\n\nA reason.\n`,
        ),
      ),
    ).toEqual({ ok: true, problems: [] });
  });
});
