import { z } from 'zod';

const scenarioSchema = z.enum(['none', 'listed', 'short', 'failing']);

type AttentionScenario = z.infer<typeof scenarioSchema>;

interface AttentionStubReply {
  status: number;
  body: object;
}

const answerPropsSchema = z.object({
  url: z.instanceof(URL),
  signedIn: z.boolean(),
});

/** The wire shapes of one stuck passkey ticket and the reasons it is listed. */
class StuckTicket {
  static of(issue: number, title: string, reasons: object[]) {
    return {
      ticket: {
        id: `I_stuck_${String(issue)}`,
        title,
        url: `https://github.com/acme-labs/api/issues/${String(issue)}`,
        ref: `acme-labs/api#${String(issue)}`,
        epicId: 'E_passkeys',
        epicTitle: 'Sign-in with passkeys',
      },
      reasons,
    };
  }

  static blockedBy(...refs: string[]) {
    const by = refs.map((ref) => {
      const issue = ref.slice(ref.indexOf('#') + 1);
      return { id: `I_blocker_${issue}`, ref, title: `Blocker ${issue}` };
    });
    return { kind: 'blocked', by };
  }

  static overdue(days: number) {
    return { kind: 'overdue', dueDate: '2026-12-20', days };
  }

  static idle(workingDays: number) {
    return { kind: 'idle', since: '2026-12-18T10:00:00.000Z', workingDays };
  }
}

const items = [
  StuckTicket.of(310, 'Rate-limit sign-in attempts', [
    StuckTicket.blockedBy('acme-labs/api#1228'),
    StuckTicket.overdue(3),
  ]),
  StuckTicket.of(312, 'Explain a refused passkey', [
    StuckTicket.blockedBy(
      'acme-platform-engineering/identity-and-access-gateway-service#1228',
      'acme-labs/api#1229',
      'acme-labs/api#1230',
    ),
  ]),
  StuckTicket.of(313, 'Hash recovery codes', [StuckTicket.overdue(1)]),
  StuckTicket.of(311, 'Show a passkey nickname', [StuckTicket.idle(4)]),
];

const incomplete = [
  {
    epicId: 'E_status',
    epicTitle: 'A status page anyone can read during an outage',
    read: 50,
    total: null,
  },
];

const reports = {
  none: { status: 200, body: { items: [], incomplete: [] } },
  listed: { status: 200, body: { items, incomplete } },
  short: { status: 200, body: { items: [], incomplete } },
  failing: { status: 503, body: { code: 'UNAVAILABLE' } },
} satisfies Record<AttentionScenario, AttentionStubReply>;

/**
 * Mission Control's `GET /objectives/:id/attention`. `POST /objectives/__stub/attention?name=`
 * picks `none` (the default), `listed` (four stuck passkey tickets, and a status page epic read
 * short), `short` (nothing stuck, the same epic read short) or `failing`.
 */
export class ObjectivesAttentionStub {
  private scenario: AttentionScenario = 'none';

  reset(): void {
    this.scenario = 'none';
  }

  /** The stub's answer to the attention read or hook, `null` for any other path. */
  answer(props: z.input<typeof answerPropsSchema>): AttentionStubReply | null {
    const { url, signedIn } = answerPropsSchema.parse(props);
    const { pathname, searchParams } = url;
    if (pathname === '/objectives/__stub/attention') {
      this.scenario = scenarioSchema.parse(searchParams.get('name'));
      return { status: 200, body: { scenario: this.scenario } };
    }
    if (!/^\/objectives\/[^/]+\/attention$/u.test(pathname)) return null;
    if (!signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    return reports[this.scenario];
  }
}
