import Fastify, { type FastifyRequest } from 'fastify';

import type { Identity } from '#src/auth/services/identity/identity.ts';
import type { WorkspaceRepository } from '#src/workspaces/repositories/workspaces/workspace-repository.ts';
import {
  type ActiveMember,
  SignedInMember,
  type SignedInViewer,
} from '#src/workspaces/services/signed-in-member/signed-in-member.ts';

interface MemberProbeProps {
  identity: Pick<Identity, 'session'>;
  workspaces: Pick<WorkspaceRepository, 'membership'>;
  headers: Record<string, string>;
}

/** Asks `SignedInMember` who sent a request carrying these headers, through a real request. */
export class MemberProbe {
  static async ask(props: MemberProbeProps): Promise<ActiveMember | null> {
    return MemberProbe.during(props.headers, (request) =>
      new SignedInMember(props).of(request),
    );
  }

  static async askViewer(
    props: MemberProbeProps,
  ): Promise<SignedInViewer | null> {
    return MemberProbe.during(props.headers, (request) =>
      new SignedInMember(props).viewerOf(request),
    );
  }

  private static async during<T>(
    headers: Record<string, string>,
    answer: (request: FastifyRequest) => Promise<T>,
  ): Promise<T> {
    const seen: T[] = [];
    const app = Fastify();
    app.get('/', async (request) => {
      seen.push(await answer(request));
      return {};
    });
    await app.inject({ method: 'GET', url: '/', headers });
    await app.close();
    const [first] = seen;
    if (first === undefined) {
      throw new TypeError('The probe was never asked');
    }
    return first;
  }
}
