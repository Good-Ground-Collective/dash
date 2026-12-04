import { z } from 'zod';

/** A session, agent or task ID as a harness issues it. */
export const identifier = z.string().min(1).max(256);

/** Harnesses Dash knows about. `harness` also accepts any other lowercase dotted or dashed name. */
export const knownHarnesses = ['claude-code', 'codex'] as const;

/** The name of the harness that sent a message. An open enum, so a harness Dash doesn't know yet still passes. */
export const harnessName = z
  .string()
  .max(64)
  .regex(/^[a-z][a-z0-9]*([.-][a-z0-9]+)*$/)
  .meta({ examples: [...knownHarnesses] });
