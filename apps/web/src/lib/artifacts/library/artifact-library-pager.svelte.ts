import { z } from 'zod';
import type {
  ArtifactLibraryItem,
  ArtifactLibraryList,
} from '#lib/api/artifacts/artifact-library-contracts.ts';
import type { ArtifactLibraryReads } from '#lib/api/artifacts/http-artifact-library.ts';
import type { ArtifactLibraryFilterState } from '#lib/artifacts/library/artifact-library-filter.ts';

export const artifactLibraryPagerSveltePropsSchema = z.object({
  initial: z
    .custom<ArtifactLibraryList>()
    .describe('The first page, as the page was rendered with it.'),
  filter: z
    .custom<ArtifactLibraryFilterState>()
    .describe('What every later page is narrowed to, as the first was.'),
  reads: z.custom<ArtifactLibraryReads>(
    (value) => value instanceof Object && 'list' in value,
  ),
});

export type ArtifactLibraryPagerSvelteProps = z.input<
  typeof artifactLibraryPagerSveltePropsSchema
>;

/** The artifacts the list has shown so far, and the way to ask for the next page when the person reaches the end. A page that fails to load leaves what was shown and can be asked for again. Read the properties inside a reactive scope. */
export class ArtifactLibraryPagerSvelte {
  private readonly filter: ArtifactLibraryFilterState;
  private readonly reads: ArtifactLibraryReads;
  private shown = $state.raw<readonly ArtifactLibraryItem[]>([]);
  private cursor = $state<string | null>(null);
  private busy = $state(false);
  private refused = $state(false);

  constructor(props: ArtifactLibraryPagerSvelteProps) {
    const valid = artifactLibraryPagerSveltePropsSchema.parse(props);
    this.filter = valid.filter;
    this.reads = valid.reads;
    this.shown = valid.initial.artifacts;
    this.cursor = valid.initial.next;
  }

  get artifacts(): readonly ArtifactLibraryItem[] {
    return this.shown;
  }

  /** Whether Mission Control has more artifacts after those shown. */
  get hasMore(): boolean {
    return this.cursor !== null;
  }

  get loading(): boolean {
    return this.busy;
  }

  /** Whether the last page asked for could not be loaded. */
  get failed(): boolean {
    return this.refused;
  }

  /** Reads the page after the last one shown and adds it. Asks nothing on the last page or while a page is on its way. */
  async loadMore(): Promise<void> {
    if (this.cursor === null || this.busy) return;
    this.busy = true;
    this.refused = false;

    try {
      const page = await this.reads.list({
        cursor: this.cursor,
        kind: this.filter.kind ?? undefined,
        query: this.filter.query,
      });
      this.shown = [...this.shown, ...page.artifacts];
      this.cursor = page.next;
    } catch {
      this.refused = true;
    } finally {
      this.busy = false;
    }
  }
}
