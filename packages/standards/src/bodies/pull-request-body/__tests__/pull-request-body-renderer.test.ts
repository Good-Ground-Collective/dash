import { describe, expect, it } from 'vitest';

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

  it('keeps a heading written on GitHub with closing hashes, and replaces the rest of an edited block', () => {
    const parsed = parsePullRequestBody(
      '## What Was Changed ##\n\n- One.\n\nNotes by hand.\n',
    );

    parsed.whatWasChanged = ['Two.'];

    expect(renderPullRequestBody(parsed)).toBe(
      '## What Was Changed ##\n\n- Two.\n',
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
