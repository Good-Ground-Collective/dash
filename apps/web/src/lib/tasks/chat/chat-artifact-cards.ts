import type {
  ArtifactLibraryDetail,
  ArtifactLibraryItem,
} from '#lib/api/artifacts/artifact-library-contracts.ts';
import { ArtifactsWording } from '#lib/artifacts/artifacts-wording.ts';

/** One artifact the chat's agent published, as the chat draws it. */
export interface ChatArtifactCard {
  id: string;
  title: string;
  kind: ArtifactLibraryItem['kind'];
  /** “juniper · v2”. */
  meta: string;
  thumbnailUrl: string | null;
  /** Where it opens when it doesn't open in the sheet: Studio on its open question when it has one, else its own page under Artifacts. */
  href: string;
  questionId: string | null;
  variantKey: string;
  /** The widths its newest version declares; one with only `wide` can't open in a phone's sheet. */
  widths: ArtifactLibraryItem['widths'];
  /** When the artifact was first published, which is where it sits in the transcript. A revision does not move it. */
  publishedAt: Date;
}

/** How a published artifact becomes a card in the chat. */
export class ChatArtifactCards {
  /** The card for `item`. `detail` says which question shows it, which variant opens first and when it was first published, and is `null` while that is not known, which sends the card to the artifact's own page and leaves it at `publishedAt`, where it was last known to sit, or else at its newest version's time. */
  static of(props: {
    item: ArtifactLibraryItem;
    detail: ArtifactLibraryDetail | null;
    publishedAt?: Date | undefined;
  }): ChatArtifactCard {
    const { item, detail } = props;
    const questionId = detail?.openQuestionId ?? null;
    const newest = detail?.versions.at(-1);
    const artifactId = encodeURIComponent(item.artifactId);
    return {
      id: item.artifactId,
      title: item.title,
      kind: item.kind,
      meta: [item.agent, ArtifactsWording.version(item.version)]
        .filter((part) => part !== undefined)
        .join(' · '),
      thumbnailUrl: item.thumbnails.compact ?? item.thumbnails.wide ?? null,
      href:
        questionId === null
          ? `/artifacts/${artifactId}`
          : `/questions/${encodeURIComponent(questionId)}?artifact=${artifactId}`,
      questionId,
      variantKey: newest?.variants[0]?.key ?? 'a',
      widths: item.widths,
      publishedAt:
        detail?.versions[0]?.reportedAt ?? props.publishedAt ?? item.reportedAt,
    };
  }
}
