/**
 * The repository work goes in: the objective's own or else the picked one, the picked one when the
 * workspace cannot use it, or none when there is neither.
 */
export type ResolvedRepository =
  | { kind: 'usable'; repository: string }
  | { kind: 'unavailable'; repository: string }
  | { kind: 'none' };
