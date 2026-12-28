import { asc, eq } from 'drizzle-orm';

import { artifactCommentTable } from '#src/artifacts/repositories/artifact-comments/artifact-comments-table.ts';
import { artifactObjectTable } from '#src/artifacts/repositories/artifact-objects/artifact-objects-table.ts';
import { artifactQuestionTable } from '#src/artifacts/repositories/artifact-question-links/artifact-questions-table.ts';
import { artifactRenderTable } from '#src/artifacts/repositories/artifact-renders/artifact-renders-table.ts';
import { artifactTable } from '#src/artifacts/repositories/artifacts/artifacts-table.ts';
import { artifactVersionTable } from '#src/artifacts/repositories/artifacts/artifact-versions-table.ts';
import { ArtifactMailboxFixtures } from '#src/questions/__tests__/support/artifacts/artifact-mailbox-fixtures.ts';
import { agentQuestionTable } from '#src/questions/repositories/agent-questions/agent-questions-table.ts';
import { ArtifactRequestScopedRows } from '#src/workspaces/__tests__/support/request-scoped/artifact-request-scoped-rows.ts';
import type { RequestScopedFixture } from '#src/workspaces/__tests__/support/request-scoped/request-scoped-fixture.ts';

/** The artifacts module's request-scoped tables. */
export const artifactRequestScopedFixtures = {
  artifact: {
    key: (owner) => owner.row,
    seed: ArtifactRequestScopedRows.artifact,
    async seen(executor) {
      const rows = await executor
        .select({ key: artifactTable.id })
        .from(artifactTable)
        .orderBy(asc(artifactTable.id));
      return rows.map((row) => row.key);
    },
    rewrite: (executor, key) =>
      executor
        .update(artifactTable)
        .set({ title: 'rewritten' })
        .where(eq(artifactTable.id, key))
        .returning(),
  },
  artifact_version: {
    key: (owner) => owner.row,
    seed: ArtifactRequestScopedRows.version,
    async seen(executor) {
      const rows = await executor
        .select({ key: artifactVersionTable.id })
        .from(artifactVersionTable)
        .orderBy(asc(artifactVersionTable.id));
      return rows.map((row) => row.key);
    },
    rewrite: (executor, key) =>
      executor
        .update(artifactVersionTable)
        .set({ title: 'rewritten' })
        .where(eq(artifactVersionTable.id, key))
        .returning(),
  },
  artifact_comment: {
    key: (owner) => owner.row,
    async seed(executor, owner) {
      await ArtifactRequestScopedRows.artifact(executor, owner);
      await executor.insert(artifactCommentTable).values({
        id: owner.row,
        artifactId: owner.row,
        version: 1,
        authorUserId: owner.bench,
        body: 'A comment',
        number: 1,
      });
    },
    async seen(executor) {
      const rows = await executor
        .select({ key: artifactCommentTable.id })
        .from(artifactCommentTable)
        .orderBy(asc(artifactCommentTable.id));
      return rows.map((row) => row.key);
    },
    rewrite: (executor, key) =>
      executor
        .update(artifactCommentTable)
        .set({ body: 'rewritten' })
        .where(eq(artifactCommentTable.id, key))
        .returning(),
  },
  artifact_question: {
    key: (owner) => owner.row,
    async seed(executor, owner) {
      await ArtifactRequestScopedRows.artifact(executor, owner);
      await executor.insert(agentQuestionTable).values({
        id: owner.row,
        reportedBy: owner.bench,
        sessionId: 'session',
        message: ArtifactMailboxFixtures.question({ artifactIds: [owner.row] }),
      });
      await executor
        .insert(artifactQuestionTable)
        .values({ artifactId: owner.row, questionId: owner.row });
    },
    async seen(executor) {
      const rows = await executor
        .select({ key: artifactQuestionTable.artifactId })
        .from(artifactQuestionTable)
        .orderBy(asc(artifactQuestionTable.artifactId));
      return rows.map((row) => row.key);
    },
    rewrite: (executor, key) =>
      executor
        .update(artifactQuestionTable)
        .set({ createdAt: new Date() })
        .where(eq(artifactQuestionTable.artifactId, key))
        .returning(),
  },
  artifact_render: {
    key: (owner) => owner.row,
    async seed(executor, owner) {
      await ArtifactRequestScopedRows.version(executor, owner);
      await executor
        .insert(artifactRenderTable)
        .values({ versionId: owner.row, variantKey: 'main', width: 'wide' });
    },
    async seen(executor) {
      const rows = await executor
        .select({ key: artifactRenderTable.versionId })
        .from(artifactRenderTable)
        .orderBy(asc(artifactRenderTable.versionId));
      return rows.map((row) => row.key);
    },
    rewrite: (executor, key) =>
      executor
        .update(artifactRenderTable)
        .set({ attempts: 9 })
        .where(eq(artifactRenderTable.versionId, key))
        .returning(),
  },
  artifact_object: {
    key: (owner) => owner.bench,
    async seed(executor, owner) {
      await executor.insert(artifactObjectTable).values({
        serviceProfileId: owner.bench,
        sha256: 'a'.repeat(64),
        bytes: 1,
        mediaType: 'text/html',
        objectKey: `${owner.bench}/content`,
      });
    },
    async seen(executor) {
      const rows = await executor
        .select({ key: artifactObjectTable.serviceProfileId })
        .from(artifactObjectTable)
        .orderBy(asc(artifactObjectTable.serviceProfileId));
      return rows.map((row) => row.key);
    },
    rewrite: (executor, key) =>
      executor
        .update(artifactObjectTable)
        .set({ bytes: 2 })
        .where(eq(artifactObjectTable.serviceProfileId, key))
        .returning(),
  },
} satisfies Record<string, RequestScopedFixture>;
