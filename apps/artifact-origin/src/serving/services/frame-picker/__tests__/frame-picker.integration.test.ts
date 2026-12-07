import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PickerSession } from '#src/serving/services/frame-picker/__tests__/support/picker-session.ts';

let session: PickerSession;

beforeEach(() => {
  session = new PickerSession();
  session.turnPickerOn();
});

afterEach(() => {
  session.close();
});

describe('the selector of a picked element', () => {
  it('prefers an id, then a unique data attribute, then a path', async () => {
    expect((await session.picked('#title')).selector).toBe('#title');
    expect((await session.picked('button:nth-of-type(1)')).selector).toBe(
      'button[data-test="save"]',
    );
    expect((await session.picked('button:nth-of-type(2)')).selector).toBe(
      'body > main:nth-of-type(1) > button:nth-of-type(2)',
    );
  });

  it('walks a path up to the nearest ancestor with an id, or else from the body', async () => {
    session.framed.setBody(
      '<div id="card"><ul><li>One</li><li>Two</li></ul></div><p>Outside</p>',
    );

    expect((await session.picked('li:nth-of-type(2)')).selector).toBe(
      '#card > ul:nth-of-type(1) > li:nth-of-type(2)',
    );
    expect((await session.picked('p')).selector).toBe(
      'body > p:nth-of-type(1)',
    );
  });

  it('skips an id the page repeats', async () => {
    session.framed.setBody('<p id="twin">A</p><p id="twin">B</p>');

    expect((await session.picked('p:nth-of-type(2)')).selector).toBe(
      'body > p:nth-of-type(2)',
    );
  });

  it('quotes an id that is not a plain identifier', async () => {
    session.framed.setBody('<p id="1 odd:id">A</p>');

    expect((await session.picked('p')).selector).toBe('[id="1 odd:id"]');
  });

  it('keeps a selector within 1000 characters by dropping the outermost steps', async () => {
    session.framed.setBody(
      `${'<div>'.repeat(300)}<span>Deep</span>${'</div>'.repeat(300)}`,
    );

    const { selector } = await session.picked('span');

    expect(selector.length).toBeLessThanOrEqual(1000);
    expect(selector.endsWith('> span:nth-of-type(1)')).toBe(true);
    expect(
      session.framed.run(
        `document.querySelectorAll(${JSON.stringify(selector)}).length`,
      ),
    ).toBe(1);
  });
});

describe('the text snippet of a picked element', () => {
  it('trims the text, collapses its whitespace and cuts it to 500 characters', async () => {
    expect((await session.picked('#title')).textSnippet).toBe('Quarterly plan');

    session.framed.setBody(`<p>  ${'word '.repeat(300)}  </p>`);
    const { textSnippet } = await session.picked('p');

    expect(textSnippet).toHaveLength(500);
    expect(textSnippet.startsWith('word word')).toBe(true);
  });

  it('never cuts the snippet in the middle of a character', async () => {
    session.framed.setBody(`<p>${'a'.repeat(499)}😀tail</p>`);

    expect((await session.picked('p')).textSnippet).toBe('a'.repeat(499));
  });
});

describe('focusing a pin', () => {
  it('scrolls the pinned element into view, and ignores a number that has no pin', async () => {
    const { framed } = session;
    framed.run(`
      window.scrolled = [];
      document.querySelector('#title').scrollIntoView = (options) => window.scrolled.push(options.block);
    `);
    await session.resolved([
      PickerSession.pin({
        number: 4,
        selector: '#title',
        textSnippet: 'Quarterly plan',
      }),
    ]);

    framed.receive({ data: { type: 'focus', number: 9 }, fromParent: true });
    framed.receive({ data: { type: 'focus', number: 4 }, fromParent: true });

    expect(framed.run('window.scrolled')).toEqual(['center']);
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

describe('pins under containers', () => {
  it('keeps a pin below a container that clips only horizontally', async () => {
    const { framed } = session;
    framed.run(`
      const title = document.querySelector('#title');
      title.getClientRects = () => [{}];
      title.getBoundingClientRect = () => ({ left: 10, right: 210, top: 300, width: 200, height: 30 });
      const main = document.querySelector('main');
      main.getBoundingClientRect = () => ({ left: 0, right: 400, top: 50, width: 400, height: 200 });
      main.style.overflowX = 'clip';
    `);
    expect(
      framed.run("getComputedStyle(document.querySelector('main')).overflowX"),
    ).toBe('clip');

    await session.resolved([
      PickerSession.pin({
        number: 1,
        selector: '#title',
        textSnippet: 'Quarterly plan',
      }),
    ]);

    expect(
      framed.run(
        "document.querySelector('dash-frame-overlay').shadowRoot.querySelector('.pin').style.display",
      ),
    ).toBe('block');
  });

  it('hides a pin whose element or its container is visibility hidden', async () => {
    const { framed } = session;
    framed.run(`
      const title = document.querySelector('#title');
      title.getClientRects = () => [{}];
      title.getBoundingClientRect = () => ({ left: 10, right: 210, top: 100, width: 200, height: 30 });
    `);
    await session.resolved([
      PickerSession.pin({
        number: 1,
        selector: '#title',
        textSnippet: 'Quarterly plan',
      }),
    ]);

    framed.run(
      "document.querySelector('main').style.visibility = 'hidden'; window.dispatchEvent(new Event('scroll'))",
    );
    await framed.settled();

    expect(
      framed.run(
        "document.querySelector('dash-frame-overlay').shadowRoot.querySelector('.pin').style.display",
      ),
    ).toBe('none');
  });
});
