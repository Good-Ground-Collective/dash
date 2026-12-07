import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ArtifactScratch } from '#src/__tests__/support/artifact-scratch/artifact-scratch.js';
import { ArtifactContentCheck } from '#src/services/artifact-publisher/artifact-content-check.js';
import { ArtifactContentError } from '#src/services/artifact-publisher/artifact-errors.js';

const png = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const jpeg = Buffer.from('ffd8ffe000104a464946', 'hex');
const webp = Buffer.concat([
  Buffer.from('RIFF'),
  Buffer.alloc(4),
  Buffer.from('WEBPVP8 '),
]);
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>');
const twoMiB = 2 * 1024 * 1024;

let scratch: ArtifactScratch;

beforeEach(() => {
  scratch = new ArtifactScratch();
});

afterEach(async () => {
  await scratch.remove();
});

describe('ArtifactContentCheck.load accepts', () => {
  it('HTML with a viewport meta tag, hashing the bytes it read', async () => {
    const html = `<html><head>${ArtifactScratch.VIEWPORT}</head></html>`;

    const content = await ArtifactContentCheck.load({
      file: await scratch.file('a.html', html),
      kind: 'html',
    });

    expect(content.mediaType).toBe('text/html');
    expect(content.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(content.bytes.toString()).toBe(html);
  });

  it.each([
    ['png', png, 'image/png'],
    ['jpeg', jpeg, 'image/jpeg'],
    ['webp', webp, 'image/webp'],
    ['svg', svg, 'image/svg+xml'],
    [
      'svg after a BOM, XML declaration, comments and DOCTYPE',
      Buffer.from(
        '\uFEFF\n<?xml version="1.0"?>\n<!-- made by hand -->\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd">\n<svg xmlns="http://www.w3.org/2000/svg"></svg>',
      ),
      'image/svg+xml',
    ],
  ])('a %s image', async (_name, bytes, mediaType) => {
    const content = await ArtifactContentCheck.load({
      file: await scratch.file('mock', bytes),
      kind: 'image',
    });

    expect(content.mediaType).toBe(mediaType);
  });

  it.each([
    ['markdown', 'text/markdown'],
    ['document', 'text/markdown'],
    ['mermaid', 'text/vnd.mermaid'],
  ] as const)('text as %s', async (kind, mediaType) => {
    const content = await ArtifactContentCheck.load({
      file: await scratch.file('doc.txt', 'graph TD; A-->B'),
      kind,
    });

    expect(content.mediaType).toBe(mediaType);
  });

  it('a file of exactly 2 MiB', async () => {
    const content = await ArtifactContentCheck.load({
      file: await scratch.file('max.md', Buffer.alloc(twoMiB, 'a')),
      kind: 'markdown',
    });

    expect(content.bytes).toHaveLength(twoMiB);
  });
});

describe('ArtifactContentCheck.load viewport meta', () => {
  it.each([
    ['double-quoted', '<meta name="viewport" content="width=device-width">'],
    ['single-quoted', "<meta name='viewport' content='width=device-width'>"],
    ['unquoted', '<meta name=viewport content=width=device-width>'],
    ['after other attributes', '<META content="x" id="v" NAME = "Viewport" />'],
  ])('HTML with a %s viewport meta name', async (_name, meta) => {
    const content = await ArtifactContentCheck.load({
      file: await scratch.file('v.html', `<head>${meta}</head>`),
      kind: 'html',
    });

    expect(content.mediaType).toBe('text/html');
  });

  it.each([
    [
      'HTML whose viewport meta is commented out',
      'c.html',
      Buffer.from('<!-- <meta name="viewport" content="x"> --><p>hi'),
    ],
    [
      'HTML with a data-name viewport meta',
      'd.html',
      Buffer.from('<meta data-name="viewport" content="x">'),
    ],
    [
      'HTML with a viewport-extra meta name',
      'e.html',
      Buffer.from('<meta name="viewport-extra" content="x">'),
    ],
  ] as const)('rejects %s', async (_name, name, content) => {
    await expect(
      ArtifactContentCheck.load({
        file: await scratch.file(name, content),
        kind: 'html',
      }),
    ).rejects.toThrow(
      expect.objectContaining({ message: expect.stringContaining('viewport') }),
    );
  });
});

describe('ArtifactContentCheck.load rejects', () => {
  it.each([
    ['a file that is missing', 'nope.html', undefined, 'html', 'not a file'],
    ['an empty file', 'e.html', Buffer.alloc(0), 'html', 'empty'],
    [
      'a file over 2 MiB',
      'big.md',
      Buffer.alloc(twoMiB + 1, 'a'),
      'markdown',
      'the most an artifact may hold',
    ],
    [
      'HTML with no viewport meta tag',
      'n.html',
      Buffer.from('<html></html>'),
      'html',
      'viewport',
    ],
    [
      'binary content as markdown',
      'b.md',
      Buffer.from([0x61, 0x00, 0x62]),
      'markdown',
      'not UTF-8 text',
    ],
    [
      'HTML with an inline svg as an image',
      'inline.svg',
      Buffer.from(
        '<!DOCTYPE html><html><body><svg xmlns="http://www.w3.org/2000/svg"></svg></body></html>',
      ),
      'image',
      'not a PNG, JPEG, WebP or SVG image',
    ],
    [
      'text as an image',
      't.png',
      Buffer.from('just words'),
      'image',
      'not a PNG, JPEG, WebP or SVG image',
    ],
  ] as const)('%s', async (_name, name, content, kind, detail) => {
    const file =
      content === undefined
        ? `${scratch.directory}/${name}`
        : await scratch.file(name, content);

    await expect(ArtifactContentCheck.load({ file, kind })).rejects.toThrow(
      expect.objectContaining({
        name: ArtifactContentError.name,
        message: expect.stringContaining(detail),
      }),
    );
  });

  it('a folder', async () => {
    await expect(
      ArtifactContentCheck.load({ file: scratch.directory, kind: 'html' }),
    ).rejects.toBeInstanceOf(ArtifactContentError);
  });
});
