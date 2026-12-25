import Fastify from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

/** Asks `SignedInMember` who sent a request carrying these headers, through a real request. */
export class MemberProbe {
  static async ask(props: {
    identity: Pick<Identity, 'session'>;
    workspaces: Pick<WorkspaceRepository, 'membership'>;
    headers: Record<string, string>;
  }): Promise<ActiveMember | null> {
    const members = new SignedInMember(props);
    const seen: (ActiveMember | null)[] = [];
    const app = Fastify();
    app.get('/', async (request) => {
      seen.push(await members.of(request));
      return {};
    });
    await app.inject({ method: 'GET', url: '/', headers: props.headers });
    await app.close();
    return seen[0] ?? null;
  }
}
