import type { FieldProblem } from '@good-ground-collective/agentic-communication-standards';
import { z } from 'zod';

import {
  type ToolArguments,
  toolArgumentsSchema,
} from '#src/services/tool-server/tool-input/tool-arguments.js';

type SchemaIssue = z.core.$ZodIssue;

type FieldPath = SchemaIssue['path'];

const listSchema = z.array(toolArgumentsSchema);

const fieldsSchema = z.record(z.string(), z.custom<ToolArguments>());

export const toolInputProblemsPropsSchema = z.object({
  schema: z.instanceof(z.ZodType),
});

export type ToolInputProblemsProps = z.input<
  typeof toolInputProblemsPropsSchema
>;

/**
 * Everything a tool's input schema finds wrong with a call, as the same `{ path, message }`
 * problems the cross-field checks report. One Zod parse is not enough for that. It refuses a
 * list over its limit without reading the entries, so each entry of such a list is read on its
 * own. It also measures the length of a value of the wrong type, when that type has a length, so
 * a wrong type is the only problem reported for its field.
 */
export class ToolInputProblems {
  private readonly schema: z.ZodType;

  constructor(props: ToolInputProblemsProps) {
    this.schema = toolInputProblemsPropsSchema.parse(props).schema;
  }

  in(args: ToolArguments): FieldProblem[] {
    return this.issuesWithin({ args, path: [] }).map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    }));
  }

  /** The issues at `path` and below it, with those inside the entries of any list that is over its limit. */
  private issuesWithin(props: {
    args: ToolArguments;
    path: FieldPath;
  }): SchemaIssue[] {
    const { args, path } = props;
    const parsed = this.schema.safeParse(args, { reportInput: true });
    const issues = (parsed.error?.issues ?? []).filter((issue) =>
      path.every((key, depth) => issue.path[depth] === key),
    );

    return ToolInputProblems.withoutMeasuredWrongTypes(issues).flatMap(
      (issue) => [issue, ...this.entryIssues({ args, issue })],
    );
  }

  /** The issues inside a list the schema refused for its length. Each entry is read as the list's only one, then given back its own index. */
  private entryIssues(props: {
    args: ToolArguments;
    issue: SchemaIssue;
  }): SchemaIssue[] {
    const { args, issue } = props;
    if (issue.code !== 'too_big' || issue.origin !== 'array') {
      return [];
    }

    const { path } = issue;
    const entries = listSchema.safeParse(issue.input).data ?? [];

    return entries.flatMap((entry, index) =>
      this.issuesWithin({
        args: ToolInputProblems.replaceAt({ args, path, value: [entry] }),
        path: [...path, 0],
      }).map((found) => ({
        ...found,
        path: [...path, index, ...found.path.slice(path.length + 1)],
      })),
    );
  }

  private static withoutMeasuredWrongTypes(
    issues: SchemaIssue[],
  ): SchemaIssue[] {
    const wrongTypePaths = new Set(
      issues
        .filter(({ code }) => code === 'invalid_type')
        .map(({ path }) => path.join('.')),
    );

    return issues.filter(
      ({ code, path }) =>
        code === 'invalid_type' || !wrongTypePaths.has(path.join('.')),
    );
  }

  /** A copy of the arguments with `value` at `path`, which an issue named, so every step of it is there. */
  private static replaceAt(props: {
    args: ToolArguments;
    path: FieldPath;
    value: ToolArguments;
  }): ToolArguments {
    const { args, value } = props;
    const [key, ...path] = props.path;
    if (key === undefined) {
      return value;
    }

    if (Array.isArray(args)) {
      return args.map((entry, index) =>
        index === key
          ? ToolInputProblems.replaceAt({ args: entry, path, value })
          : entry,
      );
    }

    return Object.fromEntries(
      Object.entries(fieldsSchema.parse(args)).map(([name, field]) => [
        name,
        name === key
          ? ToolInputProblems.replaceAt({ args: field, path, value })
          : field,
      ]),
    );
  }
}
