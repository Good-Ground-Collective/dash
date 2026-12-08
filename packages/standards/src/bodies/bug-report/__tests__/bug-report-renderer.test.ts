import { describe, expect, it } from 'vitest';

import { parseBugReport } from '#src/bodies/bug-report/bug-report-parser.js';
import { renderBugReport } from '#src/bodies/bug-report/bug-report-renderer.js';

const report =
  '## Symptom\n\nIt breaks.\n\n## Fixed When\n\n- [ ] First.\n- [ ] Second.\n\nA note.\n\n<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n```yaml\nkind: bug\n```\n\n</details>\n';

describe('renderBugReport', () => {
  it('ticks a Fixed When item by changing one character', () => {
    const body = parseBugReport(report);

    body.fixedWhenItems[0] = { text: 'First.', done: true };

    expect(renderBugReport(body)).toBe(
      report.replace('[ ] First', '[x] First'),
    );
  });

  it('rewords an item in place and keeps the prose between items', () => {
    const body = parseBugReport(report);

    body.fixedWhenItems[1] = { text: 'Second, reworded.', done: false };

    expect(renderBugReport(body)).toBe(
      report.replace('Second.', 'Second, reworded.'),
    );
  });

  it('writes an edit to the metadata into the YAML only', () => {
    const body = parseBugReport(report);

    body.metadata = { kind: 'bug', size: 'ticket' };

    expect(renderBugReport(body)).toBe(
      report.replace('kind: bug\n', 'kind: bug\nsize: ticket\n'),
    );
  });

  it('never renders sections, so the blocks stay the source', () => {
    const body = parseBugReport(report);

    body.sections.symptom = 'Something else.';

    expect(renderBugReport(body)).toBe(report);
  });

  it('ignores an edited metadata when the body has no LLM Context block', () => {
    const body = parseBugReport('## Symptom\n\nIt breaks.\n');

    body.metadata = { kind: 'bug' };

    expect(renderBugReport(body)).toBe('## Symptom\n\nIt breaks.\n');
  });

  it('edits only the first block of a repeated kind', () => {
    const source = '## Fixed When\n\n- [ ] a\n\n## Fixed When\n\n- [ ] b\n';
    const body = parseBugReport(source);

    body.fixedWhenItems[0] = { text: 'a', done: true };

    expect(renderBugReport(body)).toBe(source.replace('[ ] a', '[x] a'));
  });
});
