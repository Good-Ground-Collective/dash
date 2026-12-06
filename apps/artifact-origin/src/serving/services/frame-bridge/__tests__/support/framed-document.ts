import { type DOMElement, type DOMWindow, JSDOM } from 'jsdom';
import { z } from 'zod';

import { FileFrameBridge } from '#src/serving/services/frame-bridge/file-frame-bridge.ts';

const bridgeMessageSchema = z.object({
  source: z.string(),
  nonce: z.string(),
  type: z.string(),
  optionLabel: z.string().optional(),
  text: z.string().optional(),
  height: z.number().optional(),
});

const dashApiSchema = z.custom<DashApi>(
  (value) => value !== undefined && value !== null,
);

/** What the bridge posts to the parent. */
export type BridgeMessage = z.infer<typeof bridgeMessageSchema>;

/** What the artifact's own script calls. */
export interface DashApi {
  ready(): void;
  select(optionLabel: string): void;
  comment(text: string): void;
}

/** A document inside an iframe of a parent page, with the bridge installed in it as the wrapper would, and the messages it posts to the parent kept. */
export class FramedDocument {
  readonly posted: BridgeMessage[] = [];
  readonly frame: DOMWindow;
  private readonly parent: DOMWindow;
  private readonly resizeCallbacks: (() => void)[] = [];
  private height = 120;

  constructor(props: { nonce: string }) {
    const dom = new JSDOM('<!doctype html><iframe></iframe>', {
      runScripts: 'outside-only',
    });
    this.parent = dom.window;
    const frame = this.parent.document.querySelector('iframe')?.contentWindow;
    if (frame === null || frame === undefined) {
      throw new Error('jsdom made no window for the iframe');
    }
    this.frame = frame;
    this.parent.addEventListener('message', (event) => {
      this.posted.push(bridgeMessageSchema.parse(event.data));
    });
    this.manualResizeObserver();
    this.frame.eval(new FileFrameBridge().script({ nonce: props.nonce }));
  }

  get dash(): DashApi {
    return dashApiSchema.parse(this.frame.eval('window.dash'));
  }

  get root(): DOMElement {
    return this.frame.document.documentElement;
  }

  /** Changes the document's height and tells the bridge's observer. */
  resizeTo(height: number): void {
    this.height = height;
    for (const callback of this.resizeCallbacks) {
      callback();
    }
  }

  /** Delivers `data` to the frame as a message from its parent, or from no known window when `fromParent` is false. */
  receive(props: { data: object; fromParent: boolean }): void {
    const source = props.fromParent ? ', source: window.parent' : '';
    this.frame.eval(
      `window.dispatchEvent(new MessageEvent('message', { data: ${JSON.stringify(props.data)}${source} }))`,
    );
  }

  /** Lets the parent page's message events fire. */
  async settled(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  close(): void {
    this.frame.close();
    this.parent.close();
  }

  private manualResizeObserver(): void {
    const callbacks = this.resizeCallbacks;
    Object.defineProperty(this.frame, 'ResizeObserver', {
      value: class {
        constructor(callback: () => void) {
          callbacks.push(callback);
        }

        observe(): void {}
      },
    });
    Object.defineProperty(this.root, 'getBoundingClientRect', {
      value: () => ({ height: this.height }),
    });
  }
}
