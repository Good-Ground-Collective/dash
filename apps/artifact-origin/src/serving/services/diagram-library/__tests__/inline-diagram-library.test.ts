import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';

import { describe, expect, it } from 'vitest';

import { InlineDiagramLibrary } from '#src/serving/services/diagram-library/inline-diagram-library.ts';

const mermaidSource = readFileSync(
  fileURLToPath(import.meta.resolve('mermaid/dist/mermaid.min.js')),
  'utf8',
);

describe('InlineDiagramLibrary', () => {
  it('wraps the script in one element and respells what would end or escape it', () => {
    const library = new InlineDiagramLibrary({
      source: 'x = "</script><!-- <SCRIPT>"; y = /<!--/;',
    });

    const markup = library.markup();

    expect(markup).toBe(
      '<script>x = "\\x3C/script>\\x3C!-- <SCRIPT>"; y = /\\x3C!--/;</script>',
    );
  });

  it('inlines the pinned Mermaid build whole, still valid script and unable to end its element', () => {
    const markup = new InlineDiagramLibrary({ source: mermaidSource }).markup();

    const inner = markup.slice('<script>'.length, -'</script>'.length);
    expect(markup).not.toMatch(/<\/script[^>]*>.+/su);
    expect(inner).not.toMatch(/<\/script|<!--/iu);
    expect(markup.length).toBeGreaterThan(mermaidSource.length);
    expect(() => new Script(inner)).not.toThrow();
  });
});
