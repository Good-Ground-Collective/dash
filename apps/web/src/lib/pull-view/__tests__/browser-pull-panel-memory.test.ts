import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserPullPanelMemory } from '#lib/pull-view/browser-pull-panel-memory.ts';

class FakeArea {
  readonly items = new Map<string, string>();
  blocked = false;

  getItem(key: string): string | null {
    if (this.blocked) throw new DOMException('blocked', 'SecurityError');
    return this.items.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.blocked) throw new DOMException('full', 'QuotaExceededError');
    this.items.set(key, value);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BrowserPullPanelMemory', () => {
  it('starts with nothing collapsed and no pull request opened', () => {
    vi.stubGlobal('localStorage', new FakeArea());
    const memory = new BrowserPullPanelMemory();

    expect(memory.collapsedPanels()).toEqual([]);
    expect(memory.hasOpened('PR_1')).toBe(false);
  });

  it('remembers a collapsed panel until it is expanded again', () => {
    vi.stubGlobal('localStorage', new FakeArea());
    const memory = new BrowserPullPanelMemory();

    memory.setCollapsed({ panel: 'conversation', collapsed: true });
    memory.setCollapsed({ panel: 'checks', collapsed: true });
    expect(new BrowserPullPanelMemory().collapsedPanels()).toEqual([
      'conversation',
      'checks',
    ]);

    memory.setCollapsed({ panel: 'conversation', collapsed: false });
    expect(memory.collapsedPanels()).toEqual(['checks']);
  });

  it('remembers which pull requests were opened, keeping the most recent 500', () => {
    vi.stubGlobal('localStorage', new FakeArea());
    const memory = new BrowserPullPanelMemory();

    for (let index = 0; index < 502; index += 1) {
      memory.markOpened(`PR_${String(index)}`);
    }

    expect(memory.hasOpened('PR_501')).toBe(true);
    expect(memory.hasOpened('PR_2')).toBe(true);
    expect(memory.hasOpened('PR_1')).toBe(false);
  });

  it('treats stored values it cannot read as nothing remembered', () => {
    for (const raw of ['{not json', '{"a":1}', '[1,2]', '["nonsense"]']) {
      const storage = new FakeArea();
      storage.setItem('dash.pull-view.collapsed-panels', raw);
      storage.setItem('dash.pull-view.opened-pulls', raw);
      vi.stubGlobal('localStorage', storage);
      const memory = new BrowserPullPanelMemory();

      expect(memory.collapsedPanels()).toEqual([]);
      expect(memory.hasOpened('PR_1')).toBe(false);
    }
  });

  it('keeps working when storage refuses reads and writes', () => {
    const storage = new FakeArea();
    storage.blocked = true;
    vi.stubGlobal('localStorage', storage);
    const memory = new BrowserPullPanelMemory();

    expect(() => {
      memory.setCollapsed({ panel: 'checks', collapsed: true });
      memory.markOpened('PR_1');
    }).not.toThrow();
    expect(memory.collapsedPanels()).toEqual([]);
    expect(memory.hasOpened('PR_1')).toBe(false);
  });
});
