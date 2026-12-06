/** What a store holds under a key. */
export interface StoredObject {
  bytes: Uint8Array;
  contentType: string;
}

/** What a store reports about a key without its content. */
export interface ObjectHead {
  bytes: number;
  contentType: string;
}

/** Durable storage for artifact content, addressed by key. */
export interface ObjectStore {
  /** Stores `bytes` under `key`, replacing what was there. */
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** The object under `key`, or null when there is none. */
  get(key: string): Promise<StoredObject | null>;
  /** The size and content type of the object under `key`, or null when there is none. */
  head(key: string): Promise<ObjectHead | null>;
  /** Removes the object under `key`. A key with no object is left as it is. */
  delete(key: string): Promise<void>;
}
