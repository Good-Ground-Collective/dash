import { type DOMWindow, JSDOM } from 'jsdom';
import { z } from 'zod';

const stringsSchema = z.array(z.string());
const nullableStringsSchema = z.array(z.string().nullable());

/** An HTML document parsed the way a browser would, with scripts only run when a test evaluates them, and answers to what a test asks of it as plain values. */
export class HtmlPage {
  private readonly window: DOMWindow;

  constructor(props: { html: string }) {
    this.window = new JSDOM(props.html, { runScripts: 'outside-only' }).window;
  }

  /** Runs `script` in the page, as its own script would run. */
  run(script: string): void {
    this.window.eval(script);
  }

  /** What `expression` is in the page, after a trip through JSON, as `schema` reads it. */
  json<Value>(props: { expression: string; schema: z.ZodType<Value> }): Value {
    return props.schema.parse(
      JSON.parse(
        z
          .string()
          .parse(this.window.eval(`JSON.stringify(${props.expression})`)),
      ),
    );
  }

  /** How many elements match `selector`. */
  count(selector: string): number {
    return z
      .number()
      .parse(
        this.window.eval(
          `document.querySelectorAll(${JSON.stringify(selector)}).length`,
        ),
      );
  }

  /** The text of each element that matches `selector`, in document order. */
  texts(selector: string): string[] {
    return stringsSchema.parse(
      this.window.eval(
        `[...document.querySelectorAll(${JSON.stringify(selector)})].map((element) => element.textContent)`,
      ),
    );
  }

  /** The value of `name` on each element that matches `selector`, or `null` where it has none. */
  attributes(props: { selector: string; name: string }): (string | null)[] {
    return nullableStringsSchema.parse(
      this.window.eval(
        `[...document.querySelectorAll(${JSON.stringify(props.selector)})].map((element) => element.getAttribute(${JSON.stringify(props.name)}))`,
      ),
    );
  }

  /** The inline style `property` of the first element that matches `selector`. */
  style(props: { selector: string; property: string }): string {
    return z
      .string()
      .parse(
        this.window.eval(
          `document.querySelector(${JSON.stringify(props.selector)}).style.getPropertyValue(${JSON.stringify(props.property)})`,
        ),
      );
  }

  /** Whether clicking the first element that matches `selector` is stopped from doing what a click does, as a page's script would stop it. */
  clickIsPrevented(selector: string): boolean {
    return z.boolean().parse(
      this.window.eval(`(() => {
        const click = new MouseEvent('click', { bubbles: true, cancelable: true });
        document.querySelector(${JSON.stringify(selector)}).dispatchEvent(click);
        return click.defaultPrevented;
      })()`),
    );
  }

  /** Sets `name` on the root element, as the bridge does when the parent changes the theme. */
  setRootAttribute(props: { name: string; value: string }): void {
    this.window.eval(
      `document.documentElement.setAttribute(${JSON.stringify(props.name)}, ${JSON.stringify(props.value)})`,
    );
  }

  close(): void {
    this.window.close();
  }
}
