import { describe, expect, it } from 'vitest';
import { ObjectiveTabs } from '#lib/objectives/tabs/objective-tabs.ts';

class Address {
  static at(search: string): URL {
    return new URL(`https://dash.test/objectives/PVT_launch${search}`);
  }
}

describe('ObjectiveTabs.of', () => {
  it.each(['', '?tab=', '?tab=board', '?tab=Work'])(
    'shows Overview for “%s”',
    (search) => {
      expect(ObjectiveTabs.of(Address.at(search))).toBe('overview');
    },
  );

  it.each(ObjectiveTabs.KEYS)('shows the %s tab when named', (key) => {
    expect(ObjectiveTabs.of(Address.at(`?tab=${key}`))).toBe(key);
  });
});

describe('ObjectiveTabs.links', () => {
  it('links every tab, keeping the other choices and marking the current one', () => {
    const links = ObjectiveTabs.links({
      url: Address.at('?area=prompt&tab=notes'),
      counts: { work: 3, notes: 0 },
    });

    expect(links.map(({ label }) => label)).toEqual([
      'Overview',
      'Mission',
      'Work',
      'Artifacts',
      'Notes',
    ]);
    expect(links.map(({ href }) => href)).toEqual(
      ObjectiveTabs.KEYS.map(
        (key) => `/objectives/PVT_launch?area=prompt&tab=${key}`,
      ),
    );
    expect(links.map(({ count }) => count)).toEqual([
      undefined,
      undefined,
      3,
      undefined,
      0,
    ]);
    expect(links.filter(({ current }) => current)).toEqual([
      expect.objectContaining({ key: 'notes' }),
    ]);
  });

  it('keeps the open research box on the Work link alone', () => {
    const links = ObjectiveTabs.links({
      url: Address.at('?tab=work&ask=research'),
      counts: {},
    });

    expect(links.map(({ href }) => href)).toEqual([
      '/objectives/PVT_launch?tab=overview',
      '/objectives/PVT_launch?tab=mission',
      '/objectives/PVT_launch?tab=work&ask=research',
      '/objectives/PVT_launch?tab=artifacts',
      '/objectives/PVT_launch?tab=notes',
    ]);
  });

  it('drops the form action left in the address by a post without JavaScript', () => {
    const [overview] = ObjectiveTabs.links({
      url: Address.at('?tab=mission&%2FstopMission='),
      counts: {},
    });

    expect(overview?.href).toBe('/objectives/PVT_launch?tab=overview');
  });
});

describe('ObjectiveTabs.action', () => {
  it('posts to the tab the form is on', () => {
    expect(
      ObjectiveTabs.action({
        url: Address.at('?tab=mission'),
        name: 'stopMission',
      }),
    ).toBe('?tab=mission&/stopMission');
  });

  it('names Overview when the address names no tab, and replaces an earlier action', () => {
    expect(
      ObjectiveTabs.action({
        url: Address.at('?%2FpauseMission='),
        name: 'resumeMission',
      }),
    ).toBe('?tab=overview&/resumeMission');
  });
});
