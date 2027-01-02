import { z } from 'zod';
import { preparationStartRequestSchema } from '#lib/api/objective-missions/objective-mission-contracts.ts';

const preparationSchema = z.enum([
  'offered',
  'unavailable',
  'no-repository',
  'helps-only',
  'absent',
]);
export type PreparationScenario = z.infer<typeof preparationSchema>;
const prepareSchema = z.enum(['ok', 'open', 'refused']);
export type PrepareScenario = z.infer<typeof prepareSchema>;

interface Reply {
  status: number;
  body: object;
}

/**
 * The `preparation` of Mission Control's readiness answers, and
 * `POST /objectives/:id/mission/prepare`. Hooks:
 * `POST /objectives/__stub/preparation?name=offered|unavailable|no-repository|helps-only|absent`
 * picks what readiness says where preparing would help, `helps-only` and `absent` being older
 * Mission Control, and `__stub/mission-prepare?name=ok|open|refused` how a press is answered.
 */
export class MissionPreparationStub {
  private scenario: PreparationScenario = 'offered';
  private outcome: PrepareScenario = 'ok';
  private requests: object[] = [];

  /** The bodies of the presses that opened a chat. */
  get prepared(): object[] {
    return this.requests;
  }

  /** Whether readiness says the objective has no repository of its own. */
  get objectiveHasNoRepository(): boolean {
    return this.scenario === 'no-repository';
  }

  reset(): void {
    this.scenario = 'offered';
    this.outcome = 'ok';
    this.requests = [];
  }

  /** `null` for any other hook. */
  hook(url: URL): Reply | null {
    const name = url.searchParams.get('name');
    if (url.pathname === '/objectives/__stub/preparation') {
      this.scenario = preparationSchema.parse(name);
    } else if (url.pathname === '/objectives/__stub/mission-prepare') {
      this.outcome = prepareSchema.parse(name);
    } else {
      return null;
    }
    return { status: 200, body: {} };
  }

  /** The answer to a prepare request, chatting in `threadId`, `null` for any other. */
  answer(props: {
    url: URL;
    method: string;
    body: string;
    threadId: string;
  }): Reply | null {
    if (
      props.method !== 'POST' ||
      !/^\/objectives\/[^/]+\/mission\/prepare$/u.test(props.url.pathname)
    ) {
      return null;
    }
    const request = preparationStartRequestSchema.safeParse(
      JSON.parse(props.body),
    );
    if (!request.success) {
      return { status: 400, body: { code: 'FST_ERR_VALIDATION' } };
    }
    if (this.outcome === 'refused') {
      return { status: 409, body: { code: 'AGENT_GITHUB_APP_REFUSED' } };
    }
    this.requests.push(request.data);
    return {
      status: this.outcome === 'open' ? 200 : 201,
      body: { threadId: props.threadId, taskId: props.threadId },
    };
  }

  report(props: { helps: boolean }): object | undefined {
    const { helps } = props;
    if (this.scenario === 'absent') return undefined;
    if (this.scenario === 'helps-only') return { helps };
    const available = this.scenario !== 'unavailable';
    return {
      helps,
      available,
      reason: available ? null : 'The bench is offline.',
      repository: this.objectiveHasNoRepository ? null : 'acme/app',
      suggestedRepositories: this.objectiveHasNoRepository ? ['acme/app'] : [],
    };
  }
}
