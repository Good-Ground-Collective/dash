import {
  agentAnswer,
  agentArtifact,
  agentQuestion,
  agentReport,
  missionDecision,
  missionHandoff,
  missionObservation,
  missionProblem,
} from '@good-ground-collective/agentic-communication-standards';
import type { z } from 'zod';

import { JsonSizeBound } from '#src/platform/services/json-size-bound/json-size-bound.ts';

const envelopeCapStepBytes = 64 * 1024;

/**
 * The most bytes of unknown fields an envelope may carry beyond what its schema keeps. Small fields
 * from newer minor versions, or added by hand, pass; padding does not.
 */
export const maxMailboxUnknownBytes = 64 * 1024;

/**
 * The most bytes one envelope of any kind may take as JSON: the largest of the biggest
 * `agent.question`, `agent.artifact`, `agent.answer`, mission note and `agent.report` the standards accept, rounded up to the next
 * 64 KiB. The route's body limit is computed from this, so raising it raises the accepted body size.
 */
export const maxMailboxEnvelopeBytes =
  Math.ceil(
    Math.max(
      JsonSizeBound.maxBytes(agentQuestion.schema),
      JsonSizeBound.maxBytes(agentArtifact.schema),
      JsonSizeBound.maxBytes(agentAnswer.schema),
      JsonSizeBound.maxBytes(missionDecision.schema),
      JsonSizeBound.maxBytes(missionProblem.schema),
      JsonSizeBound.maxBytes(missionObservation.schema),
      JsonSizeBound.maxBytes(missionHandoff.schema),
      JsonSizeBound.maxBytes(agentReport.schema),
    ) / envelopeCapStepBytes,
  ) * envelopeCapStepBytes;

/** An envelope as it arrived in the request body. */
export type JsonEnvelope = z.infer<ReturnType<typeof z.json>>;

/** An envelope after its schema parsed it, which drops the fields it doesn't know. */
export interface KeptEnvelope {
  kind: string;
  payload: unknown;
}

/** The result for an envelope over the per-envelope cap or the unknown-field budget. */
export interface TooLargeEnvelope {
  valid: false;
  reason: 'too-large';
  issues: { path: string; message: string }[];
}

/** Sizes an envelope against the per-envelope cap and the unknown-field budget. */
export class MailboxEnvelopeSize {
  /** The step the per-envelope cap is rounded up to. */
  static readonly CAP_STEP_BYTES = envelopeCapStepBytes;

  static bytes(value: JsonEnvelope | KeptEnvelope): number {
    return Buffer.byteLength(JSON.stringify(value));
  }

  static overCap(envelope: JsonEnvelope): TooLargeEnvelope | undefined {
    const bytes = MailboxEnvelopeSize.bytes(envelope);
    return bytes > maxMailboxEnvelopeBytes
      ? MailboxEnvelopeSize.tooLarge(
          `An envelope may take at most ${maxMailboxEnvelopeBytes} bytes; this one takes ${bytes}.`,
        )
      : undefined;
  }

  static overUnknownBudget(
    envelope: JsonEnvelope,
    kept: KeptEnvelope,
  ): TooLargeEnvelope | undefined {
    const unknown =
      MailboxEnvelopeSize.bytes(envelope) - MailboxEnvelopeSize.bytes(kept);
    return unknown > maxMailboxUnknownBytes
      ? MailboxEnvelopeSize.tooLarge(
          `Unknown fields may add at most ${maxMailboxUnknownBytes} bytes; these add ${unknown}.`,
        )
      : undefined;
  }

  private static tooLarge(message: string): TooLargeEnvelope {
    return {
      valid: false,
      reason: 'too-large',
      issues: [{ path: '', message }],
    };
  }
}
