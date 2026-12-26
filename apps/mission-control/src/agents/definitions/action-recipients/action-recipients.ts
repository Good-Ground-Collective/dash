/** Who is concerned when a person acts on something an agent is waiting on. */
export class ActionRecipients {
  /** The agent's owner, and the person who acted when that is someone else. Only the actor when the agent's account has no owner. */
  static of(props: {
    ownerUserId: string | null | undefined;
    actorUserId: string;
  }): string[] {
    const { ownerUserId, actorUserId } = props;
    return ownerUserId == null || ownerUserId === actorUserId
      ? [actorUserId]
      : [ownerUserId, actorUserId];
  }
}
