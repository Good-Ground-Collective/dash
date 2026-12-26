import type { InjectOptions, LightMyRequestResponse } from 'fastify';
import { z } from 'zod';
import type { RouteCall } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-call.ts';
import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';
import type { IsolationServer } from '#src/workspaces/__tests__/support/isolation/isolation-server.ts';
import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';
import type { IsolationWorld } from '#src/workspaces/__tests__/support/isolation/world/isolation-world.ts';
import type { Person } from '#src/workspaces/__tests__/support/isolation/world/person.ts';

const isolationCallerPropsSchema = z.object({
  server: z.custom<IsolationServer>(),
  world: z.custom<IsolationWorld>(),
});

const methodSchema = z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);

/** Makes a route's request as one of the world's people, and looks for another workspace in the answer. */
export class IsolationCaller {
  private readonly server: IsolationServer;
  private readonly world: IsolationWorld;

  constructor(props: z.input<typeof isolationCallerPropsSchema>) {
    const parsed = isolationCallerPropsSchema.parse(props);
    this.server = parsed.server;
    this.world = parsed.world;
  }

  async request(props: {
    person: Person;
    route: string;
    call: RouteCall;
  }): Promise<LightMyRequestResponse> {
    const { config } = this.server.modules;
    const cookies = await this.server.cookieName();
    const [method] = props.route.split(' ');
    const request: InjectOptions = {
      method: methodSchema.parse(method),
      url: props.call.url,
      headers: {
        cookie: await this.world.cookie({
          person: props.person,
          name: cookies,
          secret: config.authSecret,
        }),
        origin: config.webOrigin,
        ...props.call.headers,
      },
    };
    if (props.call.payload !== undefined) {
      request.payload = props.call.payload;
    }
    return this.server.app.inject(request);
  }

  /** Who of `foreign` doesn't belong to the workspace the route is about. */
  static outsiders(route: RouteCase, foreign: readonly Person[]): Person[] {
    return foreign.filter(
      (person) => !route.membershipBound || person !== 'cy',
    );
  }

  /** The answer's status, headers and body, without the names the request itself sent. */
  static told(props: {
    response: { statusCode: number; headers: object; body: string };
    call: RouteCall;
    side: IsolationSide;
  }): string {
    const { response, call, side } = props;
    const sent = `${call.url} ${JSON.stringify(call.payload ?? {})}`;
    const echoes = (sent.match(/[\w-]+/g) ?? []).filter(
      (word) => word.includes(side.marker) || word.startsWith(side.idPrefix),
    );
    return echoes.reduce(
      (told, word) => told.replaceAll(word, '·'),
      `${response.statusCode} ${JSON.stringify(response.headers)} ${response.body}`,
    );
  }

  static names(told: string, side: IsolationSide): boolean {
    return told.includes(side.marker) || told.includes(side.idPrefix);
  }
}
