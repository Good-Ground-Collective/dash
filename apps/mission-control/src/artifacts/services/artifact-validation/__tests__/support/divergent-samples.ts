import { ValidationSamples } from '#src/artifacts/services/artifact-validation/__tests__/support/validation-samples.ts';

const { page, svg } = ValidationSamples;

/** A document a browser reads differently from a tolerant scan, with the media type it is checked as and a fragment its problem message must hold. */
export type DivergentSample = readonly [
  name: string,
  mediaType: 'text/html' | 'image/svg+xml',
  content: string,
  message: string,
];

/** Documents each of which once slipped past, or could slip past, a scan that does not read markup and stylesheets as a browser does. */
export class DivergentSamples {
  static rejected(): DivergentSample[] {
    return [
      ...DivergentSamples.rejectedDocuments(),
      ...DivergentSamples.rejectedStylesheets(),
    ];
  }

  static rejectedDocuments(): DivergentSample[] {
    return [
      [
        'an iframe srcdoc that refreshes to another site',
        'text/html',
        page(
          '<iframe srcdoc="<meta http-equiv=&quot;refresh&quot; content=&quot;0;url=https://example.com&quot;>"></iframe>',
        ),
        'refresh',
      ],
      [
        'an iframe of a data: HTML page that loads an image',
        'text/html',
        page(
          '<iframe src="data:text/html,%3Cimg%20src%3Dhttps%3A%2F%2Fexample.com%2Fa.png%3E"></iframe>',
        ),
        'loads from outside',
      ],
      [
        'an iframe srcdoc with a base element',
        'text/html',
        page(
          `<iframe srcdoc="<base href='https://example.com/'><img src='image.png'>"></iframe>`,
        ),
        '<base>',
      ],
      [
        'an iframe of a data: page behind a control character reference',
        'text/html',
        page(
          '<iframe src="&#1;data:text/html,%3Cimg%20src=https://example.com/a%3E"></iframe>',
        ),
        'loads from outside',
      ],
      [
        'an SVG link to javascript: split by a tab reference',
        'image/svg+xml',
        svg('<a href="java&#x09;script:alert(1)"><rect/></a>'),
        'script',
      ],
      [
        'an SVG stylesheet processing instruction',
        'image/svg+xml',
        '<?xml-stylesheet type="text/css" href="https://example.com/style.css"?><svg xmlns="http://www.w3.org/2000/svg"/>',
        'https://example.com/style.css',
      ],
      [
        'an SVG with an external xml:base',
        'image/svg+xml',
        '<svg xmlns="http://www.w3.org/2000/svg" xml:base="https://example.com/"><image href="image.png"/></svg>',
        'https://example.com/',
      ],
    ];
  }

  static rejectedStylesheets(): DivergentSample[] {
    return [
      [
        'an HTML style that imports a data: stylesheet loading an image',
        'text/html',
        page(
          '<style>@import "data:text/css,body%7Bbackground%3Aurl%28https%3A%2F%2Fexample.com%2Fa.png%29%7D";</style>',
        ),
        'https://example.com/a.png',
      ],
      [
        'an SVG style in a prefixed namespace',
        'image/svg+xml',
        '<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:style>@import url(https://example.com/a.css);</s:style></svg>',
        'https://example.com/a.css',
      ],
      [
        'a linked data: stylesheet loading an image',
        'text/html',
        page(
          '<link rel="stylesheet" href="data:text/css,body%7Bbackground%3Aurl%28https%3A%2F%2Fexample.com%2Fa.png%29%7D">',
        ),
        'https://example.com/a.png',
      ],
      [
        'a CSS url() whose scheme is split by an escaped line break',
        'text/html',
        page(
          '<style>body{background:url("ht\\\ntps://example.com/a.png")}</style>',
        ),
        'https://example.com/a.png',
      ],
      [
        'a linked data: stylesheet with a stray percent sign',
        'text/html',
        page(
          '<link rel="stylesheet" href="data:text/css,body%7Bbackground%3Aurl(https%3A%2F%2Fexample.com%2Fa.png)%7D/*%*/">',
        ),
        'https://example.com/a.png',
      ],
      [
        'an SVG style whose import scheme is a character reference',
        'image/svg+xml',
        '<svg xmlns="http://www.w3.org/2000/svg"><style>@import "https&#58;//example.com/a.css";</style></svg>',
        'https://example.com/a.css',
      ],
      [
        'an HTML SVG style whose import scheme is a character reference',
        'text/html',
        page(
          '',
          '<svg><style>@import "https&#58;//example.com/a.css";</style></svg>',
        ),
        'https://example.com/a.css',
      ],
    ];
  }

  static unreadableSvg(): [name: string, content: string][] {
    return [
      [
        'an SVG with an undefined entity',
        '<svg xmlns="http://www.w3.org/2000/svg">&nbsp;</svg>',
      ],
      [
        'an SVG whose DOCTYPE declares entities',
        '<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg xmlns="http://www.w3.org/2000/svg">&a;</svg>',
      ],
      [
        'an SVG that is not well formed',
        '<svg xmlns="http://www.w3.org/2000/svg"><g></svg>',
      ],
    ];
  }
}
