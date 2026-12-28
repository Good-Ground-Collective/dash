import type { Mention } from '@dash/integrations-core';

import type { StoredMention } from '#src/mentions/contracts/stored-mention.ts';
import type { MentionRepository } from '#src/mentions/repositories/mentions/mention-repository.ts';

/** Mentions in memory, kept once per workspace, person and provider id as the database keeps them, a changed text overwriting the old. */
export class InMemoryMentions implements MentionRepository {
  readonly kept: StoredMention[] = [];

  async store(props: {
    userId: string;
    workspaceId: string;
    connectionId: string | null;
    mentions: readonly Mention[];
  }): Promise<number> {
    let stored = 0;
    for (const mention of props.mentions) {
      const known = this.kept.findIndex(
        (held) =>
          held.workspaceId === props.workspaceId &&
          held.userId === props.userId &&
          held.provider === mention.provider &&
          held.externalId === mention.externalId,
      );
      const held = this.kept[known];
      if (held !== undefined) {
        if (held.text !== mention.text) {
          this.kept[known] = {
            ...held,
            text: mention.text,
            subject: mention.subject,
            author: mention.author,
            mentionedAt: new Date(mention.createdAt),
            classifiedAt: null,
          };
        }
        continue;
      }
      this.kept.push({
        id: crypto.randomUUID(),
        userId: props.userId,
        workspaceId: props.workspaceId,
        connectionId: props.connectionId,
        provider: mention.provider,
        externalId: mention.externalId,
        url: mention.url,
        kind: mention.kind,
        author: mention.author,
        text: mention.text,
        subject: mention.subject,
        mentionedAt: new Date(mention.createdAt),
        collectedAt: new Date(),
        classifiedAt: null,
      });
      stored += 1;
    }
    return stored;
  }

  async forget(props: {
    userId: string;
    workspaceId: string;
    provider: Mention['provider'];
    externalIds: readonly string[];
  }): Promise<string[]> {
    const gone = this.kept.filter(
      (held) =>
        held.workspaceId === props.workspaceId &&
        held.userId === props.userId &&
        held.provider === props.provider &&
        props.externalIds.includes(held.externalId),
    );
    for (const held of gone) {
      this.kept.splice(this.kept.indexOf(held), 1);
    }
    return gone.map(({ externalId }) => externalId);
  }

  async holders(props: {
    workspaceId: string;
    provider: Mention['provider'];
    externalIds: readonly string[];
  }): Promise<{ userId: string; externalId: string }[]> {
    return this.kept
      .filter(
        (held) =>
          held.workspaceId === props.workspaceId &&
          held.provider === props.provider &&
          props.externalIds.includes(held.externalId),
      )
      .map(({ userId, externalId }) => ({ userId, externalId }));
  }

  async forUser(props: {
    userId: string;
    workspaceId: string;
  }): Promise<StoredMention[]> {
    return this.kept.filter(
      (held) =>
        held.workspaceId === props.workspaceId && held.userId === props.userId,
    );
  }

  async find(props: {
    workspaceId: string;
    id: string;
  }): Promise<StoredMention | null> {
    return (
      this.kept.find(
        ({ id, workspaceId }) =>
          id === props.id && workspaceId === props.workspaceId,
      ) ?? null
    );
  }

  async heldBy(props: {
    userId: string;
    workspaceId: string;
    provider: Mention['provider'];
    externalId: string;
  }): Promise<StoredMention | null> {
    return (
      this.kept.find(
        (held) =>
          held.workspaceId === props.workspaceId &&
          held.userId === props.userId &&
          held.provider === props.provider &&
          held.externalId === props.externalId,
      ) ?? null
    );
  }

  async earlierOnSubject(props: {
    userId: string;
    workspaceId: string;
    subject: string;
    before: Date;
    excluding: string;
  }): Promise<string | null> {
    const earlier = this.kept
      .filter(
        (held) =>
          held.workspaceId === props.workspaceId &&
          held.userId === props.userId &&
          held.subject === props.subject &&
          held.id !== props.excluding &&
          held.mentionedAt < props.before,
      )
      .toSorted((a, b) => b.mentionedAt.getTime() - a.mentionedAt.getTime());
    return earlier[0]?.text ?? null;
  }

  async markClassified(props: {
    id: string;
    text: string;
    at: Date;
  }): Promise<void> {
    const index = this.kept.findIndex(({ id }) => id === props.id);
    const held = this.kept[index];
    if (held !== undefined && held.text === props.text) {
      this.kept[index] = { ...held, classifiedAt: props.at };
    }
  }
}
