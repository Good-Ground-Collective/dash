import { describe, expect, it } from 'vitest';
import { VapidKey } from '#lib/push/vapid-key.ts';

describe('VapidKey', () => {
  it('decodes the unpadded base64url a push service key is served as', () => {
    const bytes = VapidKey.toBytes('-_8');

    expect([...bytes]).toEqual([251, 255]);
  });

  it('decodes a full P-256 public key to its 65 bytes', () => {
    const bytes = VapidKey.toBytes(
      'BEl62iUYgUivxIkv69yViEuiBIa-Ib9-SkvMeAtA3LFgDzkrxZJjSgSnfckjBJuBkr3qBUYIHBQFLXYp5Nksh8U',
    );

    expect(bytes).toHaveLength(65);
    expect(bytes[0]).toBe(4);
  });
});
