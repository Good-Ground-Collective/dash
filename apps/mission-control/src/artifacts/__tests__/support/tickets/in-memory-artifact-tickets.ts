import { z } from 'zod';

import { artifactPrincipals } from '#src/artifacts/__tests__/support/artifact-world.ts';
import type { InMemoryArtifacts } from '#src/artifacts/__tests__/support/in-memory-artifacts.ts';
import type { ArtifactTicketMatch } from '#src/artifacts/contracts/artifact-records.ts';
import type { ArtifactTickets } from '#src/artifacts/repositories/artifact-tickets/artifact-tickets.ts';
import { ArtifactTicketSources } from '#src/artifacts/definitions/artifact-ticket-sources/artifact-ticket-sources.ts';
import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';

type TicketArtifacts = Pick<
  InMemoryArtifacts,
  'all' | 'versions' | 'historiesOf' | 'links' | 'workspaces'
>;

const inMemoryArtifactTicketsPropsSchema = z.object({
  artifacts: z.custom<TicketArtifacts>(),
});

/** Artifacts found by their ticket in memory, with the same rules as the Postgres repository. The names of the accounts that report them, and the tickets of the questions they are attached to, are known as `user` and `agent_question` rows are to it. */
export class InMemoryArtifactTickets implements ArtifactTickets {
  private readonly artifacts: TicketArtifacts;
  private readonly questionTickets = new Map<string, string>();
  private readonly reporterNames = new Map<string, string>([
    [artifactPrincipals.first, 'Agent one'],
    [artifactPrincipals.second, 'Agent two'],
    [artifactPrincipals.unnamed, ''],
    [artifactPrincipals.elsewhere, 'Agent elsewhere'],
  ]);

  constructor(props: z.input<typeof inMemoryArtifactTicketsPropsSchema>) {
    this.artifacts = inMemoryArtifactTicketsPropsSchema.parse(props).artifacts;
  }

  /** Makes an account known as `name`. */
  knowReporter(props: { principalId: string; name: string }): void {
    this.reporterNames.set(props.principalId, props.name);
  }

  /** Makes a question known to be about `ticket`. */
  knowQuestionTicket(props: { questionId: string; ticket: string }): void {
    this.questionTickets.set(props.questionId, props.ticket);
  }

  async forTicketRefs(props: {
    workspaceId: string;
    refs: ReadonlySet<string>;
    limit: number;
  }): Promise<ArtifactTicketMatch[]> {
    const candidates = await this.candidates(props.workspaceId);

    const matches = TicketRef.matching(candidates, props.refs).slice(
      0,
      props.limit,
    );
    const histories = await this.artifacts.historiesOf(
      matches.map(({ artifact }) => artifact),
    );

    return matches.flatMap(({ ref, reporterName, orderedAt }, index) => {
      const history = histories[index];
      return history === undefined
        ? []
        : [{ history, ref, reporterName, orderedAt }];
    });
  }

  /** The ticket of the newest question the artifact is attached to that names one. */
  private questionTicketOf(artifactId: string): string | null {
    const tickets = this.artifacts.links
      .questionIdsOf(artifactId)
      .flatMap((id) => this.questionTickets.get(id) ?? []);
    return tickets.at(-1) ?? null;
  }

  private async candidates(workspaceId: string) {
    const candidates = [];

    for (const artifact of this.artifacts.all()) {
      const reporterName = this.reporterNames.get(artifact.principalId);

      const source = ArtifactTicketSources.of({
        versions: await this.artifacts.versions({ artifactId: artifact.id }),
        questionTicket: this.questionTicketOf(artifact.id),
      });

      if (
        reporterName !== undefined &&
        source !== null &&
        this.artifacts.workspaces.of(artifact.id) === workspaceId
      ) {
        candidates.push({
          artifact,
          reporterName,
          ticket: source.ticket,
          orderedAt: source.orderedAt,
        });
      }
    }

    return candidates.toSorted(
      (left, right) =>
        right.orderedAt.getTime() - left.orderedAt.getTime() ||
        right.artifact.id.localeCompare(left.artifact.id),
    );
  }
}
