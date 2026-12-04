export const wire = {
  configured: true,
  budget: { reached: false, resetsAt: '2027-01-01T05:00:00.000Z' },
  stoppedBecause: null,
  headSha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
  picks: {
    status: 'picked',
    headSha: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
    outdated: false,
    pickedAt: '2026-12-04T10:00:00.000Z',
    truncated: false,
    picks: [
      {
        path: 'src/cart.ts',
        header: '@@ -38,6 +40,13 @@',
        newStart: 40,
        newEnd: 52,
        reason: 'Changes how totals are rounded.',
        lines: [
          { kind: 'context', text: 'const total = sum(items);' },
          { kind: 'removed', text: 'return total;' },
          { kind: 'added', text: 'return round(total);' },
        ],
        moreLines: 4,
      },
    ],
  },
};

export class Calls {
  readonly seen: { url: string; init: RequestInit | undefined }[] = [];

  fetching(response: () => Response): typeof fetch {
    return async (input, init) => {
      this.seen.push({ url: String(input), init });
      return response();
    };
  }
}

export const baseUrl = 'https://api.example.test';
