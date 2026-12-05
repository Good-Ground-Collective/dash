import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserSendHaptic } from '#lib/questions/answering/sending/browser-send-haptic.ts';

class FakeDocument {
  readonly attached: FakeLabel[] = [];
  clickFailure: Error | null = null;
  readonly body = {
    appendChild: (label: FakeLabel): void => void this.attached.push(label),
  };

  createElement = (tag: string): FakeLabel =>
    new FakeLabel({ owner: this, tag });
}

class FakeLabel {
  readonly style = { cssText: '' };
  readonly attributes = new Map<string, string>();
  readonly children: FakeLabel[] = [];
  type = '';
  clicks = 0;

  readonly owner: FakeDocument;
  readonly tag: string;

  constructor(props: { owner: FakeDocument; tag: string }) {
    this.owner = props.owner;
    this.tag = props.tag;
  }

  setAttribute = (name: string, value: string): void =>
    void this.attributes.set(name, value);
  appendChild = (child: FakeLabel): void => void this.children.push(child);
  click = (): void => {
    this.clicks += 1;
    if (this.owner.clickFailure !== null) throw this.owner.clickFailure;
  };
  remove = (): void => {
    const index = this.owner.attached.indexOf(this);
    if (index >= 0) this.owner.attached.splice(index, 1);
  };
}

describe('BrowserSendHaptic', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('vibrates once where the Vibration API exists and skips the switch', () => {
    const vibrate = vi.fn(() => true);
    const document = new FakeDocument();
    vi.stubGlobal('navigator', { vibrate });
    vi.stubGlobal('document', document);

    new BrowserSendHaptic().confirmSent();

    expect(vibrate).toHaveBeenCalledOnce();
    expect(document.attached).toHaveLength(0);
  });

  it('falls back to a hidden switch click and removes it afterwards', () => {
    const document = new FakeDocument();
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('document', document);
    const created: FakeLabel[] = [];
    const create = document.createElement;
    document.createElement = (tag) => {
      const element = create(tag);
      created.push(element);
      return element;
    };

    new BrowserSendHaptic().confirmSent();

    const [label, input] = created;
    expect(label?.tag).toBe('label');
    expect(label?.clicks).toBe(1);
    expect(input?.type).toBe('checkbox');
    expect(input?.attributes.has('switch')).toBe(true);
    expect(document.attached).toHaveLength(0);
  });

  it('never throws and still cleans up when the click fails', () => {
    const document = new FakeDocument();
    document.clickFailure = new Error('blocked');
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('document', document);

    expect(() => new BrowserSendHaptic().confirmSent()).not.toThrow();
    expect(document.attached).toHaveLength(0);
  });

  it('does nothing outside a browser', () => {
    vi.stubGlobal('navigator', undefined);
    vi.stubGlobal('document', undefined);

    expect(() => new BrowserSendHaptic().confirmSent()).not.toThrow();
  });
});
