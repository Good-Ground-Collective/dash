import { z } from 'zod';

import { artifactPrincipals } from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import type { ArtifactTicketMatch } from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactTickets } from '#src/artifacts/repositories/artifact-tickets/artifact-tickets.ts';
import { TicketRef } from '#src/objectives/definitions/ticket-refs/ticket-ref.ts';

const inMemoryArtifactTicketsPropsSchema = z.object({
  artifacts:
    z.custom<Pick<InMemoryArtifacts, 'all' | 'versions' | 'historiesOf'>>(),
});

/** Artifacts found by their ticket in memory, with the same rules as the Postgres repository. The accounts that report them, and the tickets of their questions, are known as `service_profile` and `agent_question` rows are to it. */
export class InMemoryArtifactTickets implements ArtifactTickets {
  private readonly artifacts: Pick<
    InMemoryArtifacts,
    'all' | 'versions' | 'historiesOf'
  >;
  private readonly questionTickets = new Map<string, string>();
  private readonly reporters = new Map<
    string,
    { ownerUserId: string; name: string }
  >([
    [
      artifactPrincipals.first,
      { ownerUserId: artifactPrincipals.owner, name: 'Agent one' },
    ],
    [
      artifactPrincipals.second,
      { ownerUserId: artifactPrincipals.owner, name: 'Agent two' },
    ],
  ]);

  constructor(props: z.input<typeof inMemoryArtifactTicketsPropsSchema>) {
    this.artifacts = inMemoryArtifactTicketsPropsSchema.parse(props).artifacts;
  }

  /** Makes an account known as `name`, owned by `ownerUserId`. */
  knowReporter(props: {
    principalId: string;
    ownerUserId: string;
    name: string;
  }): void {
    this.reporters.set(props.principalId, {
      ownerUserId: props.ownerUserId,
      name: props.name,
    });
  }

  /** Makes a question known to be about `ticket`. */
  knowQuestionTicket(props: { questionId: string; ticket: string }): void {
    this.questionTickets.set(props.questionId, props.ticket);
  }

  async forTicketRefs(props: {
    ownerUserId: string;
    refs: ReadonlySet<string>;
    limit: number;
  }): Promise<ArtifactTicketMatch[]> {
    const candidates = await this.candidates(props.ownerUserId);
    const matches = TicketRef.matching(candidates, props.refs).slice(
      0,
      props.limit,
    );
    const histories = await this.artifacts.historiesOf(
      matches.map(({ artifact }) => artifact),
    );

    return matches.flatMap(({ ref, reporterName }, index) => {
      const history = histories[index];
      return history === undefined ? [] : [{ history, ref, reporterName }];
    });
  }

  private async candidates(ownerUserId: string) {
    const newestFirst = this.artifacts
      .all()
      .toSorted(
        (left, right) =>
          right.updatedAt.getTime() - left.updatedAt.getTime() ||
          right.id.localeCompare(left.id),
      );
    const candidates = [];
    for (const artifact of newestFirst) {
      const reporter = this.reporters.get(artifact.principalId);
      const versions = await this.artifacts.versions({
        artifactId: artifact.id,
      });
      if (
        reporter?.ownerUserId === ownerUserId &&
        versions.some(({ status }) => status === 'accepted')
      ) {
        candidates.push({
          artifact,
          reporterName: reporter.name,
          ticket:
            artifact.links?.ticket ??
            this.questionTickets.get(artifact.questionId ?? '') ??
            null,
        });
      }
    }
    return candidates;
  }
}
