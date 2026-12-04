import { describe, expect, it } from 'vitest';
import { AllowlistHtmlSanitizer } from '#lib/server/pull-view/allowlist-html-sanitizer.ts';

const sanitizer = new AllowlistHtmlSanitizer();

describe('AllowlistHtmlSanitizer hostile markup', () => {
  it('removes scripts with their contents', () => {
    const clean = sanitizer.sanitize('<p>hi</p><script>alert(1)</script>');

    expect(clean).toBe('<p>hi</p>');
  });

  it.each([
    ['onclick', '<p onclick="steal()">x</p>'],
    [
      'onerror',
      '<img src="https://camo.githubusercontent.com/a.png" onerror="steal()">',
    ],
    [
      'onmouseover',
      '<a href="https://example.test" onmouseover="steal()">x</a>',
    ],
  ])('removes the %s event handler', (name, html) => {
    const clean = sanitizer.sanitize(html);

    expect(clean).not.toContain(name);
    expect(clean).not.toContain('steal');
  });

  it.each([
    'javascript:alert(1)',
    'JaVaScRiPt:alert(1)',
    ' javascript:alert(1)',
    'data:text/html;base64,PHNjcmlwdD4=',
    'vbscript:msgbox(1)',
  ])('drops the href %s and keeps the link text', (href) => {
    const clean = sanitizer.sanitize(`<a href="${href}">click</a>`);

    expect(clean).not.toMatch(/javascript|vbscript|data:/iu);
    expect(clean).toContain('click');
    expect(clean).not.toContain('href');
  });
});

describe('AllowlistHtmlSanitizer hostile elements', () => {
  it('removes iframes, objects, embeds and forms', () => {
    const clean = sanitizer.sanitize(
      [
        '<iframe src="https://example.test/frame"></iframe>',
        '<object data="https://example.test/o"></object>',
        '<embed src="https://example.test/e">',
        '<form action="https://example.test/post"><button>go</button></form>',
        '<p>kept</p>',
      ].join(''),
    );

    expect(clean).not.toMatch(/iframe|object|embed|form|button|action/u);
    expect(clean).toContain('<p>kept</p>');
  });

  it('removes inline styles and style blocks', () => {
    const clean = sanitizer.sanitize(
      '<style>body{display:none}</style><p style="position:fixed">x</p>',
    );

    expect(clean).toBe('<p>x</p>');
  });

  it('removes svg and math, which can carry script', () => {
    const clean = sanitizer.sanitize(
      '<svg><script>alert(1)</script></svg><math><mi>x</mi></math><p>ok</p>',
    );

    expect(clean).not.toMatch(/svg|math|script/u);
    expect(clean).toContain('<p>ok</p>');
  });

  it('drops images that are not on the web', () => {
    const clean = sanitizer.sanitize(
      '<img src="data:image/svg+xml;base64,AAAA"><img src="javascript:alert(1)">',
    );

    expect(clean).not.toContain('src=');
  });

  it('drops classes outside the ones GitHub renders markdown with', () => {
    const clean = sanitizer.sanitize(
      '<div class="markdown-alert markdown-alert-tip evil-class">x</div>',
    );

    expect(clean).toBe(
      '<div class="markdown-alert markdown-alert-tip">x</div>',
    );
  });

  it('removes hidden comments, so a bot marker never shows', () => {
    const clean = sanitizer.sanitize(
      '<!-- bot-state: {"a":1} --><p>Summary</p>',
    );

    expect(clean).toBe('<p>Summary</p>');
  });

  it('removes inputs other than task-list checkboxes and keeps those disabled', () => {
    const clean = sanitizer.sanitize(
      '<input type="text" value="x"><input type="checkbox" checked>',
    );

    expect(clean).not.toContain('text');
    expect(clean).toContain('type="checkbox"');
    expect(clean).toContain('disabled="disabled"');
  });
});

describe('AllowlistHtmlSanitizer links and images', () => {
  it('opens web links in a new tab without a referrer', () => {
    const clean = sanitizer.sanitize(
      '<a href="https://github.com/acme-labs/api" target="_self" rel="author">x</a>',
    );

    expect(clean).toContain('href="https://github.com/acme-labs/api"');
    expect(clean).toContain('target="_blank"');
    expect(clean).toContain('rel="noreferrer noopener"');
    expect(clean).not.toContain('_self');
    expect(clean).not.toContain('author');
  });

  it('leaves a link within the page without an address, so it cannot open Dash in a new tab', () => {
    const clean = sanitizer.sanitize('<a href="#user-content-intro">Intro</a>');

    expect(clean).toBe('<a>Intro</a>');
  });

  it('drops an image address within Dash, which would send the reader’s own session to a Dash page', () => {
    const clean = sanitizer.sanitize('<img src="/settings/sign-out" alt="x">');

    expect(clean).not.toContain('src=');
    expect(clean).not.toContain('/settings');
  });

  it.each([
    'https://dash.example/settings/sign-out',
    'https://evil.example/x.png',
    'http://camo.githubusercontent.com/abc',
    'https://github.com/acme-labs/api/raw/x.png',
    'https://githubusercontent.com.evil.example/x.png',
  ])(
    'drops the src of an image that is not on a GitHub image host: %s',
    (src) => {
      const clean = sanitizer.sanitize(`<img src="${src}" alt="x" width="9">`);

      expect(clean).not.toContain('src=');
      expect(clean).toContain('alt="x"');
      expect(clean).toContain('width="9"');
    },
  );

  it.each([
    'https://camo.githubusercontent.com/abc',
    'https://user-images.githubusercontent.com/1/x.png',
    'https://github.com/user-attachments/assets/abc',
  ])('keeps the src of an image on a GitHub image host: %s', (src) => {
    expect(sanitizer.sanitize(`<img src="${src}">`)).toContain(`src="${src}"`);
  });

  it('keeps web images lazy and without a referrer', () => {
    const clean = sanitizer.sanitize(
      '<img src="https://camo.githubusercontent.com/abc" alt="shot" width="2000">',
    );

    expect(clean).toContain('src="https://camo.githubusercontent.com/abc"');
    expect(clean).toContain('alt="shot"');
    expect(clean).toContain('loading="lazy"');
    expect(clean).toContain('referrerpolicy="no-referrer"');
  });
});

describe('AllowlistHtmlSanitizer GitHub markdown', () => {
  it('keeps tables, task lists, code, details and alerts', () => {
    const html = [
      '<table><thead><tr><th align="left">A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>',
      '<ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" class="task-list-item-checkbox" disabled> done</li></ul>',
      '<pre><code>let x = 1;</code></pre>',
      '<details open><summary>More</summary><p>hidden</p></details>',
      '<div class="markdown-alert markdown-alert-tip"><p class="markdown-alert-title"><svg class="octicon"><path d="M0 0"></path></svg>Tip</p><p>Be kind</p></div>',
      '<blockquote><p>quoted</p></blockquote>',
    ].join('');

    const clean = sanitizer.sanitize(html);

    expect(clean).toContain('<table>');
    expect(clean).toContain('<th align="left">A</th>');
    expect(clean).toContain('class="task-list-item"');
    expect(clean).toContain('<pre><code>let x = 1;</code></pre>');
    expect(clean).toContain('<details open>');
    expect(clean).toContain('<summary>More</summary>');
    expect(clean).toContain('class="markdown-alert markdown-alert-tip"');
    expect(clean).toContain('Be kind');
    expect(clean).not.toContain('svg');
    expect(clean).toContain('<blockquote>');
  });

  it('keeps the text of a tag it removes and escapes stray angle brackets', () => {
    const clean = sanitizer.sanitize('<marquee>moving</marquee> 1 &lt; 2');

    expect(clean).toBe('moving 1 &lt; 2');
  });
});

describe('AllowlistHtmlSanitizer inline and definition markup', () => {
  it('keeps bold and italic text', () => {
    const clean = sanitizer.sanitize('<p><b>bold</b> and <i>italic</i></p>');

    expect(clean).toBe('<p><b>bold</b> and <i>italic</i></p>');
  });

  it('keeps a definition list', () => {
    const html = '<dl><dt>Term</dt><dd>Meaning</dd></dl>';

    expect(sanitizer.sanitize(html)).toBe(html);
  });

  it('still drops picture sources that could bypass the image check', () => {
    const clean = sanitizer.sanitize(
      '<picture><source srcset="javascript:x"><img src="https://camo.githubusercontent.com/a.png"></picture>',
    );

    expect(clean).not.toContain('srcset');
    expect(clean).not.toContain('<source');
  });
});
