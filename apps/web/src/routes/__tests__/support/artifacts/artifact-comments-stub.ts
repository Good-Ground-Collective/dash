import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { StubRequest } from '#support/stub-request.ts';

/** The shared event stream the stub publishes on. */
interface CommentEvents {
  publish(frame: { type: string; data: object }): void;
}

interface StoredTextAnchor {
  quote: string;
  prefix: string;
  suffix: string;
  sourceLines: { start: number; end: number };
}

interface StoredComment {
  id: string;
  artifactId: string;
  version: number;
  variantKey: string | null;
  authorUserId: string;
  authorName: string;
  body: string;
  anchor: {
    selector: string;
    textSnippet: string;
    box: { x: number; y: number; width: number; height: number };
    viewportWidth: number;
  } | null;
  textAnchor: StoredTextAnchor | null;
  number: number;
  status: 'open' | 'addressed' | 'resolved';
  addressedInVersion: number | null;
  createdAt: string;
  updatedAt: string;
}

interface StubJson {
  status: number;
  body: object;
}

const commentsPath = /^\/api\/artifacts\/([^/]+)\/comments$/u;
const resolvePath = /^\/api\/artifacts\/([^/]+)\/comments\/([^/]+)\/resolve$/u;

const anchorSchema = z.object({
  selector: z.string(),
  textSnippet: z.string(),
  box: z.object({
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number(),
  }),
  viewportWidth: z.number(),
});

const textAnchorSchema = z.object({
  quote: z.string().min(1),
  prefix: z.string(),
  suffix: z.string(),
  sourceLines: z.object({ start: z.number().int(), end: z.number().int() }),
});

const noteBodySchema = z.object({
  version: z.number().int(),
  body: z.string().min(1),
  variantKey: z.string().optional(),
  anchor: anchorSchema.optional(),
  textAnchor: textAnchorSchema.optional(),
});

const studioArtifactId = 'd0000000-0000-4000-8000-000000000041';

/**
 * Mission Control's `GET` and `POST /api/artifacts/:artifactId/comments` for `MissionControlStub`.
 * The Studio artifact starts with a pinned comment a newer version answered and a general note still
 * waiting on the agent. A posted note is stored and announced as `artifact.comments-changed`, as Mission
 * Control does. `POST /api/artifacts/__stub/arrive?artifact=&body=` adds a comment from elsewhere and
 * announces it the same way, `POST /api/artifacts/__stub/arrive-passage?quote=&version=&variant=` adds a comment on a passage
 * of a document the same way, `POST .../comments/:commentId/resolve` marks one resolved and announces it, `POST /api/artifacts/__stub/reset` restores the starting comments, `POST /api/artifacts/__stub/fail` makes the next post or resolve answer 500, and `GET
 * /api/artifacts/__stub/posted` lists the notes posted from the page.
 */
export class ArtifactCommentsStub {
  private comments = new Map<string, StoredComment[]>();
  private posted: ({ artifactId: string } & z.infer<typeof noteBodySchema>)[] =
    [];
  private failNext = false;
  private readonly events: CommentEvents;

  constructor(props: { events: CommentEvents }) {
    this.events = props.events;
    this.reset();
  }

  reset(): void {
    this.posted = [];
    this.failNext = false;
    this.comments = new Map([
      [studioArtifactId, ArtifactCommentsStub.seeded()],
    ]);
  }

  async serve(props: {
    request: IncomingMessage;
    response: ServerResponse;
    url: URL;
    signedIn: boolean;
  }): Promise<void> {
    const reply = await this.route(props);
    props.response.writeHead(reply.status, {
      'content-type': 'application/json',
    });
    props.response.end(JSON.stringify(reply.body));
  }

  private async route(props: {
    request: IncomingMessage;
    url: URL;
    signedIn: boolean;
  }): Promise<StubJson> {
    const { pathname, searchParams } = props.url;
    if (pathname === '/api/artifacts/__stub/arrive') {
      return this.arrives({
        artifactId: searchParams.get('artifact') ?? studioArtifactId,
        body: searchParams.get('body') ?? 'A comment from elsewhere',
      });
    }
    if (pathname === '/api/artifacts/__stub/arrive-passage') {
      return this.arrivesOnPassage({
        quote: searchParams.get('quote') ?? '',
        version: Number(searchParams.get('version') ?? 3),
        variantKey: searchParams.get('variant') ?? 'reading',
      });
    }
    if (pathname === '/api/artifacts/__stub/reset') {
      this.reset();
      return { status: 200, body: { reset: true } };
    }
    if (pathname === '/api/artifacts/__stub/fail') {
      this.failNext = true;
      return { status: 200, body: { failing: true } };
    }
    if (pathname === '/api/artifacts/__stub/posted') {
      return { status: 200, body: { posted: this.posted } };
    }
    if (!props.signedIn) {
      return { status: 401, body: { code: 'SIGN_IN_REQUIRED' } };
    }
    const resolving = resolvePath.exec(pathname);
    if (resolving !== null) {
      return this.resolves({
        artifactId: resolving[1] ?? '',
        commentId: resolving[2] ?? '',
      });
    }
    const artifactId = commentsPath.exec(pathname)?.[1] ?? '';
    if (props.request.method === 'POST') {
      return this.posts({
        artifactId,
        body: await StubRequest.body(props.request),
      });
    }
    return {
      status: 200,
      body: { comments: this.comments.get(artifactId) ?? [] },
    };
  }

  private posts(props: { artifactId: string; body: string }): StubJson {
    if (this.failNext) {
      this.failNext = false;
      return { status: 500, body: { code: 'UNAVAILABLE' } };
    }
    const note = noteBodySchema.parse(JSON.parse(props.body));
    this.posted.push({ artifactId: props.artifactId, ...note });
    const comment = this.add({
      artifactId: props.artifactId,
      version: note.version,
      body: note.body,
      variantKey: note.variantKey ?? null,
      anchor: note.anchor ?? null,
      textAnchor: note.textAnchor ?? null,
    });
    return { status: 201, body: comment };
  }

  private resolves(props: { artifactId: string; commentId: string }): StubJson {
    if (this.failNext) {
      this.failNext = false;
      return { status: 500, body: { code: 'UNAVAILABLE' } };
    }
    const held = this.comments.get(props.artifactId) ?? [];
    const found = held.find(({ id }) => id === props.commentId);
    if (found === undefined) {
      return { status: 404, body: { code: 'ARTIFACT_COMMENT_NOT_FOUND' } };
    }
    const resolved: StoredComment = { ...found, status: 'resolved' };
    this.comments.set(
      props.artifactId,
      held.map((comment) => (comment.id === found.id ? resolved : comment)),
    );
    this.events.publish({
      type: 'artifact.comments-changed',
      data: { artifactId: props.artifactId },
    });
    return { status: 200, body: resolved };
  }

  private arrives(props: { artifactId: string; body: string }): StubJson {
    const comment = this.add({
      ...props,
      version: 3,
      variantKey: null,
      anchor: null,
      textAnchor: null,
    });
    return { status: 200, body: { arrived: comment.id } };
  }

  private arrivesOnPassage(props: {
    quote: string;
    version: number;
    variantKey: string;
  }): StubJson {
    const comment = this.add({
      artifactId: studioArtifactId,
      version: props.version,
      body: `About “${props.quote}”`,
      variantKey: props.variantKey,
      anchor: null,
      textAnchor: {
        quote: props.quote,
        prefix: '',
        suffix: '',
        sourceLines: { start: 3, end: 3 },
      },
    });
    return { status: 200, body: { arrived: comment.id } };
  }

  private add(props: {
    artifactId: string;
    version: number;
    body: string;
    variantKey: string | null;
    anchor: StoredComment['anchor'];
    textAnchor: StoredComment['textAnchor'];
  }): StoredComment {
    const held = this.comments.get(props.artifactId) ?? [];
    const now = new Date().toISOString();
    const comment: StoredComment = {
      id: `f0000000-0000-4000-8000-${String(held.length + 1).padStart(12, '0')}`,
      artifactId: props.artifactId,
      version: props.version,
      variantKey: props.variantKey,
      authorUserId: 'a0000000-0000-4000-8000-000000000001',
      authorName: 'Ada Lovelace',
      body: props.body,
      anchor: props.anchor,
      textAnchor: props.textAnchor,
      number: held.length + 1,
      status: 'open',
      addressedInVersion: null,
      createdAt: now,
      updatedAt: now,
    };
    this.comments.set(props.artifactId, [...held, comment]);
    this.events.publish({
      type: 'artifact.comments-changed',
      data: { artifactId: props.artifactId },
    });
    return comment;
  }

  static serves(pathname: string): boolean {
    return (
      commentsPath.test(pathname) ||
      resolvePath.test(pathname) ||
      pathname.startsWith('/api/artifacts/__stub')
    );
  }

  private static seeded(): StoredComment[] {
    const base = {
      artifactId: studioArtifactId,
      authorUserId: 'a0000000-0000-4000-8000-000000000001',
      authorName: 'Ada Lovelace',
    };
    return [
      {
        ...base,
        id: 'f0000000-0000-4000-8000-000000000001',
        version: 2,
        variantKey: 'A',
        body: 'Show the tool only while it is running; blank when idle.',
        anchor: {
          selector: 'thead th:nth-child(5)',
          textSnippet: 'Tool',
          box: { x: 410, y: 62, width: 60, height: 24 },
          viewportWidth: 420,
        },
        textAnchor: null,
        number: 1,
        status: 'addressed',
        addressedInVersion: 3,
        createdAt: '2026-12-04T11:40:00.000Z',
        updatedAt: '2026-12-04T11:50:00.000Z',
      },
      {
        ...base,
        id: 'f0000000-0000-4000-8000-000000000002',
        version: 3,
        variantKey: null,
        body: 'Bench headers should carry utilisation, like the Benches page will.',
        anchor: null,
        textAnchor: null,
        number: 2,
        status: 'open',
        addressedInVersion: null,
        createdAt: '2026-12-04T11:55:00.000Z',
        updatedAt: '2026-12-04T11:55:00.000Z',
      },
    ];
  }
}
