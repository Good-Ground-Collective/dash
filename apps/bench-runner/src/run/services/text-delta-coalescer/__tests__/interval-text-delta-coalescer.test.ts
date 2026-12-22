import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IntervalTextDeltaCoalescer } from '#src/run/services/text-delta-coalescer/interval-text-delta-coalescer.ts';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('IntervalTextDeltaCoalescer', () => {
  it('emits everything buffered in one call per interval', () => {
    const emitted: string[] = [];
    const coalescer = new IntervalTextDeltaCoalescer({
      intervalMs: 150,
      emit: (text) => emitted.push(text),
    });

    coalescer.add('He');
    vi.advanceTimersByTime(100);
    coalescer.add('llo');
    vi.advanceTimersByTime(49);
    expect(emitted).toEqual([]);
    vi.advanceTimersByTime(1);
    coalescer.add(' world');
    vi.advanceTimersByTime(150);

    expect(emitted).toEqual(['Hello', ' world']);
  });

  it('drops what is buffered on discard', () => {
    const emitted: string[] = [];
    const coalescer = new IntervalTextDeltaCoalescer({
      intervalMs: 150,
      emit: (text) => emitted.push(text),
    });

    coalescer.add('gone');
    coalescer.discard();
    vi.advanceTimersByTime(1000);

    expect(emitted).toEqual([]);
  });
});
