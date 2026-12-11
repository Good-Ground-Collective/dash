import { describe, expect, it } from 'vitest';

import { metadataBlockEditor } from '#src/bodies/block-editors/metadata-block-editor.js';
import { layeredBodyViewReader } from '#src/bodies/layered-body/layered-body-view-reader.js';

class Blocks {
  static of(fence: string): string {
    return `<details>\n<summary>LLM Context</summary>\n<!-- flight-rules:metadata -->\n\n${fence}\n</details>\n`;
  }
}

const block = Blocks.of;

describe('metadataBlockEditor', () => {
  it('returns the markdown unchanged when the metadata is unchanged', () => {
    const input = block('```yaml\nb: 1\na: 2\n```\n');

    expect(metadataBlockEditor.edit(input, { a: 2, b: 1 })).toBe(input);
  });

  it('rewrites the YAML in place', () => {
    expect(
      metadataBlockEditor.edit(block('```yaml\nsize: ticket\n```\n'), {
        size: 'epic',
      }),
    ).toBe(block('```yaml\nsize: epic\n```\n'));
  });

  it('rewrites the YAML inside a tilde fence', () => {
    expect(
      metadataBlockEditor.edit(block('~~~yaml\nsize: ticket\n~~~\n'), {
        size: 'epic',
      }),
    ).toBe(block('~~~yaml\nsize: epic\n~~~\n'));
  });

  it('rewrites an indented fence in place and keeps the indentation', () => {
    const edited = metadataBlockEditor.edit(
      block('  ```yaml\n  size: ticket\n  ```\n'),
      { size: 'epic' },
    );

    expect(edited).toBe(block('  ```yaml\n  size: epic\n  ```\n'));
    expect(edited.match(/```/g)).toHaveLength(2);
  });

  it('reads and rewrites a fence closed by an indented fence', () => {
    const input = block('```yaml\nsize: epic\n ```\n');

    expect(layeredBodyViewReader.metadata(input)).toEqual({
      malformed: false,
      value: { size: 'epic' },
    });
    expect(metadataBlockEditor.edit(input, { size: 'ticket' })).toBe(
      block('```yaml\nsize: ticket\n ```\n'),
    );
  });
});

describe('metadataBlockEditor without a fence', () => {
  it('adds a fence before the closing tag when there is none', () => {
    expect(
      metadataBlockEditor.edit(
        '<details>\n<summary>LLM Context</summary>\n\nProse.\n\n</details>\n',
        { size: 'epic' },
      ),
    ).toBe(
      '<details>\n<summary>LLM Context</summary>\n\nProse.\n\n```yaml\nsize: epic\n```\n</details>\n',
    );
  });

  it.each([
    ['uppercase', 'DETAILS'],
    ['lowercase', 'details'],
  ])('adds the fence inside a %s wrapper', (_name, tag) => {
    const output = metadataBlockEditor.edit(
      `<${tag}><summary>LLM Context</summary>\n\nnote\n\n</${tag}>\n`,
      { size: 'epic' },
    );

    expect(output).toBe(
      `<${tag}><summary>LLM Context</summary>\n\nnote\n\n\`\`\`yaml\nsize: epic\n\`\`\`\n</${tag}>\n`,
    );
    expect(layeredBodyViewReader.metadata(output)).toEqual({
      malformed: false,
      value: { size: 'epic' },
    });
  });

  it('appends a fence when the block text has no closing tag', () => {
    const input = '<details>\n<summary>LLM Context</summary>\nprose';

    expect(metadataBlockEditor.edit(input, { size: 'epic' })).toBe(
      `${input}\n\n\`\`\`yaml\nsize: epic\n\`\`\`\n`,
    );
  });

  it.each([
    ['backtick LF', '```', '\n'],
    ['tilde LF', '~~~', '\n'],
    ['backtick CRLF', '```', '\r\n'],
    ['tilde CRLF', '~~~', '\r\n'],
  ])('fills an empty %s fence in place', (_name, marker, eol) => {
    const input = `<details>${eol}${marker}yaml${eol}${marker}${eol}</details>${eol}`;

    expect(metadataBlockEditor.edit(input, { size: 'epic' })).toBe(
      `<details>${eol}${marker}yaml${eol}size: epic${eol}${marker}${eol}</details>${eol}`,
    );
  });
});

describe('metadataBlockEditor fence lengthening', () => {
  it.each([
    ['backtick LF', '```', '\n', '````'],
    ['tilde LF', '~~~', '\n', '~~~~'],
    ['backtick CRLF', '```', '\r\n', '````'],
    ['tilde CRLF', '~~~', '\r\n', '~~~~'],
  ])(
    'lengthens a %s fence the YAML would close',
    (_name, marker, eol, longer) => {
      const closer = marker.charAt(0).repeat(3);
      const input = `<details>${eol}${marker}yaml${eol}size: epic${eol}${marker}${eol}</details>${eol}`;
      const metadata = { notes: `a\n${closer}\nb` };
      const output = metadataBlockEditor.edit(input, metadata);

      expect(output).toBe(
        `<details>${eol}${longer}yaml${eol}notes: |-${eol}  a${eol}  ${closer}${eol}  b${eol}${longer}${eol}</details>${eol}`,
      );
      expect(output.endsWith(`${longer}${eol}</details>${eol}`)).toBe(true);
      expect(layeredBodyViewReader.metadata(output)).toEqual({
        malformed: false,
        value: metadata,
      });
    },
  );

  it('lengthens past the longest closing run', () => {
    const output = metadataBlockEditor.edit(block('```yaml\nsize: epic\n```'), {
      notes: 'a\n`````\nb',
    });

    expect(output).toContain('``````yaml\n');
    expect(layeredBodyViewReader.metadata(output)).toEqual({
      malformed: false,
      value: { notes: 'a\n`````\nb' },
    });
  });

  it('lengthens the fence it adds when none exists', () => {
    const output = metadataBlockEditor.edit('<details>\nprose\n</details>\n', {
      notes: 'a\n```\nb',
    });

    expect(output).toContain('````yaml\n');
    expect(layeredBodyViewReader.metadata(output)).toEqual({
      malformed: false,
      value: { notes: 'a\n```\nb' },
    });
  });

  it('leaves the delimiters untouched when no line would close the fence', () => {
    expect(
      metadataBlockEditor.edit(block('~~~yaml\nsize: epic\n~~~'), {
        notes: 'a\n```\nb',
      }),
    ).toBe(block('~~~yaml\nnotes: |-\n  a\n  ```\n  b\n~~~'));
  });
});

describe('metadataBlockEditor trailing newlines', () => {
  it.each(['\n', '\r\n'])(
    'keeps the trailing newlines of a block scalar for %j',
    (eol) => {
      const input = block('```yaml\nsize: ticket\n```\n').replaceAll('\n', eol);
      const output = metadataBlockEditor.edit(input, { notes: 'a\n\n' });

      expect(output).toContain('|+');
      expect(layeredBodyViewReader.metadata(output)).toEqual({
        malformed: false,
        value: { notes: 'a\n\n' },
      });
      expect(output.match(/```/g)).toHaveLength(2);
    },
  );
});
