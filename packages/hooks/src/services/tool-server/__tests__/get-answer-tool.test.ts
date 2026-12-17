import { readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AnswerFiles } from '#src/__tests__/support/answer-files/answer-files.js';
import { ToolServerScratch } from '#src/__tests__/support/tool-server-scratch/tool-server-scratch.js';

const questionId = AnswerFiles.QUESTION_ID;

const answered = {
  questionId,
  sessionId: 'session-a',
  outcome: 'answered',
  answeredIn: 'dash',
  answers: [{ question: 'Proceed?', selected: ['Yes'] }],
};

let scratch: ToolServerScratch;
let answers: AnswerFiles;

beforeEach(() => {
  scratch = new ToolServerScratch();
  answers = new AnswerFiles(scratch.state.config.mailboxRoot);
});

afterEach(async () => {
  await scratch.remove();
});

describe('GetAnswerTool reading an answer', () => {
  it('says the question is open when nobody has settled it', async () => {
    const reply = await scratch.answerTool('session-a').call({ questionId });

    expect(reply).toEqual({
      content: [
        {
          type: 'text',
          text: `Question ${questionId} is still open: nobody has settled it yet. If you are not already waiting for it, run \`dash-hooks await ${questionId}\` as a background command, and carry on with other work.`,
        },
      ],
      structuredContent: { status: 'open' },
    });
  });

  it('returns the answer with its outcome and leaves the file, so asking again gives the same result', async () => {
    const file = await answers.write('session-a');
    const tool = scratch.answerTool('session-a');

    const first = await tool.call({ questionId });
    const second = await tool.call({ questionId });

    expect(first).toEqual({
      content: [
        {
          type: 'text',
          text: `Question ${questionId} is closed with outcome answered.\n${JSON.stringify({ status: 'closed', answer: answered })}`,
        },
      ],
      structuredContent: { status: 'closed', answer: answered },
    });
    expect(second).toEqual(first);
    expect(await readFile(file, 'utf8')).toBe(AnswerFiles.ANSWER);
  });

  it('returns a refusal as a closed question with the reasons Dash gave', async () => {
    const issues = [
      { path: 'questions.0.options', message: 'Too few options' },
    ];
    await answers.write(
      'session-a',
      AnswerFiles.envelope({ outcome: 'refused', answers: [], issues }),
    );

    const reply = await scratch.answerTool('session-a').call({ questionId });

    expect(reply).toMatchObject({
      structuredContent: {
        status: 'closed',
        answer: { outcome: 'refused', issues },
      },
    });
  });
});

describe('GetAnswerTool choosing where to look', () => {
  it('looks in the session the call names, not the one the server started in', async () => {
    await answers.write('hook-session');

    const reply = await scratch
      .answerTool('startup-session')
      .call({ questionId, sessionId: 'hook-session' });

    expect(reply).toMatchObject({ structuredContent: { status: 'closed' } });
  });

  it("falls back to another session's inbox when the known session has no answer", async () => {
    await answers.write(
      'another-session',
      AnswerFiles.envelope({ sessionId: 'another-session' }),
    );

    const reply = await scratch.answerTool('session-a').call({ questionId });

    expect(reply).toMatchObject({
      structuredContent: {
        status: 'closed',
        answer: { ...answered, sessionId: 'another-session' },
      },
    });
  });

  it("prefers the known session's answer over another session's", async () => {
    await answers.write(
      'another-session',
      AnswerFiles.envelope({
        sessionId: 'another-session',
        answers: [{ question: 'Proceed?', selected: ['No'] }],
      }),
    );
    await answers.write('session-a');

    const reply = await scratch.answerTool('session-a').call({ questionId });

    expect(reply).toMatchObject({
      structuredContent: { status: 'closed', answer: answered },
    });
  });

  it('looks in every session when none is known, as dash-hooks await does', async () => {
    await answers.write('another-session');

    const reply = await scratch.answerTool().call({ questionId });

    expect(reply).toMatchObject({ structuredContent: { status: 'closed' } });
  });
});

describe('GetAnswerTool refusing or failing', () => {
  it('reports an answer file that is not an agent.answer, and logs it', async () => {
    const file = await answers.write('session-a', 'not json');

    const reply = await scratch.answerTool('session-a').call({ questionId });

    expect(reply).toEqual({
      content: [
        {
          type: 'text',
          text: `The answer file ${file} is not usable: it is not JSON`,
        },
      ],
      isError: true,
    });
    expect(await scratch.state.log()).toMatch(
      /get_answer pid=\d+ UnreadableAnswerError/,
    );
  });

  it('refuses a question ID that is not a UUID', async () => {
    const reply = await scratch
      .answerTool('session-a')
      .call({ questionId: 'nope' });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'get_answer',
        problems: ['questionId: Invalid UUID'],
      }),
    );
  });

  it('lists every malformed field once, by its type when the type is wrong', async () => {
    const reply = await scratch.answerTool('session-a').call({
      questionId: [],
      sessionId: [],
      agentId: '',
      cwd: { length: 2000 },
    });

    expect(reply).toEqual(
      ToolServerScratch.refusal({
        tool: 'get_answer',
        problems: [
          'questionId: Invalid input: expected string, received array',
          'sessionId: Invalid input: expected string, received array',
          'agentId: Too small: expected string to have >=1 characters',
          'cwd: Invalid input: expected string, received object',
        ],
      }),
    );
  });
});
