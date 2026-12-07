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
      path: issue.path.slice(0, 500),
      message: issue.message.slice(0, 500),
    }));
  }
}
