import type {
  ArtifactToLookAtNeedsYouItem,
  NeedsYouItem,
} from '#lib/needs-you/needs-you-contracts.ts';
import { NeedsYouItemKinds } from '#lib/needs-you/needs-you-item-kinds.ts';

/** One open artifact page, and the cards already asked to clear for it. */
interface Watch {
  readonly artifactId: string;
  readonly requested: Set<string>;
}

/** Marks an artifact as seen for as long as its page is open: each “to look at” card of the artifact, whether the list holds it when the watch starts or receives it later, gets one dismiss request. A request that fails leaves the card listed and is logged, and is not sent again for that watch. A watch is started by a page open in a browser, never by a `load` function. */
export class ArtifactSeenWatches {
  private readonly dismiss: (
    card: ArtifactToLookAtNeedsYouItem,
  ) => Promise<void>;
  private readonly watches = new Set<Watch>();

  constructor(props: {
    dismiss: (card: ArtifactToLookAtNeedsYouItem) => Promise<void>;
  }) {
    this.dismiss = props.dismiss;
  }

  /** Starts watching `artifactId`, asking at once for its cards in `items`. The returned function ends the watch. */
  watch(props: {
    artifactId: string;
    items: readonly NeedsYouItem[];
  }): () => void {
    const watch = {
      artifactId: props.artifactId,
      requested: new Set<string>(),
    };
    this.watches.add(watch);
    this.request({ watch, items: props.items });
    return () => {
      this.watches.delete(watch);
    };
  }

  /** Has each running watch ask for the cards in `items` of its own artifact that this watch hasn't asked for yet. */
  listChanged(items: readonly NeedsYouItem[]): void {
    for (const watch of this.watches) this.request({ watch, items });
  }

  private request(props: {
    watch: Watch;
    items: readonly NeedsYouItem[];
  }): void {
    for (const item of props.items) {
      if (
        !NeedsYouItemKinds.artifactToLookAt(item) ||
        item.artifactId !== props.watch.artifactId ||
        props.watch.requested.has(item.id)
      ) {
        continue;
      }
      props.watch.requested.add(item.id);
      void this.send(item);
    }
  }

  private async send(card: ArtifactToLookAtNeedsYouItem): Promise<void> {
    try {
      await this.dismiss(card);
    } catch (error) {
      console.warn(
        `Mission Control did not mark the artifact as seen: ${String(error)}`,
      );
    }
  }
}
