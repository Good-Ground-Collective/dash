import { describe, expect, it } from 'vitest';

import { ValidationSamples } from '#src/artifacts/services/artifact-validation/__tests__/support/validation-samples.ts';
import { MarkupScan } from '#src/artifacts/services/artifact-validation/markup-scan.ts';

class Scans {
  static html(markup: string) {
    return MarkupScan.scan(markup, 'text/html');
  }

  static svg(inner: string) {
    return MarkupScan.scan(ValidationSamples.svg(inner), 'image/svg+xml');
  }

  static svgDocument(markup: string) {
    return MarkupScan.scan(markup, 'image/svg+xml');
  }
}

describe('MarkupScan', () => {
  it('finds the viewport meta whatever its case', () => {
    const found = Scans.html('<META NAME="ViewPort" content="x">');

    expect(found.viewport).toBe(true);
    expect(Scans.html('<meta name="description">').viewport).toBe(false);
  });

  it('flags a base element and a refresh redirect', () => {
    const found = Scans.html(
      '<base href="#"><meta http-equiv="refresh" content="1">',
    );

    expect(found).toMatchObject({ base: true, refresh: true });
  });

  it('flags script elements, event handlers and javascript: URLs', () => {
    expect(Scans.html('<script>1</script>').scripts).toBe(true);
    expect(Scans.html('<p onclick="go()">x</p>').scripts).toBe(true);
    expect(Scans.html('<a href=" javascript:go()">x</a>').scripts).toBe(true);
    expect(Scans.html('<p>plain</p>').scripts).toBe(false);
  });

  it('collects external URLs from attributes, styles and nested documents', () => {
    const found = Scans.html(
      '<img src="https://a.example/1.png"><div style="background:url(//b.example/2.png)"></div><style>@import "https://c.example/3.css";</style><iframe srcdoc="<img src=https://d.example/4.png>"></iframe>',
    );

    expect(found.externalReferences).toEqual([
      'https://a.example/1.png',
      '//b.example/2.png',
      'https://c.example/3.css',
      'https://d.example/4.png',
    ]);
  });

  it('leaves data URLs, fragments and ordinary links alone', () => {
    const found = Scans.html(
      '<img src="data:image/png;base64,AAAA"><a href="https://example.com">x</a><a href="#top">y</a>',
    );

    expect(found.externalReferences).toEqual([]);
  });
});

describe('MarkupScan of embedded data: documents', () => {
  it.each([
    [
      'an iframe of html',
      '<iframe src="data:text/html,%3Cimg%20src%3Dhttps%3A%2F%2Fexample.com%2Fa.png%3E"></iframe>',
    ],
    ['an iframe of svg', '<iframe src=data:image/svg+xml,%3Csvg%3E></iframe>'],
    ['an object of html', '<object data=data:text/html,x></object>'],
    ['an embed of spaced, upper case html', '<embed src=" DATA: Text/HTML,x">'],
  ])('reports %s', (_name, markup) => {
    expect(Scans.html(markup).externalReferences).toHaveLength(1);
  });

  it('keeps allowing inline raster images', () => {
    expect(
      Scans.html('<img src=data:image/png;base64,AAAA>').externalReferences,
    ).toEqual([]);
  });
});

describe('MarkupScan of prefixed names, animations and style functions', () => {
  it.each([
    [
      'a prefixed script element',
      '<s:script xmlns:s="http://www.w3.org/2000/svg">1</s:script>',
    ],
    [
      'a prefixed set of an href to javascript:',
      '<set attributeName="x:href" to="javascript:go()"/>',
    ],
    [
      'an animated href list ending in javascript:',
      '<animate attributeName="href" values="#a;javascript:go()"/>',
    ],
  ])('flags %s as script', (_name, inner) => {
    expect(Scans.svg(inner).scripts).toBe(true);
  });

  it.each([
    [
      'a prefixed href',
      '<image xmlns:x="http://www.w3.org/1999/xlink" x:href="https://a.example/1.png"/>',
    ],
    [
      'an animated href target',
      '<set attributeName="href" to="https://a.example/1.png"/>',
    ],
    [
      'an animated href start',
      '<animate attributeName="xlink:href" from="https://a.example/1.png" to="#a"/>',
    ],
    [
      'an animated href step',
      '<animate attributeName="href" by="//a.example/1.png"/>',
    ],
    [
      'an animated href list',
      '<animate attributeName="href" values="#a;https://a.example/1.png"/>',
    ],
    [
      'a url() after another value',
      '<rect filter="none url(https://a.example/1.png)"/>',
    ],
    [
      'an image-set string',
      '<rect style=\'background:image-set("https://a.example/1.png" 1x)\'/>',
    ],
  ])('collects the external URL in %s', (_name, inner) => {
    expect(Scans.svg(inner).externalReferences).toHaveLength(1);
  });

  it('collects the external URL in an HTML style attribute', () => {
    const found = Scans.html(
      '<div style=\'background:image-set("https://a.example/1.png" 1x)\'></div>',
    );

    expect(found.externalReferences).toHaveLength(1);
  });
});

describe('MarkupScan of the same names and functions that stay inside', () => {
  it.each([
    [
      'a prefixed in-page href',
      '<use xmlns:x="http://www.w3.org/1999/xlink" x:href="#g"/>',
    ],
    [
      'an animated data href',
      '<set attributeName="href" to="data:image/png;base64,AA"/>',
    ],
    [
      'an animation of another attribute',
      '<set attributeName="fill" to="https://a.example/1.png"/>',
    ],
    ['a fragment after another value', '<rect filter="none url(#b)"/>'],
    [
      'a data URL in an image-set',
      '<rect style=\'background:image-set("data:image/png;base64,AA" 1x)\'/>',
    ],
  ])('leaves %s alone', (_name, inner) => {
    expect(Scans.svg(inner).externalReferences).toEqual([]);
    expect(Scans.svg(inner).scripts).toBe(false);
  });

  it('flags a base element inside a nested document without propagating its viewport', () => {
    const nested = Scans.html(
      '<meta name="viewport" content="x"><iframe srcdoc="<base href=\'https://example.com/\'><img src=\'image.png\'>"></iframe>',
    );
    const viewportOnlyNested = Scans.html(
      "<iframe srcdoc=\"<meta name='viewport' content='x'>\"></iframe>",
    );

    expect(nested).toMatchObject({ base: true, viewport: true });
    expect(viewportOnlyNested.viewport).toBe(false);
  });

  it('flags javascript: URLs split by tabs and line breaks, in links and animations', () => {
    const svgScripts = (inner: string) => Scans.svg(inner).scripts;
    const htmlScripts = (markup: string) => Scans.html(markup).scripts;

    expect(svgScripts('<a href="java&#x09;script:alert(1)"><rect/></a>')).toBe(
      true,
    );
    expect(
      svgScripts('<a href="JaVa&#10;sCr&#13;ipt:alert(1)"><rect/></a>'),
    ).toBe(true);
    expect(
      svgScripts(
        '<a href="#a"><animate attributeName="xlink:href" values="#a;java&#x09;script:alert(1)"/></a>',
      ),
    ).toBe(true);
    expect(htmlScripts('<a href="javascript:go()">x</a>')).toBe(true);
    expect(htmlScripts('<a href="#x">x</a>')).toBe(false);
    expect(htmlScripts('<a href="https://example.com">x</a>')).toBe(false);
  });
});

describe('MarkupScan of SVG documents', () => {
  it('collects the stylesheet an SVG names in a processing instruction', () => {
    const found = Scans.svgDocument(
      '<?xml-stylesheet type="text/css" href="https://example.com/style.css"?><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
    );
    const inline = Scans.svgDocument(
      '<?xml-stylesheet type="text/css" href="data:text/css,rect{}"?><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
    );
    const referenced = Scans.svgDocument(
      '<?xml-stylesheet href="https&#58;//example.com/b.css"?><svg xmlns="http://www.w3.org/2000/svg"/>',
    );

    expect(found.externalReferences).toEqual(['https://example.com/style.css']);
    expect(inline.externalReferences).toEqual([]);
    expect(referenced.externalReferences).toEqual([
      'https://example.com/b.css',
    ]);
  });

  it('reads a prefixed SVG style element as a stylesheet', () => {
    const found = Scans.svgDocument(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:style>@import url(https://example.com/a.css);</s:style></svg>',
    );

    expect(found.externalReferences).toEqual(['https://example.com/a.css']);
  });

  it('decodes character references in style text the way an XML parser does', () => {
    const found = Scans.svgDocument(
      '<svg xmlns="http://www.w3.org/2000/svg"><style>@import "https&#58;//example.com/a.css";</style></svg>',
    );

    expect(found.externalReferences).toEqual(['https://example.com/a.css']);
  });

  it('reads style text held in CDATA and split by comments as one stylesheet', () => {
    const found = Scans.svgDocument(
      '<svg xmlns="http://www.w3.org/2000/svg"><style><![CDATA[@import "https://]]><!-- x -->example.com/a.css";</style></svg>',
    );

    expect(found.externalReferences).toEqual(['https://example.com/a.css']);
  });

  it('reads a style element of HTML as one stylesheet however its text is delivered', () => {
    const found = Scans.html(
      '<svg><style>@import "https&#58;//example.com/a.css";</style></svg>',
    );

    expect(found.externalReferences).toEqual(['https://example.com/a.css']);
  });
});

describe('MarkupScan of stylesheets and base URLs', () => {
  it('collects what a linked data: stylesheet loads', () => {
    const found = Scans.html(
      '<link rel="stylesheet" href="data:text/css,body%7Bbackground%3Aurl%28https%3A%2F%2Fexample.com%2Fa.png%29%7D">',
    );

    expect(found.externalReferences).toEqual(['https://example.com/a.png']);
  });

  it('reports each URL of a nested data: stylesheet once', () => {
    let css = '@import "https://example.com/deepest.css";';
    for (let level = 0; level < 3; level += 1) {
      css = `@import "data:text/css;base64,${Buffer.from(css).toString('base64')}";`;
    }

    const found = Scans.html(`<style>${css}</style>`);

    expect(found.externalReferences).toEqual([
      'https://example.com/deepest.css',
    ]);
  });

  it('collects an external xml:base, which every relative URL under it resolves against', () => {
    const found = Scans.svgDocument(
      '<svg xmlns="http://www.w3.org/2000/svg" xml:base="https://example.com/"><image href="image.png"/></svg>',
    );

    expect(found.externalReferences).toEqual(['https://example.com/']);
  });

  it.each([
    [
      'an undefined entity',
      '<svg xmlns="http://www.w3.org/2000/svg">&nbsp;</svg>',
    ],
    [
      'an unclosed element',
      '<svg xmlns="http://www.w3.org/2000/svg"><g></svg>',
    ],
    [
      'an unbound prefix',
      '<svg xmlns="http://www.w3.org/2000/svg"><s:g/></svg>',
    ],
    [
      'an internal DOCTYPE subset that declares an entity',
      '<!DOCTYPE svg [<!ENTITY a "aaaa">]><svg xmlns="http://www.w3.org/2000/svg">&a;</svg>',
    ],
  ])('reports %s as unreadable', (_name, markup) => {
    expect(Scans.svgDocument(markup).unreadable).toEqual(expect.any(String));
  });

  it('reads a DOCTYPE without an internal subset', () => {
    const found = Scans.svgDocument(
      '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd"><svg xmlns="http://www.w3.org/2000/svg"/>',
    );

    expect(found.unreadable).toBeNull();
  });
});
