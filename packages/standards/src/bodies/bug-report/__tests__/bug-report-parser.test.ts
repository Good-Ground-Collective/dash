import { describe, expect, it } from 'vitest';

import { BodyFixtures } from '#src/bodies/__tests__/support/body-fixtures.js';
import { InlineDetailsCases } from '#src/bodies/__tests__/support/inline-details-cases.js';
import { BugReportGenerator } from '#src/bodies/bug-report/__tests__/support/bug-report-generator.js';
import { bugReport } from '#src/bodies/bug-report.js';
import { parseBugReport } from '#src/bodies/bug-report/bug-report-parser.js';
import { renderBugReport } from '#src/bodies/bug-report/bug-report-renderer.js';

const fixtures = await BodyFixtures.load(bugReport);
const validFixtureSources = fixtures
  .filter((fixture) => fixture.valid)
  .map(({ file, body }) => ({
    file,
    source: bugReport.schema
      .parse(body)
      .blocks.map((block) => block.markdown)
      .join(''),
  }));

const report = [
  '## Symptom\n\nThe export button does nothing.\n\n',
  '## Environment\n\nStaging, build 4.2.0.\n\n',
  '## Steps To Reproduce\n\n1. Open the list.\n2. Click Export.\n\n> [!CAUTION]\n> **Trap for QA:** it works unfiltered.\n\n',
  '## Expected vs Actual\n\n**Expected:** A file.\n**Actual:** Nothing.\n\n',
  '## Root Cause\n\nThe handler reads the wrong query.\n\n',
  '## Fixed When\n\n- [ ] Export downloads rows.\n- [x] A test covers it.\n\n',
  '## Evidence\n\n![Before](./before.png)\n\n',
  '<details><summary>Reproduction Notes</summary>\n\nCall the endpoint.\n\n</details>\n\n',
  '<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n```yaml\nkind: bug\n```\n\n</details>\n',
].join('');

describe('parseBugReport round trip', () => {
  it.each(validFixtureSources)(
    'returns the source of $file byte for byte',
    ({ source }) => {
      expect(renderBugReport(parseBugReport(source))).toBe(source);
    },
  );

  it('rebuilds the blocks of every valid fixture from their joined text', () => {
    for (const { body } of fixtures.filter((fixture) => fixture.valid)) {
      const expected = bugReport.schema.parse(body);
      const source = expected.blocks.map((block) => block.markdown).join('');

      expect(parseBugReport(source).blocks).toEqual(expected.blocks);
    }
  });
});

describe('parseBugReport round trip on odd input', () => {
  it.each([
    ['CRLF line endings', report.replace(/\n/g, '\r\n')],
    ['trailing whitespace', report.replace(/\n/g, '  \t\n')],
    ['no final newline', report.trimEnd()],
    ['missing sections', '## Symptom\n\nOnly this.\n'],
    ['an unknown heading', `${report}## Appendix\n\nSomething else.\n`],
    ['an empty body', ''],
    ['whitespace only', '\n\n  \n'],
    ['a lone carriage return', 'a\rb\r\n## Symptom\r\rtext'],
    [
      'closing hashes on a heading',
      '## Symptom ##\n\ntext\n\n## Fixed When #\n',
    ],
    [
      'an indented fence around headings',
      '## Steps To Reproduce\n\n   ```md\n## Symptom\n   ```\n\n~~~\n## Fixed When\n~~~\n',
    ],
    [
      'details blocks that are not the format',
      '## Evidence\n\n<details><summary>Logs</summary>\n\n## Not a section\n\n</details>\n',
    ],
  ])('returns the source byte for byte with %s', (_name, source) => {
    expect(renderBugReport(parseBugReport(source))).toBe(source);
  });

  it('returns 400 generated structured bodies byte for byte', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const source = new BugReportGenerator(seed).structured();

      expect(renderBugReport(parseBugReport(source)), `seed ${seed}`).toBe(
        source,
      );
    }
  });

  it('returns 400 generated tangled bodies byte for byte', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const source = new BugReportGenerator(seed).tangled();

      expect(renderBugReport(parseBugReport(source)), `seed ${seed}`).toBe(
        source,
      );
    }
  });
});

describe('parseBugReport round trip on generated bodies', () => {
  it('keeps the joined block text equal to the source', () => {
    for (let seed = 1; seed <= 100; seed += 1) {
      const source = new BugReportGenerator(seed).structured();
      const joined = parseBugReport(source)
        .blocks.map((block) => block.markdown)
        .join('');

      expect(joined, `seed ${seed}`).toBe(source);
    }
  });
});

describe('parseBugReport views', () => {
  it('derives every view from a full report', () => {
    const parsed = parseBugReport(report);

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'symptom',
      'environment',
      'stepsToReproduce',
      'expectedVsActual',
      'rootCause',
      'fixedWhen',
      'evidence',
      'reproductionNotes',
      'metadata',
    ]);
    expect(parsed.sections).toEqual({
      symptom: 'The export button does nothing.',
      environment: 'Staging, build 4.2.0.',
      stepsToReproduce:
        '1. Open the list.\n2. Click Export.\n\n> [!CAUTION]\n> **Trap for QA:** it works unfiltered.',
      expectedVsActual: '**Expected:** A file.\n**Actual:** Nothing.',
      rootCause: 'The handler reads the wrong query.',
      fixedWhen: '- [ ] Export downloads rows.\n- [x] A test covers it.',
      evidence: '![Before](./before.png)',
      reproductionNotes: 'Call the endpoint.',
    });
    expect(parsed.fixedWhenItems).toEqual([
      { text: 'Export downloads rows.', done: false },
      { text: 'A test covers it.', done: true },
    ]);
    expect(parsed.metadata).toEqual({ kind: 'bug' });
    expect(bugReport.schema.safeParse(parsed).success).toBe(true);
  });
});

describe('parseBugReport block boundaries', () => {
  it('matches the Reproduction Notes summary without regard to case, like the Guided Walkthrough', () => {
    const parsed = parseBugReport(
      '## Symptom\n\ntext\n\n<details>\n<summary>reproduction NOTES</summary>\n\nnotes\n\n</details>\n',
    );

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'symptom',
      'reproductionNotes',
    ]);
    expect(parsed.sections.reproductionNotes).toBe('notes');
  });

  it('reads the same views from CRLF text, with the text itself unchanged', () => {
    const lf = parseBugReport(report);
    const crlf = parseBugReport(report.replace(/\n/g, '\r\n'));

    expect(JSON.stringify(crlf.sections).replaceAll('\\r\\n', '\\n')).toBe(
      JSON.stringify(lf.sections),
    );
    expect(crlf.fixedWhenItems).toEqual(lf.fixedWhenItems);
    expect(crlf.metadata).toEqual(lf.metadata);
  });

  it('ignores headings and checklist items inside code fences', () => {
    const parsed = parseBugReport(
      '## Fixed When\n\n```md\n## Symptom\n- [ ] not an item\n```\n\n- [ ] a real item\n',
    );

    expect(parsed.blocks.map((block) => block.kind)).toEqual(['fixedWhen']);
    expect(parsed.fixedWhenItems).toEqual([
      { text: 'a real item', done: false },
    ]);
  });

  it('keeps a repeated named heading as an extra block', () => {
    const parsed = parseBugReport(
      '## Symptom\n\nfirst\n\n## Symptom\n\nsecond\n',
    );

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'symptom',
      'extra',
    ]);
    expect(parsed.sections.symptom).toBe('first');
  });

  it('leaves out the metadata of a malformed LLM Context block', () => {
    const parsed = parseBugReport(
      '## Symptom\n\ntext\n\n<details>\n<summary>LLM Context</summary>\n\n```yaml\nsize: [unclosed\n```\n\n</details>\n',
    );

    expect(parsed.blocks.map((block) => block.kind)).toContain('metadata');
    expect(parsed.metadata).toBeUndefined();
  });
});

describe('parseBugReport on other inputs', () => {
  it('never throws on text that is not a body', () => {
    for (const source of [
      '',
      '\0  \u0000',
      '<details',
      '</details></details>',
      '```',
      '<details>\n<summary>LLM Context</summary>\n```yaml\n: : :\n```\n</details>',
    ]) {
      expect(() => parseBugReport(source)).not.toThrow();
    }
  });

  it('keeps a body written before the format as preamble and extra blocks', () => {
    const legacy =
      'Users cannot log in on Safari.\n\n## Steps\n\n1. Open the page\n\n## Expected\n\nThey are logged in.\n';
    const parsed = parseBugReport(legacy);

    expect(parsed.blocks.map((block) => block.kind)).toEqual([
      'preamble',
      'extra',
      'extra',
    ]);
    expect(parsed.fixedWhenItems).toEqual([]);
    expect(renderBugReport(parsed)).toBe(legacy);
  });

  it('parses 200,000 characters of hostile lines in linear time', () => {
    for (const unit of [
      '<details\n',
      '## Fixed When ##\n- [ ] item\n```\n',
      `## a${' '.repeat(1000)}b\r\n`,
      '<details><summary>Reproduction Notes</summary>\n',
    ]) {
      const source = unit.repeat(Math.ceil(200_000 / unit.length));

      expect(renderBugReport(parseBugReport(source))).toBe(source);
    }
  }, 20_000);

  it('parses one 200,000-character line of spaces and hashes', () => {
    const source = `## a${' '.repeat(200_000)}b ${'#'.repeat(1000)}`;

    expect(renderBugReport(parseBugReport(source))).toBe(source);
  }, 20_000);
});

describe('parseBugReport with details tags in inline code', () => {
  it.each(InlineDetailsCases.ALL)(
    'splits out Reproduction Notes with %s',
    (_name, inner) => {
      const source = InlineDetailsCases.wrap(
        '## Symptom\n\nS\n\n',
        'Reproduction Notes',
        inner,
      );
      const parsed = parseBugReport(source);

      expect(parsed.blocks.map((block) => block.kind)).toEqual([
        'symptom',
        'reproductionNotes',
      ]);
      expect(parsed.sections.reproductionNotes).toBe(inner);
      expect(renderBugReport(parsed)).toBe(source);
    },
  );
});
