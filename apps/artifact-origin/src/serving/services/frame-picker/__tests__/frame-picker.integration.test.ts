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
