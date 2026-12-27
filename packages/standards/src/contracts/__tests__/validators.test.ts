import { describe, expect, it } from 'vitest';

import { ContractFixtures } from '#src/contracts/__tests__/support/contract-fixtures.js';
import type { ContractDocument } from '#src/contracts/contract-document.js';
import { codeReview } from '#src/contracts/code-review/code-review.js';
import { codeReviewTransport } from '#src/contracts/code-review/code-review-transport.js';
import { evidenceManifest } from '#src/contracts/evidence-manifest.js';
import { missionMemory } from '#src/contracts/mission-memory/mission-memory.js';
import { refusedNote } from '#src/contracts/mission-memory/refused-note.js';
import { stackFile } from '#src/contracts/stack-file/stack-file.js';
import { validateStackFile } from '#src/contracts/stack-file/stack-file-validator.js';
import { contractRegistry } from '#src/contracts/registry.js';
import { subagentStatus } from '#src/contracts/subagent-status.js';
import {
  validateCodeReview,
  validateCodeReviewTransport,
  validateEvidenceManifest,
  validateMissionMemory,
  validateRefusedNote,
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
  [missionMemory.name, validateMissionMemory],
  [refusedNote.name, validateRefusedNote],
  [stackFile.name, validateStackFile],
]);

/** Invalid fixtures that break a rule JSON Schema cannot state, so only Zod and the validator refuse them. */
const beyondJsonSchema = new Set([
  'stack-file:invalid/duplicate-service-name.json',
]);

describe('contract registry', () => {
  it('lists every contract at version 1.0', () => {
    expect(contractRegistry.map(({ name }) => name)).toEqual([
      'code-review',
      'code-review-transport',
      'subagent-status',
      'evidence-manifest',
      'mission-memory',
      'refused-note',
      'stack-file',
    ]);
    expect(contractRegistry.every(({ version }) => version === '1.0')).toBe(
      true,
    );
  });
});

/** Each fixture reaches the validators as `JSON.parse` gives it: `contractDocumentSchema` would drop a `__proto__` key, which they have to judge. */
const contractSuites = describe.each(contractRegistry);

contractSuites('$name contract', (contract) => {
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
      const json: ContractDocument = JSON.parse(JSON.stringify(fixture));

      expect(contract.schema.safeParse(json).success, file).toBe(valid);
      expect(validateJsonSchema(json), file).toBe(
        valid || beyondJsonSchema.has(`${contract.name}:${file}`),
      );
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
