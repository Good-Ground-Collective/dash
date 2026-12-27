import type { WorkItemStage } from '#src/contracts/work-item.ts';
import type {
  StageMapping,
  TrackerStatus,
} from '#src/services/stage-mapping/stage-mapping.ts';

const wontDoName =
  /won[’']?t\s*(?:do|fix)|cancel{1,2}ed|duplicate|not\s+planned/iu;
const verificationName =
  /\bverif|\bqa\b|\btesting\b|\bready\s+for\s+release\b/iu;
const reviewName = /review/iu;
const doneName = /^(?:done|completed?|shipped|released|merged|closed)$/iu;
const doingName =
  /\b(?:progress|doing|(?<!not\s+)started|active|develop\w*)\b/iu;

/**
 * The stage a status belongs to when nobody has said otherwise. A name like “Won’t Do”,
 * “Cancelled” or “Duplicate” is Won’t do. Unless the tracker already counts the status as
 * finished, a name about QA, verification, testing or being ready for release is Verification,
 * and otherwise a name containing “review” is Review. Everything else follows the tracker’s own
 * category; a tracker with no categories, such as a GitHub Project’s Status field, is read by
 * name alone.
 */
export class DefaultStageMapping implements StageMapping {
  stageOf(status: TrackerStatus): WorkItemStage {
    const { name, category } = status;
    if (wontDoName.test(name)) {
      return 'wont_do';
    }
    if (category !== 'done' && verificationName.test(name)) {
      return 'verification';
    }
    if (category !== 'done' && reviewName.test(name)) {
      return 'review';
    }
    if (category === 'new') {
      return 'todo';
    }
    if (category === 'indeterminate') {
      return 'doing';
    }
    if (category === 'done' || doneName.test(name.trim())) {
      return 'done';
    }
    return doingName.test(name) ? 'doing' : 'todo';
  }
}

export const stageMapping: StageMapping = new DefaultStageMapping();
