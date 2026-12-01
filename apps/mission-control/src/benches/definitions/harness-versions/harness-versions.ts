const versionPattern =
  /(?<numbers>\d+(?:\.\d+)+)(?<prerelease>-[0-9A-Za-z.-]+)?/u;

interface ParsedVersion {
  numbers: number[];
  prerelease: boolean;
}

/** Reading and ordering the version numbers harnesses report and publish, such as `2.0.5`, `v0.46.0` or `1.0.0-beta.2`. */
export class HarnessVersions {
  /** The version inside a release tag or npm dist-tag value, such as `0.46.0` from `rust-v0.46.0`, or `null` when it holds none. */
  static versionIn(text: string): string | null {
    return versionPattern.exec(text)?.[0] ?? null;
  }

  /** Whether `installed` is older than `latest`, or `null` when either is not a version. A pre-release is older than its release. */
  static isBehind(props: {
    installed: string;
    latest: string;
  }): boolean | null {
    const installed = HarnessVersions.parse(props.installed);
    const latest = HarnessVersions.parse(props.latest);
    if (installed === null || latest === null) {
      return null;
    }

    const length = Math.max(installed.numbers.length, latest.numbers.length);
    for (let index = 0; index < length; index += 1) {
      const difference =
        (latest.numbers[index] ?? 0) - (installed.numbers[index] ?? 0);
      if (difference !== 0) {
        return difference > 0;
      }
    }
    return installed.prerelease && !latest.prerelease;
  }

  private static parse(text: string): ParsedVersion | null {
    const groups = versionPattern.exec(text)?.groups;
    if (groups?.['numbers'] === undefined) {
      return null;
    }
    return {
      numbers: groups['numbers'].split('.').map(Number),
      prerelease: groups['prerelease'] !== undefined,
    };
  }
}
