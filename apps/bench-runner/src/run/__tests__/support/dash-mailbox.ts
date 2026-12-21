import {
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';
import { z } from 'zod';

const envelopeSchema = z.object({
  kind: z.string(),
  id: z.string(),
  payload: z.looseObject({}),
});

export type Envelope = z.infer<typeof envelopeSchema>;

const dashMailboxPropsSchema = z.object({
  root: z
    .string()
    .startsWith('/')
    .describe('The absolute path of the temporary mailbox root.'),
});

const contentSchema = z.json();

type Content = z.infer<typeof contentSchema>;

/** A temporary mailbox root, with the owner's side of it: answers, verdicts and a look at what the runner wrote. */
export class DashMailbox {
  readonly root: string;

  private constructor(props: z.input<typeof dashMailboxPropsSchema>) {
    this.root = dashMailboxPropsSchema.parse(props).root;
  }

  async remove(): Promise<void> {
    await rm(this.root, { recursive: true, force: true });
  }

  mailbox(): SessionMailbox {
    return new SessionMailbox({
      root: this.root,
      sessionId: DashMailbox.SESSION,
    });
  }

  async envelopes(kind: string): Promise<Envelope[]> {
    const folder = this.mailbox().outboxDirectory;
    const names = await readdir(folder).catch(() => []);
    const found: Envelope[] = [];

    for (const name of names.filter(
      (entry) => entry.endsWith('.json') && !entry.startsWith('.'),
    )) {
      const text = await readFile(path.join(folder, name), 'utf8');
      const envelope = envelopeSchema.parse(JSON.parse(text));
      if (envelope.kind === kind) {
        found.push(envelope);
      }
    }
    return found;
  }

  /** Waits until the runner has written `count` envelopes of `kind`, and returns them. */
  async untilEnvelopes(kind: string, count = 1): Promise<Envelope[]> {
    const startedAt = Date.now();

    for (;;) {
      const found = await this.envelopes(kind);
      if (found.length >= count) {
        return found;
      }
      if (Date.now() - startedAt > DashMailbox.LIMIT_MS) {
        throw new Error(`No ${count} ${kind} envelope(s) in the mailbox`);
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, DashMailbox.PAUSE_MS);
      });
    }
  }

  /** The owner's answer to a permission question, written the way Dash writes it. */
  async answer(props: {
    questionId: string;
    behavior: 'allow' | 'deny';
    note?: string;
  }): Promise<void> {
    const file = this.mailbox().answerFile(props.questionId);
    const decision =
      props.behavior === 'allow'
        ? { behavior: 'allow' }
        : { behavior: 'deny', note: props.note ?? 'Denied' };

    await this.write(file, {
      schemaVersion: '1.2',
      kind: 'agent.answer',
      id: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c56',
      emittedAt: new Date().toISOString(),
      payload: {
        questionId: props.questionId,
        sessionId: DashMailbox.SESSION,
        outcome: 'answered',
        answeredIn: 'dash',
        answers: [],
        decision,
      },
    });
  }

  /** Dash accepting one version of an artifact. */
  async accept(props: { artifactId: string; version: number }): Promise<void> {
    await this.write(
      this.mailbox().statusFile(props.artifactId, props.version),
      {
        schemaVersion: '1.1',
        kind: 'artifact.status',
        id: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c77',
        emittedAt: new Date().toISOString(),
        payload: {
          sessionId: DashMailbox.SESSION,
          artifactId: props.artifactId,
          artifactVersion: props.version,
          state: 'accepted',
          url: 'https://dash.example.com/artifacts/1',
          problems: [],
        },
      },
    );
  }

  /** Dash refusing one version of an artifact. */
  async refuse(props: { artifactId: string; version: number }): Promise<void> {
    await this.write(
      this.mailbox().refusedArtifactFile(props.artifactId, props.version),
      {
        artifactId: props.artifactId,
        version: props.version,
        reason: 'invalid',
        issues: [{ path: 'variants.0', message: 'The page is not valid.' }],
      },
    );
  }

  private async write(file: string, content: Content): Promise<void> {
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(content));
  }

  static readonly SESSION = 'session-1';
  private static readonly PAUSE_MS = 10;
  private static readonly LIMIT_MS = 10_000;

  static async create(): Promise<DashMailbox> {
    return new DashMailbox({
      root: await mkdtemp(path.join(tmpdir(), 'bench-runner-mailbox-')),
    });
  }
}
