import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PickerSession } from '#src/serving/services/frame-picker/__tests__/support/picker-session.ts';

const nonce = PickerSession.NONCE;

let session: PickerSession;

beforeEach(() => {
  session = new PickerSession();
});

afterEach(() => {
  session.close();
});

describe('pins that stay attached', () => {
  it('attaches a pin whose element is where it was and whose text still matches', async () => {
    const anchor = await session.pickedThenOff('#title');

    expect(await session.resolved([{ number: 1, anchor }])).toEqual({
      attached: [1],
      detached: [],
    });
    expect(session.framed.pinNumbers()).toEqual(['1']);
  });

  it('finds an element that moved by its text', async () => {
    const anchor = await session.pickedThenOff('p:nth-of-type(2)');
    session.framed.setBody(
      '<main><p>First paragraph</p><aside><p>Second paragraph</p></aside></main>',
    );

    expect(await session.resolved([{ number: 2, anchor }])).toEqual({
      attached: [2],
      detached: [],
    });
  });

  it('pins the innermost of nested elements with the same text', async () => {
    const { framed } = session;
    framed.setBody('<div id="outer"><p id="inner">Same words</p></div>');
    framed.run(
      'document.querySelector("#inner").getClientRects = () => [{}]; document.querySelector("#inner").getBoundingClientRect = () => ({ left: 0, right: 90, top: 30, width: 90, height: 20 })',
    );

    expect(
      await session.resolved([
        PickerSession.pin({
          number: 1,
          selector: '#missing',
          textSnippet: 'Same words',
        }),
      ]),
    ).toEqual({ attached: [1], detached: [] });
    expect(
      framed.run(
        'document.querySelector("dash-frame-overlay").shadowRoot.querySelector(".pin").style.display',
      ),
    ).toBe('block');
  });

  it('accepts an element that still contains a snippet that had to be cut', async () => {
    const long = 'word '.repeat(200).trim();
    session.framed.setBody(`<p id="long">${long}</p>`);
    const anchor = await session.pickedThenOff('#long');
    session.framed.setBody(`<p id="long">${long} and an added sentence</p>`);

    expect(await session.resolved([{ number: 1, anchor }])).toEqual({
      attached: [1],
      detached: [],
    });
  });
});

describe('pins whose snippet was cut', () => {
  it('accepts a cut snippet that lost a character to a surrogate pair', async () => {
    const long = `${'a'.repeat(499)}\u{1F600} tail`;
    session.framed.setBody(`<p id="long">${long}</p>`);
    const anchor = await session.pickedThenOff('#long');
    session.framed.setBody(`<p id="long">${long} and more</p>`);

    expect(anchor.textSnippet).toHaveLength(499);
    expect(await session.resolved([{ number: 1, anchor }])).toEqual({
      attached: [1],
      detached: [],
    });
  });
});

describe('pins that detach', () => {
  it('detaches a pin whose element is still there but whose text changed', async () => {
    const anchor = await session.pickedThenOff('#title');
    session.framed.setBody('<main><h1 id="title">Another heading</h1></main>');

    expect(await session.resolved([{ number: 4, anchor }])).toEqual({
      attached: [],
      detached: [4],
    });
    expect(session.framed.pinNumbers()).toEqual([]);
  });

  it('detaches a pin whose element was removed', async () => {
    const anchor = await session.pickedThenOff('#go');
    session.framed.setBody('<main><p>Nothing here</p></main>');

    expect(
      await session.resolved([
        { number: 3, anchor },
        PickerSession.pin({ number: 5, selector: '#nope', textSnippet: '' }),
      ]),
    ).toEqual({ attached: [], detached: [3, 5] });
  });

  it('survives a selector the page cannot parse, and ignores malformed pins', async () => {
    session.framed.receive({
      data: {
        type: 'pins',
        pins: [
          PickerSession.pin({
            number: 1,
            selector: '>>>',
            textSnippet: 'Nowhere',
          }),
          { number: 'two', anchor: null },
          PickerSession.pin({ number: 3, selector: '#go', textSnippet: 'Go' }),
        ],
      },
      fromParent: true,
    });
    await session.framed.settled();

    const message = session.framed.posted.find(
      ({ type }) => type === 'pins-resolved',
    );
    expect(message).toMatchObject({ attached: [3], detached: [1] });
  });
});
describe('drawing pins', () => {
  it('draws the pins in a shadow root, replaced by each pins message', async () => {
    const { framed } = session;
    await session.resolved([
      PickerSession.pin({
        number: 1,
        selector: '#title',
        textSnippet: 'Quarterly plan',
      }),
      PickerSession.pin({ number: 2, selector: '#go', textSnippet: 'Go' }),
    ]);
    expect(framed.pinNumbers()).toEqual(['1', '2']);
    expect(framed.run('document.querySelectorAll(".pin").length')).toBe(0);

    await session.resolved([
      PickerSession.pin({ number: 7, selector: '#go', textSnippet: 'Go' }),
    ]);
    expect(framed.pinNumbers()).toEqual(['7']);

    await session.resolved([]);
    expect(framed.pinNumbers()).toEqual([]);
  });

  it('posts the pin’s number when the pin is clicked, without reaching the page', async () => {
    const { framed } = session;
    await session.resolved([
      PickerSession.pin({ number: 6, selector: '#go', textSnippet: 'Go' }),
    ]);
    framed.run(
      'window.pageClicks = 0; const count = () => { window.pageClicks += 1; }; window.addEventListener("click", count, true); document.addEventListener("click", count, true); document.addEventListener("click", count)',
    );
    session.turnPickerOn();

    framed.clickPin(6);
    await framed.settled();

    expect(framed.posted.filter(({ type }) => type === 'pin')).toEqual([
      { source: 'dash-artifact', nonce: nonce, type: 'pin', number: 6 },
    ]);
    expect(framed.run('window.pageClicks')).toBe(0);
    expect(framed.posted.filter(({ type }) => type === 'picked')).toEqual([]);
  });

  it('posts the pin’s number with the picker off, ahead of the page’s capture handlers', async () => {
    const { framed } = session;
    await session.resolved([
      PickerSession.pin({ number: 3, selector: '#go', textSnippet: 'Go' }),
    ]);
    framed.run(
      'window.pageClicks = 0; window.addEventListener("click", (event) => { window.pageClicks += 1; event.stopImmediatePropagation(); }, true)',
    );

    framed.clickPin(3);
    await framed.settled();

    expect(framed.posted.filter(({ type }) => type === 'pin')).toEqual([
      { source: 'dash-artifact', nonce: nonce, type: 'pin', number: 3 },
    ]);
    expect(framed.run('window.pageClicks')).toBe(0);
  });
});

describe('following the page', () => {
  it('places a pin at the element’s top-right corner and moves it when the page scrolls', async () => {
    const { framed } = session;
    framed.run(`
      const title = document.querySelector('#title');
      title.getClientRects = () => [{}];
      window.titleTop = 100;
      title.getBoundingClientRect = () => ({ left: 10, right: 210, top: window.titleTop, width: 200, height: 30 });
    `);
    await session.resolved([
      PickerSession.pin({
        number: 1,
        selector: '#title',
        textSnippet: 'Quarterly plan',
      }),
    ]);
    const place = () =>
      framed.run(
        `(() => { const pin = document.querySelector('dash-frame-overlay').shadowRoot.querySelector('.pin'); return pin.style.left + ' ' + pin.style.top; })()`,
      );
    expect(place()).toBe('210px 100px');

    framed.run(
      "window.titleTop = 40; window.dispatchEvent(new Event('scroll'))",
    );
    await framed.settled();

    expect(place()).toBe('210px 40px');

    framed.run(
      "window.titleTop = 160; document.querySelector('main').prepend(document.createElement('p'))",
    );
    await framed.settled();
    await framed.settled();

    expect(place()).toBe('210px 160px');
  });
});

describe('pins out of view', () => {
  it('hides a pin whose element scrolled out of the frame or out of a clipping container', async () => {
    const { framed } = session;
    framed.run(`
      const title = document.querySelector('#title');
      title.getClientRects = () => [{}];
      window.titleTop = 100;
      title.getBoundingClientRect = () => ({ left: 10, right: 210, top: window.titleTop, width: 200, height: 30 });
      const main = document.querySelector('main');
      main.getBoundingClientRect = () => ({ left: 0, right: 400, top: 50, width: 400, height: 200 });
    `);
    await session.resolved([
      PickerSession.pin({
        number: 1,
        selector: '#title',
        textSnippet: 'Quarterly plan',
      }),
    ]);
    const display = () =>
      framed.run(
        "document.querySelector('dash-frame-overlay').shadowRoot.querySelector('.pin').style.display",
      );
    expect(display()).toBe('block');

    framed.run(
      "window.titleTop = -100; window.dispatchEvent(new Event('scroll'))",
    );
    await framed.settled();
    expect(display()).toBe('none');

    framed.run(
      "window.titleTop = 300; document.querySelector('main').style.overflow = 'auto'; window.dispatchEvent(new Event('scroll'))",
    );
    await framed.settled();
    expect(display()).toBe('none');
  });
});

describe('selectors cut to fit', () => {
  it('attaches to the element nearest the picked box when a cut path matches more than one', async () => {
    const { framed } = session;
    const nested = `${'<div>'.repeat(70)}<button>Same</button>${'</div>'.repeat(70)}`;
    framed.setBody(`<section>${nested}</section><section>${nested}</section>`);
    framed.run(`
      document.querySelectorAll('button').forEach((button, index) => {
        button.getClientRects = () => [{}];
        button.getBoundingClientRect = () => ({ left: 0, right: 80, top: 100 + index * 400, width: 80, height: 20 });
      });
    `);
    const anchor = await session.pickedThenOff('section:nth-of-type(2) button');

    expect(anchor.selector.length).toBeLessThanOrEqual(1000);
    expect(
      framed.run(
        `document.querySelectorAll(${JSON.stringify(anchor.selector)}).length`,
      ),
    ).toBe(2);
    expect(await session.resolved([{ number: 1, anchor }])).toEqual({
      attached: [1],
      detached: [],
    });
    expect(
      framed.run(
        "document.querySelector('dash-frame-overlay').shadowRoot.querySelector('.pin').style.top",
      ),
    ).toBe('500px');
  });
});
