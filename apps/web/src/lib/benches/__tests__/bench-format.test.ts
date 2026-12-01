import { describe, expect, it } from 'vitest';
import { BenchFormat } from '#lib/benches/bench-format.ts';

describe('BenchFormat', () => {
  it.each([
    [0, '0 B'],
    [512, '512 B'],
    [1536, '1.5 KB'],
    [12 * 1024 ** 3, '12 GB'],
    [1.5 * 1024 ** 3, '1.5 GB'],
  ])('words %d bytes as %s', (count, words) => {
    expect(BenchFormat.bytes(count)).toBe(words);
  });

  it('rounds a percentage and never passes 100', () => {
    expect(BenchFormat.percent(41.6)).toBe('42%');
    expect(BenchFormat.percent(130)).toBe('100%');
    expect(BenchFormat.percent(-3)).toBe('0%');
  });

  it('takes a share of a total, and none of nothing', () => {
    expect(BenchFormat.share({ used: 4, total: 16 })).toBe(25);
    expect(BenchFormat.share({ used: 4, total: 0 })).toBe(0);
  });

  it('names the systems Dash knows and passes others through', () => {
    expect(
      BenchFormat.operatingSystem({ name: 'darwin', version: '15.1' }),
    ).toBe('macOS 15.1');
    expect(
      BenchFormat.operatingSystem({ name: 'freebsd', version: '14' }),
    ).toBe('freebsd 14');
  });
});
