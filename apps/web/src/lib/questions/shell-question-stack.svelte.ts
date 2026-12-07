import type { QuestionStack } from '#lib/questions/question-stack.ts';

/** Holds whether the question stack is showing over the page, and which card it opened at. */
export class ShellQuestionStackSvelte implements QuestionStack {
  private showing = $state(false);
  private startId = $state<string | null>(null);
  private opening: HTMLElement | null = null;

  get isOpen(): boolean {
    return this.showing;
  }

  get startItemId(): string | null {
    return this.startId;
  }

  get opener(): HTMLElement | null {
    return this.opening;
  }

  open(itemId?: string): void {
    if (!this.showing) {
      this.opening =
        document.activeElement instanceof HTMLElement &&
        document.activeElement !== document.body
          ? document.activeElement
          : null;
    }
    this.startId = itemId ?? null;
    this.showing = true;
  }

  close(): void {
    this.showing = false;
    this.startId = null;
    this.opening = null;
  }
}
