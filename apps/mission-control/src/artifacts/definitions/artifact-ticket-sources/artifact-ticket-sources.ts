import type { ArtifactVersionRecord } from '#src/artifacts/contracts/artifact-records.ts';

/** What an artifact is shown as: the ticket and the time of its newest accepted version. */
export interface ArtifactTicketSource {
  /** As written, not yet brought to a `TicketRef`. */
  ticket: string | null;
  /** When that version was recorded. */
  orderedAt: Date;
}

/** Where an artifact's ticket and place in the order come from. A pending or rejected version is not shown, so it neither names the ticket nor moves the artifact. */
export class ArtifactTicketSources {
  /** The source from the highest accepted version: its own `links.ticket`, or when it names none the ticket of the artifact's question. Null when no version is accepted. */
  static of(props: {
    versions: readonly Pick<
      ArtifactVersionRecord,
      'status' | 'version' | 'links' | 'createdAt'
    >[];
    questionTicket: string | null;
  }): ArtifactTicketSource | null {
    const newest = props.versions
      .filter(({ status }) => status === 'accepted')
      .toSorted((left, right) => right.version - left.version)[0];
    return newest === undefined
      ? null
      : {
          ticket: newest.links?.ticket ?? props.questionTicket,
          orderedAt: newest.createdAt,
        };
  }
}
