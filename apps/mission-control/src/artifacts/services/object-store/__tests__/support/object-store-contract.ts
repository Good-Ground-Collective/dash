import { describe, expect, it } from 'vitest';

import type { ObjectStore } from '#src/artifacts/services/object-store/object-store.ts';

/** The behaviour every `ObjectStore` shares, so the S3 store and the fake are held to the same cases. */
export class ObjectStoreContract {
  static readonly KEY = `00000000-0000-4000-8000-0000000000c1/${'a'.repeat(64)}`;
  static readonly HTML = new TextEncoder().encode('<h1>Login</h1>');

  static define(title: string, store: () => ObjectStore): void {
    const { KEY: key, HTML: html } = ObjectStoreContract;
    describe(title, () => {
      it('answers null for a key with no object', async () => {
        expect(await store().get(`${key}-missing`)).toBeNull();
        expect(await store().head(`${key}-missing`)).toBeNull();
      });

      it('stores bytes with their content type and reads them back', async () => {
        await store().put(key, html, 'text/html');

        const stored = await store().get(key);

        expect(stored?.contentType).toBe('text/html');
        expect(stored === null ? null : [...stored.bytes]).toEqual([...html]);
      });

      it('reports the size and content type without the content', async () => {
        await store().put(key, html, 'text/html');

        expect(await store().head(key)).toEqual({
          bytes: html.byteLength,
          contentType: 'text/html',
        });
      });

      it('replaces the object when the key is put again', async () => {
        await store().put(key, html, 'text/html');
        await store().put(key, new Uint8Array([1, 2, 3]), 'image/png');

        expect(await store().head(key)).toEqual({
          bytes: 3,
          contentType: 'image/png',
        });
      });

      it('deletes the object, and a key with none is left alone', async () => {
        await store().put(key, html, 'text/html');

        await store().delete(key);
        await store().delete(key);

        expect(await store().get(key)).toBeNull();
      });
    });
  }
}
