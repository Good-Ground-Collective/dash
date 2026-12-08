import { z } from 'zod';

import type { FrameQuery } from '#src/serving/contracts/frame-request.ts';
import type { DiagramLibrary } from '#src/serving/services/diagram-library/diagram-library.ts';
import type { DocumentRuntime } from '#src/serving/services/document-runtime/document-runtime.ts';
import type { FrameBridge } from '#src/serving/services/frame-bridge/frame-bridge.ts';
import type { FrameWrapper } from '#src/serving/services/frame-wrapping/frame-wrapper.ts';
import type { FramePicker } from '#src/serving/services/frame-picker/frame-picker.ts';
import type { FrameTextAnchors } from '#src/serving/services/frame-text-anchors/frame-text-anchors.ts';
import { HtmlHeadInjection } from '#src/serving/services/frame-wrapping/html-head-injection.ts';
import type { MarkdownRenderer } from '#src/serving/services/markdown-rendering/markdown-renderer.ts';

const kitFrameWrapperPropsSchema = z.object({
  kitCss: z
    .string()
    .min(1)
    .refine((css) => !/<\/style/iu.test(css), {
      message: 'The kit would end its own <style> element',
    })
    .describe('The kit, `dash-artifact.css`, inlined into every frame.'),
  bridge: z.custom<FrameBridge>(),
  picker: z.custom<FramePicker>(),
  textAnchors: z.custom<FrameTextAnchors>(),
  markdown: z.custom<MarkdownRenderer>(),
  runtime: z.custom<DocumentRuntime>(),
  diagrams: z.custom<DiagramLibrary>(),
});

/** Inlines the kit stylesheet, the bridge script and the picker script, which are Dash's own, ahead of anything the artifact brings. Markdown and Mermaid arrive as pages Dash writes: the text is converted here, on the origin, and drawn by Dash's own scripts, so untrusted text never reaches Dash's pages. */
export class KitFrameWrapper implements FrameWrapper {
  private readonly kitCss: string;
  private readonly bridge: FrameBridge;
  private readonly picker: FramePicker;
  private readonly textAnchors: FrameTextAnchors;
  private readonly markdownRenderer: MarkdownRenderer;
  private readonly runtime: DocumentRuntime;
  private readonly diagrams: DiagramLibrary;

  constructor(props: z.input<typeof kitFrameWrapperPropsSchema>) {
    const parsed = kitFrameWrapperPropsSchema.parse(props);
    this.kitCss = parsed.kitCss;
    this.bridge = parsed.bridge;
    this.picker = parsed.picker;
    this.textAnchors = parsed.textAnchors;
    this.markdownRenderer = parsed.markdown;
    this.runtime = parsed.runtime;
    this.diagrams = parsed.diagrams;
  }

  html(props: { html: string; frame: FrameQuery }): string {
    return HtmlHeadInjection.apply({
      html: props.html,
      attributes: KitFrameWrapper.attributes(props.frame),
      prelude: this.prelude(props.frame),
    });
  }

  markdown(props: { markdown: string; frame: FrameQuery }): string {
    const rendered = this.markdownRenderer.render({ markdown: props.markdown });
    return this.page({
      frame: props.frame,
      body: `<main class="dash-prose">${rendered.html}</main>`,
      withDiagrams: rendered.hasDiagrams,
    });
  }

  document(props: { markdown: string; frame: FrameQuery }): string {
    const rendered = this.markdownRenderer.render({
      markdown: props.markdown,
      sourceLines: true,
    });
    return this.page({
      frame: props.frame,
      body: `<main class="dash-prose dash-reading">${rendered.html}</main>`,
      withDiagrams: rendered.hasDiagrams,
      withTextAnchors: true,
    });
  }

  mermaid(props: { diagram: string; frame: FrameQuery }): string {
    const source = KitFrameWrapper.escapeText(props.diagram);
    return this.page({
      frame: props.frame,
      body: `<main class="dash-prose dash-diagram-page"><figure class="dash-diagram"><pre class="mermaid">${source}</pre></figure></main>`,
      withDiagrams: true,
    });
  }

  image(props: {
    bytes: Uint8Array;
    mediaType: string;
    frame: FrameQuery;
  }): string {
    const source = `data:${props.mediaType};base64,${Buffer.from(props.bytes).toString('base64')}`;
    return [
      '<!doctype html>',
      `<html ${KitFrameWrapper.attributes(props.frame)}>`,
      `<head><meta charset="utf-8">${this.prelude(props.frame)}`,
      '<style>html,body{margin:0}img{display:block;max-width:none}</style></head>',
      `<body><img alt="" src="${source}"></body>`,
      '</html>',
    ].join('');
  }

  private page(props: {
    frame: FrameQuery;
    body: string;
    withDiagrams: boolean;
    withTextAnchors?: boolean;
  }): string {
    const library = props.withDiagrams ? this.diagrams.markup() : '';
    const anchors =
      props.withTextAnchors === true
        ? `<script>${this.textAnchors.script({ nonce: props.frame.nonce })}</script>`
        : '';
    return [
      '<!doctype html>',
      `<html lang="en" ${KitFrameWrapper.attributes(props.frame)}>`,
      '<head><meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      `${this.prelude(props.frame)}</head>`,
      `<body class="dash-document">${props.body}${library}`,
      `<script>${this.runtime.script()}</script>${anchors}</body>`,
      '</html>',
    ].join('');
  }

  private prelude(frame: FrameQuery): string {
    return `<style>${this.kitCss}</style><script>${this.bridge.script({ nonce: frame.nonce })}</script><script>${this.picker.script({ nonce: frame.nonce })}</script>`;
  }

  private static attributes(frame: FrameQuery): string {
    const width = frame.width === null ? '' : ` data-width="${frame.width}"`;
    return `data-theme="${frame.theme}" data-mode="${frame.mode}"${width}`;
  }

  private static escapeText(text: string): string {
    return text
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;');
  }
}
