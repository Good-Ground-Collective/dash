import { describe, expect, it } from 'vitest';

import { MarkupScan } from '#src/artifacts/services/artifact-validation/markup-scan.ts';

describe('MarkupScan', () => {
  it('finds the viewport meta whatever its case', () => {
    const found = MarkupScan.scan('<META NAME="ViewPort" content="x">');

    expect(found.viewport).toBe(true);
    expect(MarkupScan.scan('<meta name="description">').viewport).toBe(false);
  });

  it('flags a base element and a refresh redirect', () => {
    const found = MarkupScan.scan(
      '<base href="#"><meta http-equiv="refresh" content="1">',
    );

    expect(found).toMatchObject({ base: true, refresh: true });
  });

  it('flags script elements, event handlers and javascript: URLs', () => {
    expect(MarkupScan.scan('<script>1</script>').scripts).toBe(true);
    expect(MarkupScan.scan('<p onclick="go()">x</p>').scripts).toBe(true);
    expect(MarkupScan.scan('<a href=" javascript:go()">x</a>').scripts).toBe(
      true,
    );
    expect(MarkupScan.scan('<p>plain</p>').scripts).toBe(false);
  });

  it('collects external URLs from attributes, styles and nested documents', () => {
    const found = MarkupScan.scan(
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
    const found = MarkupScan.scan(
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
    expect(MarkupScan.scan(markup).externalReferences).toHaveLength(1);
  });

  it('keeps allowing inline raster images', () => {
    expect(
      MarkupScan.scan('<img src=data:image/png;base64,AAAA>')
        .externalReferences,
    ).toEqual([]);
  });
});

describe('MarkupScan of prefixed names, animations and style functions', () => {
  it.each([
    ['a prefixed script element', '<s:script>1</s:script>'],
    [
      'a prefixed set of an href to javascript:',
      '<set attributeName="x:href" to="javascript:go()"/>',
    ],
    [
      'an animated href list ending in javascript:',
      '<animate attributeName="href" values="#a;javascript:go()"/>',
    ],
  ])('flags %s as script', (_name, markup) => {
    expect(MarkupScan.scan(markup).scripts).toBe(true);
  });

  it.each([
    ['a prefixed href', '<image x:href="https://a.example/1.png"/>'],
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
      '<div style=\'background:image-set("https://a.example/1.png" 1x)\'></div>',
    ],
  ])('collects the external URL in %s', (_name, markup) => {
    expect(MarkupScan.scan(markup).externalReferences).toHaveLength(1);
  });
});

describe('MarkupScan of the same names and functions that stay inside', () => {
  it.each([
    ['a prefixed in-page href', '<use x:href="#g"/>'],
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
      '<div style=\'background:image-set("data:image/png;base64,AA" 1x)\'></div>',
    ],
  ])('leaves %s alone', (_name, markup) => {
    expect(MarkupScan.scan(markup).externalReferences).toEqual([]);
    expect(MarkupScan.scan(markup).scripts).toBe(false);
  });

  it('flags a base element inside a nested document without propagating its viewport', () => {
    const nested = MarkupScan.scan(
      '<meta name="viewport" content="x"><iframe srcdoc="<base href=\'https://example.com/\'><img src=\'image.png\'>"></iframe>',
    );
    const viewportOnlyNested = MarkupScan.scan(
      "<iframe srcdoc=\"<meta name='viewport' content='x'>\"></iframe>",
    );

    expect(nested).toMatchObject({ base: true, viewport: true });
    expect(viewportOnlyNested.viewport).toBe(false);
  });

  it('flags javascript: URLs split by tabs and line breaks, in links and animations', () => {
    const scripts = (markup: string) => MarkupScan.scan(markup).scripts;

    expect(
      scripts('<svg><a href="java&#x09;script:alert(1)"><rect/></a></svg>'),
    ).toBe(true);
    expect(
      scripts('<svg><a href="JaVa&#10;sCr&#13;ipt:alert(1)"><rect/></a></svg>'),
    ).toBe(true);
    expect(
      scripts(
        '<a href="#a"><animate attributeName="xlink:href" values="#a;java&#x09;script:alert(1)"/></a>',
      ),
    ).toBe(true);
    expect(scripts('<a href="javascript:go()">x</a>')).toBe(true);
    expect(scripts('<a href="#x">x</a>')).toBe(false);
    expect(scripts('<a href="https://example.com">x</a>')).toBe(false);
  });
});

describe('MarkupScan of SVG documents', () => {
  it('collects the stylesheet an SVG names in a processing instruction', () => {
    const found = MarkupScan.scan(
      '<?xml-stylesheet type="text/css" href="https://example.com/style.css"?><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>',
    );
    const inline = MarkupScan.scan(
      '<?xml-stylesheet type="text/css" href="data:text/css,rect{}"?><svg><rect/></svg>',
    );

    expect(found.externalReferences).toEqual(['https://example.com/style.css']);
    expect(inline.externalReferences).toEqual([]);
  });

  it('reads a prefixed SVG style element as a stylesheet', () => {
    const found = MarkupScan.scan(
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:s="http://www.w3.org/2000/svg"><s:style>@import url(https://example.com/a.css);</s:style></svg>',
    );

    expect(found.externalReferences).toEqual(['https://example.com/a.css']);
  });

  it('collects what a linked data: stylesheet loads', () => {
    const found = MarkupScan.scan(
      '<link rel="stylesheet" href="data:text/css,body%7Bbackground%3Aurl%28https%3A%2F%2Fexample.com%2Fa.png%29%7D">',
    );

    expect(found.externalReferences).toEqual(['https://example.com/a.png']);
  });

  it('reports each URL of a nested data: stylesheet once', () => {
    let css = '@import "https://example.com/deepest.css";';
    for (let level = 0; level < 3; level += 1) {
      css = `@import "data:text/css;base64,${Buffer.from(css).toString('base64')}";`;
    }

    const found = MarkupScan.scan(`<style>${css}</style>`);

    expect(found.externalReferences).toEqual([
      'https://example.com/deepest.css',
    ]);
  });

  it('collects an external xml:base, which every relative URL under it resolves against', () => {
    const found = MarkupScan.scan(
      '<svg xmlns="http://www.w3.org/2000/svg" xml:base="https://example.com/"><image href="image.png"/></svg>',
    );

    expect(found.externalReferences).toEqual(['https://example.com/']);
  });
});
