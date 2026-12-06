import { describe, expect, it } from 'vitest';

import { UuidV5 } from '#src/platform/services/uuid-v5/uuid-v5.ts';

const dnsNamespace = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

describe('UuidV5', () => {
  it('gives the published id for the DNS namespace and python.org', () => {
    expect(UuidV5.of({ namespace: dnsNamespace, name: 'python.org' })).toBe(
      '886313e1-3b8a-5372-9b90-0c9aee199e5d',
    );
  });

  it('gives the same id for the same name and another for another name', () => {
    const first = UuidV5.of({ namespace: dnsNamespace, name: 'a' });

    expect(UuidV5.of({ namespace: dnsNamespace, name: 'a' })).toBe(first);
    expect(UuidV5.of({ namespace: dnsNamespace, name: 'b' })).not.toBe(first);
  });
});
