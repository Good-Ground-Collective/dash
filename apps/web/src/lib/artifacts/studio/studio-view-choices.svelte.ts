import { z } from 'zod';
import {
  StudioViewModel,
  type StudioViewChoice,
  type StudioWidth,
} from '#lib/artifacts/studio/studio-view-model.ts';

export const studioViewChoicesSveltePropsSchema = z.object({
  latest: z
    .number()
    .int()
    .nonnegative()
    .describe('The newest version when Studio opened, `0` with no artifact'),
});

export type StudioViewChoicesSvelteProps = z.input<
  typeof studioViewChoicesSveltePropsSchema
>;

/** The view, width and version the person chose to look at in Studio. */
export interface StudioViewChoices {
  readonly view: StudioViewChoice;
  /** `null` until the person picks one. */
  readonly width: StudioWidth | null;
  /** `null` while following the newest version. */
  readonly viewing: number | null;
  /** The version the frames just moved to by themselves, `null` once the person chooses anew. */
  readonly updatedTo: number | null;
  showView(choice: StudioViewChoice): void;
  showWidth(width: StudioWidth): void;
  /** `null` goes back to following the newest version. */
  showVersion(version: number | null): void;
  /** Takes note of the newest version, which is announced unless an earlier one is on show. */
  follow(latest: number): void;
}

/** Studio's choices as reactive state. Read the properties inside a reactive scope. */
export class StudioViewChoicesSvelte implements StudioViewChoices {
  private chosenView = $state.raw<StudioViewChoice>(StudioViewModel.COMPARE);
  private chosenWidth = $state<StudioWidth | null>(null);
  private chosenVersion = $state<number | null>(null);
  private announced = $state<number | null>(null);
  private latest: number;

  constructor(props: StudioViewChoicesSvelteProps) {
    this.latest = studioViewChoicesSveltePropsSchema.parse(props).latest;
  }

  get view(): StudioViewChoice {
    return this.chosenView;
  }

  get width(): StudioWidth | null {
    return this.chosenWidth;
  }

  get viewing(): number | null {
    return this.chosenVersion;
  }

  get updatedTo(): number | null {
    return this.announced;
  }

  showView(choice: StudioViewChoice): void {
    this.chosenView = choice;
    this.announced = null;
  }

  showWidth(width: StudioWidth): void {
    this.chosenWidth = width;
    this.announced = null;
  }

  showVersion(version: number | null): void {
    this.chosenVersion = version;
    this.announced = null;
  }

  follow(latest: number): void {
    if (latest === this.latest) return;
    this.latest = latest;
    this.announced = this.chosenVersion === null ? latest : null;
  }
}
