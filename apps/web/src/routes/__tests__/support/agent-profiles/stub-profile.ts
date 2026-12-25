/** An agent profile and its GitHub App as the stubbed Mission Control holds them. */
export interface StubProfile {
  id: string;
  name: string;
  persona: string;
  personaEnabled: boolean;
  plugins: string[];
  benches: { benchId: string; isDefault: boolean }[];
  githubApp: StubGithubApp | null;
  archivedAt: string | null;
}

export interface StubGithubApp {
  appId: string;
  slug: string;
  installationId: string;
  botLogin: string;
  checkedAt: string;
  broken: { at: string; reason: string } | null;
}
