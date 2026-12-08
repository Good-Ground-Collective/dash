import {
  type DOMElement,
  type DOMWindow,
  type EvaluatedValue,
  JSDOM,
} from 'jsdom';
import { z } from 'zod';

import { FileFrameBridge } from '#src/serving/services/frame-bridge/file-frame-bridge.ts';
import { FileFramePicker } from '#src/serving/services/frame-picker/file-frame-picker.ts';

const anchorSchema = z.object({
  selector: z.string(),
  textSnippet: z.string(),
  box: z.object({
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
  }),
  viewportWidth: z.number(),
});

const textAnchorSchema = z.object({
  quote: z.string(),
  prefix: z.string(),
  suffix: z.string(),
  sourceLines: z.object({ start: z.number(), end: z.number() }),
});

const bridgeMessageSchema = z.object({
  source: z.string(),
  nonce: z.string(),
  type: z.string(),
  optionLabel: z.string().optional(),
  text: z.string().optional(),
  height: z.number().optional(),
  anchor: anchorSchema.optional(),
  textAnchor: textAnchorSchema.optional(),
  box: z
    .object({
      x: z.number(),
      y: z.number(),
      width: z.number(),
      height: z.number(),
    })
    .optional(),
  number: z.number().optional(),
  key: z.string().optional(),
  attached: z.array(z.number()).optional(),
  detached: z.array(z.number()).optional(),
});

const dashApiSchema = z.custom<DashApi>(
  (value) => value !== undefined && value !== null,
);

/** What the bridge and the picker post to the parent. */
export type BridgeMessage = z.infer<typeof bridgeMessageSchema>;

/** What the artifact's own script calls. */
export interface DashApi {
  ready(): void;
  select(optionLabel: string): void;
  comment(text: string): void;
}

/** A document inside an iframe of a parent page, with the bridge and the picker installed in it as the wrapper would, and the messages it posts to the parent kept. */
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
    this.frame.eval(new FileFramePicker().script({ nonce: props.nonce }));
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

  /** Replaces the frame's body with `html`. */
  setBody(html: string): void {
    this.frame.eval(`document.body.innerHTML = ${JSON.stringify(html)}`);
  }

  /** Runs `script` in the frame and returns its value. */
  run(script: string): EvaluatedValue {
    return this.frame.eval(script);
  }

  /** Dispatches an event of `type` carrying `init`'s fields on the element `selector` finds, and returns whether the page's default action was prevented. */
  fire(props: {
    selector: string;
    type: string;
    init?: Record<string, string | number>;
  }): boolean {
    const result = this.frame.eval(
      `(() => { const event = Object.assign(new Event(${JSON.stringify(props.type)}, { bubbles: true, cancelable: true }), ${JSON.stringify(props.init ?? {})}); document.querySelector(${JSON.stringify(props.selector)}).dispatchEvent(event); return event.defaultPrevented; })()`,
    );
    return result === true;
  }

  /** The numbers on the pins the picker has drawn, in order. */
  pinNumbers(): string[] {
    const numbers = this.frame.eval(
      `Array.from(document.querySelector('dash-frame-overlay').shadowRoot.querySelectorAll('.pin')).map((pin) => pin.textContent)`,
    );
    return z.array(z.string()).parse(numbers);
  }

  /** Clicks the pin numbered `number`. */
  clickPin(number: number): void {
    this.frame.eval(
      `Array.from(document.querySelector('dash-frame-overlay').shadowRoot.querySelectorAll('.pin')).find((pin) => pin.textContent === ${JSON.stringify(String(number))}).click()`,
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
