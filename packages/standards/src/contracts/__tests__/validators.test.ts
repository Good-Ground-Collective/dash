import { describe, expect, it } from 'vitest';

import { ContractFixtures } from '#src/contracts/__tests__/support/contract-fixtures.js';
import type { ContractDocument } from '#src/contracts/contract-document.js';
import { contractDocumentSchema } from '#src/contracts/contract-document.js';
import { codeReview } from '#src/contracts/code-review/code-review.js';
import { codeReviewTransport } from '#src/contracts/code-review/code-review-transport.js';
import { evidenceManifest } from '#src/contracts/evidence-manifest.js';
import { contractRegistry } from '#src/contracts/registry.js';
import { subagentStatus } from '#src/contracts/subagent-status.js';
import {
  validateCodeReview,
  validateCodeReviewTransport,
  validateEvidenceManifest,
  validateSubagentStatus,
} from '#src/contracts/validators.js';

const validators = new Map<
  string,
  (value: ContractDocument) => { ok: boolean }
>([
  [codeReview.name, validateCodeReview],
  [codeReviewTransport.name, validateCodeReviewTransport],
  [subagentStatus.name, validateSubagentStatus],
  [evidenceManifest.name, validateEvidenceManifest],
]);

describe('contract registry', () => {
  it('lists every contract at version 1.0', () => {
    expect(contractRegistry.map(({ name }) => name)).toEqual([
      'code-review',
      'code-review-transport',
      'subagent-status',
      'evidence-manifest',
    ]);
    expect(contractRegistry.every(({ version }) => version === '1.0')).toBe(
      true,
    );
  });
});

describe.each(contractRegistry)('$name contract', (contract) => {
  it('has a valid and an invalid fixture', async () => {
    const fixtures = await ContractFixtures.load(contract);

    expect(fixtures.some(({ valid }) => valid)).toBe(true);
    expect(fixtures.some(({ valid }) => !valid)).toBe(true);
  });

  it('gets the same verdict from the validator, Zod and the JSON Schema on every fixture', async () => {
    const fixtures = await ContractFixtures.load(contract);
    const validateJsonSchema =
      await ContractFixtures.compileJsonSchema(contract);
    const validate = validators.get(contract.name);

    for (const { file, valid, json: fixture } of fixtures) {
      const json = contractDocumentSchema.parse(fixture);

      expect(contract.schema.safeParse(json).success, file).toBe(valid);
      expect(validateJsonSchema(json), file).toBe(valid);
      expect(validate?.(json).ok, file).toBe(valid);
    }
  });

  it('reports a problem for a value that is not an object, without throwing', () => {
    const result = validators.get(contract.name)?.('nope');

    expect(result?.ok).toBe(false);
  });
});

describe('validators', () => {
  it('names the field at fault', () => {
    const result = validateEvidenceManifest({
      version: 1,
      ticket: 'EX-1',
      instructions: [],
      capturedAt: '2026-09-10T03:00:00Z',
      items: [{ path: '/a.png', kind: 'audio', phase: 'after', caption: 'x' }],
    });

    expect(result).toMatchObject({
      ok: false,
      problems: [{ path: 'items.0.kind' }],
    });
  });

  it('keeps fields a sub-agent status reader does not know', () => {
    const result = validateSubagentStatus({
      v: 1,
      harness: 'codex',
      hc_terminal: null,
      session_id: 's',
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

    expect(result).toMatchObject({
      ok: true,
      value: { later: true, sessionId: 's', hcTerminal: null },
    });
    expect(result.ok && 'session_id' in result.value).toBe(false);
  });
});

describe('validator output keys', () => {
  const run = async (
    contract: typeof codeReview | typeof codeReviewTransport,
    name: string,
  ) => {
    const fixtures = await ContractFixtures.load(contract);
    const found = fixtures.find(({ file }) => file.endsWith(name));

    if (found === undefined) {
      throw new Error(`missing fixture ${name}`);
    }
    const document = contractDocumentSchema.parse(found.json);
    const result =
      contract === codeReview
        ? validateCodeReview(document)
        : validateCodeReviewTransport(document);

    if (!result.ok) {
      throw new Error(`fixture ${name} should validate`);
    }

    return result.value;
  };

  it('returns code-review findings with camelCase keys only', async () => {
    const value = await run(codeReview, 'line-range.json');

    expect(value.findings[0]).toMatchObject({
      startLine: 10,
      relatedFindingId: 'f-0000000001',
    });
    expect(value.findings[0]).not.toHaveProperty('start_line');
    expect(value.findings[0]).not.toHaveProperty('related_finding_id');
  });

  it('returns transport decision fields with camelCase keys only', async () => {
    const value = await run(codeReviewTransport, 'full-finding.json');

    expect(value.findings[0]).toMatchObject({
      decisionOwner: 'maintainer',
      decisionOptions: [{ id: 'keep' }, { id: 'change' }],
    });
    expect(value.findings[0]).not.toHaveProperty('decision_owner');
    expect(value.findings[0]).not.toHaveProperty('decision_options');
  });

  it('returns transport prior findings with camelCase keys only', async () => {
    const value = await run(codeReviewTransport, 'prior-findings.json');

    expect(value.priorFindings.length).toBeGreaterThan(0);
    expect(value).not.toHaveProperty('prior_findings');
  });
});
