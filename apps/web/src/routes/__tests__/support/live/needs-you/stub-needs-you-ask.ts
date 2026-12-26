import type { StubAskArtifact } from './stub-ask-artifacts.ts';
import type { StubAskPermission } from './stub-ask-permissions.ts';

/** The full question an agent asked through its mailbox. */
export interface StubNeedsYouAsk {
  context: string;
  links?: {
    repository?: string;
    branch?: string;
    ticket?: string;
    pullRequest?: string;
  };
  questions: {
    question: string;
    header: string;
    multiSelect: boolean;
    options: {
      label: string;
      description?: string;
      preview?: string;
      variant?: { artifactId: string; key: string };
    }[];
    recommended?: string;
  }[];
  actions?: { label: string; url: string }[];
  artifacts?: StubAskArtifact[];
  blocking: boolean;
  permission?: StubAskPermission;
  questionId: string;
  openedAt: string;
  mayAnswer?: boolean;
}
