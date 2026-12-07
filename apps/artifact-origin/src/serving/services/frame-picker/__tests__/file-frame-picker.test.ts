import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FileFramePicker } from '#src/serving/services/frame-picker/file-frame-picker.ts';
import { PickerSession } from '#src/serving/services/frame-picker/__tests__/support/picker-session.ts';

const nonce = PickerSession.NONCE;

let session: PickerSession;

beforeEach(() => {
  session = new PickerSession();
});

afterEach(() => {
  session.close();
});

describe('the script', () => {
  it('never contains a closing script tag and carries only the nonce', () => {
    const script = new FileFramePicker().script({ nonce: nonce });

    expect(script).not.toMatch(/<\/script/iu);
    expect(script).toContain(JSON.stringify({ nonce: nonce }));
  });

  it('does nothing until the parent turns the picker on', async () => {
    const prevented = session.framed.fire({
      selector: '#title',
      type: 'click',
    });
    await session.framed.settled();

    expect(prevented).toBe(false);
    expect(
      session.framed.posted.filter(({ type }) => type !== 'height'),
    ).toEqual([]);
    expect(
      session.framed.run('document.querySelector("dash-frame-overlay")'),
    ).toBe(null);
  });

  it('runs ahead of a capture handler the artifact added before the picker was turned on', async () => {
    session.framed.run(
      'window.pageClicks = 0; window.addEventListener("click", () => { window.pageClicks += 1; }, true)',
    );
    session.turnPickerOn();

    session.framed.fire({ selector: '#go', type: 'click' });
    await session.framed.settled();

    expect(session.framed.run('window.pageClicks')).toBe(0);
    expect(
      session.framed.posted.filter(({ type }) => type === 'picked'),
    ).toHaveLength(1);
  });

  it('ignores a picker message that does not come from the parent', async () => {
    session.framed.receive({
      data: { type: 'picker', on: true },
      fromParent: false,
    });

    session.framed.fire({ selector: '#title', type: 'click' });
    await session.framed.settled();

    expect(
      session.framed.posted.filter(({ type }) => type === 'picked'),
    ).toEqual([]);
  });
});

describe('picking an element', () => {
  beforeEach(() => {
    session.turnPickerOn();
  });

  it('suppresses the page’s own click handler and posts the anchor under the nonce', async () => {
    session.framed.run(
      'window.pageClicks = 0; document.querySelector("#go").addEventListener("click", () => { window.pageClicks += 1; })',
    );

    const prevented = session.framed.fire({ selector: '#go', type: 'click' });
    await session.framed.settled();

    expect(prevented).toBe(true);
    expect(session.framed.run('window.pageClicks')).toBe(0);
    expect(
      session.framed.posted.filter(({ type }) => type === 'picked'),
    ).toEqual([
      {
        source: 'dash-artifact',
        nonce: nonce,
        type: 'picked',
        anchor: {
          selector: '#go',
          textSnippet: 'Go',
          box: { x: 0, y: 0, width: 0, height: 0 },
          viewportWidth: 1024,
        },
      },
    ]);
  });

  it('reports the box in document pixels, adding the scroll offset', async () => {
    session.framed.run(`
      Object.defineProperty(window, 'scrollX', { value: 5 });
      Object.defineProperty(window, 'scrollY', { value: 700 });
      document.querySelector('#title').getBoundingClientRect = () => ({ left: 10, top: 20, width: 100, height: 30 });
    `);

    const anchor = await session.picked('#title');

    expect(anchor.box).toEqual({ x: 15, y: 720, width: 100, height: 30 });
  });

  it('selects on release of a tap that did not move, and not on a drag', async () => {
    const { framed } = session;
    framed.run(
      'window.pageClicks = 0; document.addEventListener("click", () => { window.pageClicks += 1; })',
    );
    const touch = { pointerType: 'touch', clientX: 10, clientY: 10 };
    const dragged = { ...touch, clientY: 80 };

    framed.fire({ selector: '#go', type: 'pointerdown', init: touch });
    framed.fire({ selector: '#go', type: 'pointerup', init: touch });
    framed.fire({ selector: '#go', type: 'click' });
    framed.fire({ selector: '#title', type: 'pointerdown', init: touch });
    framed.fire({ selector: '#title', type: 'pointermove', init: dragged });
    framed.fire({ selector: '#title', type: 'pointerup', init: dragged });
    framed.fire({ selector: '#title', type: 'click' });
    await framed.settled();

    expect(
      framed.posted
        .filter(({ type }) => type === 'picked')
        .map(({ anchor }) => anchor?.selector),
    ).toEqual(['#go']);
    expect(framed.run('window.pageClicks')).toBe(0);
  });
});

describe('Escape with the picker off', () => {
  it('is told to the parent, so Dash can close what shows the frame', async () => {
    const { framed } = session;
    framed.fire({ selector: '#go', type: 'keydown', init: { key: 'Escape' } });
    await framed.settled();

    expect(framed.posted.filter(({ type }) => type === 'key')).toEqual([
      { source: 'dash-artifact', nonce: nonce, type: 'key', key: 'Escape' },
    ]);
  });

  it('ignores any other key', async () => {
    const { framed } = session;
    framed.fire({ selector: '#go', type: 'keydown', init: { key: 'a' } });
    await framed.settled();

    expect(framed.posted.filter(({ type }) => type === 'key')).toEqual([]);
  });
});

describe('the picker’s overlay and exits', () => {
  beforeEach(() => {
    session.turnPickerOn();
  });

  it('outlines the hovered element on an overlay in the accent colour, leaving the page alone', async () => {
    const { framed } = session;
    framed.run(
      'document.querySelector("#title").getClientRects = () => [{}]; document.querySelector("#title").getBoundingClientRect = () => ({ left: 4, top: 6, width: 50, height: 20 });',
    );
    const before = framed.run('document.body.outerHTML');

    framed.fire({ selector: '#title', type: 'pointermove' });
    await framed.settled();

    const outline = framed.run(`(() => {
      const shadow = document.querySelector('dash-frame-overlay').shadowRoot;
      const outline = shadow.querySelector('.outline');
      return JSON.stringify({ display: outline.style.display, left: outline.style.left, width: outline.style.width, css: shadow.querySelector('style').textContent });
    })()`);
    expect(outline).toContain('"display":"block"');
    expect(outline).toContain('"left":"4px"');
    expect(outline).toContain('outline:2px solid var(--focus-ring');
    expect(framed.run('document.body.outerHTML')).toBe(before);
  });

  it('leaves picker mode on Escape, telling the parent, and on a second off', async () => {
    const { framed } = session;
    framed.fire({ selector: '#go', type: 'keydown', init: { key: 'Escape' } });
    await framed.settled();

    expect(framed.posted.filter(({ type }) => type === 'key')).toEqual([
      { source: 'dash-artifact', nonce: nonce, type: 'key', key: 'Escape' },
    ]);
    expect(framed.fire({ selector: '#go', type: 'click' })).toBe(false);

    session.turnPickerOn();
    expect(framed.fire({ selector: '#go', type: 'click' })).toBe(true);
    session.turnPickerOff();
    expect(framed.fire({ selector: '#go', type: 'click' })).toBe(false);
  });
});
