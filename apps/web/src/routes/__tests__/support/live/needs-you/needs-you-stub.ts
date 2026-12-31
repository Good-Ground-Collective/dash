import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { AskAnswerStub } from './ask-answer-stub.ts';
import {
  NeedsYouItems,
  type StubNeedsYouItem,
  type StubSession,
} from './needs-you-items.ts';

const scenarioSchema = z.enum([
  'empty',
  'one',
  'several',
  'orphans',
  'asks',
  'repeats',
  'many-asks',
  'boundary',
  'mockups',
  'wide-mockups',
  'mockups-pair',
  'markup',
  'unversioned',
  'studio',
  'studio-two',
  'studio-single',
  'studio-document',
  'studio-blank-variant',
  'studio-then-plain',
  'studio-then-mockups',
  'actions',
  'permission',
  'permission-expired',
  'permission-expiring',
  'permission-pair',
  'permission-watched',
  'question-then-permission',
  'cards',
  'cards-with-question',
  'cards-with-unknown-kind',
]);

const scenarioItems = {
  empty: [],
  one: ['outbox'],
  several: ['outbox', 'options', 'markup', 'silent'],
  orphans: ['orphan', 'orphan-untitled'],
  asks: ['ask-layout', 'ask-banner'],
  repeats: ['ask-repeat'],
  'many-asks': ['ask-many'],
  boundary: ['ask-boundary'],
  mockups: ['ask-mockups'],
  'wide-mockups': ['ask-wide'],
  'mockups-pair': ['ask-mockups-pair'],
  markup: ['ask-markup'],
  unversioned: ['ask-unversioned'],
  studio: ['ask-studio'],
  'studio-two': ['ask-studio-two'],
  'studio-single': ['ask-studio-single'],
  'studio-document': ['ask-studio-document'],
  'studio-blank-variant': ['ask-studio-blank-variant'],
  'studio-then-plain': ['ask-studio', 'ask-layout'],
  'studio-then-mockups': ['ask-studio', 'ask-mockups'],
  actions: ['ask-actions'],
  permission: ['ask-permission'],
  'permission-expired': ['ask-permission-expired'],
  'permission-expiring': ['ask-permission-expiring'],
  'permission-pair': ['ask-permission', 'ask-permission-next'],
  'permission-watched': ['ask-permission-watched'],
  'question-then-permission': ['ask-layout', 'ask-permission'],
  cards: ['artifact-card', 'artifact-card-pending'],
  'cards-with-question': ['outbox', 'artifact-card'],
  'cards-with-unknown-kind': ['outbox', 'future-kind', 'artifact-card'],
} satisfies Record<z.infer<typeof scenarioSchema>, string[]>;

/** The shared event stream the stub publishes on. */
interface NeedsYouEvents {
  publish(frame: { type: string; data: object }): void;
}

interface StubJson {
  status: number;
  body: object;
}

const dismissPath = /^\/api\/needs-you\/([^/]+)\/dismiss$/u;

const itemNameSchema = z.enum(NeedsYouItems.NAMES);

const crowdSizeSchema = z.coerce.number().int().nonnegative();

const listsToFailSchema = z.coerce.number().int().positive().default(1);

/**
 * Mission Control's `GET /api/needs-you` for `MissionControlStub`, with `needs-you.opened` and
 * `needs-you.resolved` on the shared event stream. `POST /api/needs-you/__stub/scenario?name=`
 * sets the open items to a named scenario, such as `empty`, `one`, `several`, `orphans`, `asks`, `repeats`, `cards` or `cards-with-unknown-kind`, without any event, `POST
 * /api/needs-you/__stub/crowd?waiting=&toLookAt=` sets them to that many questions and artifact cards, `POST
 * /api/needs-you/__stub/open?item=` opens a named item as a heartbeat would, `POST
 * /api/needs-you/__stub/resolve?item=` resolves it, `POST /api/needs-you/__stub/fail` makes
 * the next list answer 503 (`?lists=` for more than one), and `POST /api/needs-you/__stub/fail-dismiss` does the same for
 * the next `POST /api/needs-you/:id/dismiss`, which resolves a lost agent's item or an artifact's card. `AskAnswerStub` serves
 * answering a question and closing one from elsewhere.
 */
export class NeedsYouStub {
  private open = new Map<string, StubNeedsYouItem>();
  private listsToFail = 0;
  private failNextDismiss = false;
  private readonly events: NeedsYouEvents;
  private readonly asks: AskAnswerStub;

  constructor(props: { events: NeedsYouEvents }) {
    this.events = props.events;
    this.asks = new AskAnswerStub({
      items: () => this.open,
      events: props.events,
    });
  }

  reset(): void {
    this.open = new Map();
    this.listsToFail = 0;
    this.failNextDismiss = false;
    this.asks.reset();
  }

  /** Closes the open Needs you item of a mention that was hidden, as Mission Control does, and tells the open pages. */
  dismissMention(props: { provider: string; externalId: string }): void {
    const item = [...this.open.values()].find(
      (held) =>
        held.kind === 'mention' &&
        held.mention.provider === props.provider &&
        held.mention.externalId === props.externalId,
    );
    if (item === undefined) return;

    this.open.delete(item.id);
    this.events.publish({
      type: 'needs-you.resolved',
      data: { ...item, resolvedAt: new Date().toISOString() },
    });
  }

  /** The sessions behind the open items that have one, for the Agents stub to list. */
  reportedSessions(): StubSession[] {
    return [...this.open.values()].flatMap((item) => {
      const session = NeedsYouItems.sessionOf(item);
      return session === null ? [] : [session];
    });
  }

  serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): void {
    if (AskAnswerStub.serves(props.url.pathname)) {
      void this.asks
        .serve(props)
        .then((reply) => this.respond(props.response, reply));
      return;
    }
    this.respond(props.response, this.route(props));
  }

  private respond(response: ServerResponse, reply: StubJson): void {
    response.writeHead(reply.status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(reply.body));
  }

  private route(props: {
    request: IncomingMessage;
    url: URL;
    signedIn: boolean;
  }): StubJson {
    const { pathname, searchParams } = props.url;
    if (pathname === '/api/needs-you/__stub/scenario') {
      const name = scenarioSchema.parse(searchParams.get('name'));
      this.open = new Map(
        scenarioItems[name].map((item, index) => {
          const entry = NeedsYouItems.named(item, { minutesAgo: 4 + index });
          return [entry.id, entry];
        }),
      );
      return { status: 200, body: { scenario: name } };
    }
    if (pathname === '/api/needs-you/__stub/crowd') {
      return { status: 200, body: { open: this.crowds(searchParams) } };
    }
    if (pathname === '/api/needs-you/__stub/open') {
      return { status: 200, body: { opened: this.opens(searchParams) } };
    }
    if (pathname === '/api/needs-you/__stub/resolve') {
      return { status: 200, body: { resolved: this.resolves(searchParams) } };
    }
    if (pathname === '/api/needs-you/__stub/fail') {
      this.listsToFail = listsToFailSchema.parse(
        searchParams.get('lists') ?? undefined,
      );
      return { status: 200, body: { failing: true } };
    }
    if (pathname === '/api/needs-you/__stub/fail-dismiss') {
      this.failNextDismiss = true;
      return { status: 200, body: { failing: true } };
    }
    const dismissing = dismissPath.exec(pathname);
    if (dismissing !== null && props.request.method === 'POST') {
      return this.dismisses(dismissing[1] ?? '');
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    if (this.listsToFail > 0) {
      this.listsToFail -= 1;
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }
    const items = [...this.open.values()].toSorted((left, right) =>
      right.openedAt.localeCompare(left.openedAt),
    );
    return { status: 200, body: { items } };
  }

  private dismisses(id: string): StubJson {
    if (this.failNextDismiss) {
      this.failNextDismiss = false;
      return { status: 503, body: { code: 'UNAVAILABLE' } };
    }
    const item = this.open.get(id);
    if (
      item?.kind !== 'stopped_responding' &&
      item?.kind !== 'needs_input' &&
      item?.kind !== 'artifact_to_look_at'
    ) {
      return { status: 404, body: { code: 'NEEDS_YOU_ITEM_NOT_FOUND' } };
    }

    this.open.delete(id);
    const dismissed =
      item.kind === 'needs_input'
        ? item
        : { ...item, resolvedAt: new Date().toISOString() };
    this.events.publish({ type: 'needs-you.resolved', data: dismissed });
    return { status: 200, body: dismissed };
  }

  private crowds(searchParams: URLSearchParams): number {
    const sizes = [
      ['outbox', crowdSizeSchema.parse(searchParams.get('waiting'))],
      ['artifact-card', crowdSizeSchema.parse(searchParams.get('toLookAt'))],
    ] as const;
    const items = sizes.flatMap(([name, size]) =>
      Array.from({ length: size }, (_, index) => {
        const item = NeedsYouItems.named(name, { minutesAgo: index });
        return { ...item, id: crypto.randomUUID() };
      }),
    );
    this.open = new Map(items.map((item) => [item.id, item]));
    return this.open.size;
  }

  private opens(searchParams: URLSearchParams): string {
    const name = itemNameSchema.parse(searchParams.get('item'));
    const item = NeedsYouItems.named(name, { minutesAgo: 0 });
    this.open.set(item.id, item);
    this.events.publish({ type: 'needs-you.opened', data: item });
    return item.id;
  }

  private resolves(searchParams: URLSearchParams): string {
    const name = itemNameSchema.parse(searchParams.get('item'));
    const { id } = NeedsYouItems.named(name, { minutesAgo: 0 });
    const item = this.open.get(id);
    if (item === undefined) return 'nothing open';

    this.open.delete(id);
    this.events.publish({
      type: 'needs-you.resolved',
      data: { ...item, resolvedAt: new Date().toISOString() },
    });
    return id;
  }
}
