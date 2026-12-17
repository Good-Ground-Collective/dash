const keyPattern =
  /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}\.v[1-9]\d*$/iu;
const statusFileSuffix = '.status.json';

/** Names one version of an artifact the way the shared state file and the artifact's status file do: `<artifactId>.v<version>`. */
export class VerdictKey {
  /** The key as the state file's `awaitingVerdicts` holds it. */
  static readonly PATTERN = keyPattern;

  static of(artifactId: string, version: number): string {
    return `${artifactId}.v${version}`;
  }

  /** The key of an inbox file name that holds an artifact's status, `undefined` for any other file name. */
  static ofStatusFile(fileName: string): string | undefined {
    if (!fileName.endsWith(statusFileSuffix)) {
      return undefined;
    }
    const key = fileName.slice(0, -statusFileSuffix.length);

    return keyPattern.test(key) ? key : undefined;
  }
}
