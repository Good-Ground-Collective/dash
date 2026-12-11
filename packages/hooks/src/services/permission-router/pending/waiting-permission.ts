/** A permission ask whose hook is still waiting, as found on disk. */
export interface WaitingPermission {
  questionId: string;
  fingerprint: string;
}
