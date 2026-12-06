import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { StandardFrameWrapper } from '@dash/artifact-origin/frame-wrapping';
import { z } from 'zod';

import type {
  PageDocument,
  PageDocuments,
} from '#src/rendering/services/page-documents/page-documents.ts';

type PageWrapper = Pick<StandardFrameWrapper, 'html' | 'markdown' | 'mermaid'>;

const framedPageDocumentsPropsSchema = z.object({
  wrapper: z.custom<PageWrapper>(),
});

/** Thumbnails are always drawn in the default theme and mode, `characters` in light, whatever theme the reader later picks, so the same variant always gives the same picture. The nonce is empty because no parent frame is listening. */
const thumbnailFrame = {
  theme: 'characters',
  mode: 'light',
  nonce: '',
} as const;

/** Writes every variant into the artifact origin's own frame wrapper, the code the origin serves them with, so a thumbnail shows the page and is measured as the reader will see it: Markdown and Mermaid as the rendered document, never the variant's source text, and HTML with the kit, the theme attributes and `window.dash` the origin adds. The wrapped page is self-contained: the kit, the bridge, the document runtime and the diagram library are inline, so it draws with every request blocked. */
export class FramedPageDocuments implements PageDocuments {
  private readonly wrapper: PageWrapper;

  constructor(props: z.input<typeof framedPageDocumentsPropsSchema>) {
    this.wrapper = framedPageDocumentsPropsSchema.parse(props).wrapper;
  }

  of(props: {
    content: Uint8Array;
    mediaType: string;
    width: number;
  }): PageDocument {
    const text = new TextDecoder().decode(props.content);
    const frame = { ...thumbnailFrame, width: props.width };
    if (props.mediaType === 'text/markdown') {
      return {
        html: this.wrapper.markdown({ markdown: text, frame }),
        drawsDiagrams: true,
      };
    }
    if (props.mediaType === 'text/vnd.mermaid') {
      return {
        html: this.wrapper.mermaid({ diagram: text, frame }),
        drawsDiagrams: true,
      };
    }
    return {
      html: this.wrapper.html({ html: text, frame }),
      drawsDiagrams: false,
    };
  }

  /** The origin's wrapper over the kit and the Mermaid build its `build` wrote, which must have run before the renderer starts. */
  static fromBuiltOrigin(): FramedPageDocuments {
    return new FramedPageDocuments({
      wrapper: new StandardFrameWrapper({
        kitCss: FramedPageDocuments.built('@dash/artifact-origin/kit.css'),
        mermaidSource: FramedPageDocuments.built(
          '@dash/artifact-origin/mermaid.js',
        ),
      }),
    });
  }

  private static built(specifier: string): string {
    return readFileSync(fileURLToPath(import.meta.resolve(specifier)), 'utf8');
  }
}
