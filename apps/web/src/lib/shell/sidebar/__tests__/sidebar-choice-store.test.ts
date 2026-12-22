import { afterEach, describe, expect, it, vi } from 'vitest';
import { sidebarChoiceStore } from '#lib/shell/sidebar/sidebar-choice-store.ts';

class FakeJar {
  readonly written: string[] = [];
  blocked = false;

  set cookie(value: string) {
    if (this.blocked) throw new DOMException('blocked', 'SecurityError');
    this.written.push(value);
  }
}

describe('SidebarChoiceStore', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['http:', ''],
    ['https:', '; secure'],
  ])('writes the choice for every page over %s', (protocol, suffix) => {
    const jar = new FakeJar();
    vi.stubGlobal('document', jar);
    vi.stubGlobal('location', { protocol });

    sidebarChoiceStore.write('expanded');

    expect(jar.written).toEqual([
      `dash-sidebar=expanded; path=/; max-age=34560000; samesite=lax${suffix}`,
    ]);
  });

  it('lets a blocked cookie jar pass', () => {
    const jar = new FakeJar();
    jar.blocked = true;
    vi.stubGlobal('document', jar);
    vi.stubGlobal('location', { protocol: 'https:' });

    expect(() => {
      sidebarChoiceStore.write('collapsed');
    }).not.toThrow();
  });
});
