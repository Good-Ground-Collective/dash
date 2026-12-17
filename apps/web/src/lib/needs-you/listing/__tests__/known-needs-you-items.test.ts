import { afterEach, describe, expect, it, vi } from 'vitest';
import { ZodError } from 'zod';
import {
  type RawNeedsYouItem,
  rawNeedsYouItemSchema,
} from '#lib/needs-you/needs-you-contracts.ts';
import { KnownNeedsYouItems } from '#lib/needs-you/listing/known-needs-you-items.ts';
import { Wire } from '#lib/needs-you/__tests__/support/wire.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

const question = SampleNeedsYouItems.open({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-11-27T12:00:00.000Z',
});
const card = SampleNeedsYouItems.artifactToLookAt({
  id: 'aaaaaaaa-0000-4000-8000-000000000002',
  openedAt: '2026-11-27T12:05:00.000Z',
});

class WireItems {
  static of(item: typeof question | typeof card): RawNeedsYouItem {
    return rawNeedsYouItemSchema.parse(JSON.parse(Wire.frame(item)));
  }
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('KnownNeedsYouItems', () => {
  it('reads every item of a known kind, a card among them', () => {
    const items = KnownNeedsYouItems.of([
      WireItems.of(question),
      WireItems.of(card),
    ]);

    expect(items).toEqual([question, card]);
  });

  it('skips and logs an item of an unknown kind while every other item still shows', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const questionOnWire = WireItems.of(question);
    const cardOnWire = WireItems.of(card);
    const unknown = { id: 'aaaaaaaa-0000-4000-8000-000000000003', kind: 'x' };

    const items = KnownNeedsYouItems.of([
      questionOnWire,
      unknown,
      cardOnWire,
      { ...unknown, kind: 'y' },
    ]);

    expect(items).toEqual([question, card]);
    expect(warn.mock.calls).toEqual([
      ['Skipped a Needs you item of the unknown kind "x"'],
      ['Skipped a Needs you item of the unknown kind "y"'],
    ]);
  });

  it('fails the whole read for an item of a known kind with a malformed body, and logs nothing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const questionOnWire = WireItems.of(question);
    const cardOnWire = WireItems.of(card);
    const brokenCard = { ...cardOnWire, artifactId: 'not-an-id' };

    expect(() => KnownNeedsYouItems.of([questionOnWire, brokenCard])).toThrow(
      ZodError,
    );
    expect(warn).not.toHaveBeenCalled();
  });
});
