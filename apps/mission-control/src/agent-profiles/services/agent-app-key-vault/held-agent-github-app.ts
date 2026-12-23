/** What may be said about an agent's GitHub App without opening its key. */
export interface HeldAgentGithubApp {
  appId: string;
  slug: string;
  installationId: string;
  botLogin: string;
  checkedAt: Date;
  broken: { at: Date; reason: string } | null;
  /** When the App was last saved. It changes with every replaced key or installation. */
  updatedAt: Date;
}
