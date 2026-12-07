import type { QuestionIssue } from '#src/services/question-refusals/question-issue.js';

const maxIssues = 50;

/** Shapes what Mission Control said into the `issues` of a refusal. */
export class RefusalIssues {
  /** The issues Mission Control named, within the schema limits. When it named none, one issue with an empty path whose message is the reason code, so a reader can still say why. */
  static of(props: {
    reason: string;
    issues: QuestionIssue[];
  }): QuestionIssue[] {
    const named =
      props.issues.length > 0
        ? props.issues
        : [{ path: '', message: props.reason || 'refused' }];

    return named.slice(0, maxIssues).map((issue) => ({
      path: RefusalIssues.clip(issue.path),
      message: RefusalIssues.clip(issue.message),
    }));
  }

  /** The text cut to 500 code units, dropping a character the cut would split in half. */
  private static clip(text: string): string {
    const cut = text.slice(0, 500);
    const last = cut.charCodeAt(cut.length - 1);
    const splitsPair =
      last >= 0xd800 && last <= 0xdbff && text.length > cut.length;

    return splitsPair ? cut.slice(0, -1) : cut;
  }
}
