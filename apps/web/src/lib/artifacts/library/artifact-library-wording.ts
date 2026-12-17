import type { ArtifactLibraryItem } from '#lib/api/artifacts/artifact-library-contracts.ts';

type ArtifactKind = ArtifactLibraryItem['kind'];

const minute = 60_000;
const hour = 60 * minute;
const day = 24 * hour;

const kindLabels = {
  html: 'HTML',
  image: 'Image',
  markdown: 'Markdown',
  document: 'Document',
  mermaid: 'Diagram',
} satisfies Record<ArtifactKind, string>;

/** The words the Artifacts list and an artifact's page show. */
export class ArtifactLibraryWording {
  static readonly HEADING = 'Artifacts';
  static readonly INTRO =
    'Everything your agents have published, newest first.';
  static readonly ALL_KINDS = 'All kinds';
  static readonly KIND_LABEL = 'Kind';
  static readonly SEARCH_LABEL = 'Search by title';
  static readonly SEARCH = 'Search';
  static readonly CLEAR = 'Clear filters';
  static readonly EMPTY =
    'Nothing published yet. When an agent publishes an artifact, it shows here.';
  static readonly EMPTY_FILTERED = 'No artifact matches. Try another search.';
  static readonly FAILED =
    'Mission Control could not send your artifacts. Try again in a moment.';
  static readonly LOAD_MORE = 'Load more';
  static readonly LOADING_MORE = 'Loading…';
  static readonly LOAD_MORE_FAILED =
    'The next artifacts could not be loaded. Try again.';
  static readonly BACK = 'Artifacts';
  static readonly PAGE_FAILED =
    'Mission Control could not send this artifact. Try again in a moment.';
  static readonly NOT_FOUND = 'That artifact isn’t yours, or it’s gone.';
  static readonly COMMENTS = 'Comments';
  static readonly OPEN_QUESTION = 'Open the question it is shown with';
  static readonly NO_PREVIEW = 'No preview';
  static readonly VARIANT_LABEL = 'Variant';

  /** “Image”, “Document”. */
  static kind(kind: ArtifactKind): string {
    return kindLabels[kind];
  }

  /** “just now”, “4m ago”, “3h ago” or “2d ago”. */
  static ago(props: { at: Date; now: Date }): string {
    const elapsed = Math.max(0, props.now.getTime() - props.at.getTime());
    if (elapsed < minute) return 'just now';
    if (elapsed < hour) return `${Math.floor(elapsed / minute)}m ago`;
    if (elapsed < day) return `${Math.floor(elapsed / hour)}h ago`;
    return `${Math.floor(elapsed / day)}d ago`;
  }

  /** “Open Settings page”, the name of a row's link. */
  static open(title: string): string {
    return `Open ${title}`;
  }

  /** “juniper · acme/app#11 · 3h ago”, leaving out what the artifact does not name. */
  static byline(props: {
    agent: string | undefined;
    ticket: string | undefined;
    at: Date;
    now: Date;
  }): string {
    return [
      props.agent,
      props.ticket,
      ArtifactLibraryWording.ago({ at: props.at, now: props.now }),
    ]
      .filter((part): part is string => part !== undefined && part !== '')
      .join(' · ');
  }
}
