import { afterEach, describe, expect, it, vi } from 'vitest';
import { ArtifactSeenWatches } from '#lib/needs-you/seen/artifact-seen-watches.ts';
import type { ArtifactToLookAtNeedsYouItem } from '#lib/needs-you/needs-you-contracts.ts';
import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';

afterEach(() => {
  vi.restoreAllMocks();
});

const artifactId = 'f0000000-0000-4000-8000-000000000009';
const card = SampleNeedsYouItems.artifactToLookAt({
  id: 'aaaaaaaa-0000-4000-8000-000000000041',
  openedAt: '2026-11-27T12:05:00.000Z',
  artifactId,
});
const otherCard = SampleNeedsYouItems.artifactToLookAt({
  id: 'aaaaaaaa-0000-4000-8000-000000000042',
  openedAt: '2026-11-27T12:06:00.000Z',
  artifactId: 'f0000000-0000-4000-8000-000000000010',
});
const question = SampleNeedsYouItems.open({
  id: 'aaaaaaaa-0000-4000-8000-000000000001',
  openedAt: '2026-11-27T12:00:00.000Z',
});

class Requests {
  readonly ids: string[] = [];
  failure: Error | null = null;

  readonly dismiss = async (
    item: ArtifactToLookAtNeedsYouItem,
  ): Promise<void> => {
    this.ids.push(item.id);
    if (this.failure !== null) throw this.failure;
  };

  watches(): ArtifactSeenWatches {
    return new ArtifactSeenWatches({ dismiss: this.dismiss });
  }
}

describe('ArtifactSeenWatches', () => {
  it('asks at once for the card of the artifact the list already holds, and for no other', () => {
    const requests = new Requests();

    requests
      .watches()
      .watch({ artifactId, items: [question, otherCard, card] });

    expect(requests.ids).toEqual([card.id]);
  });

  it('asks for a card the list receives while the watch lasts, once however often the list changes', () => {
    const requests = new Requests();
    const watches = requests.watches();
    watches.watch({ artifactId, items: [question] });

    watches.listChanged([question, card]);
    watches.listChanged([question, card]);

    expect(requests.ids).toEqual([card.id]);
  });

  it('asks for nothing after the watch ended', () => {
    const requests = new Requests();
    const watches = requests.watches();
    const stop = watches.watch({ artifactId, items: [] });

    stop();
    watches.listChanged([card]);

    expect(requests.ids).toEqual([]);
  });

  it('logs a failed request once and does not ask again for that card', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const requests = new Requests();
    requests.failure = new Error('Mission Control is down');
    const watches = requests.watches();
    watches.watch({ artifactId, items: [] });

    watches.listChanged([card]);
    await Promise.resolve();
    watches.listChanged([card, question]);
    await Promise.resolve();

    expect(requests.ids).toEqual([card.id]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      'Mission Control did not mark the artifact as seen: Error: Mission Control is down',
    );
  });

  it('asks again for the same card when a later watch starts', () => {
    const requests = new Requests();
    const watches = requests.watches();

    watches.watch({ artifactId, items: [card] })();
    watches.watch({ artifactId, items: [card] });

    expect(requests.ids).toEqual([card.id, card.id]);
  });
});
