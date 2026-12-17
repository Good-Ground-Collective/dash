/** A reason a tool call is wrong. `path` is the dotted location of the field at fault, empty for the call as a whole. */
export type ToolProblem = { path: string; message: string };
