/** A permission ask whose hook is still waiting, as found on disk. */
export interface WaitingPermission {
  questionId: string;
  fingerprint: string;
  agentId: string | undefined;
  /** A `permission_prompt` notification has already yielded to this ask. */
  absorbed: boolean;
}
