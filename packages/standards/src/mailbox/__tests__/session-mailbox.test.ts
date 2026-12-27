import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import {
  MailboxPathError,
  SessionMailbox,
  sessionDescriptorSchema,
} from '#src/mailbox/index.js';

const environmentSchema = z.record(z.string(), z.string());

const pathCasesSchema = z.object({
  roots: z.array(
    z.object({
      description: z.string(),
      env: environmentSchema,
      home: z.string(),
      root: z.string(),
    }),
  ),
  stems: z.array(z.object({ sessionId: z.string(), stem: z.string() })),
  sessions: z.array(
    z.object({
      env: environmentSchema,
      home: z.string(),
      sessionId: z.string(),
      envelopeId: z.string(),
      questionId: z.string(),
      artifactId: z.string(),
      artifactVersion: z.number(),
      sha256: z.string(),
      sessionDirectory: z.string(),
      outboxFile: z.string(),
      answerFile: z.string(),
      stopFile: z.string(),
      commentFile: z.string(),
      statusFile: z.string(),
      refusedArtifactFile: z.string(),
      noteId: z.string(),
      refusedNoteFile: z.string(),
      artifactsDirectory: z.string(),
      artifactFile: z.string(),
      sessionDescriptorFile: z.string(),
      requestId: z.string(),
      servicesDirectory: z.string(),
      serviceRequestFile: z.string(),
      serviceReplyFile: z.string(),
    }),
  ),
  readers: z.array(
    z.object({
      env: environmentSchema,
      home: z.string(),
      reader: z.string(),
      readersDirectory: z.string(),
      readerFile: z.string(),
    }),
  ),
  invalidReaders: z.array(z.string()),
  invalidRequestIds: z.array(z.string()).nonempty(),
});

const cases = pathCasesSchema.parse(
  JSON.parse(
    readFileSync(
      new URL('../../../fixtures/mailbox/paths.json', import.meta.url),
      'utf8',
    ),
  ),
);

describe('SessionMailbox', () => {
  it.each(cases.roots)('root: $description', ({ env, home, root }) => {
    expect(SessionMailbox.root(env, home)).toBe(root);
  });

  it.each(cases.stems)('stem: $sessionId', ({ sessionId, stem }) => {
    expect(SessionMailbox.sessionStem(sessionId)).toBe(stem);
  });

  it.each(cases.sessions)('paths: $sessionId', (expected) => {
    const mailbox = new SessionMailbox({
      root: SessionMailbox.root(expected.env, expected.home),
      sessionId: expected.sessionId,
    });

    expect(mailbox.sessionDirectory).toBe(expected.sessionDirectory);
    expect(mailbox.outboxFile(expected.envelopeId)).toBe(expected.outboxFile);
    expect(mailbox.answerFile(expected.questionId)).toBe(expected.answerFile);
    expect(mailbox.stopFile(expected.envelopeId)).toBe(expected.stopFile);
    expect(mailbox.commentFile(expected.envelopeId)).toBe(expected.commentFile);
    expect(
      mailbox.statusFile(expected.artifactId, expected.artifactVersion),
    ).toBe(expected.statusFile);
    expect(
      mailbox.refusedArtifactFile(
        expected.artifactId,
        expected.artifactVersion,
      ),
    ).toBe(expected.refusedArtifactFile);
    expect(mailbox.refusedNoteFile(expected.noteId)).toBe(
      expected.refusedNoteFile,
    );
    expect(mailbox.artifactsDirectory).toBe(expected.artifactsDirectory);
    expect(mailbox.artifactFile(expected.sha256)).toBe(expected.artifactFile);
    expect(mailbox.sessionDescriptorFile).toBe(expected.sessionDescriptorFile);
    expect(mailbox.servicesDirectory).toBe(expected.servicesDirectory);
    expect(mailbox.serviceRequestFile(expected.requestId)).toBe(
      expected.serviceRequestFile,
    );
    expect(mailbox.serviceReplyFile(expected.requestId)).toBe(
      expected.serviceReplyFile,
    );
  });
});

describe('SessionMailbox refusals', () => {
  it('has no root when neither the environment nor home is absolute', () => {
    expect(() => SessionMailbox.root({}, '')).toThrow(MailboxPathError);
  });

  it('refuses a file ID that could leave the folder', () => {
    const mailbox = new SessionMailbox({ root: '/state', sessionId: 's' });

    expect(() => mailbox.outboxFile('../escape')).toThrow(MailboxPathError);
    expect(() => mailbox.answerFile('a/b')).toThrow(MailboxPathError);
    expect(() => mailbox.answerFile('')).toThrow(MailboxPathError);
    expect(() => mailbox.stopFile('../escape')).toThrow(MailboxPathError);
    expect(() => mailbox.stopFile('')).toThrow(MailboxPathError);
    expect(() => mailbox.commentFile('../escape')).toThrow(MailboxPathError);
    expect(() => mailbox.statusFile('../escape', 1)).toThrow(MailboxPathError);
    expect(() => mailbox.statusFile('a', 0)).toThrow(MailboxPathError);
    expect(() => mailbox.refusedArtifactFile('../escape', 1)).toThrow(
      MailboxPathError,
    );
    expect(() => mailbox.refusedArtifactFile('a', 0)).toThrow(MailboxPathError);
    expect(() => mailbox.refusedNoteFile('../escape')).toThrow(
      MailboxPathError,
    );
    expect(() => mailbox.artifactFile('../escape')).toThrow(MailboxPathError);
    expect(() => mailbox.artifactFile('A'.repeat(64))).toThrow(
      MailboxPathError,
    );
  });

  it.each(cases.invalidRequestIds)(
    'refuses the service request id %j',
    (requestId) => {
      const mailbox = new SessionMailbox({ root: '/state', sessionId: 's' });

      expect(() => mailbox.serviceRequestFile(requestId)).toThrow(
        MailboxPathError,
      );
      expect(() => mailbox.serviceReplyFile(requestId)).toThrow(
        MailboxPathError,
      );
    },
  );

  it('refuses an empty session ID, which would be the root itself', () => {
    expect(() => new SessionMailbox({ root: '/state', sessionId: '' })).toThrow(
      MailboxPathError,
    );
  });

  it('refuses a root that is not absolute', () => {
    expect(
      () => new SessionMailbox({ root: 'relative', sessionId: 'x' }),
    ).toThrow(MailboxPathError);
  });
});

describe('SessionMailbox readers', () => {
  it.each(cases.readers)('paths: $reader', (expected) => {
    const root = SessionMailbox.root(expected.env, expected.home);

    expect(SessionMailbox.readersDirectory(root)).toBe(
      expected.readersDirectory,
    );
    expect(SessionMailbox.readerFile(root, expected.reader)).toBe(
      expected.readerFile,
    );
  });

  it.each(cases.invalidReaders)('refuses the reader name %j', (reader) => {
    expect(() => SessionMailbox.readerFile('/state', reader)).toThrow(
      MailboxPathError,
    );
  });
});

describe('sessionDescriptorSchema', () => {
  it('accepts the two roles and rejects any other', () => {
    expect(
      sessionDescriptorSchema.safeParse({ role: 'orchestrator' }).success,
    ).toBe(true);
    expect(sessionDescriptorSchema.safeParse({ role: 'worker' }).success).toBe(
      true,
    );
    expect(sessionDescriptorSchema.safeParse({ role: 'boss' }).success).toBe(
      false,
    );
  });
});
