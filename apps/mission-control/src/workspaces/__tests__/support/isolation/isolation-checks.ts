import { expect } from 'vitest';
import { z } from 'zod';
import type { RouteCase } from '#src/workspaces/__tests__/support/isolation/cases/contracts/route-case.ts';
import { IsolationStage } from '#src/workspaces/__tests__/support/isolation/isolation-stage.ts';
import type { IsolationServer } from '#src/workspaces/__tests__/support/isolation/isolation-server.ts';
import { IsolationCaller } from '#src/workspaces/__tests__/support/isolation/isolation-caller.ts';
import type { IsolationSide } from '#src/workspaces/__tests__/support/isolation/world/isolation-side.ts';
import type { IsolationWorld } from '#src/workspaces/__tests__/support/isolation/world/isolation-world.ts';
import type { Person } from '#src/workspaces/__tests__/support/isolation/world/person.ts';

const isolationChecksPropsSchema = z.object({
  world: z.custom<IsolationWorld>(),
  server: z.custom<IsolationServer>(),
  caller: z.custom<IsolationCaller>(),
  target: z.enum(['a', 'b']),
  member: z.custom<Person>(),
  foreign: z.array(z.custom<Person>()),
});

/** What differs between two answers without saying anything of another workspace: the time, a freshly signed connect state, and the briefing budget, which the deployment spends as one. */
const unrelated = /\d{4}-\d{2}-\d{2}T[\d:.]+Z|state=[^"&]+|"budget":\{[^}]*\}/g;

/** What must hold of calls about one workspace from outside it, and what its own member gets. */
export class IsolationChecks {
  private readonly world: IsolationWorld;
  private readonly server: IsolationServer;
  private readonly caller: IsolationCaller;
  private readonly target: 'a' | 'b';
  private readonly member: Person;
  private readonly foreign: Person[];

  constructor(props: z.input<typeof isolationChecksPropsSchema>) {
    const parsed = isolationChecksPropsSchema.parse(props);
    this.world = parsed.world;
    this.server = parsed.server;
    this.caller = parsed.caller;
    this.target = parsed.target;
    this.member = parsed.member;
    this.foreign = parsed.foreign;
  }

  private get theirs(): IsolationSide {
    return this.world[this.target];
  }

  private get own(): IsolationSide {
    return this.world[this.target === 'a' ? 'b' : 'a'];
  }

  async read(route: RouteCase): Promise<void> {
    const { theirs, own } = this;
    await this.prepare(route);
    for (const person of IsolationCaller.outsiders(route, this.foreign)) {
      const { status, told, body } = await this.fromOutside(route, person);
      const statuses = route.refusal?.status ?? (route.list ? [200] : [404]);

      expect(statuses, `${person} ${told}`).toContain(status);
      expect(IsolationCaller.names(told, theirs), `${person} ${told}`).toBe(
        false,
      );
      if (route.list && route.ownEmpty === undefined) {
        expect(IsolationCaller.names(body, own), `${person} ${told}`).toBe(
          true,
        );
      }
    }
    await this.control(route, { namesTarget: route.ownEmpty === undefined });
  }

  async answersTheSameWithout(route: RouteCase): Promise<void> {
    const { theirs, own } = this;
    for (const person of this.foreign) {
      await this.world.reset();
      const call = route.call(theirs, own);
      const ask = async () => {
        const answered = await this.caller.request({
          person,
          route: route.route,
          call,
        });
        return answered.body.replaceAll(unrelated, '·');
      };
      const beside = await ask();
      await this.world.reset(theirs);

      expect(await ask(), `${person} ${route.route}`).toBe(beside);
    }
  }

  async checklistIgnoresTheOtherWorkspace(): Promise<void> {
    const { theirs, own } = this;
    for (const person of this.foreign) {
      const ask = async (without?: IsolationSide) => {
        await this.world.reset(without);
        await this.world.disconnect(own);
        const answered = await this.caller.request({
          person,
          route: 'GET /onboarding/checklist',
          call: { url: '/onboarding/checklist' },
        });
        return answered.body.replaceAll(unrelated, '·');
      };

      expect(await ask(), person).toBe(await ask(theirs));
    }
  }

  async write(route: RouteCase): Promise<void> {
    await this.prepare(route);
    const { theirs } = this;
    const before = await this.world.held(theirs);
    const refused: string[] = [];
    for (const person of IsolationCaller.outsiders(route, this.foreign)) {
      const { status, told } = await this.fromOutside(route, person);
      const statuses = route.refusal?.status ?? [route.closed?.status ?? 404];
      if (!statuses.includes(status) || IsolationCaller.names(told, theirs)) {
        refused.push(`${person} ${told}`);
      }
    }

    expect(refused, refused.join('\n')).toEqual([]);
    const after = await this.world.held(theirs);
    if (route.echoes) {
      expect(before.filter((row) => !after.includes(row))).toEqual([]);
      expect(
        after.filter(
          (row) =>
            !before.includes(row) &&
            (row.includes(theirs.idPrefix) || row.includes(theirs.workspaceId)),
        ),
      ).toEqual([]);
    } else {
      expect(after).toEqual(before);
    }

    await this.prepare(route);
    await this.control(route, { namesTarget: false });
  }

  private async prepare(route: RouteCase): Promise<void> {
    await this.world.reset();
    await route.arrange?.(
      new IsolationStage({
        server: this.server,
        caller: this.caller,
        side: this.theirs,
        member: this.member,
      }),
    );
  }

  /** The same call, with the target's ids throughout, made by someone it belongs to. */
  private async control(
    route: RouteCase,
    expected: { namesTarget: boolean },
  ): Promise<void> {
    const { theirs } = this;
    if (route.controlByCy) {
      await this.world.activate('cy', theirs);
    }
    const answered = await this.caller.request({
      person: route.controlByCy ? 'cy' : this.member,
      route: route.route,
      call: route.call(theirs, theirs),
    });
    const told = `${answered.statusCode} ${answered.body}`;

    if (route.closed !== undefined) {
      expect(answered.statusCode, told).toBe(route.closed.status);
      expect(answered.body, told).toContain(route.closed.code);
      return;
    }
    expect(answered.statusCode, told).toBeLessThan(300);
    if (expected.namesTarget) {
      expect(IsolationCaller.names(answered.body, theirs), told).toBe(true);
    }
  }

  private async fromOutside(route: RouteCase, person: Person) {
    const call = route.call(this.theirs, this.own);
    const answered = await this.caller.request({
      person,
      route: route.route,
      call,
    });
    return {
      status: answered.statusCode,
      body: answered.body,
      told: IsolationCaller.told({
        response: answered,
        call,
        side: this.theirs,
      }),
    };
  }

  /** Each case with its title's parts, which vitest prints whole only when they are strings. */
  static titled(
    cases: readonly RouteCase[],
  ): (readonly [string, string, RouteCase])[] {
    return cases.map(
      (route) =>
        [route.route, route.detail ? `, ${route.detail}` : '', route] as const,
    );
  }
}
