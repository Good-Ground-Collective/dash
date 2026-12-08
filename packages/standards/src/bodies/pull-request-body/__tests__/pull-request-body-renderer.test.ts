import { describe, expect, it } from 'vitest';

import { PullRequestBodyGenerator } from '#src/bodies/pull-request-body/__tests__/support/pull-request-body-generator.js';
import { buildPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-builder.js';
import { parsePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-parser.js';
import { renderPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-renderer.js';

const body =
  '## What Was Changed\n\n- One.\n- Two.\n\n## Why Was It Changed\n\nA reason.\n\n## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nProof.\n\n</details>\n\n## Ticket Link\n\n- [ref-1](https://tracker.example.com/ref-1)\n';

describe('renderPullRequestBody', () => {
  it('rewrites only the What Was Changed block when a bullet is edited', () => {
    const parsed = parsePullRequestBody(body);

    parsed.whatWasChanged = ['One.', 'Two, reworded.', 'Three.'];

    expect(renderPullRequestBody(parsed)).toBe(
      body.replace('- Two.\n', '- Two, reworded.\n- Three.\n'),
    );
  });

  it('rewrites the reason and keeps the blank lines that close the block', () => {
    const parsed = parsePullRequestBody(body);

    parsed.whyWasItChanged = 'A better reason.\n\nWith detail.';

    expect(renderPullRequestBody(parsed)).toBe(
      body.replace('A reason.', 'A better reason.\n\nWith detail.'),
    );
  });

  it('rewrites OTS Materials inside its wrapper', () => {
    const parsed = parsePullRequestBody(body);

    parsed.otsMaterials = 'New proof.';

    expect(renderPullRequestBody(parsed)).toBe(
      body.replace('Proof.', 'New proof.'),
    );
  });

  it('rewrites the ticket as a link, an id or a url', () => {
    const parsed = parsePullRequestBody(body);

    parsed.ticket = { id: 'ref-2', url: 'https://tracker.example.com/ref-2' };
    expect(renderPullRequestBody(parsed)).toBe(
      body.replaceAll('ref-1', 'ref-2'),
    );

    parsed.ticket = { id: 'ref-2' };
    expect(renderPullRequestBody(parsed)).toBe(
      body.replace('[ref-1](https://tracker.example.com/ref-1)', 'ref-2'),
    );
  });
});

describe('renderPullRequestBody with edits to a block', () => {
  it('keeps CRLF line endings in a rewritten block', () => {
    const parsed = parsePullRequestBody(body.replace(/\n/g, '\r\n'));

    parsed.whatWasChanged = ['One.', 'Two.', 'Three.'];

    expect(renderPullRequestBody(parsed)).toBe(
      body.replace('- Two.\n', '- Two.\n- Three.\n').replace(/\n/g, '\r\n'),
    );
  });

  it('keeps a heading written on GitHub with closing hashes, and the prose after the list', () => {
    const parsed = parsePullRequestBody(
      '## What Was Changed ##\n\n- One.\n\nNotes by hand.\n',
    );

    parsed.whatWasChanged = ['Two.'];

    expect(renderPullRequestBody(parsed)).toBe(
      '## What Was Changed ##\n\n- Two.\n\nNotes by hand.\n',
    );
  });

  it('ignores a field when the body has no block of its kind', () => {
    const source = '## What Was Changed\n\n- One.\n';
    const parsed = parsePullRequestBody(source);

    parsed.otsMaterials = 'Proof.';
    parsed.ticket = { id: 'ref-1' };
    parsed.whyWasItChanged = 'A reason.';

    expect(renderPullRequestBody(parsed)).toBe(source);
  });

  it('leaves a block alone when its field was not edited', () => {
    const source =
      '## What Was Changed\n\n- One.\n\nA note between.\n\n- Two.\n';

    expect(renderPullRequestBody(parsePullRequestBody(source))).toBe(source);
  });

  it('edits only the first block of a repeated kind', () => {
    const source =
      '## Why Was It Changed\n\nfirst\n\n## Why Was It Changed\n\nsecond\n';
    const parsed = parsePullRequestBody(source);

    parsed.whyWasItChanged = 'changed';

    expect(renderPullRequestBody(parsed)).toBe(
      source.replace('first', 'changed'),
    );
  });
});

describe('renderPullRequestBody closing whitespace', () => {
  it('writes one closing blank line when the edited reason ends in a newline', () => {
    const parsed = parsePullRequestBody(body);

    parsed.whyWasItChanged = 'new\n';

    expect(renderPullRequestBody(parsed)).toBe(
      body.replace('A reason.', 'new'),
    );
  });

  it('does not rewrite a block whose field differs only by surrounding whitespace', () => {
    const parsed = parsePullRequestBody(body);

    parsed.whyWasItChanged = '  A reason.\n';
    parsed.whatWasChanged = [' One. ', 'Two.  '];
    parsed.otsMaterials = 'Proof. ';
    parsed.ticket = { id: 'ref-1 ', url: 'https://tracker.example.com/ref-1' };

    expect(renderPullRequestBody(parsed)).toBe(body);
  });
});

describe('renderPullRequestBody editing What Was Changed in place', () => {
  const list =
    '## What Was Changed\n\n- One.\n  continued line\n  - nested one\n- Two.\n\nProse after the list.\n\n## Why Was It Changed\n\nA reason.\n';

  it('rewords one bullet and leaves continuation lines, nested bullets and prose', () => {
    const parsed = parsePullRequestBody(list);

    parsed.whatWasChanged = ['One, reworded.', 'Two.'];

    expect(renderPullRequestBody(parsed)).toBe(
      list.replace('- One.\n', '- One, reworded.\n'),
    );
  });

  it('drops a bullet together with its continuation lines and nested bullets', () => {
    const parsed = parsePullRequestBody(list);

    parsed.whatWasChanged = ['Two.'];

    expect(renderPullRequestBody(parsed)).toBe(
      list.replace('- One.\n  continued line\n  - nested one\n', ''),
    );
  });

  it('drops the last bullet and keeps the prose', () => {
    const parsed = parsePullRequestBody(list);

    parsed.whatWasChanged = ['One.'];

    expect(renderPullRequestBody(parsed)).toBe(list.replace('- Two.\n', ''));
  });

  it('appends added bullets after the last bullet, in its marker and indent', () => {
    const source = '## What Was Changed\n\n* One.\n  continued\n\nProse.\n';
    const parsed = parsePullRequestBody(source);

    parsed.whatWasChanged = ['One.', 'Two.'];

    expect(renderPullRequestBody(parsed)).toBe(
      '## What Was Changed\n\n* One.\n  continued\n* Two.\n\nProse.\n',
    );
  });

  it('adds bullets to a block that has none, after its heading', () => {
    const parsed = parsePullRequestBody('## What Was Changed\n\nProse.\n');

    parsed.whatWasChanged = ['One.'];

    expect(renderPullRequestBody(parsed)).toBe(
      '## What Was Changed\n\n- One.\n\nProse.\n',
    );
  });

  it('keeps CRLF endings on a reworded and an added bullet', () => {
    const parsed = parsePullRequestBody(list.replace(/\n/g, '\r\n'));

    parsed.whatWasChanged = ['One, reworded.', 'Two.', 'Three.'];

    expect(renderPullRequestBody(parsed)).toBe(
      list
        .replace('- One.\n', '- One, reworded.\n')
        .replace('- Two.\n', '- Two.\n- Three.\n')
        .replace(/\n/g, '\r\n'),
    );
  });
});

describe('renderPullRequestBody editing OTS Materials in place', () => {
  it('changes only the text inside the wrapper and keeps text after it', () => {
    const source =
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nProof.\n\n</details>\n\nAfter the details.\n\n## Ticket Link\n\n- ref-1\n';
    const parsed = parsePullRequestBody(source);

    parsed.otsMaterials = 'New proof.';

    expect(renderPullRequestBody(parsed)).toBe(
      source.replace('Proof.', 'New proof.'),
    );
  });

  it('fills a wrapper that held nothing', () => {
    const source =
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\n</details>\n';
    const parsed = parsePullRequestBody(source);

    parsed.otsMaterials = 'Proof.';

    expect(renderPullRequestBody(parsed)).toBe(
      '## OTS Materials\n\n<details><summary>Click to expand</summary>\n\nProof.\n\n</details>\n',
    );
  });
});

describe('renderPullRequestBody editing Ticket Link in place', () => {
  it('changes only the first ticket line and keeps a second one', () => {
    const source =
      '## Ticket Link\n\n- [ref-1](https://tracker.example.com/ref-1)\n- [ref-2](https://tracker.example.com/ref-2)\n';
    const parsed = parsePullRequestBody(source);

    parsed.ticket = { id: 'ref-9', url: 'https://tracker.example.com/ref-9' };

    expect(renderPullRequestBody(parsed)).toBe(
      source.replace(
        '[ref-1](https://tracker.example.com/ref-1)',
        '[ref-9](https://tracker.example.com/ref-9)',
      ),
    );
  });

  it('keeps a bare line bare', () => {
    const parsed = parsePullRequestBody('## Ticket Link\n\nref-1\n');

    parsed.ticket = { id: 'ref-2' };

    expect(renderPullRequestBody(parsed)).toBe('## Ticket Link\n\nref-2\n');
  });
});

describe('renderPullRequestBody edits on generated bodies', () => {
  it('writes an added bullet and a changed reason and leaves every other field as it was', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const source = new PullRequestBodyGenerator(seed).structured();
      const parsed = parsePullRequestBody(source);
      const edited = parsePullRequestBody(source);
      const hasChanges = parsed.blocks.some(
        (block) => block.kind === 'whatWasChanged',
      );
      const hasWhy = parsed.blocks.some(
        (block) => block.kind === 'whyWasItChanged',
      );

      edited.whatWasChanged = [...parsed.whatWasChanged, 'Added bullet.'];
      edited.whyWasItChanged = 'Edited reason.';

      const reparsed = parsePullRequestBody(renderPullRequestBody(edited));

      expect(reparsed.whatWasChanged, `seed ${seed}`).toEqual(
        hasChanges ? edited.whatWasChanged : parsed.whatWasChanged,
      );
      expect(reparsed.whyWasItChanged, `seed ${seed}`).toBe(
        hasWhy ? 'Edited reason.' : parsed.whyWasItChanged,
      );
      expect(reparsed.otsMaterials, `seed ${seed}`).toBe(parsed.otsMaterials);
      expect(reparsed.ticket, `seed ${seed}`).toEqual(parsed.ticket);
    }
  });

  it('drops and rewords a bullet and leaves the other blocks byte for byte', () => {
    for (let seed = 1; seed <= 400; seed += 1) {
      const source = new PullRequestBodyGenerator(seed).structured();
      const parsed = parsePullRequestBody(source);
      const edited = parsePullRequestBody(source);
      const edit = parsed.blocks.findIndex(
        (block) => block.kind === 'whatWasChanged',
      );

      edited.whatWasChanged = parsed.whatWasChanged
        .slice(1)
        .map((change, index) => (index === 0 ? `${change} Reworded.` : change));

      const rendered = renderPullRequestBody(edited);

      if (edit === -1) {
        expect(rendered, `seed ${seed}`).toBe(source);
        continue;
      }

      const reparsed = parsePullRequestBody(rendered);

      expect(reparsed.whatWasChanged, `seed ${seed}`).toEqual(
        edited.whatWasChanged,
      );
      expect(
        reparsed.blocks.map((block) => block.markdown).slice(edit + 1),
        `seed ${seed}`,
      ).toEqual(parsed.blocks.map((block) => block.markdown).slice(edit + 1));
    }
  });
});

describe('multi-line What Was Changed fields', () => {
  const source =
    '## What Was Changed\n\n- First line\n  continuation\n- a\nb\n\n## Why Was It Changed\n\nBecause.';
  const fields = {
    whatWasChanged: ['First line\n  continuation', 'a\nb'],
    whyWasItChanged: 'Because.',
  };

  it('builds and renders as flight-rules does, without rewriting the list', () => {
    expect(renderPullRequestBody(buildPullRequestBody(fields))).toBe(source);
  });

  it('reads the first lines and leaves the source untouched', () => {
    const parsed = parsePullRequestBody(source);

    expect(parsed.whatWasChanged).toEqual(['First line', 'a']);
    expect(renderPullRequestBody(parsed)).toBe(source);

    parsed.whatWasChanged = ['First line\n  continuation', 'a\nb'];

    expect(renderPullRequestBody(parsed)).toBe(source);
  });

  it('replaces an item and its continuation lines once when edited to several lines', () => {
    const built = buildPullRequestBody(fields);

    built.whatWasChanged = ['X\nY', 'a\nb'];

    expect(renderPullRequestBody(built)).toBe(
      '## What Was Changed\n\n- X\nY\n- a\nb\n\n## Why Was It Changed\n\nBecause.',
    );
  });

  it('keeps the other item when one multi-line item is dropped', () => {
    const built = buildPullRequestBody(fields);

    built.whatWasChanged = ['a\nb'];

    expect(renderPullRequestBody(built)).toBe(
      '## What Was Changed\n\n- a\nb\n\n## Why Was It Changed\n\nBecause.',
    );
  });

  it('parses a nested bullet as part of its parent', () => {
    expect(
      parsePullRequestBody('## What Was Changed\n\n- a\n  - nested\n- b\n')
        .whatWasChanged,
    ).toEqual(['a', 'b']);
  });
});
