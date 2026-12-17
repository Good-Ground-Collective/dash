import { agentArtifactKinds } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

const kindSchema = z.enum(agentArtifactKinds);

/** What the list is narrowed to, as the address says it: `?kind=document&query=login`. */
export interface ArtifactLibraryFilterState {
  /** `null` for every kind. */
  kind: z.infer<typeof kindSchema> | null;
  /** Text the title must contain, `''` for none. */
  query: string;
}

/** Reads the list's filter from an address. A kind this app does not know and a search of nothing narrow nothing. */
export class ArtifactLibraryFilter {
  static readonly MAX_QUERY = 200;
  static readonly KINDS = agentArtifactKinds;

  static of(url: URL): ArtifactLibraryFilterState {
    const kind = kindSchema.safeParse(url.searchParams.get('kind'));
    const query = (url.searchParams.get('query') ?? '')
      .replaceAll('\u0000', '')
      .trim()
      .slice(0, ArtifactLibraryFilter.MAX_QUERY);
    return { kind: kind.success ? kind.data : null, query };
  }

  /** Whether the filter narrows anything. */
  static narrows(filter: ArtifactLibraryFilterState): boolean {
    return filter.kind !== null || filter.query !== '';
  }
}
