import { vi } from 'vitest';
import { z } from 'zod';

import {
  bench,
  otherBench,
} from '#src/agents/__tests__/support/agent-heartbeat-fixtures.ts';
import { AnswerHandoffRequests } from '#src/questions/__tests__/support/answer-handoff-requests.ts';
import { ArtifactScenario } from '#src/questions/__tests__/support/artifacts/artifact-scenario.ts';
import { InboxArrangements } from '#src/questions/__tests__/support/inbox/inbox-arrangements.ts';
import { InboxRequests } from '#src/questions/__tests__/support/inbox/inbox-requests.ts';
import { QuestionsHarness } from '#src/questions/__tests__/support/questions-harness.ts';

const inboxWorldPropsSchema = z.object({
  served: z.custom<QuestionsHarness>(),
  inbox: z.custom<InboxRequests>(),
  scenario: z.custom<ArtifactScenario>(),
  arranged: z.custom<InboxArrangements>(),
  handoff: z.custom<AnswerHandoffRequests>(),
  grace: z.object({
    key: z.string(),
    userId: z.string(),
    principalId: z.string(),
  }),
});

/** A running `QuestionsHarness` with the bench key and a second principal, Grace's, and a clock that only moves when a test moves it, so items made one after another have distinct times. */
export class InboxWorld {
  readonly served: QuestionsHarness;
  readonly inbox: InboxRequests;
  readonly scenario: ArtifactScenario;
  readonly arranged: InboxArrangements;
  readonly grace: { key: string; userId: string; principalId: string };
  private readonly handoff: AnswerHandoffRequests;

  private constructor(props: z.input<typeof inboxWorldPropsSchema>) {
    const parsed = inboxWorldPropsSchema.parse(props);
    this.served = parsed.served;
    this.inbox = parsed.inbox;
    this.scenario = parsed.scenario;
    this.arranged = parsed.arranged;
    this.grace = parsed.grace;
    this.handoff = parsed.handoff;
  }

  /** Moves the clock one second on. */
  later(): void {
    vi.setSystemTime(Date.now() + 1000);
  }

  /** Moves the clock on, then answers a new question in Dash as the owner, and answers the question's id. */
  async answered(): Promise<string> {
    this.later();
    return this.handoff.answered({
      reporterName: 'seth-laptop',
      authorization: this.served.benchKey(),
      userId: this.served.ownerId(),
    });
  }

  async stop(): Promise<void> {
    await this.served.stop();
    vi.useRealTimers();
  }

  static async start(): Promise<InboxWorld> {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });
    const served = await QuestionsHarness.start();
    await served.useBenchKey(bench);
    const graceCookie = await served.accounts.signIn({
      email: 'grace@example.com',
    });
    const created = await served.accounts.createAccount({
      cookie: graceCookie,
      account: otherBench,
    });
    return new InboxWorld({
      served,
      inbox: new InboxRequests({ served }),
      scenario: new ArtifactScenario({ served }),
      arranged: new InboxArrangements({ served }),
      handoff: new AnswerHandoffRequests({ served }),
      grace: {
        key: `Bearer ${created.apiKey.secret}`,
        userId: served.accounts.personIdOf({ email: 'grace@example.com' }),
        principalId: created.serviceAccount.id,
      },
    });
  }
}
