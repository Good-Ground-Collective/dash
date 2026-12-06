import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FileFrameBridge } from '#src/serving/services/frame-bridge/file-frame-bridge.ts';
import { FramedDocument } from '#src/serving/services/frame-bridge/__tests__/support/framed-document.ts';

const nonce = 'frame-nonce-1234';

let framed: FramedDocument;

beforeEach(() => {
  framed = new FramedDocument({ nonce: nonce });
});

afterEach(() => {
  framed.close();
});

describe('what the artifact can tell its parent', () => {
  it('proposes a choice, a comment and readiness, each under the frame’s nonce', async () => {
    framed.dash.ready();
    framed.dash.select('Option B');
    framed.dash.comment('Tighten the spacing');
    await framed.settled();

    expect(framed.posted.filter(({ type }) => type !== 'height')).toEqual([
      { source: 'dash-artifact', nonce: nonce, type: 'ready' },
      {
        source: 'dash-artifact',
        nonce: nonce,
        type: 'select',
        optionLabel: 'Option B',
      },
      {
        source: 'dash-artifact',
        nonce: nonce,
        type: 'comment',
        text: 'Tighten the spacing',
      },
    ]);
  });

  it('carries only what the call passed, never anything from the page', async () => {
    framed.frame.document.cookie = 'session=cookie-value';
    framed.frame.document.title = 'Private title';

    framed.dash.select('Option C');
    await framed.settled();

    expect(JSON.stringify(framed.posted)).not.toMatch(
      /cookie-value|Private title/u,
    );
    expect(framed.posted.find(({ type }) => type === 'select')).toEqual({
      source: 'dash-artifact',
      nonce: nonce,
      type: 'select',
      optionLabel: 'Option C',
    });
  });

  it('reports its height when it first draws and again each time it changes', async () => {
    framed.resizeTo(120);
    framed.resizeTo(480);
    framed.resizeTo(480);
    await framed.settled();

    expect(
      framed.posted
        .filter(({ type }) => type === 'height')
        .map(({ height }) => height),
    ).toEqual([120, 480]);
  });

  it('cannot have window.dash replaced by the page it runs in', () => {
    const replaced = framed.frame.eval(
      '(() => { try { window.dash = {}; } catch {} return Object.keys(window.dash).join(); })()',
    );

    expect(replaced).toBe('ready,select,comment');
  });
});

describe('what the parent can tell the artifact', () => {
  it('switches the theme and mode live', () => {
    framed.root.setAttribute('data-theme', 'disciplined');
    framed.root.setAttribute('data-mode', 'light');

    framed.receive({
      data: { type: 'theme', theme: 'characters', mode: 'dark' },
      fromParent: true,
    });

    expect(framed.root.getAttribute('data-theme')).toBe('characters');
    expect(framed.root.getAttribute('data-mode')).toBe('dark');
  });

  it.each([
    ['from any window but its parent', 'characters', false],
    ['naming a theme it does not know', '"><script>', true],
  ])('ignores a theme message %s', (_name, theme, fromParent) => {
    framed.root.setAttribute('data-theme', 'disciplined');
    framed.root.setAttribute('data-mode', 'light');

    framed.receive({
      data: { type: 'theme', theme, mode: 'dark' },
      fromParent,
    });

    expect(framed.root.getAttribute('data-theme')).toBe('disciplined');
    expect(framed.root.getAttribute('data-mode')).toBe('light');
  });
});

describe('the script written into the artifact page', () => {
  const hostileNonce = '</script><script>x';

  it('cannot be closed early by the nonce it carries', () => {
    const script = new FileFrameBridge().script({ nonce: hostileNonce });

    expect(script).not.toContain('</script');
  });

  it('still posts back exactly the nonce it was given', async () => {
    framed.close();
    framed = new FramedDocument({ nonce: hostileNonce });

    framed.dash.ready();
    await framed.settled();

    expect(framed.posted.find(({ type }) => type === 'ready')?.nonce).toBe(
      hostileNonce,
    );
  });
});
