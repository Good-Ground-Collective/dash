import { z } from 'zod';

import type { FrameQuery } from '#src/serving/contracts/frame-request.ts';
import type { FrameBridge } from '#src/serving/services/frame-bridge/frame-bridge.ts';
import type { FrameWrapper } from '#src/serving/services/frame-wrapping/frame-wrapper.ts';
import type { FramePicker } from '#src/serving/services/frame-picker/frame-picker.ts';
import { HtmlHeadInjection } from '#src/serving/services/frame-wrapping/html-head-injection.ts';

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
});

/** Inlines the kit stylesheet, the bridge script and the picker script, which are Dash's own, ahead of anything the artifact brings. */
export class KitFrameWrapper implements FrameWrapper {
  private readonly kitCss: string;
  private readonly bridge: FrameBridge;
  private readonly picker: FramePicker;

  constructor(props: z.input<typeof kitFrameWrapperPropsSchema>) {
    const parsed = kitFrameWrapperPropsSchema.parse(props);
    this.kitCss = parsed.kitCss;
    this.bridge = parsed.bridge;
    this.picker = parsed.picker;
  }

  html(props: { html: string; frame: FrameQuery }): string {
    return HtmlHeadInjection.apply({
      html: props.html,
      attributes: KitFrameWrapper.attributes(props.frame),
      prelude: this.prelude(props.frame),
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

  private prelude(frame: FrameQuery): string {
    return `<style>${this.kitCss}</style><script>${this.bridge.script({ nonce: frame.nonce })}</script><script>${this.picker.script({ nonce: frame.nonce })}</script>`;
  }

  private static attributes(frame: FrameQuery): string {
    const width = frame.width === null ? '' : ` data-width="${frame.width}"`;
    return `data-theme="${frame.theme}" data-mode="${frame.mode}"${width}`;
  }
}
