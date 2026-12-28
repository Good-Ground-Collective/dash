/** The plugin folders a boxed run loads by path. */
export interface PluginFolders {
  /** Resolves when each path is the folder of one plugin; rejects otherwise. */
  assertSingle(paths: string[]): Promise<void>;
}
