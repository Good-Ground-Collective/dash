import { z } from 'zod';

export interface AgentProfilesStubAnswer {
  status: number;
  body: object;
}

interface StubProfile {
  id: string;
  name: string;
  persona: string;
  personaEnabled: boolean;
  plugins: string[];
  benches: { benchId: string; isDefault: boolean }[];
  githubApp: StubGithubApp | null;
  archivedAt: string | null;
}

interface StubGithubApp {
  appId: string;
  slug: string;
  installationId: string;
  botLogin: string;
  checkedAt: string;
  broken: { at: string; reason: string } | null;
}

/** An installation id the stub refuses as lacking permissions. */
const underpermittedInstallationId = '403';

const root = '/api/agent-profiles';
const nameSchema = z.string().trim().min(1).max(100);
const pluginSchema = z.string().regex(/^[^@\s]+@[^@\s]+$/u);

const newProfileSchema = z.object({
  name: nameSchema,
  persona: z.string().max(8000).default(''),
  personaEnabled: z.boolean().default(true),
  plugins: z.array(pluginSchema).default([]),
});
const changesSchema = z.object({
  name: nameSchema.optional(),
  persona: z.string().max(8000).optional(),
  personaEnabled: z.boolean().optional(),
  plugins: z.array(pluginSchema).optional(),
});
const connectionSchema = z.object({
  appId: z.string().regex(/^\d+$/u),
  slug: z.string().regex(/^[a-z\d][a-z\d-]*$/u),
  installationId: z.string().regex(/^\d+$/u),
  privateKey: z.string().regex(/^-----BEGIN [^\r]+\n[^\r]+$/u),
});
const propsSchema = z.object({
  benchName: z.custom<(benchId: string) => string | null>(
    (value) => value instanceof Function,
  ),
});
const assignmentSchema = z.object({
  benches: z.array(z.object({ benchId: z.string() })),
  defaultBenchId: z.string().nullish(),
});

/**
 * Mission Control's `/api/agent-profiles` routes for the e2e tests' one person, in memory. It
 * starts empty. Created ids count up from `a0000000-0000-4000-8000-000000000001` after each reset,
 * whatever `add` put in, so a test can name a profile's page. Benches are the person's bench
 * service accounts, by name. A GitHub App is accepted unless its installation id is `403`, and
 * `POST :id/break-github-app`, which only the stub has, marks it broken.
 */
export class AgentProfilesStub {
  private profiles: StubProfile[] = [];
  private created = 0;
  private readonly benchName: (benchId: string) => string | null;

  constructor(props: z.input<typeof propsSchema>) {
    this.benchName = propsSchema.parse(props).benchName;
  }

  reset(): void {
    this.profiles = [];
    this.created = 0;
  }

  /**
   * Adds bare agents with the given ids, as another stub's scenario needs them, skipping ids
   * already held.
   */
  add(agents: { id: string; name: string }[]): void {
    for (const { id, name } of agents) {
      if (this.profiles.some((profile) => profile.id === id)) continue;
      this.profiles.push({
        id,
        name,
        persona: '',
        personaEnabled: true,
        plugins: [],
        benches: [],
        githubApp: null,
        archivedAt: null,
      });
    }
  }

  serve(props: {
    method: string;
    pathname: string;
    query: URLSearchParams;
    body: string;
    signedIn: boolean;
  }): AgentProfilesStubAnswer {
    if (!props.signedIn) return this.refuse(401, 'SIGN_IN_REQUIRED');

    const { body } = props;
    if (props.pathname === root) {
      return props.method === 'POST'
        ? this.create(body)
        : this.list(props.query.get('archived') === 'true');
    }

    const [id, action] = props.pathname.slice(root.length + 1).split('/');
    const profile = this.profiles.find((candidate) => candidate.id === id);
    if (profile === undefined) {
      return this.refuse(404, 'AGENT_PROFILE_NOT_FOUND');
    }

    if (action === 'benches') return this.assign({ profile, body });
    if (action === 'github-app') {
      return props.method === 'DELETE'
        ? this.disconnect(profile)
        : this.connect({ profile, body });
    }
    if (action === 'break-github-app') return this.breakApp(profile);
    if (action === 'archive' || action === 'unarchive') {
      profile.archivedAt =
        action === 'archive' ? new Date().toISOString() : null;
      return this.answer(profile);
    }

    return props.method === 'PATCH'
      ? this.change({ profile, body })
      : this.answer(profile);
  }

  private list(includeArchived: boolean): AgentProfilesStubAnswer {
    const profiles = this.profiles
      .filter((profile) => includeArchived || profile.archivedAt === null)
      .map((profile) => this.view(profile));
    return { status: 200, body: { profiles } };
  }

  private create(body: string): AgentProfilesStubAnswer {
    const parsed = newProfileSchema.safeParse(JSON.parse(body || '{}'));
    if (!parsed.success) return this.refuse(400, 'FST_ERR_VALIDATION');
    if (this.taken({ name: parsed.data.name })) {
      return this.refuse(409, 'AGENT_PROFILE_NAME_TAKEN');
    }
    this.created += 1;
    const serial = String(this.created).padStart(12, '0');
    const profile: StubProfile = {
      id: `a0000000-0000-4000-8000-${serial}`,
      ...parsed.data,
      benches: [],
      githubApp: null,
      archivedAt: null,
    };
    this.profiles.push(profile);
    return { status: 201, body: this.view(profile) };
  }

  private change(props: {
    profile: StubProfile;
    body: string;
  }): AgentProfilesStubAnswer {
    const parsed = changesSchema.safeParse(JSON.parse(props.body || '{}'));
    if (!parsed.success) return this.refuse(400, 'FST_ERR_VALIDATION');
    const { name } = parsed.data;
    if (name !== undefined && this.taken({ name, except: props.profile })) {
      return this.refuse(409, 'AGENT_PROFILE_NAME_TAKEN');
    }
    Object.assign(props.profile, parsed.data);
    return this.answer(props.profile);
  }

  private assign(props: {
    profile: StubProfile;
    body: string;
  }): AgentProfilesStubAnswer {
    const parsed = assignmentSchema.safeParse(JSON.parse(props.body || '{}'));
    if (!parsed.success) return this.refuse(400, 'FST_ERR_VALIDATION');

    const benchIds = parsed.data.benches.map(({ benchId }) => benchId);
    const defaultBenchId = parsed.data.defaultBenchId ?? null;

    const defaultIsListed =
      defaultBenchId === null
        ? benchIds.length === 0
        : benchIds.includes(defaultBenchId);
    if (!defaultIsListed) return this.refuse(400, 'DEFAULT_BENCH_REQUIRED');
    if (benchIds.some((benchId) => this.benchName(benchId) === null)) {
      return this.refuse(404, 'BENCH_NOT_FOUND');
    }

    props.profile.benches = benchIds.map((benchId) => ({
      benchId,
      isDefault: benchId === defaultBenchId,
    }));
    return this.answer(props.profile);
  }

  private connect(props: {
    profile: StubProfile;
    body: string;
  }): AgentProfilesStubAnswer {
    const parsed = connectionSchema.safeParse(JSON.parse(props.body || '{}'));
    if (!parsed.success) return this.refuse(400, 'FST_ERR_VALIDATION');

    const { appId, slug, installationId } = parsed.data;
    if (installationId === underpermittedInstallationId) {
      return {
        status: 422,
        body: {
          code: 'GITHUB_APP_REJECTED',
          message: 'The installation lacks permissions agents need.',
          reason: 'missing_permissions',
          missing: [
            { permission: 'issues', access: 'write' },
            { permission: 'pull_requests', access: 'write' },
          ],
        },
      };
    }

    props.profile.githubApp = {
      appId,
      slug,
      installationId,
      botLogin: `${slug}[bot]`,
      checkedAt: new Date().toISOString(),
      broken: null,
    };
    return this.answer(props.profile);
  }

  private disconnect(profile: StubProfile): AgentProfilesStubAnswer {
    profile.githubApp = null;
    return this.answer(profile);
  }

  private breakApp(profile: StubProfile): AgentProfilesStubAnswer {
    if (profile.githubApp !== null) {
      profile.githubApp.broken = {
        at: new Date().toISOString(),
        reason: 'GitHub refused the App.',
      };
    }
    return this.answer(profile);
  }

  private taken(props: { name: string; except?: StubProfile }): boolean {
    return this.profiles.some(
      (profile) =>
        profile !== props.except &&
        profile.name.toLowerCase() === props.name.toLowerCase(),
    );
  }

  private view(profile: StubProfile) {
    return {
      ...profile,
      benches: profile.benches.map((bench) => ({
        ...bench,
        benchName: this.benchName(bench.benchId) ?? '',
      })),
    };
  }

  private answer(profile: StubProfile): AgentProfilesStubAnswer {
    return { status: 200, body: this.view(profile) };
  }

  private refuse(status: number, code: string): AgentProfilesStubAnswer {
    return { status, body: { code, message: code } };
  }

  static handles(pathname: string): boolean {
    return pathname === root || pathname.startsWith(`${root}/`);
  }
}
