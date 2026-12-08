import { describe, expect, it } from 'vitest';

import { BodyFixtures } from '#src/bodies/__tests__/support/body-fixtures.js';
import { bugReport } from '#src/bodies/bug-report.js';
import { layeredBody } from '#src/bodies/layered-body.js';
import { parseBody } from '#src/bodies/parse-body/body-parser.js';
import { renderBody } from '#src/bodies/parse-body/body-renderer.js';
import { pullRequestBody } from '#src/bodies/pull-request-body.js';

class JoinedBlocks {
  static of(blocks: { markdown: string }[]): string {
    return blocks.map((block) => block.markdown).join('');
  }
}

const bugFixtures = (await BodyFixtures.load(bugReport)).filter((f) => f.valid);
const prFixtures = (await BodyFixtures.load(pullRequestBody)).filter(
  (f) => f.valid,
);
const layeredFixtures = (await BodyFixtures.load(layeredBody)).filter(
  (f) => f.valid,
);

describe('parseBody detection', () => {
  it.each(bugFixtures.filter(({ file }) => !file.includes('preamble')))(
    'reads $file as a bug report',
    ({ body }) => {
      const source = JoinedBlocks.of(bugReport.schema.parse(body).blocks);
      const parsed = parseBody(source);

      expect(parsed.format).toBe('bug-report');
      expect(renderBody(parsed)).toBe(source);
    },
  );

  it.each(prFixtures.filter(({ file }) => !file.includes('preamble')))(
    'reads $file as a pull request body',
    ({ body }) => {
      const source = JoinedBlocks.of(pullRequestBody.schema.parse(body).blocks);
      const parsed = parseBody(source);

      expect(parsed.format).toBe('pull-request-body');
      expect(renderBody(parsed)).toBe(source);
    },
  );

  it.each(layeredFixtures)('reads $file as a layered body', ({ body }) => {
    const source = JoinedBlocks.of(layeredBody.schema.parse(body).blocks);
    const parsed = parseBody(source);

    expect(parsed.format).toBe('layered-body');
    expect(renderBody(parsed)).toBe(source);
  });
});

describe('parseBody heading detection', () => {
  it('takes a leading Symptom heading as a bug report and What Was Changed as a pull request body', () => {
    expect(parseBody('## Symptom\n\nIt breaks.\n').format).toBe('bug-report');
    expect(parseBody('## What Was Changed\n\n- One.\n').format).toBe(
      'pull-request-body',
    );
  });

  it('matches the heading without regard to case, closing hashes or CRLF', () => {
    expect(parseBody('## SYMPTOM ##\r\n\r\ntext\r\n').format).toBe(
      'bug-report',
    );
    expect(parseBody('## what was changed\n\n- a\n').format).toBe(
      'pull-request-body',
    );
  });

  it('skips a preamble and reads the first heading', () => {
    expect(parseBody('Intro.\n\n## Symptom\n\ntext\n').format).toBe(
      'bug-report',
    );
  });

  it('is a layered body when the first heading is another section', () => {
    expect(
      parseBody('## Problem Statement\n\nx\n\n## Symptom\n\ny\n').format,
    ).toBe('layered-body');
    expect(
      parseBody('## Solution\n\nx\n\n## What Was Changed\n\n- y\n').format,
    ).toBe('layered-body');
  });

  it('is not fooled by a Symptom heading inside a code fence or a details block', () => {
    expect(
      parseBody('```md\n## Symptom\n```\n\n## Solution\n\nx\n').format,
    ).toBe('layered-body');
    expect(
      parseBody(
        '<details><summary>Guided Walkthrough</summary>\n\n## Symptom\n\n</details>\n\n## Solution\n\nx\n',
      ).format,
    ).toBe('layered-body');
  });

  it('is a layered body for text with no headings at all', () => {
    for (const source of ['', 'plain text', '\n\n', '# One hash\n']) {
      expect(parseBody(source).format).toBe('layered-body');
    }
  });
});

describe('parseBody hint', () => {
  it('wins over the headings', () => {
    expect(parseBody('## Symptom\n\nx\n', 'layered-body').format).toBe(
      'layered-body',
    );
    expect(parseBody('## Solution\n\nx\n', 'bug-report').format).toBe(
      'bug-report',
    );
    expect(parseBody('## Solution\n\nx\n', 'pull-request-body').format).toBe(
      'pull-request-body',
    );
    expect(parseBody('## What Was Changed\n\n- a\n', 'bug-report').format).toBe(
      'bug-report',
    );
  });

  it('falls back to the headings when the hint is not a format name', () => {
    // SAFETY: the test feeds hints the type forbids on purpose.
    const notAFormat = 'nope' as never;
    // SAFETY: the test feeds hints the type forbids on purpose.
    const nullHint = null as never;

    expect(parseBody('## Symptom\n\nx\n', notAFormat).format).toBe(
      'bug-report',
    );
    expect(parseBody('## Symptom\n\nx\n', nullHint).format).toBe('bug-report');
  });
});

describe('parseBody never throws', () => {
  it('on text that is not a body, with or without a hint', () => {
    for (const source of [
      '',
      '\0',
      '<details',
      '```',
      '## Symptom',
      '## What Was Changed\r',
      '</details></details>',
    ]) {
      for (const hint of [
        undefined,
        'layered-body',
        'bug-report',
        'pull-request-body',
      ] as const) {
        expect(() => parseBody(source, hint)).not.toThrow();
      }
    }
  });

  it('detects in linear time on a hostile body', () => {
    const source = '<details\n'.repeat(25_000);

    expect(parseBody(source).format).toBe('layered-body');
  }, 20_000);
});
