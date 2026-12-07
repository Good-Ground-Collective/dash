import type {
  QuestionStack,
  QuestionStackStart,
} from '#lib/questions/question-stack.ts';

/** Holds whether the question stack is showing over the page, and which card it opened at. */
export class ShellQuestionStackSvelte implements QuestionStack {
  private showing = $state(false);
  private starting = $state<QuestionStackStart | null>(null);
  private opening: HTMLElement | null = null;

  get isOpen(): boolean {
    return this.showing;
  }

  get start(): QuestionStackStart | null {
    return this.starting;
  }

  get opener(): HTMLElement | null {
    return this.opening;
  }

  open(start?: QuestionStackStart): void {
    if (!this.showing) {
      this.opening =
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body
          ? document.activeElement
          : null;
    }
    this.starting = start ?? null;
    this.showing = true;
  }

  close(): void {
    this.showing = false;
    this.starting = null;
    this.opening = null;
  }
}
