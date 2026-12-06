import { z } from 'zod';

import type { DiagramLibrary } from '#src/serving/services/diagram-library/diagram-library.ts';

const inlineDiagramLibraryPropsSchema = z.object({
  source: z
    .string()
    .min(1)
    .describe(
      'The pinned `mermaid.min.js` build, which sets `globalThis.mermaid`.',
    ),
});

/** Holds the Mermaid build in memory and writes it into a page. `</script` and `<!--` are respelled with a hex escape, which every string and regular expression reads the same, so the HTML parser can never end the script early or switch it into its escaped state. */
export class InlineDiagramLibrary implements DiagramLibrary {
  private readonly source: string;

  constructor(props: z.input<typeof inlineDiagramLibraryPropsSchema>) {
    this.source = inlineDiagramLibraryPropsSchema
      .parse(props)
      .source.replace(/<(?=\/script|!--)/giu, '\\x3C');
  }

  markup(): string {
    return `<script>${this.source}</script>`;
  }
}
