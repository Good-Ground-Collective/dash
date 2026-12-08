import { z } from 'zod';

import { InlineDiagramLibrary } from '#src/serving/services/diagram-library/inline-diagram-library.ts';
import { FileDocumentRuntime } from '#src/serving/services/document-runtime/file-document-runtime.ts';
import { FileFrameBridge } from '#src/serving/services/frame-bridge/file-frame-bridge.ts';
import { FileFramePicker } from '#src/serving/services/frame-picker/file-frame-picker.ts';
import { FileFrameTextAnchors } from '#src/serving/services/frame-text-anchors/file-frame-text-anchors.ts';
import { KitFrameWrapper } from '#src/serving/services/frame-wrapping/kit-frame-wrapper.ts';
import { MarkdownItMarkdownRenderer } from '#src/serving/services/markdown-rendering/markdown-it-markdown-renderer.ts';

const standardFrameWrapperPropsSchema = z.object({
  kitCss: z.string().min(1).describe('The built `dash-artifact.css`.'),
  mermaidSource: z
    .string()
    .min(1)
    .describe('The built `mermaid.min.js`, inlined into pages that draw.'),
});

/** The frame wrapper as the origin runs it: the bridge, picker, text anchors and document runtime from their files, markdown-it for Markdown and the pinned Mermaid build for diagrams. */
export class StandardFrameWrapper extends KitFrameWrapper {
  constructor(props: z.input<typeof standardFrameWrapperPropsSchema>) {
    const parsed = standardFrameWrapperPropsSchema.parse(props);
    super({
      kitCss: parsed.kitCss,
      bridge: new FileFrameBridge(),
      picker: new FileFramePicker(),
      textAnchors: new FileFrameTextAnchors(),
      markdown: new MarkdownItMarkdownRenderer(),
      runtime: new FileDocumentRuntime(),
      diagrams: new InlineDiagramLibrary({ source: parsed.mermaidSource }),
    });
  }
}
