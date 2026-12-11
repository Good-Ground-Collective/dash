import { describe, expect, it } from 'vitest';

import { acceptanceCriteriaBlockEditor } from '#src/bodies/block-editors/acceptance-criteria-block-editor.js';
import { layeredBodyViewReader } from '#src/bodies/layered-body/layered-body-view-reader.js';

class Text {
  static item(text: string, done = false) {
    return { text, done };
  }

  static crlf(text: string): string {
    return text.replace(/\n/g, '\r\n');
  }
}

const item = Text.item;
const crlf = Text.crlf;

describe('acceptanceCriteriaBlockEditor appending', () => {
  it('appends after the continuation lines of the last item', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit('- [ ] multi\n  continued line\n', [
        item('multi'),
        item('added'),
      ]),
    ).toBe('- [ ] multi\n  continued line\n- [ ] added\n');
  });

  it('matches a reworded item by position', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit('- [ ] a\n- [ ] b\n- [ ] c\n', [
        item('a'),
        item('renamed'),
      ]),
    ).toBe('- [ ] a\n- [ ] renamed\n');
  });

  it('rewords by position when the list does not get shorter', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit('- [ ] a\n- [ ] b\n', [
        item('b'),
        item('c'),
      ]),
    ).toBe('- [ ] b\n- [ ] c\n');
  });
});

describe('acceptanceCriteriaBlockEditor dropping a nested item', () => {
  it.each([
    ['LF', (text: string) => text],
    ['CRLF', crlf],
  ])(
    'appends after a fenced block with a blank line inside it, in %s',
    (_name, convert) => {
      const source = convert(
        '- [ ] Existing\n  ```text\n  example\n\n  more\n  ```\n',
      );
      const edited = acceptanceCriteriaBlockEditor.edit(source, [
        item('Existing'),
        item('added'),
      ]);

      expect(edited).toBe(`${source}${convert('- [ ] added\n')}`);
      expect(
        layeredBodyViewReader.criteria(edited).map(({ text }) => text),
      ).toEqual(['Existing', 'added']);
    },
  );

  it.each([
    ['LF', (text: string) => text],
    ['CRLF', crlf],
  ])(
    'appends after a continuation paragraph that follows a blank line, in %s',
    (_name, convert) => {
      const source = convert('- [ ] Existing\n\n  more detail\n');

      expect(
        acceptanceCriteriaBlockEditor.edit(source, [
          item('Existing'),
          item('added'),
        ]),
      ).toBe(`${source}${convert('- [ ] added\n')}`);
    },
  );

  it('does not take a blank line and unindented text after the item as its continuation', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit('- [ ] a\n\nProse.\n', [
        item('a'),
        item('b'),
      ]),
    ).toBe('- [ ] a\n- [ ] b\n\nProse.\n');
  });

  it('separates appended items from following text', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit(
        '## Acceptance Criteria\nSome prose\n',
        [item('a')],
      ),
    ).toBe('## Acceptance Criteria\n\n- [ ] a\n\nSome prose\n');
  });
});

describe('acceptanceCriteriaBlockEditor dropping', () => {
  it('removes the continuation of a dropped last item', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit('- [ ] a\n- [ ] b\n  more about b\n', [
        item('a'),
      ]),
    ).toBe('- [ ] a\n');
  });

  it('removes the continuation of a dropped first item and keeps the next item whole', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit('- [ ] a\n  more about a\n- [ ] b\n', [
        item('b'),
      ]),
    ).toBe('- [ ] b\n');
  });

  it('keeps the other two items byte for byte when the first of three is dropped', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit(
        '- [ ] a\n  about a\n- [x] b\n  about b\n- [ ] c\n',
        [item('b', true), item('c')],
      ),
    ).toBe('- [x] b\n  about b\n- [ ] c\n');
  });
});

describe('acceptanceCriteriaBlockEditor dropping around other text', () => {
  it('removes a dropped item with a fenced block and blank lines in it', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit(
        '- [ ] a\n  ```\n  x\n\n  y\n  ```\n- [ ] b\n',
        [item('b')],
      ),
    ).toBe('- [ ] b\n');
  });

  it('leaves prose between items where it was', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit('- [ ] a\n\nProse.\n\n- [ ] b\n', [
        item('b'),
      ]),
    ).toBe('\nProse.\n\n- [ ] b\n');
  });

  it('removes a dropped item in CRLF text', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit(
        crlf('- [ ] a\n  more about a\n- [ ] b\n'),
        [item('b')],
      ),
    ).toBe(crlf('- [ ] b\n'));
  });

  it('keeps a nested criterion when its parent is dropped', () => {
    expect(
      acceptanceCriteriaBlockEditor.edit(
        '- [ ] a\n  note a\n  - [ ] nested\n    note nested\n- [ ] b\n',
        [item('nested'), item('b')],
      ),
    ).toBe('  - [ ] nested\n    note nested\n- [ ] b\n');
  });

  it.each([
    ['LF', (text: string) => text],
    ['CRLF', crlf],
  ])(
    'keeps a sibling bullet when a nested criterion is dropped (%s)',
    (_name, convert) => {
      expect(
        acceptanceCriteriaBlockEditor.edit(
          convert(
            '- [ ] Parent\n  - [ ] Nested\n  - Preserve this sibling bullet\n- [ ] Other\n',
          ),
          [item('Parent'), item('Other')],
        ),
      ).toBe(
        convert(
          '- [ ] Parent\n  - Preserve this sibling bullet\n- [ ] Other\n',
        ),
      );
    },
  );
});
