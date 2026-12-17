import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';

import type {
  ArtifactHistory,
  ArtifactTicketMatch,
} from '#src/artifacts/contracts/artifact-records.ts';
import { ArtifactTicketSources } from '#src/artifacts/definitions/artifact-ticket-sources/artifact-ticket-sources.ts';
import { ArtifactRenderRows } from '#src/artifacts/repositories/artifact-renders/artifact-render-rows.ts';
import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';
import { artifactQuestionTable } from '#src/artifacts/repositories/artifact-question-links/artifact-questions-table.ts';
import { ArtifactQuestionLinks } from '#src/artifacts/repositories/artifact-question-links/artifact-question-links.ts';
import { ArtifactRows } from '#src/artifacts/repositories/artifacts/artifact-rows.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { TicketRef } from '#src/tickets/definitions/ticket-refs/ticket-ref.ts';
import type { DatabaseExecutor } from '#src/platform/services/database/database.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';

/** Trailing whitespace, which `TicketRef.of` trims before it matches. */
const trailingWhitespace = String.raw`\s+$`;

/** Reads artifacts together with their versions and renders. */
export class ArtifactHistories {
  /** The artifacts made for any of the questions, oldest first, each with its versions oldest first and the renders of those versions. */
  static async forQuestions(props: {
    executor: DatabaseExecutor;
    questionIds: string[];
  }): Promise<ArtifactHistory[]> {
    if (props.questionIds.length === 0) {
      return [];
    }
    const links = await ArtifactQuestionLinks.forQuestions(props);
    if (links.length === 0) {
      return [];
    }
    const artifacts = await props.executor
      .select()
      .from(artifactTable)
      .where(
        inArray(
          artifactTable.id,
          links.map((link) => link.artifactId),
        ),
      )
      .orderBy(asc(artifactTable.createdAt), asc(artifactTable.id));
    return ArtifactHistories.withVersions({
      executor: props.executor,
      artifacts,
      links,
    });
  }

  /** The artifacts among `artifactIds`, each with its versions oldest first, the renders of those versions, and every question it is attached to. */
  static async forArtifacts(props: {
    executor: DatabaseExecutor;
    artifactIds: string[];
  }): Promise<ArtifactHistory[]> {
    if (props.artifactIds.length === 0) {
      return [];
    }
    const artifacts = await props.executor
      .select()
      .from(artifactTable)
      .where(inArray(artifactTable.id, props.artifactIds))
      .orderBy(asc(artifactTable.createdAt), asc(artifactTable.id));
    const links = await ArtifactQuestionLinks.forArtifacts(props);
    return ArtifactHistories.withVersions({
      executor: props.executor,
      artifacts,
      links,
    });
  }

  /** The newest artifacts, at most `limit`, that accounts `ownerUserId` owns reported for one of `refs`, newest first, each with its versions and renders. An artifact is as its newest accepted version shows it: that version's `links.ticket`, or when it names none the ticket of the newest question it is attached to that names one, and the time that version was recorded. An artifact with no accepted version is left out. */
  static async forTicketRefs(props: {
    executor: DatabaseExecutor;
    ownerUserId: string;
    refs: ReadonlySet<string>;
    limit: number;
  }): Promise<ArtifactTicketMatch[]> {
    if (props.refs.size === 0) {
      return [];
    }

    const owned = await ArtifactHistories.ownedBy({
      ...props,
      patterns: TicketRef.likePatterns(props.refs),
    });
    const artifactIds = owned.map(({ artifact }) => artifact.id);
    const accepted = await ArtifactHistories.acceptedVersionsOf({
      executor: props.executor,
      artifactIds,
    });
    const links = await ArtifactQuestionLinks.forArtifacts({
      executor: props.executor,
      artifactIds,
    });

    const candidates = owned.flatMap((row) => {
      const source = ArtifactTicketSources.of({
        versions: accepted.filter(
          ({ artifactId }) => artifactId === row.artifact.id,
        ),
        questionTicket:
          links.findLast(
            ({ artifactId, ticket }) =>
              artifactId === row.artifact.id && ticket !== null,
          )?.ticket ?? null,
      });
      return source === null
        ? []
        : [{ ...row, ticket: source.ticket, orderedAt: source.orderedAt }];
    });

    const newestFirst = candidates.toSorted(
      (left, right) =>
        right.orderedAt.getTime() - left.orderedAt.getTime() ||
        right.artifact.id.localeCompare(left.artifact.id),
    );

    const matches = TicketRef.matching(newestFirst, props.refs).slice(
      0,
      props.limit,
    );
    const histories = await ArtifactHistories.withVersions({
      executor: props.executor,
      artifacts: matches.map(({ artifact }) => artifact),
      links,
    });

    return matches.flatMap(({ artifact, ref, reporterName, orderedAt }) => {
      const history = histories.find(
        (candidate) => candidate.artifact.id === artifact.id,
      );
      return history === undefined
        ? []
        : [{ history, ref, reporterName, orderedAt }];
    });
  }

  /** The artifacts of the accounts `ownerUserId` owns that have an accepted version, or are attached to a question, whose ticket matches any of the `ILIKE` `patterns`, each with its reporter's name. */
  private static async ownedBy(props: {
    executor: DatabaseExecutor;
    ownerUserId: string;
    patterns: string[];
  }) {
    const anyPattern = sql`any(${sql.param(props.patterns)}::text[])`;

    return props.executor
      .select({
        artifact: artifactTable,
        reporterName: userTable.name,
      })
      .from(artifactTable)
      .innerJoin(
        serviceProfileTable,
        eq(serviceProfileTable.principalId, artifactTable.serviceProfileId),
      )
      .innerJoin(userTable, eq(userTable.id, serviceProfileTable.principalId))
      .where(
        and(
          eq(serviceProfileTable.ownerUserId, props.ownerUserId),
          or(
            sql`exists (select 1 from ${artifactQuestionTable} inner join ${agentQuestionTable} on ${agentQuestionTable.id} = ${artifactQuestionTable.questionId} where ${artifactQuestionTable.artifactId} = ${artifactTable.id} and regexp_replace(${agentQuestionTable.message}->'payload'->'links'->>'ticket', ${trailingWhitespace}, '') ilike ${anyPattern})`,
            sql`exists (select 1 from ${artifactVersionTable} where ${artifactVersionTable.artifactId} = ${artifactTable.id} and ${artifactVersionTable.status} = 'accepted' and regexp_replace(${artifactVersionTable.links}->>'ticket', ${trailingWhitespace}, '') ilike ${anyPattern})`,
          ),
        ),
      );
  }

  /** What the accepted versions of the artifacts say about their tickets and when they were recorded. */
  private static async acceptedVersionsOf(props: {
    executor: DatabaseExecutor;
    artifactIds: string[];
  }) {
    if (props.artifactIds.length === 0) {
      return [];
    }
    return props.executor
      .select({
        artifactId: artifactVersionTable.artifactId,
        status: artifactVersionTable.status,
        version: artifactVersionTable.version,
        links: artifactVersionTable.links,
        createdAt: artifactVersionTable.createdAt,
      })
      .from(artifactVersionTable)
      .where(
        and(
          inArray(artifactVersionTable.artifactId, props.artifactIds),
          eq(artifactVersionTable.status, 'accepted'),
        ),
      );
  }

  /** Each artifact with its versions oldest first, the renders of those versions, and the questions among `links` it is attached to, oldest link first. */
  private static async withVersions(props: {
    executor: DatabaseExecutor;
    artifacts: (typeof artifactTable.$inferSelect)[];
    links: readonly { artifactId: string; questionId: string }[];
  }): Promise<ArtifactHistory[]> {
    const { artifacts } = props;
    if (artifacts.length === 0) {
      return [];
    }

    const versions = await props.executor
      .select()
      .from(artifactVersionTable)
      .where(
        inArray(
          artifactVersionTable.artifactId,
          artifacts.map((artifact) => artifact.id),
        ),
      )
      .orderBy(asc(artifactVersionTable.version));
    const renders =
      versions.length === 0
        ? []
        : await props.executor
            .select()
            .from(artifactRenderTable)
            .where(
              inArray(
                artifactRenderTable.versionId,
                versions.map((version) => version.id),
              ),
            )
            .orderBy(
              asc(artifactRenderTable.variantKey),
              asc(artifactRenderTable.width),
            );
    return artifacts.map((artifact) => {
      const own = versions.filter(
        (version) => version.artifactId === artifact.id,
      );
      return {
        artifact: ArtifactRows.artifact(artifact),
        questionIds: props.links
          .filter((link) => link.artifactId === artifact.id)
          .map((link) => link.questionId),
        versions: own.map((version) => ArtifactRows.version(version)),
        renders: renders
          .filter((render) => own.some(({ id }) => id === render.versionId))
          .map((render) => ArtifactRenderRows.record(render)),
      };
    });
  }
}
