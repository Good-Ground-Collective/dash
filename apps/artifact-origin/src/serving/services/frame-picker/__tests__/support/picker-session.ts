import { FramedDocument } from '#src/serving/services/frame-bridge/__tests__/support/framed-document.ts';

const nonce = 'frame-nonce-1234';

const defaultPage = `
  <main>
    <h1 id="title">Quarterly   plan</h1>
    <p>First paragraph</p>
    <p>Second paragraph</p>
    <section>
      <div><span>Deep</span> <span>words</span></div>
    </section>
    <button data-test="save">Save</button>
    <button>Save again</button>
    <a id="go" href="#next">Go</a>
  </main>
`;

/** A framed page with the picker in it, driven the way Dash's parent page drives it. */
export class PickerSession {
  readonly framed = new FramedDocument({ nonce: nonce });

  constructor() {
    this.framed.setBody(defaultPage);
  }

  turnPickerOn(): void {
    this.framed.receive({
      data: { type: 'picker', on: true },
      fromParent: true,
    });
  }

  turnPickerOff(): void {
    this.framed.receive({
      data: { type: 'picker', on: false },
      fromParent: true,
    });
  }

  /** Clicks `selector` and returns the anchor the picker posts for it. */
  async picked(selector: string) {
    this.framed.fire({ selector, type: 'click' });
    await this.framed.settled();
    const message = this.framed.posted
      .filter(({ type }) => type === 'picked')
      .at(-1);
    if (message?.anchor === undefined) {
      throw new Error(`Nothing was picked at ${selector}`);
    }
    return message.anchor;
  }

  /** Picks `selector` in picker mode, then leaves picker mode, as the parent does after a selection. */
  async pickedThenOff(selector: string) {
    this.turnPickerOn();
    const anchor = await this.picked(selector);
    this.turnPickerOff();
    return anchor;
  }

  /** Sends `pins` and returns which numbers the picker says it attached and detached. */
  async resolved(pins: object[]) {
    this.framed.receive({ data: { type: 'pins', pins }, fromParent: true });
    await this.framed.settled();
    const message = this.framed.posted
      .filter(({ type }) => type === 'pins-resolved')
      .at(-1);
    return { attached: message?.attached, detached: message?.detached };
  }

  close(): void {
    this.framed.close();
  }

  static readonly NONCE = nonce;

  /** A pin the parent asks the picker to draw, anchored by `selector` and `textSnippet` alone. */
  static pin(props: { number: number; selector: string; textSnippet: string }) {
    const box = { x: 0, y: 0, width: 1, height: 1 };
    return {
      number: props.number,
      anchor: {
        selector: props.selector,
        textSnippet: props.textSnippet,
        box,
        viewportWidth: 800,
      },
    };
  }
}
