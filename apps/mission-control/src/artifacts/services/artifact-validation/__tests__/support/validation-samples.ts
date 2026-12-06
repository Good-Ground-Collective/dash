import type {
  ArtifactKind,
  ArtifactMediaType,
  ArtifactProblem,
} from '#src/artifacts/contracts/artifact-records.ts';
import { StaticArtifactValidation } from '#src/artifacts/services/artifact-validation/artifact-validation.ts';

/** A named document and what it should be called in a test title. */
export type Sample = readonly [name: string, content: string];

const viewport = '<meta name="viewport" content="width=device-width">';
const stylesheet = 'https://cdn.example.com/a.css';
const image = 'https://cdn.example.com/a.png';

/** Small HTML and SVG documents for validation tests, and the validation they run through. */
export class ValidationSamples {
  static html(head: string, body = ''): string {
    return `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
  }

  /** A page with a viewport meta and `head` and `body` added. */
  static page(head: string, body = ''): string {
    return ValidationSamples.html(`${viewport}${head}`, body);
  }

  static svg(inner: string): string {
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">${inner}</svg>`;
  }

  /** The problems found in one variant `a`, an HTML page unless the kind and media type say otherwise; `null` content is content the store lost. */
  static problems(props: {
    content: string | null;
    kind?: ArtifactKind;
    mediaType?: ArtifactMediaType;
  }): ArtifactProblem[] {
    return new StaticArtifactValidation().validate({
      kind: props.kind ?? 'html',
      variants: [
        {
          key: 'a',
          mediaType: props.mediaType ?? 'text/html',
          content: props.content === null ? null : Buffer.from(props.content),
        },
      ],
    });
  }

  static passingHtml(): Sample[] {
    const { page } = ValidationSamples;
    return [
      [
        'data URLs and in-page fragments',
        page(
          '',
          '<img src="data:image/gif;base64,R0lGOD"><a href="#top">top</a>',
        ),
      ],
      [
        'links to other pages',
        page('', '<a href="https://example.com/docs">docs</a>'),
      ],
      [
        'relative URLs',
        page('<link rel="stylesheet" href="app.css">', '<img src="logo.png">'),
      ],
      [
        'inline style, script and handlers',
        page(
          "<style>body{margin:0}</style><script>document.title='x'</script>",
          '<button onclick="go()">go</button>',
        ),
      ],
      [
        'a data URL in CSS',
        page(
          '<style>div{background:url("data:image/png;base64,AAAA")}</style>',
        ),
      ],
      [
        'a data URL in a srcset',
        page('', '<img srcset="data:image/png;base64,AA,BB 2x, small.png 1x">'),
      ],
      [
        'an uppercase viewport meta',
        ValidationSamples.html(
          '<META NAME="Viewport" CONTENT="width=device-width">',
        ),
      ],
    ];
  }

  static externalHtml(): Sample[] {
    const { page } = ValidationSamples;
    return [
      [
        'an http image',
        page('', `<img src="${image.replace('https', 'http')}">`),
      ],
      ['an https script', page('', `<script src="${image}"></script>`)],
      [
        'a protocol-relative iframe',
        page('', '<iframe src="//example.com/frame"></iframe>'),
      ],
      [
        'a stylesheet link',
        page(`<link rel="stylesheet" href="${stylesheet}">`),
      ],
      ['a srcset candidate', page('', `<img srcset="a.png 1x, ${image} 2x">`)],
      ['a CSS url()', page(`<style>div{background:url(${image})}</style>`)],
      [
        'a quoted CSS url()',
        page(
          '',
          `<div style="background: url('//cdn.example.com/a.png')"></div>`,
        ),
      ],
      ['a CSS @import string', page(`<style>@import "${stylesheet}";</style>`)],
      [
        'a CSS @import url()',
        page(`<style>@import url(${stylesheet});</style>`),
      ],
      [
        'an escaped CSS url',
        page(
          `<style>div{background:u\\72l(\\68ttps://cdn.example.com/a.png)}</style>`,
        ),
      ],
      ['a poster', page('', `<video poster="${image}"></video>`)],
      [
        'an entity-encoded scheme',
        page('', '<img src="&#104;ttps://cdn.example.com/a.png">'),
      ],
      ['a spaced scheme', page('', `<img src="  \n${image}">`)],
      [
        'a backslash protocol-relative URL',
        page('', '<img src="\\\\cdn.example.com/a.png">'),
      ],
      ['an inline SVG image', page('', `<svg><image href="${image}"/></svg>`)],
      [
        'a nested srcdoc',
        page('', `<iframe srcdoc="<img src=${image}>"></iframe>`),
      ],
    ];
  }

  static passingSvg(): Sample[] {
    const { svg } = ValidationSamples;
    return [
      ['shapes', svg('<rect width="10" height="10" fill="red"/>')],
      ['an in-page use', svg('<defs><g id="g"/></defs><use xlink:href="#g"/>')],
      [
        'an embedded data image',
        svg('<image href="data:image/png;base64,AAAA"/>'),
      ],
      [
        'a style without references',
        svg('<style>rect{fill:blue}</style><rect/>'),
      ],
    ];
  }

  static unsafeSvg(): Sample[] {
    const { svg } = ValidationSamples;
    return [
      ['a script element', svg('<script>alert(1)</script>')],
      ['an event handler', svg('<rect onload="alert(1)"/>')],
      ['a javascript: link', svg('<a href="javascript:alert(1)"><rect/></a>')],
      ['an external image', svg(`<image href="${image}"/>`)],
      ['an external xlink', svg(`<use xlink:href="${stylesheet}#g"/>`)],
      ['an external fill', svg(`<rect fill="url(${stylesheet}#p)"/>`)],
      [
        'an external style import',
        svg('<style>@import url(//cdn.example.com/a.css);</style>'),
      ],
    ];
  }
}
