/** A mention the classifier judged to need the viewer. */
export interface StubMentionNeedsYouItem {
  id: string;
  kind: 'mention';
  mention: {
    provider: string;
    externalId: string;
    author: string;
    excerpt: string;
    url: string;
    subject: string;
    urgency: number;
  };
  openedAt: string;
  resolvedAt: string | null;
}

/** The mention items the Needs you stub can hold. */
export class StubMentionItems {
  static named(props: {
    urgent: boolean;
    minutesAgo: number;
  }): StubMentionNeedsYouItem {
    return {
      id: `b0000000-0000-4000-8000-0000000000${props.urgent ? '13' : '12'}`,
      kind: 'mention',
      mention: {
        provider: 'github',
        externalId: props.urgent ? 'IC_urgent' : 'IC_calm',
        author: props.urgent ? 'Grace Example' : 'Linus Example',
        excerpt: props.urgent
          ? 'Production checkout is failing. Can you approve the hotfix?'
          : 'Could you take a look at the docs change when you have a moment?',
        url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
        subject: 'acme-widgets/storefront#3 Fix the cart',
        urgency: props.urgent ? 5 : 2,
      },
      openedAt: new Date(Date.now() - props.minutesAgo * 60_000).toISOString(),
      resolvedAt: null,
    };
  }
}
