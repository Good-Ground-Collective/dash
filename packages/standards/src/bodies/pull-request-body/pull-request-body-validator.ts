import { type z } from 'zod';

import {
  maxChangeLineLength,
  maxChangeLines,
  pullRequestBody,
  type PullRequestBodyDraft,
} from '#src/bodies/pull-request-body.js';
import { parsePullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-parser.js';
import { renderPullRequestBody } from '#src/bodies/pull-request-body/pull-request-body-renderer.js';
import {
  type PullRequestBodySectionCodec,
  pullRequestBodySectionCodec,
} from '#src/bodies/pull-request-body/pull-request-body-section-codec.js';

/** A reason a body does not follow the format. `section` is the key of the section at fault: `whatWasChanged`, `whyWasItChanged`, `otsMaterials` or `ticket`, or the top-level field, such as `blocks`. */
export type PullRequestBodyProblem = { section: string; message: string };

export type PullRequestBodyValidation = {
  ok: boolean;
  problems: PullRequestBodyProblem[];
};

/** Judges whether a body follows the pull request body format, naming each section that fails. */
export interface PullRequestBodyValidator {
  validate(body: PullRequestBodyDraft): PullRequestBodyValidation;
}

const fields = new Set([
  'whatWasChanged',
  'whyWasItChanged',
  'otsMaterials',
  'ticket',
]);

/** Schema codes that describe the size or format of a value, not its type. A value with one of these still renders. */
const sizeCodes = new Set(['too_small', 'too_big', 'invalid_format']);

/** Checks the fields of the body as it would read after rendering, so an edited field is judged as the markdown it would become, then the shape against the Zod schema. */
export class ZodPullRequestBodyValidator implements PullRequestBodyValidator {
  private readonly sections: PullRequestBodySectionCodec =
    pullRequestBodySectionCodec;

  validate(body: PullRequestBodyDraft): PullRequestBodyValidation {
    const parsed = pullRequestBody.schema.safeParse(body);
    const inputIssues = parsed.success ? [] : parsed.error.issues;
    const unsafe = this.renderUnsafeIssues(inputIssues, body);

    if (unsafe.length > 0) {
      return {
        ok: false,
        problems: unsafe.map((issue) => this.problemOf(issue)),
      };
    }

    let rendered: PullRequestBodyDraft;

    try {
      rendered = parsePullRequestBody(renderPullRequestBody(body));
    } catch (error) {
      return {
        ok: false,
        problems: [
          {
            section: 'blocks',
            message: `The body could not be rendered. ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
      };
    }

    const problems = this.sectionProblems(rendered);
    const reported = new Set(problems.map(({ section }) => section));

    for (const issue of this.issues(inputIssues, rendered)) {
      const problem = this.problemOf(issue);

      if (!reported.has(problem.section)) problems.push(problem);
    }

    return { ok: problems.length === 0, problems };
  }

  private problemOf(issue: z.core.$ZodIssue): PullRequestBodyProblem {
    const section = String(issue.path[0] ?? 'body');
    const detail = issue.path.slice(1).join('.');

    return {
      section,
      message: detail === '' ? issue.message : `${detail}: ${issue.message}`,
    };
  }

  /** Schema issues that stop the body from rendering at all: a wrong type, a missing format or blocks. A missing reason is exempt, since it renders and is reported as a missing section; a reason of the wrong type is not. */
  private renderUnsafeIssues(
    inputIssues: z.core.$ZodIssue[],
    body: PullRequestBodyDraft,
  ): z.core.$ZodIssue[] {
    return inputIssues.filter(
      ({ code, path }) =>
        path.length === 0 ||
        ((String(path[0]) === 'blocks' || fields.has(String(path[0]))) &&
          !sizeCodes.has(code) &&
          !(
            path.length === 1 &&
            String(path[0]) === 'whyWasItChanged' &&
            body.whyWasItChanged === undefined
          )),
    );
  }

  /** Issues in the blocks as the caller wrote them, and in the fields of the rendered-and-reparsed body, which are what the caller's edits become. */
  private issues(
    inputIssues: z.core.$ZodIssue[],
    rendered: PullRequestBodyDraft,
  ): z.core.$ZodIssue[] {
    const output = pullRequestBody.schema.safeParse(rendered);
    const outputIssues = output.success ? [] : output.error.issues;

    return [
      ...inputIssues.filter(({ path }) => !fields.has(String(path[0]))),
      ...outputIssues.filter(({ path }) => fields.has(String(path[0]))),
    ];
  }

  private sectionProblems(
    body: PullRequestBodyDraft,
  ): PullRequestBodyProblem[] {
    const block = (kind: PullRequestBodyDraft['blocks'][number]['kind']) =>
      body.blocks.find((candidate) => candidate.kind === kind);
    const problems: PullRequestBodyProblem[] = [];
    const what = block('whatWasChanged');
    const why = block('whyWasItChanged');
    const ots = block('otsMaterials');
    const ticket = block('ticketLink');

    if (what === undefined) {
      problems.push({
        section: 'whatWasChanged',
        message: 'The required section "What Was Changed" is missing.',
      });
    } else {
      problems.push(
        ...this.changeProblems(this.sections.changes(what.markdown)),
      );
    }

    if (why === undefined) {
      problems.push({
        section: 'whyWasItChanged',
        message: 'The required section "Why Was It Changed" is missing.',
      });
    } else if (this.sections.why(why.markdown) === '') {
      problems.push({
        section: 'whyWasItChanged',
        message: 'The required section "Why Was It Changed" is empty.',
      });
    }

    if (ots !== undefined && this.sections.otsMaterials(ots.markdown) === '') {
      problems.push({
        section: 'otsMaterials',
        message:
          'The OTS Materials section is empty. Fill it in or leave the section out.',
      });
    }

    if (
      ticket !== undefined &&
      this.sections.ticket(ticket.markdown) === undefined
    ) {
      problems.push({
        section: 'ticket',
        message:
          'The Ticket Link section has no ticket. Add a `- [ID](url)` bullet or leave the section out.',
      });
    }

    return problems;
  }

  private changeProblems(changes: string[]): PullRequestBodyProblem[] {
    const problems: PullRequestBodyProblem[] = [];
    const section = 'whatWasChanged';

    if (changes.length === 0) {
      problems.push({
        section,
        message:
          'The What Was Changed section has no bullets. Write each change as a `- ` bullet.',
      });
    }

    if (changes.length > maxChangeLines) {
      problems.push({
        section,
        message: `The What Was Changed section has ${changes.length} bullets; at most ${maxChangeLines} are allowed.`,
      });
    }

    changes.forEach((change, index) => {
      if (change === '') {
        problems.push({
          section,
          message: `Bullet ${index + 1} of What Was Changed is empty.`,
        });
      } else if (change.length > maxChangeLineLength) {
        problems.push({
          section,
          message: `Bullet ${index + 1} of What Was Changed has ${change.length} characters; at most ${maxChangeLineLength} are allowed.`,
        });
      }
    });

    return problems;
  }
}

export const pullRequestBodyValidator: PullRequestBodyValidator =
  new ZodPullRequestBodyValidator();

/** Validates a parsed body. Never throws, including for a value that is not a body at all; a body that follows the format returns `{ ok: true, problems: [] }`. */
export const validatePullRequestBody = pullRequestBodyValidator.validate.bind(
  pullRequestBodyValidator,
);
