import type { QuestionStack } from '#lib/questions/question-stack.ts';

/** Holds whether the question stack is showing over the page, and which card it opened at. */
export class ShellQuestionStackSvelte implements QuestionStack {
  private showing = $state(false);
  private startId = $state<string | null>(null);

  get isOpen(): boolean {
    return this.showing;
  }

  get startItemId(): string | null {
    return this.startId;
  }

  open(itemId?: string): void {
    this.startId = itemId ?? null;
    this.showing = true;
  }

  close(): void {
    this.showing = false;
    this.startId = null;
  }
}
