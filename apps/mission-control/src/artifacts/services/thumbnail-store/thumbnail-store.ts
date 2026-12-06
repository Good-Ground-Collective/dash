export interface ThumbnailStore {
  /** Keeps the PNG under its content hash, where the artifact origin serves it, and answers the hash. Keeping the same image again changes nothing. */
  keep(props: { png: Uint8Array }): Promise<string>;
}
