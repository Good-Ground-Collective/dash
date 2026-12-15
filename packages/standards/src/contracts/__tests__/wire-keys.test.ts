import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ContractFixtures } from '#src/contracts/__tests__/support/contract-fixtures.js';
import { codeReview } from '#src/contracts/code-review/code-review.js';
import { codeReviewTransport } from '#src/contracts/code-review/code-review-transport.js';
import { WireKeys } from '#src/contracts/wire-keys.js';
import {
  validateCodeReview,
  validateCodeReviewTransport,
  validateSubagentStatus,
} from '#src/contracts/validators.js';

describe('a code review', () => {
  it('parses a snake_case code review into camelCase keys', async () => {
    const changes = validateCodeReview(
      await ContractFixtures.document(codeReview, 'valid/changes-needed.json'),
    );
    expect(changes.ok).toBe(true);
    if (!changes.ok) return;
    expect(changes.value).toMatchObject({
      contractVersion: 1,
      schemaRevision: 1,
      reviewComplete: true,
      outcomeReason: 'One blocker remains.',
      remainingRisk: 'No new risk.',
    });
    expect(changes.value.headSha).toBe('a'.repeat(40));
    expect(changes.value.findings[0]).toMatchObject({
      resolvedWhen: 'The query is scoped and the cross-tenant test passes.',
    });
    expect(changes.value.findings[2]).toMatchObject({
      decisionOwner: 'maintainer',
      decisionOptions: [{ id: 'keep' }, { id: 'change' }],
    });
    expect(changes.value).not.toHaveProperty('head_sha');
    expect(changes.value.findings[0]).not.toHaveProperty('resolved_when');
  });
});

describe('prior findings', () => {
  it('parses prior findings into camelCase keys', async () => {
    const prior = validateCodeReview(
      await ContractFixtures.document(codeReview, 'valid/prior-findings.json'),
    );
    expect(prior.ok).toBe(true);
    if (!prior.ok) return;
    expect(prior.value.priorFindings[1]).toMatchObject({
      withdrawalBasis: 'incorrect',
      evidence: [{ kind: 'github_comment', commentId: 101 }],
    });
    expect(prior.value.priorFindings[2]).toMatchObject({
      updatedFinding: { resolvedWhen: expect.any(String) },
    });
    expect(prior.value).not.toHaveProperty('prior_findings');
  });
});

describe('evidence', () => {
  it('parses every evidence kind into camelCase keys', async () => {
    const kinds = validateCodeReview(
      await ContractFixtures.document(codeReview, 'valid/evidence-kinds.json'),
    );
    expect(kinds.ok).toBe(true);
    if (!kinds.ok) return;
    expect(kinds.value.priorFindings[0]).toMatchObject({
      evidence: [
        { kind: 'commit', sha: 'b'.repeat(40) },
        { kind: 'check_run', checkRunId: 7, commitSha: 'a'.repeat(40) },
        { kind: 'document' },
        {
          kind: 'verification',
          commitSha: 'a'.repeat(40),
          reportUrl: 'https://example.com/report',
        },
        { kind: 'thread_resolution', threadId: 'PRRT_example', authorId: 42 },
      ],
      decision: { commentId: 9, authorId: 42, optionId: 'keep' },
    });
  });
});

describe('a transport review', () => {
  it('parses a snake_case transport review into camelCase keys', async () => {
    const result = validateCodeReviewTransport(
      await ContractFixtures.document(
        codeReviewTransport,
        'valid/prior-findings.json',
      ),
    );

    expect(result.ok).toBe(true);
    expect(result.ok && result.value.priorFindings[1]).toHaveProperty(
      'updatedFinding',
    );
    expect(result.ok && result.value.priorFindings[2]).toHaveProperty(
      'withdrawalBasis',
      'dismissed',
    );
    expect(result.ok && result.value).not.toHaveProperty('prior_findings');
  });

  it('parses transport finding fields into camelCase keys', async () => {
    const result = validateCodeReviewTransport(
      await ContractFixtures.document(
        codeReviewTransport,
        'valid/full-finding.json',
      ),
    );

    expect(result.ok).toBe(true);
    expect(result.ok && result.value.findings[0]).toHaveProperty(
      'resolvedWhen',
    );
  });
});

describe('a line-range finding', () => {
  it('returns code-review findings with camelCase keys only', async () => {
    const result = validateCodeReview(
      await ContractFixtures.document(codeReview, 'valid/line-range.json'),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.findings[0]).toMatchObject({
      startLine: 10,
      relatedFindingId: 'f-0000000001',
    });
    expect(result.value.findings[0]).not.toHaveProperty('start_line');
    expect(result.value.findings[0]).not.toHaveProperty('related_finding_id');
  });
});

describe('a transport review with decision fields', () => {
  it('returns transport decision fields with camelCase keys only', async () => {
    const result = validateCodeReviewTransport(
      await ContractFixtures.document(
        codeReviewTransport,
        'valid/full-finding.json',
      ),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.findings[0]).toMatchObject({
      decisionOwner: 'maintainer',
      decisionOptions: [{ id: 'keep' }, { id: 'change' }],
    });
    expect(result.value.findings[0]).not.toHaveProperty('decision_owner');
    expect(result.value.findings[0]).not.toHaveProperty('decision_options');
  });
});

describe('WireKeys', () => {
  it('drops a loose key spelled like a renamed key, so the wire value wins', () => {
    const schema = WireKeys.looseObject({ session_id: z.string() });
    const parsed = schema.parse({
      session_id: 's',
      sessionId: 42,
      later: true,
    });

    expect(parsed).toEqual({ sessionId: 's', later: true });
  });

  it('rejects an unknown key in a strict object', () => {
    const schema = WireKeys.strictObject({ session_id: z.string() });

    expect(schema.safeParse({ session_id: 's', sessionId: 42 }).success).toBe(
      false,
    );
    expect(schema.parse({ session_id: 's' })).toEqual({ sessionId: 's' });
  });
});

describe('a sub-agent status record', () => {
  it('keeps the validated wire value when a camelCase key collides', () => {
    const result = validateSubagentStatus({
      v: 1,
      harness: 'codex',
      hc_terminal: null,
      session_id: 's',
      sessionId: 42,
      agent_id: 'a',
      agent_type: 'subagent',
      description: '',
      ticket: null,
      status: 'done',
      cwd: '/x',
      started_at: 't',
      updated_at: 't',
      ended_at: 't',
      later: true,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.sessionId).toBe('s');
    expect(result.value).toMatchObject({ later: true });
  });
});
