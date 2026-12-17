import { createHash, randomUUID } from 'node:crypto';

import type {
  AgentArtifact,
  AgentQuestion,
} from '@good-ground-collective/agentic-communication-standards';

import { AgentQuestionFixtures } from '#src/questions/__tests__/support/agent-question-fixtures.ts';

type MediaType =
  AgentArtifact['payload']['variants'][number]['content']['mediaType'];

/** The bytes of one variant and the media type its envelope declares. */
export interface VariantContent {
  key: string;
  bytes: Buffer;
  mediaType: MediaType;
}

/** The artifact variant an option picks. */
export interface VariantPick {
  artifactId: string;
  key: string;
}

/** An artifact whose static validation fails, and the problem code it earns. */
export interface RejectedArtifactCase {
  name: string;
  kind: AgentArtifact['payload']['kind'];
  contents: VariantContent[];
  code: string;
}

/** The `agent.artifact` and `agent.question` 1.1 messages the mailbox tests send, and the content they name. */
export class ArtifactMailboxFixtures {
  static readonly CROSS_SITE_IMAGE =
    '<img src="https://cdn.example.com/a.png">';
  static readonly CROSS_SITE_SCRIPT =
    '<script src="https://cdn.example.com/a.js"></script>';

  /** An HTML page that passes validation, with `extra` added to its body. */
  static page(extra = ''): Buffer {
    return Buffer.from(
      `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{background:url(data:image/png;base64,AAAA)}</style></head><body><a href="https://example.com/docs">docs</a><a href="#top">top</a>${extra}</body></html>`,
    );
  }

  static sha256(bytes: Buffer): string {
    return createHash('sha256').update(bytes).digest('hex');
  }

  static html(key: string, extra = ''): VariantContent {
    return {
      key,
      bytes: ArtifactMailboxFixtures.page(extra),
      mediaType: 'text/html',
    };
  }

  /** A Markdown source that passes validation. */
  static markdown(key: string): VariantContent {
    return {
      key,
      bytes: Buffer.from(
        '# Eviction\n\nEntries are evicted when the cache is full.\n',
      ),
      mediaType: 'text/markdown',
    };
  }

  /** The two variants most artifacts in the tests have. */
  static pair(): VariantContent[] {
    return [
      ArtifactMailboxFixtures.html('a'),
      ArtifactMailboxFixtures.html('b', '<p>other</p>'),
    ];
  }

  static rejectedCases(): RejectedArtifactCase[] {
    const { html } = ArtifactMailboxFixtures;
    return [
      {
        name: 'a missing viewport',
        kind: 'html',
        contents: [
          {
            key: 'a',
            bytes: Buffer.from('<html><body>x</body></html>'),
            mediaType: 'text/html',
          },
        ],
        code: 'missing-viewport',
      },
      {
        name: 'an external image',
        kind: 'html',
        contents: [html('a', ArtifactMailboxFixtures.CROSS_SITE_IMAGE)],
        code: 'external-resource',
      },
      {
        name: 'a script in an SVG',
        kind: 'image',
        contents: [
          {
            key: 'a',
            bytes: Buffer.from(
              '<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>',
            ),
            mediaType: 'image/svg+xml',
          },
        ],
        code: 'external-resource',
      },
      {
        name: 'a media type that does not suit the kind',
        kind: 'html',
        contents: [
          { key: 'a', bytes: Buffer.from('# hi'), mediaType: 'text/markdown' },
        ],
        code: 'unsupported-kind',
      },
    ];
  }

  /** An `agent.artifact` for the session the question fixtures use, one variant per entry of `contents`. */
  static artifact(props: {
    artifactId?: string;
    version?: number;
    contents: VariantContent[];
    kind?: AgentArtifact['payload']['kind'];
    audience?: string | undefined;
    links?: AgentArtifact['payload']['links'];
  }): AgentArtifact {
    const message: AgentArtifact = {
      schemaVersion: '1.2',
      kind: 'agent.artifact',
      id: randomUUID(),
      emittedAt: '2026-12-05T09:30:00Z',
      payload: {
        sessionId: AgentQuestionFixtures.SESSION,
        artifactId: props.artifactId ?? randomUUID(),
        version: props.version ?? 1,
        title: 'Login screen',
        kind: props.kind ?? 'html',
        widths: ['compact', 'wide'],
        variants: props.contents.map(({ key, bytes, mediaType }) => ({
          key,
          label: `Option ${key}`,
          content: {
            sha256: ArtifactMailboxFixtures.sha256(bytes),
            bytes: bytes.byteLength,
            mediaType,
          },
        })),
      },
    };
    if (props.audience !== undefined) {
      message.payload.audience = props.audience;
    }
    if (props.links !== undefined) {
      message.payload.links = props.links;
    }
    return message;
  }

  /** An `agent.question` 1.1 about `artifactIds`, whose two options pick the variants named by `picks`, or variants `a` and `b` of the first artifact when omitted. */
  static question(props: {
    artifactIds: string[];
    picks?: [VariantPick, VariantPick];
  }): AgentQuestion {
    const base = AgentQuestionFixtures.message();
    const artifactId = props.artifactIds[0] ?? randomUUID();
    const [first, second] = props.picks ?? [
      { artifactId, key: 'a' },
      { artifactId, key: 'b' },
    ];
    return {
      ...base,
      payload: {
        ...base.payload,
        artifacts: props.artifactIds.map((id) => ({ artifactId: id })),
        questions: [
          {
            question: 'Which design should the login screen use?',
            header: 'Design',
            multiSelect: false,
            options: [
              { label: 'Option A', variant: first },
              { label: 'Option B', variant: second },
            ],
          },
        ],
      },
    };
  }
}
