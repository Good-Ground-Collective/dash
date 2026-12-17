/** What Claude Code shows the agent about the Dash tools when the server connects. Claude Code cuts server instructions at 4,096 characters. */
export const toolServerInstructions = `Dash is where the person you work for reads and answers questions from their agents, wherever they are. These tools reach Dash through this machine. They need no credentials.

ask_human
Ask the owner a question and carry on. It takes the same questions as AskUserQuestion: one to four, each with a short header and two to four options. Free text is always offered, so never list "Other". Add a context for someone who is not in your session, and attach artifacts when a page or a mockup helps them choose. It returns a questionId at once and does not wait for the reply. If the call is refused, every problem is listed and nothing was sent; fix them all and ask again.

Waiting for the answer
Nothing delivers an answer to you by itself. After ask_human, run \`dash-hooks await <questionId>\` as a background command (a Bash call with run_in_background) and carry on with work that does not depend on the answer. When that command exits, you are woken. Do not end your turn only to wait, and do not poll get_answer.

get_answer
Reads the reply to a question once. status is open while nobody has settled it. It is closed when it has an answer, and its outcome says how it ended: answered, withdrawn, cancelled or refused. Reading does not remove the answer, so calling again gives the same result.

Heartbeats
Dash follows what you do through hooks. Heartbeats, progress and mission status need nothing from you, so never call a tool to report them.

Subagents
A general-purpose subagent can call these tools. An agent type with its own tool list cannot, so it returns its question to the agent that started it.`;
