/** Where the person goes once the answer from Studio has been sent. */
export type StudioNextStop =
  | { kind: 'studio'; href: string }
  | { kind: 'modal'; questionId: string }
  | { kind: 'home' };
