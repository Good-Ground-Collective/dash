const urgencyLevels = [
  {
    label: '1',
    description: 'Nobody is waiting on a reply, and a day or more is fine.',
  },
  {
    label: '2',
    description: 'A reply is welcome, but it can wait a few days.',
  },
  {
    label: '3',
    description: 'A reply is expected within a day or two.',
  },
  {
    label: '4',
    description: 'Someone is blocked on a reply, so today is better.',
  },
  {
    label: '5',
    description: 'Something is broken or blocked and needs a reply right now.',
  },
] as const;

export const actionableQuestionName = 'actionable';
export const urgencyQuestionName = 'urgency';

/** The two questions asked about every mention, in the order their answers come back: whether it asks the person something, and how soon it needs them. The levels run lowest to highest, so an answer's zero-based index plus one is the urgency from 1 to 5. */
export const mentionDecisionQuestions = [
  {
    type: 'predicate',
    name: actionableQuestionName,
    instructions:
      'The message mentions the person it is addressed to. Is it asking that person a question, or does it need their decision or action? Thanks, status updates and other notes that need nothing from them are not.',
  },
  {
    type: 'score',
    name: urgencyQuestionName,
    instructions:
      'How soon does the person who was mentioned need to respond to this message?',
    levels: urgencyLevels,
  },
] as const;

export const urgencyLevelCount = urgencyLevels.length;
