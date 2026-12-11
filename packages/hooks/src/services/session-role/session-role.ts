import { readFile } from 'node:fs/promises';

import {
  type SessionMailbox,
  sessionDescriptorSchema,
} from '@good-ground-collective/agentic-communication-standards/mailbox';

import { jsonLineSchema } from '#src/contracts/json-line.js';

/** What a session's `session.json` says about it. */
export class SessionRole {
  /** A missing or unreadable descriptor means a worker. */
  static async isOrchestrator(mailbox: SessionMailbox): Promise<boolean> {
    const text = await readFile(mailbox.sessionDescriptorFile, 'utf8').catch(
      () => '',
    );
    const descriptor = jsonLineSchema
      .pipe(sessionDescriptorSchema)
      .safeParse(text);

    return descriptor.success && descriptor.data.role === 'orchestrator';
  }
}
