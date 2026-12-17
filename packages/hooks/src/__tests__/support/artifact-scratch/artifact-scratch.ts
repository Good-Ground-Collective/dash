import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { agentArtifact } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

import { HookProcess } from '#src/__tests__/support/hook-process/hook-process.js';
import { RealWait } from '#src/__tests__/support/real-wait/real-wait.js';
import { HooksConfig } from '#src/config/hooks-config.js';
import {
  MailboxArtifactPublisher,
  type PublishedArtifact,
} from '#src/services/artifact-publisher/artifact-publisher.js';
import type { ArtifactRequest } from '#src/services/artifact-publisher/artifact-request.js';

/** A throwaway folder that doubles as the mailbox root, with helpers to make mockups, publish them and read back the envelope. */
export class ArtifactScratch {
  readonly directory: string;

  constructor() {
    this.directory = mkdtempSync(path.join(tmpdir(), 'dash-artifact-'));
  }

  mailbox(sessionId: string = ArtifactScratch.SESSION): SessionMailbox {
    return new SessionMailbox({ root: this.directory, sessionId });
  }

  async file(name: string, content: Buffer | string): Promise<string> {
    const target = path.join(this.directory, name);

    await writeFile(target, content);
    return target;
  }

  async mockup(name: string, body: string = name): Promise<string> {
    return this.file(name, `${ArtifactScratch.VIEWPORT}<p>${body}`);
  }

  async request(
    overrides: Partial<ArtifactRequest> = {},
  ): Promise<ArtifactRequest> {
    return {
      kind: 'html',
      widths: ['compact', 'wide'],
      title: 'Pick a layout',
      variants: [
        { key: 'A', label: 'Dense table', file: await this.mockup('a.html') },
        { key: 'B', label: 'Grouped', file: await this.mockup('b.html') },
      ],
      links: {},
      ...overrides,
    };
  }

  async publish(
    request: ArtifactRequest,
    publisher: MailboxArtifactPublisher = new MailboxArtifactPublisher(),
  ): Promise<PublishedArtifact> {
    return publisher.publish({
      mailbox: this.mailbox(),
      sessionId: ArtifactScratch.SESSION,
      request,
      now: ArtifactScratch.NOW,
    });
  }

  async envelope(envelopeId: string, sessionId?: string) {
    const text = await readFile(
      this.mailbox(sessionId).outboxFile(envelopeId),
      'utf8',
    );

    return agentArtifact.schema.parse(JSON.parse(text));
  }

  /** Records the bench daemon's service as installed in the state folder `runCommand` gives the command, so something is known to deliver. */
  async installBenchService(): Promise<void> {
    const serviceUnit = path.join(this.directory, 'bench-daemon.service');

    await writeFile(serviceUnit, '');
    await writeFile(
      new HooksConfig({
        stateDirectory: this.directory,
        mailboxRoot: this.directory,
      }).benchServicePath,
      JSON.stringify({ serviceUnit }),
    );
  }

  /** The envelope id of the one artifact in the session's outbox, once it is there. */
  async untilPublished(sessionId: string): Promise<string> {
    return RealWait.untilFound(async () => {
      const files = await readdir(
        this.mailbox(sessionId).outboxDirectory,
      ).catch(() => []);
      const published = files.find(
        (name) => name.endsWith('.json') && !name.startsWith('.'),
      );

      return published?.slice(0, -'.json'.length);
    }, `the artifact in the outbox of ${sessionId}`);
  }

  git(args: string[], directory: string = this.directory): void {
    execFileSync('git', args, { cwd: directory, stdio: 'ignore' });
  }

  /** Runs the real `dash-hooks artifact` process, in `directory`, with the session ID the environment gives it when one is passed. */
  runCommand(props: {
    args: string[];
    sessionId?: string;
    directory?: string;
  }) {
    const base = { AGENTIC_STATE_DIR: this.directory };
    const env =
      props.sessionId === undefined
        ? base
        : { ...base, CLAUDE_CODE_SESSION_ID: props.sessionId };

    return HookProcess.run({
      stateDirectory: this.directory,
      command: 'artifact',
      stdin: '',
      args: ['artifact', ...props.args],
      directory: props.directory ?? this.directory,
      env,
    });
  }

  async remove(): Promise<void> {
    await rm(this.directory, { recursive: true, force: true, maxRetries: 3 });
  }

  static readonly SESSION = 'session-a';
  static readonly NOW = new Date('2026-12-05T10:00:00Z');
  static readonly VIEWPORT =
    '<meta name="viewport" content="width=device-width">';
  static readonly COMMENT_ID = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
}
