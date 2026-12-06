import type {
  ObjectHead,
  ObjectStore,
  StoredObject,
} from '#src/artifacts/services/object-store/object-store.ts';

/** Objects held in memory, with the same behaviour as the S3 store. */
export class InMemoryObjectStore implements ObjectStore {
  readonly objects = new Map<string, StoredObject>();

  async put(
    key: string,
    bytes: Uint8Array,
    contentType: string,
  ): Promise<void> {
    this.objects.set(key, { bytes: new Uint8Array(bytes), contentType });
  }

  async get(key: string): Promise<StoredObject | null> {
    const stored = this.objects.get(key);
    return stored === undefined
      ? null
      : {
          bytes: new Uint8Array(stored.bytes),
          contentType: stored.contentType,
        };
  }

  async head(key: string): Promise<ObjectHead | null> {
    const stored = this.objects.get(key);
    return stored === undefined
      ? null
      : { bytes: stored.bytes.byteLength, contentType: stored.contentType };
  }

  async delete(key: string): Promise<void> {
    this.objects.delete(key);
  }
}
