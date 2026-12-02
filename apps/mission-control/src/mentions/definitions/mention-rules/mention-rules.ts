import type { MentionRule } from '#src/mentions/contracts/mention-rule.ts';
import { RecipientMentions } from '#src/mentions/definitions/mention-rules/recipient-mentions.ts';
import { maxMentionAgeMilliseconds } from '#src/mentions/definitions/mention-window/mention-window.ts';

/** Logins of automation that GitHub does not always label as a bot account. */
const automatedGithubLogins: ReadonlySet<string> = new Set([
  'dependabot',
  'renovate',
  'github-actions',
]);

const jiraAutomationName = /^automation for jira$/iu;

/**
 * Why a mention is noise, one rule each, in the order they are tried: the first to drop a
 * mention names it. A mention that survives every rule is kept for the classifier to judge.
 */
export const mentionRules: readonly MentionRule[] = [
  {
    id: 'bot-author',
    description:
      'Written by a GitHub bot: an account of type Bot, a login ending in [bot], or Dependabot, Renovate or GitHub Actions.',
    drops: ({ mention }) => {
      if (mention.provider !== 'github') {
        return false;
      }
      const login = mention.author.handle.toLowerCase();
      return (
        mention.author.accountType === 'Bot' ||
        login.endsWith('[bot]') ||
        automatedGithubLogins.has(login)
      );
    },
  },
  {
    id: 'jira-automation-author',
    description:
      'Written by a Jira app or by Automation for Jira rather than by a person.',
    drops: ({ mention }) =>
      mention.provider === 'jira' &&
      (mention.author.accountType === 'app' ||
        jiraAutomationName.test(mention.author.name)),
  },
  {
    id: 'own-text',
    description: 'Written by the person themselves.',
    drops: ({ mention, recipient }) =>
      mention.author.handle.toLowerCase() === recipient.handle.toLowerCase(),
  },
  {
    id: 'review-request',
    description:
      'The provider noting that a review was requested, which names the reviewer without anyone writing to them.',
    drops: ({ mention }) => mention.kind === 'review-request',
  },
  {
    id: 'not-mentioned',
    description: 'Does not name the person at all.',
    drops: (judgement) => RecipientMentions.of(judgement).length === 0,
  },
  {
    id: 'quoted-only',
    description:
      'Names the person only inside text quoted from an earlier message.',
    drops: (judgement) =>
      RecipientMentions.of(judgement).every(({ quoted }) => quoted),
  },
  {
    id: 'older-than-seven-days',
    description: 'Written more than seven days ago.',
    drops: ({ mention, now }) =>
      now.getTime() - Date.parse(mention.createdAt) > maxMentionAgeMilliseconds,
  },
];
