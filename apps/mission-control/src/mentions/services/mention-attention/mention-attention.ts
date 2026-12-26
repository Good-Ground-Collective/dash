/** A mention as the person is shown it. */
export interface MentionAttentionSubject {
  provider: string;
  externalId: string;
  author: string;
  text: string;
  url: string;
  subject: string;
}

/** Where a mention that needs a person is raised, and taken back when it no longer does. */
export interface MentionAttention {
  /** Puts the mention read in the workspace in front of the person, most urgent (5) first, or brings what is already shown up to date. */
  raise(props: {
    userId: string;
    workspaceId: string;
    mention: MentionAttentionSubject;
    urgency: number;
  }): Promise<void>;
  /** Takes the mention away from that workspace, as when a later version of it no longer names the person. Nothing happens when it was not shown. */
  close(props: {
    userId: string;
    workspaceId: string;
    provider: string;
    externalId: string;
  }): Promise<void>;
}
