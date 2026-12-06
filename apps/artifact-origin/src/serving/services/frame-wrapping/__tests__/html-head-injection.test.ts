import { describe, expect, it } from 'vitest';

import { HtmlHeadInjection } from '#src/serving/services/frame-wrapping/html-head-injection.ts';

const attributes = 'data-theme="characters" data-mode="dark"';
const prelude = '<style>K</style><script>B</script>';

const frame = { attributes, prelude };

describe('HtmlHeadInjection', () => {
  it('puts the prelude right after the head opens and the attributes on the html element', () => {
    const result = HtmlHeadInjection.apply({
      html: '<!DOCTYPE html>\n<html lang="en">\n<head>\n<title>T</title></head><body>x</body></html>',
      ...frame,
    });

    expect(result).toBe(
      `<!DOCTYPE html>\n<html lang="en" ${attributes}>\n<head>${prelude}\n<title>T</title></head><body>x</body></html>`,
    );
  });

  it('replaces a theme or mode the document set for itself', () => {
    const result = HtmlHeadInjection.apply({
      html: "<!doctype html><html data-theme='x' lang=en data-mode=light data-width=9><head></head>",
      ...frame,
    });

    expect(result).toContain(`<html lang=en ${attributes}>`);
    expect(result.match(/data-theme/gu)).toHaveLength(1);
  });

  it('gives a head to a document that has an html element but no head', () => {
    const result = HtmlHeadInjection.apply({
      html: '<!doctype html><html><body>hi</body></html>',
      ...frame,
    });

    expect(result).toBe(
      `<!doctype html><html ${attributes}><head>${prelude}</head><body>hi</body></html>`,
    );
  });

  it('wraps a fragment in a document of its own', () => {
    const result = HtmlHeadInjection.apply({
      html: '<h1>Just a heading</h1>',
      ...frame,
    });

    expect(result).toBe(
      `<!doctype html><html ${attributes}><head>${prelude}</head><h1>Just a heading</h1>`,
    );
  });
});

describe('HtmlHeadInjection finding the start tags', () => {
  it('skips a doctype, comments and a byte-order mark before finding the start tags', () => {
    const result = HtmlHeadInjection.apply({
      html: '\uFEFF<!-- <html><head> in a comment -->\n<!doctype html><HTML><HEAD><title>T</title>',
      ...frame,
    });

    expect(result).toBe(
      `<!-- <html><head> in a comment -->\n<!doctype html><HTML ${attributes}><HEAD>${prelude}<title>T</title>`,
    );
  });

  it('adds a doctype when the document has none, so it renders in standards mode', () => {
    const result = HtmlHeadInjection.apply({
      html: '<html><head></head><body></body></html>',
      ...frame,
    });

    expect(result.startsWith('<!doctype html><html')).toBe(true);
  });

  it('is not fooled by head or html markup later in the document', () => {
    const script = '<script>const h = "<html><head></head>";</script>';

    const result = HtmlHeadInjection.apply({
      html: `<p>text</p>${script}`,
      ...frame,
    });

    expect(result).toBe(
      `<!doctype html><html ${attributes}><head>${prelude}</head><p>text</p>${script}`,
    );
  });

  it('does not end the html or head tag at a > inside a quoted value', () => {
    const result = HtmlHeadInjection.apply({
      html: `<!doctype html><html title='a > b' lang="x > y"><head data-x="1 > 0" data-y='2 > 1'><title>T</title></head>`,
      ...frame,
    });

    expect(result).toBe(
      `<!doctype html><html title='a > b' lang="x > y" ${attributes}><head data-x="1 > 0" data-y='2 > 1'>${prelude}<title>T</title></head>`,
    );
  });

  it('removes only real data-theme attributes, never quoted text', () => {
    const result = HtmlHeadInjection.apply({
      html: `<!doctype html><html title="data-theme=x" data-theme=y><head></head>`,
      ...frame,
    });

    expect(result).toBe(
      `<!doctype html><html title="data-theme=x" ${attributes}><head>${prelude}</head>`,
    );
  });
});
