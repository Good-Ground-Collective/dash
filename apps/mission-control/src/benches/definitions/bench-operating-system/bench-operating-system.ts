import { z } from 'zod';

/** The operating systems Dash keeps default watch lists for, spelled as `bench.info` reports them in `os.name`. */
export const benchOperatingSystems = ['darwin', 'linux'] as const;

export const benchOperatingSystemSchema = z.enum(benchOperatingSystems);

export type BenchOperatingSystem = z.infer<typeof benchOperatingSystemSchema>;

/** The only operating system that runs work on the host: iOS and macOS work needs a Mac. */
export const macOperatingSystem: BenchOperatingSystem = 'darwin';
