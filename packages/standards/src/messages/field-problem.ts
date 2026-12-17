/** A reason a message or tool call is wrong. `path` is the dotted location of the field at fault, empty for the whole of it. */
export type FieldProblem = { path: string; message: string };
