/** The most models one report of a chat's session options lists. */
export const sessionModelsMax = 100;

/** The most effort levels one model lists. */
export const sessionEffortLevelsMax = 20;

/** The most commands one report lists, repeated names counted. */
export const sessionCommandsMax = 1000;

/** The most aliases one command lists. */
export const sessionAliasesMax = 20;

/** The longest id of a model, in characters: the one a chat asks for, the one it runs and the current one. */
export const sessionModelIdMax = 256;

/** The longest name of a model, a command or an alias, in characters. */
export const sessionNameMax = 200;

/** The longest argument hint of a command, in characters. */
export const sessionArgumentHintMax = 500;

/** The longest description of a command, in characters. */
export const sessionDescriptionMax = 2000;

/** The largest body of one report, in bytes: 512 KiB, whatever its lists hold. It is twice the runner's 256 KiB line, which a daemon's encoder can lengthen when it sends it on. */
export const sessionOptionsBodyLimitBytes = 512 * 1024;
