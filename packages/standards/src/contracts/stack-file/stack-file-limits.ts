/** Where a repository keeps its stack file, relative to the repository root. */
export const stackFilePath = '.dash/stack.yaml';

/** The largest stack file, in bytes. A reader checks it before it parses anything. */
export const stackFileMaxBytes = 65_536;

/** The most mappings and lists nested inside one another, the file's own mapping included. */
export const stackFileMaxDepth = 32;

/** The most services in one list. */
export const stackServicesMax = 10;

/** The longest service name, which is also the longest DNS label. */
export const stackServiceNameMax = 63;

/** The longest image reference. */
export const stackImageMax = 255;

/** The longest Dockerfile path. */
export const stackDockerfileMax = 255;

/** The most arguments in one command. */
export const stackCommandArgumentsMax = 50;

/** The longest command argument. */
export const stackCommandArgumentMax = 2000;

/** The most env entries on one service. */
export const stackEnvEntriesMax = 50;

/** The longest env name. */
export const stackEnvNameMax = 128;

/** The longest env value. */
export const stackEnvValueMax = 4096;

/** The longest health check interval, timeout or start period, in seconds. */
export const stackHealthSecondsMax = 3600;

/** The most health check retries. */
export const stackHealthRetriesMax = 100;

/** The most problems a reader reports for one file. */
export const stackProblemsMax = 20;

/** The longest path of a reported problem. */
export const stackProblemPathMax = 200;
