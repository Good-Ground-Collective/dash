import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { BrowserStoredList } from '#lib/browser-storage/browser-stored-list.ts';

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

class Scenario {
  readonly area = new FakeArea();
  readonly list = new BrowserStoredList({ key: 'k', item: z.string() });

  constructor() {
    vi.stubGlobal('localStorage', this.area);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('BrowserStoredList', () => {
  it('round-trips a list', () => {
    const { list } = new Scenario();
    list.write(['a', 'b']);
    expect(list.read()).toEqual(['a', 'b']);
  });

  it('reads an empty list when nothing is stored', () => {
    expect(new Scenario().list.read()).toEqual([]);
  });

  it('reads an empty list for invalid JSON', () => {
    const scenario = new Scenario();
    scenario.area.items.set('k', '{nope');
    expect(scenario.list.read()).toEqual([]);
  });

  it('reads an empty list when stored items fail the item schema', () => {
    const scenario = new Scenario();
    scenario.area.items.set('k', '["a",1]');
    expect(scenario.list.read()).toEqual([]);
  });

  it('drops a write and reads empty when storage is blocked', () => {
    const scenario = new Scenario();
    scenario.area.blocked = true;
    expect(() => scenario.list.write(['a'])).not.toThrow();
    expect(scenario.list.read()).toEqual([]);
  });
});
