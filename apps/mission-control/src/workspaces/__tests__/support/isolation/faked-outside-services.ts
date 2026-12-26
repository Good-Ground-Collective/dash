import { vi } from 'vitest';

import type { OutsideAnswer } from '#src/workspaces/__tests__/support/isolation/outside-answer.ts';
import { objectStorageHost } from '#src/workspaces/__tests__/support/isolation/isolation-environment.ts';

const unavailable = 503;

/** Stands in for every service outside Mission Control by replacing `fetch`: object storage keeps what it is given, and everything else is unavailable unless a test says how it answers. Nothing reaches the network. */
export class FakedOutsideServices {
  /** Every request made of a service no answer was given for. */
  readonly unanswered: string[] = [];

  private readonly objects = new Map<string, Uint8Array>();
  private readonly answers: OutsideAnswer[] = [];

  /** Replaces `fetch`. Call it before the modules are built, since a client may keep the `fetch` it finds then. */
  install(): void {
    vi.stubGlobal(
      'fetch',
      async (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
        this.answer(new Request(input, init)),
    );
  }

  uninstall(): void {
    vi.unstubAllGlobals();
  }

  answering(answer: OutsideAnswer): void {
    this.answers.push(answer);
  }

  /** Drops the answers one case set up. */
  forget(): void {
    this.answers.length = 0;
  }

  private async answer(request: Request): Promise<Response> {
    if (new URL(request.url).host === objectStorageHost) {
      return this.stored(request);
    }

    const found = this.answers.find(({ url }) => url.test(request.url));
    if (found === undefined) {
      this.unanswered.push(`${request.method} ${request.url}`);
      return Response.json({ message: 'Unavailable' }, { status: unavailable });
    }
    return Response.json(found.body, {
      status: found.status ?? 200,
      headers: found.headers ?? {},
    });
  }

  private async stored(request: Request): Promise<Response> {
    const key = new URL(request.url).pathname;
    if (request.method === 'PUT') {
      this.objects.set(key, new Uint8Array(await request.arrayBuffer()));
      return new Response(null);
    }

    const bytes = this.objects.get(key);
    if (request.method === 'DELETE' || bytes === undefined) {
      return new Response(null, {
        status: this.objects.delete(key) ? 204 : 404,
      });
    }
    return new Response(
      request.method === 'HEAD' ? null : new Uint8Array(bytes),
      {
        headers: { 'content-length': String(bytes.byteLength) },
      },
    );
  }
}
