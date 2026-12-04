import { mkdirSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import path from 'node:path';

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

  async write(sessionId: string): Promise<string> {
    const file = this.fileOf(sessionId);
    const temporary = path.join(
      path.dirname(file),
      `.${AnswerFiles.QUESTION_ID}.tmp`,
    );

    mkdirSync(path.dirname(file), { recursive: true });
    await writeFile(temporary, AnswerFiles.ANSWER);
    await rename(temporary, file);

    return file;
  }

  static readonly QUESTION_ID = '0198f3c2-7d5e-7a41-9b0c-3f2a6d1e8c55';
  static readonly ANSWER = '{"kind":"agent.answer"}';
}
