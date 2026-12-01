const byteUnits = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const;

const osNames = new Map([
  ['darwin', 'macOS'],
  ['linux', 'Linux'],
]);

/** Numbers as the Benches pages word them. */
export class BenchFormat {
  /** “512 B”, “1.5 GB”: one decimal under ten of a unit, none above. */
  static bytes(count: number): string {
    let value = Math.max(0, count);
    let unit = 0;
    while (value >= 1024 && unit < byteUnits.length - 1) {
      value /= 1024;
      unit += 1;
    }
    const digits = unit === 0 || value >= 10 ? 0 : 1;
    return `${value.toFixed(digits)} ${byteUnits[unit]}`;
  }

  /** “42%”, never past 100. */
  static percent(value: number): string {
    return `${Math.round(BenchFormat.clamp(value))}%`;
  }

  /** `used` as a share of `total`, from 0 to 100. A total of nothing is 0. */
  static share(props: { used: number; total: number }): number {
    if (props.total <= 0) return 0;
    return BenchFormat.clamp((props.used / props.total) * 100);
  }

  /** “macOS 15.1” for the names Dash knows, otherwise the name as the bench reported it. */
  static operatingSystem(os: { name: string; version: string }): string {
    return `${osNames.get(os.name) ?? os.name} ${os.version}`;
  }

  /** Just the system’s name, “macOS” or “Linux”. */
  static operatingSystemName(name: string): string {
    return osNames.get(name) ?? name;
  }

  private static clamp(value: number): number {
    return Math.min(100, Math.max(0, value));
  }
}
