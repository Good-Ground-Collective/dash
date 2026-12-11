import { SampleNeedsYouItems } from '#lib/needs-you/__tests__/support/sample-needs-you-items.ts';
import type { NeedsYouAsk } from '#lib/needs-you/needs-you-ask-contracts.ts';
import type { OpenQuestion } from '#lib/needs-you/needs-you-item-kinds.ts';

export const layoutAndColumns: NeedsYouAsk['questions'] = [
  {
    question: 'Which layout?',
    header: 'Layout',
    multiSelect: false,
    options: [
      { label: 'Dense table', preview: 'table' },
      { label: 'Grouped by bench', preview: 'grouped' },
    ],
    recommended: 'Dense table',
  },
  {
    question: 'Which columns?',
    header: 'Columns',
    multiSelect: true,
    options: [
      { label: 'Tool' },
      { label: 'Branch' },
      { label: 'Tokens' },
      { label: 'Started' },
    ],
  },
];

/** An open question to answer in tests, one card of an item. */
export class Asking {
  static readonly QUESTION_ID = 'c0000000-0000-4000-8000-000000000001';

  static card(
    props: {
      itemId?: string | undefined;
      questionId?: string | undefined;
      questions?: NeedsYouAsk['questions'];
    } = {},
  ): OpenQuestion {
    const item = SampleNeedsYouItems.question({
      id: props.itemId ?? 'aaaaaaaa-0000-4000-8000-000000000001',
      openedAt: '2026-12-04T11:56:00.000Z',
      questionIds: [props.questionId ?? Asking.QUESTION_ID],
      questions: props.questions ?? layoutAndColumns,
    });
    const [ask] = item.asks;
    if (ask === undefined) throw new Error('The sample item asks a question');
    return { item, ask };
  }

  /** An open permission ask to run `command` in Bash, which expires at `expiresAt`. */
  static permission(props: {
    itemId?: string;
    questionId?: string;
    expiresAt: Date;
    command?: string;
  }): OpenQuestion {
    const { item, ask } = Asking.card({
      itemId: props.itemId,
      questionId: props.questionId,
      questions: [
        {
          question: 'Allow this tool run?',
          header: 'Permission',
          multiSelect: false,
          options: [{ label: 'Allow once' }, { label: 'Deny' }],
        },
      ],
    });
    return {
      item,
      ask: {
        ...ask,
        permission: {
          tool: 'Bash',
          command: props.command ?? 'pnpm test',
          cwd: '/work/dash',
          expiresAt: props.expiresAt,
        },
      },
    };
  }
}
