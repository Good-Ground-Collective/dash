declare module 'jsdom' {
  export type EvaluatedValue =
    string | number | boolean | object | null | undefined;

  export interface DOMElement {
    setAttribute(name: string, value: string): void;
    getAttribute(name: string): string | null;
  }

  export interface DOMWindow {
    readonly document: {
      readonly documentElement: DOMElement;
      cookie: string;
      title: string;
      querySelector(
        selector: string,
      ): { contentWindow: DOMWindow | null } | null;
    };
    addEventListener(
      type: 'message',
      listener: (event: { data: EvaluatedValue }) => void,
    ): void;
    eval(script: string): EvaluatedValue;
    close(): void;
  }

  /** The part of jsdom the bridge tests use, typed here because the package ships no types and `@types/jsdom` would pull a second undici into every package's types. */
  export class JSDOM {
    // eslint-disable-next-line preflight/constructor-single-props -- mirrors the constructor jsdom itself defines
    constructor(html: string, options: { runScripts: 'outside-only' });
    readonly window: DOMWindow;
  }
}
