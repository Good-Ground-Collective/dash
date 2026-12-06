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
      sessionDirectory: z.string(),
      outboxFile: z.string(),
      answerFile: z.string(),
      stopFile: z.string(),
      sessionDescriptorFile: z.string(),
    }),
  ),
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
    expect(mailbox.sessionDescriptorFile).toBe(expected.sessionDescriptorFile);
  });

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
  });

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
