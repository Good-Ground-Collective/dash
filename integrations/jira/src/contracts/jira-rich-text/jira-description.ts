import {
  type AdfNode,
  adfNodeSchema,
} from '#src/contracts/jira-rich-text/jira-rich-text.ts';
import {
  JiraSandboxMark,
  type JiraSentDocument,
  jiraSentDocumentSchema,
} from '#src/contracts/jira-rich-text/jira-sandbox-mark.ts';

/** Far past anything Jira's editor nests, and well short of what would overflow the stack when read. */
const maxDepth = 100;

/** A Jira issue's description, which one odd document must not turn into a failed read. */
export class JiraDescription {
  /** Null when it isn't a document Dash reads, or it nests past `maxDepth`. */
  static documentOf(sent: JiraSentDocument): AdfNode | null {
    return JiraDescription.nestsWithinLimit(sent)
      ? (adfNodeSchema.safeParse(sent).data ?? null)
      : null;
  }

  /** Walked level by level, since recursion is what the limit guards against. */
  private static nestsWithinLimit(sent: JiraSentDocument): boolean {
    let level = sent.content;

    for (let depth = 1; depth <= maxDepth; depth += 1) {
      level = level.flatMap(
        (node) => jiraSentDocumentSchema.safeParse(node).data?.content ?? [],
      );
      if (level.length === 0) {
        return true;
      }
    }
    return false;
  }
}

/** A description as sent, read as the document Dash shows and the mark it holds. */
export const jiraDescriptionSchema = jiraSentDocumentSchema
  .nullable()
  .catch(null)
  .transform((sent) =>
    sent === null
      ? { document: null, sandbox: null }
      : {
          document: JiraDescription.documentOf(sent),
          sandbox: JiraSandboxMark.of(sent),
        },
  );
