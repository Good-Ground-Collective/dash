import { describe, expect, it } from 'vitest';

import { BodyFixtures } from '#src/bodies/__tests__/support/body-fixtures.js';
import { bugReport } from '#src/bodies/bug-report.js';
import { parseBugReport } from '#src/bodies/bug-report/bug-report-parser.js';
import { validateBugReport } from '#src/bodies/bug-report/bug-report-validator.js';

const fixtures = await BodyFixtures.load(bugReport);

const required =
  '## Symptom\n\nIt breaks.\n\n## Steps To Reproduce\n\n1. Click.\n\n## Expected vs Actual\n\n**Expected:** ok.\n**Actual:** not.\n\n## Fixed When\n\n- [ ] It works.\n';

class ParsedProblems {
  static sections(markdown: string): string[] {
    return validateBugReport(parseBugReport(markdown)).problems.map(
      ({ section }) => section,
    );
  }
}

describe('validateBugReport', () => {
  it('accepts a body with the required sections', () => {
    expect(validateBugReport(parseBugReport(required))).toEqual({
      ok: true,
      problems: [],
    });
  });

  it('accepts every valid fixture that has a checklist', () => {
    for (const { file, body } of fixtures.filter(
      (fixture) =>
        fixture.valid && fixture.file !== 'valid/no-fixed-when-items.json',
    )) {
      const source = bugReport.schema
        .parse(body)
        .blocks.map((block) => block.markdown)
        .join('');

      expect(validateBugReport(parseBugReport(source)), file).toEqual({
        ok: true,
        problems: [],
      });
    }
  });

  it('names a missing Fixed When', () => {
    const result = validateBugReport(
      parseBugReport(required.slice(0, required.indexOf('## Fixed When'))),
    );

    expect(result.ok).toBe(false);
    expect(result.problems).toEqual([
      {
        section: 'fixedWhen',
        message: 'The required section "Fixed When" is missing.',
      },
    ]);
  });

  it('names an empty Steps To Reproduce', () => {
    const result = validateBugReport(
      parseBugReport(required.replace('1. Click.\n\n', '')),
    );

    expect(result.problems).toEqual([
      {
        section: 'stepsToReproduce',
        message: 'The required section "Steps To Reproduce" is empty.',
      },
    ]);
  });

  it('names a Fixed When with no checklist items', () => {
    const result = validateBugReport(
      parseBugReport(required.replace('- [ ] It works.', 'It works.')),
    );

    expect(result.problems).toEqual([
      {
        section: 'fixedWhen',
        message: expect.stringContaining('no checklist items'),
      },
    ]);
  });
});

describe('validateBugReport other problems', () => {
  it('names each missing required section', () => {
    expect(ParsedProblems.sections('## Environment\n\nStaging.\n')).toEqual([
      'symptom',
      'stepsToReproduce',
      'expectedVsActual',
      'fixedWhen',
    ]);
  });

  it('names malformed LLM Context YAML', () => {
    expect(
      ParsedProblems.sections(
        `${required}\n<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n\`\`\`yaml\nsize: [unclosed\n\`\`\`\n\n</details>\n`,
      ),
    ).toEqual(['metadata']);
  });

  it('judges an edited checklist as the markdown it would become', () => {
    const body = parseBugReport(required);

    body.fixedWhenItems = [];

    expect(
      validateBugReport(body).problems.map(({ section }) => section),
    ).toEqual(['fixedWhen']);
  });

  it('reports a body written before the format as problems, not an exception', () => {
    const result = validateBugReport(
      parseBugReport('Something broke.\n\n## Steps\n\n1. Click.\n'),
    );

    expect(result.ok).toBe(false);
    expect(result.problems.length).toBeGreaterThan(0);
  });

  it('never throws on a value that is not a body', () => {
    for (const value of [null, undefined, 3, 'text', [], {}, { blocks: 4 }]) {
      // SAFETY: the test feeds values the type forbids on purpose.
      const result = validateBugReport(value as never);

      expect(result.ok).toBe(false);
      expect(result.problems.length).toBeGreaterThan(0);
    }
  });
});
