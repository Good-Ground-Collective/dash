import type { Options } from '@anthropic-ai/claude-agent-sdk/core';

import type { StartLine } from '#src/protocol/contracts/start-line.schema.ts';

/** Tells the daemon what a restricted run was started without. */
export interface RestrictionConfirmation {
  /**
   * Throws when `options` do not restrict a run that has a restriction. Called before Claude Code
   * is started, so that it never starts without one.
   */
  assertApplied(start: StartLine, options: Options): void;

  /**
   * Writes what `options`, those Claude Code was started with, keep a restricted run from, and
   * nothing for a run with no restriction. Throws when they do not restrict a run that has one.
   */
  confirm(start: StartLine, options: Options): void;
}
