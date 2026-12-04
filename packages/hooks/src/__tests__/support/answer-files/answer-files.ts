import { mkdirSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { AgentAnswer } from '@good-ground-collective/agentic-communication-standards';
import { SessionMailbox } from '@good-ground-collective/agentic-communication-standards/mailbox';

/** Answer files for one question in a scratch mailbox root, written the way Dash writes them: a temp dot-file, then a rename. */
export class AnswerFiles {
  private readonly root: string;

  constructor(root: string) {
    this.root = root;
  }

  fileOf(sessionId: string): string {
    return new SessionMailbox({
      root: this.root,
      sessionId,
    }).answerFile(AnswerFiles.QUESTION_ID);
  }

  /** Writes `content`, which is a valid `agent.answer` of outcome `answered` unless given. */
  async write(
    sessionId: string,
    content: string = AnswerFiles.ANSWER,
  ): Promise<string> {
    const file = this.fileOf(sessionId);
    const temporary = path.join(
      path.dirname(file),
      `.${AnswerFiles.QUESTION_ID}.tmp`,
    );

    mkdirSync(path.dirname(file), { recursive: true });
    await writeFile(temporary, content);
    await rename(temporary, file);

    return file;
  }

  static readonly QUESTION_ID = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
  static readonly ANSWER = AnswerFiles.envelope();

  /** An `agent.answer` envelope as Dash writes it, with the payload fields overridden. */
  static envelope(payload: Partial<AgentAnswer['payload']> = {}): string {
    return JSON.stringify({
      schemaVersion: '1.0',
      kind: 'agent.answer',
      id: '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c56',
      emittedAt: '2026-12-04T10:00:00.000Z',
      payload: {
        questionId: AnswerFiles.QUESTION_ID,
        sessionId: 'session-a',
        outcome: 'answered',
        answeredIn: 'dash',
        answers: [{ question: 'Proceed?', selected: ['Yes'] }],
        ...payload,
      },
    });
  }
}
