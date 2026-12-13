import { afterEach, describe, expect, it, vi } from 'vitest';
import { CollapsedInitiativesStore } from '#lib/objectives/collapse/collapsed-initiatives-store.ts';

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

class FakeJar {
  readonly written: string[] = [];
  blocked = false;

  set cookie(value: string) {
    if (this.blocked) throw new DOMException('blocked', 'SecurityError');
    this.written.push(value);
  }
}

describe('CollapsedInitiativesStore', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads back what it wrote under the viewer key', () => {
    const storage = new FakeArea();
    vi.stubGlobal('localStorage', storage);
    const store = new CollapsedInitiativesStore({ viewerId: 'u1' });

    store.write(store.read().toggled('I_1'));

    expect(store.read().ids).toEqual(['I_1']);
    expect([...storage.items.keys()]).toEqual([
      'dash:objectives:collapsed-initiatives:u1',
    ]);
  });

  it('keys an unknown viewer as anonymous', () => {
    const storage = new FakeArea();
    vi.stubGlobal('localStorage', storage);

    new CollapsedInitiativesStore().write(
      new CollapsedInitiativesStore().read().toggled('I_1'),
    );

    expect([...storage.items.keys()]).toEqual([
      'dash:objectives:collapsed-initiatives:anonymous',
    ]);
  });

  it('reads nothing collapsed when storage refuses reads and writes', () => {
    const storage = new FakeArea();
    storage.blocked = true;
    vi.stubGlobal('localStorage', storage);
    const store = new CollapsedInitiativesStore({ viewerId: 'u1' });

    expect(() => {
      store.write(store.read().toggled('I_1'));
    }).not.toThrow();
    expect(store.read().ids).toEqual([]);
  });

  it('mirrors the set into a cookie for the server and survives a blocked cookie jar', () => {
    vi.stubGlobal('localStorage', new FakeArea());
    const jar = new FakeJar();
    vi.stubGlobal('document', jar);
    const store = new CollapsedInitiativesStore({ viewerId: 'u1' });

    store.write(store.read().toggled('I_1'));

    expect(jar.written).toHaveLength(1);
    expect(jar.written[0]).toContain('dash-collapsed-initiatives=');
    expect(jar.written[0]).toContain('samesite=lax');

    jar.blocked = true;
    expect(() => store.write(store.read())).not.toThrow();
  });
});
