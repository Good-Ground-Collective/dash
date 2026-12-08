import { describe, expect, it } from 'vitest';

import { LayeredBodyGenerator } from '#src/bodies/layered-body/__tests__/support/layered-body-generator.js';
import { acceptanceCriteriaBlockEditor } from '#src/bodies/block-editors/acceptance-criteria-block-editor.js';
import { metadataBlockEditor } from '#src/bodies/block-editors/metadata-block-editor.js';
import { parseLayeredBody } from '#src/bodies/layered-body/layered-body-parser.js';
import { renderLayeredBody } from '#src/bodies/layered-body/layered-body-renderer.js';

const blocks = [
  '## Problem Statement\n\nUsers lose their place.\n\n',
  '## Solution\n\nKeep the offset.\n\n',
  '## Acceptance Criteria\n\nIntro prose.\n\n- [ ] Survives a reload.\n- [x] A test covers it.\n\nTrailing prose.\n\n',
  '## High-level technical writeup\n\n**Context:** epic #12\n\nStore it.\n\n### Decisions\n\n- Session storage.\n\n### Deferred\n\n- Sync.\n\n',
  '<details><summary>Guided Walkthrough</summary>\n\n1. Read it.\n\n</details>\n\n',
  '<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n```yaml\nsize: ticket\n```\n\n</details>\n',
];
const source = blocks.join('');

class TicketSource {
  static replacing(index: number, markdown: string): string {
    return blocks.with(index, markdown).join('');
  }
}

describe('renderLayeredBody acceptance criteria edits', () => {
  it('ticks an acceptance criterion by changing one character', () => {
    const body = parseLayeredBody(source);
    const item = body.acceptanceCriteriaItems[0];

    if (item === undefined) throw new Error('fixture has no first item');
    item.done = true;

    expect(renderLayeredBody(body)).toBe(
      TicketSource.replacing(
        2,
        blocks[2]?.replace('- [ ] Survives', '- [x] Survives') ?? '',
      ),
    );
  });

  it('unticks an acceptance criterion', () => {
    const body = parseLayeredBody(source);
    const item = body.acceptanceCriteriaItems[1];

    if (item === undefined) throw new Error('fixture has no second item');
    item.done = false;

    expect(renderLayeredBody(body)).toBe(
      TicketSource.replacing(
        2,
        blocks[2]?.replace('- [x] A test', '- [ ] A test') ?? '',
      ),
    );
  });

  it('ticks a criterion in CRLF text without touching a line ending', () => {
    const crlf = source.replace(/\n/g, '\r\n');
    const body = parseLayeredBody(crlf);
    const item = body.acceptanceCriteriaItems[0];

    if (item === undefined) throw new Error('fixture has no first item');
    item.done = true;

    expect(renderLayeredBody(body)).toBe(
      crlf.replace('- [ ] Survives', '- [x] Survives'),
    );
  });

  it('rewords and appends criteria without losing the prose around them', () => {
    const body = parseLayeredBody(source);

    body.acceptanceCriteriaItems = [
      { text: 'Survives a reload quickly.', done: false },
      { text: 'A test covers it.', done: true },
      { text: 'A new condition.', done: false },
    ];

    expect(renderLayeredBody(body)).toBe(
      TicketSource.replacing(
        2,
        '## Acceptance Criteria\n\nIntro prose.\n\n- [ ] Survives a reload quickly.\n- [x] A test covers it.\n- [ ] A new condition.\n\nTrailing prose.\n\n',
      ),
    );
  });

  it('removes a criterion that was dropped from the list', () => {
    const body = parseLayeredBody(source);

    body.acceptanceCriteriaItems = body.acceptanceCriteriaItems.slice(0, 1);

    expect(renderLayeredBody(body)).toBe(
      TicketSource.replacing(
        2,
        '## Acceptance Criteria\n\nIntro prose.\n\n- [ ] Survives a reload.\n\nTrailing prose.\n\n',
      ),
    );
  });
});

describe('renderLayeredBody writeup edits', () => {
  it('replaces one writeup subsection and leaves the rest of the block alone', () => {
    const body = parseLayeredBody(source);
    const writeup = body.technicalWriteup;
    const decisions = writeup?.subsections[0];

    if (decisions === undefined) throw new Error('fixture has no Decisions');
    decisions.markdown = '- Local storage.\n- Cookies.';

    expect(renderLayeredBody(body)).toBe(
      TicketSource.replacing(
        3,
        '## High-level technical writeup\n\n**Context:** epic #12\n\nStore it.\n\n### Decisions\n\n- Local storage.\n- Cookies.\n\n### Deferred\n\n- Sync.\n\n',
      ),
    );
  });

  it('adds a writeup subsection and reads it back', () => {
    const body = parseLayeredBody(source);

    body.technicalWriteup?.subsections.push({
      heading: 'Out of scope',
      markdown: 'Offline mode.',
    });

    const reparsed = parseLayeredBody(renderLayeredBody(body));

    expect(reparsed.technicalWriteup?.subsections.at(-1)).toEqual({
      heading: 'Out of scope',
      markdown: 'Offline mode.',
    });
    expect(reparsed.blocks.map((block) => block.markdown)).toEqual(
      blocks.map((block, index) =>
        index === 3 ? (reparsed.blocks[3]?.markdown ?? '') : block,
      ),
    );
  });

  it('changes the writeup context line only', () => {
    const body = parseLayeredBody(source);

    if (body.technicalWriteup === undefined) throw new Error('no writeup');
    body.technicalWriteup.context = 'epic #99';

    expect(renderLayeredBody(body)).toBe(
      TicketSource.replacing(
        3,
        blocks[3]?.replace('epic #12', 'epic #99') ?? '',
      ),
    );
  });
});

describe('renderLayeredBody metadata and generated edits', () => {
  it('rewrites only the YAML of the LLM Context block', () => {
    const body = parseLayeredBody(source);

    body.metadata = { size: 'ticket', labels: ['a'] };

    expect(renderLayeredBody(body)).toBe(
      TicketSource.replacing(
        5,
        '<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n```yaml\nsize: ticket\nlabels:\n  - a\n```\n\n</details>\n',
      ),
    );
  });

  it('changes only the edited block across generated bodies', () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const generated = new LayeredBodyGenerator(seed).structured();
      const before = parseLayeredBody(generated);
      const index = before.blocks.findIndex(
        (block) => block.kind === 'acceptanceCriteria',
      );
      const item = before.acceptanceCriteriaItems[0];

      if (index === -1 || item === undefined) continue;

      const after = parseLayeredBody(generated);

      if (after.acceptanceCriteriaItems[0] === undefined) continue;
      after.acceptanceCriteriaItems[0].done = !item.done;

      const rendered = parseLayeredBody(renderLayeredBody(after));

      expect(rendered.blocks, `seed ${seed}`).toHaveLength(
        before.blocks.length,
      );
      rendered.blocks.forEach((block, at) => {
        if (at === index) {
          expect(block.markdown, `seed ${seed}`).not.toBe(
            before.blocks[at]?.markdown,
          );
        } else {
          expect(block.markdown, `seed ${seed}`).toBe(
            before.blocks[at]?.markdown,
          );
        }
      });
      expect(rendered.acceptanceCriteriaItems[0]?.done, `seed ${seed}`).toBe(
        !item.done,
      );
    }
  });
});

describe('renderLayeredBody remediation edits', () => {
  it('rewords a nested item and keeps its indentation and marker', () => {
    const body = parseLayeredBody(
      '## Acceptance Criteria\n\n- [ ] top\n  - [ ] nested\n',
    );
    const item = body.acceptanceCriteriaItems[1];

    expect(item?.text).toBe('nested');
    if (item) item.text = 'nested reworded';

    expect(renderLayeredBody(body)).toBe(
      '## Acceptance Criteria\n\n- [ ] top\n  - [ ] nested reworded\n',
    );
  });

  it('keeps CRLF when rewording an item', () => {
    const body = parseLayeredBody(
      '## Acceptance Criteria\r\n\r\n- [ ] top\r\n  - [ ] nested\r\n',
    );
    const item = body.acceptanceCriteriaItems[1];

    if (item) item.text = 'nested reworded';

    expect(renderLayeredBody(body)).toBe(
      '## Acceptance Criteria\r\n\r\n- [ ] top\r\n  - [ ] nested reworded\r\n',
    );
  });

  it('appends after the continuation lines of the last item', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit('- [ ] multi\n  continued line\n', [
        { text: 'multi', done: false },
        { text: 'added', done: false },
      ]),
    ).toBe('- [ ] multi\n  continued line\n- [ ] added\n');
  });

  it('separates appended items from following text', () => {
    const body = parseLayeredBody('## Acceptance Criteria\nSome prose\n');

    body.acceptanceCriteriaItems.push({ text: 'a', done: false });

    const rendered = renderLayeredBody(body);

    expect(rendered).toBe('## Acceptance Criteria\n\n- [ ] a\n\nSome prose\n');
    expect(parseLayeredBody(rendered).acceptanceCriteriaItems).toEqual([
      { text: 'a', done: false },
    ]);
  });
});

describe('renderLayeredBody metadata block edits', () => {
  it('does not render a metadata edit into a body with no LLM Context block', () => {
    const input = '## Problem Statement\n\np\n\n## Solution\n\ns\n';
    const body = parseLayeredBody(input);

    body.metadata = { size: 'epic' };

    expect(renderLayeredBody(body)).toBe(input);
  });

  it('rewrites only the YAML inside a tilde fence', () => {
    const input =
      '## Solution\n\ns\n\n<details>\n<summary>LLM Context</summary>\n\n~~~yaml\nsize: ticket\n~~~\n\n</details>\n';
    const body = parseLayeredBody(input);

    body.metadata = { size: 'epic' };

    const rendered = renderLayeredBody(body);

    expect(rendered).toBe(input.replace('size: ticket', 'size: epic'));
    expect(parseLayeredBody(rendered).metadata).toEqual({ size: 'epic' });
  });

  it('keeps the text of an LLM Context block that has no yaml fence', () => {
    const input =
      '## Solution\r\n\r\ns\r\n\r\n<details open>\r\n<summary>LLM Context</summary>\r\n<!-- flight-rules:metadata -->\r\n\r\nSome prose.\r\n\r\n</details>\r\n';
    const body = parseLayeredBody(input);

    body.metadata = { size: 'epic' };

    const rendered = renderLayeredBody(body);

    expect(rendered).toBe(
      input.replace('</details>', '```yaml\r\nsize: epic\r\n```\r\n</details>'),
    );
    expect(parseLayeredBody(rendered).metadata).toEqual({ size: 'epic' });
  });

  it('appends a fence when the block text has no closing tag', () => {
    const input = '<details>\n<summary>LLM Context</summary>\nprose';

    expect(metadataBlockEditor.edit(input, { size: 'epic' })).toBe(
      `${input}\n\n\`\`\`yaml\nsize: epic\n\`\`\`\n`,
    );
  });
});

describe('empty yaml fences', () => {
  const cases = [
    ['backtick LF', '```', '\n'],
    ['tilde LF', '~~~', '\n'],
    ['backtick CRLF', '```', '\r\n'],
    ['tilde CRLF', '~~~', '\r\n'],
  ] as const;

  it.each(cases)('fills a %s fence in place', (_name, marker, eol) => {
    const head = `## Solution${eol}${eol}s${eol}${eol}<details>${eol}<summary>LLM Context</summary>${eol}<!-- flight-rules:metadata -->${eol}${eol}`;
    const tail = `${eol}</details>${eol}`;
    const source = `${head}${marker}yaml${eol}${marker}${eol}${tail}`;
    const body = parseLayeredBody(source);

    expect(body.metadata).toEqual({});
    expect(renderLayeredBody(body)).toBe(source);

    body.metadata = { size: 'epic' };

    const rendered = renderLayeredBody(body);

    expect(rendered).toBe(
      `${head}${marker}yaml${eol}size: epic${eol}${marker}${eol}${tail}`,
    );
    expect(rendered.split(marker).length - 1).toBe(2);
    expect(parseLayeredBody(rendered).metadata).toEqual({ size: 'epic' });
  });
});
