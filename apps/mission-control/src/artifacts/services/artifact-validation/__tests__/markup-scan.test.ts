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
