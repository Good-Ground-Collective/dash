/** What Claude Code shows the agent about the Dash tools when the server connects. Claude Code cuts server instructions at 4,096 characters. */
export const toolServerInstructions = `Dash is where the person you work for reads and answers questions from their agents, wherever they are. These tools reach Dash through this machine. They need no credentials.

ask_human
Ask the owner a question and carry on. It takes the same questions as AskUserQuestion: one to four, each with a short header and two to four options. Free text is always offered, so never list "Other". Add a context for someone who is not in your session, and attach artifacts when a page or a mockup helps them choose. It returns a questionId at once and does not wait for the reply. If the call is refused, every problem is listed and nothing was sent; fix them all and ask again.

Waiting for the answer
Nothing delivers an answer to you by itself. After ask_human, run \`dash-hooks await <questionId>\` as a background command (a Bash call with run_in_background) and carry on with work that does not depend on the answer. When that command exits, you are woken. Do not end your turn only to wait, and do not poll get_answer.

get_answer
Reads the reply to a question once. status is open while nobody has settled it. It is closed when it has an answer, and its outcome says how it ended: answered, withdrawn, cancelled or refused. Reading does not remove the answer, so calling again gives the same result.

publish_artifact
Put a file in Dash: a page, an image, a note, a document or a diagram. Give one path, or up to four variants to compare, each with a key, a label and a path. A relative path is read from your working folder. The call writes the file, then waits up to 20 seconds for Dash to accept or refuse it. It returns accepted with the artifactId, version and usually a link to its page, rejected with the reasons, or queued. Queued means Dash has not decided: the artifact is not visible and may still be refused, so never tell the owner it is available, and do not publish it again. If the call has problems, every one is listed and nothing is sent. audience says who it is for: owner when you made it for the owner to look at, record for evidence such as QA, which is what you get when you leave it out. To fix a refused version, or to revise an artifact you published in this session, call again with its artifactId and every variant you want to keep, since a new version replaces them all.

remember
Keep a note for the mission: a decision, a problem, an observation or a handoff, with the fields its kind needs. It returns saved, refused with the reason and every issue, or queued; queued means Dash has not decided, so do not send the note again. The note is filed under the mission this session runs. Give scope only when it runs none.

recall
Read the notes kept for the mission, from the copy the bench daemon holds on this machine; it does not call Dash. kind limits the answer to one kind of note. It returns found with when the copy was fetched, or unavailable with no-bench, no-mission or not-fetched-yet. Not fetched yet is not the same as no notes.

add_service
Start a service your task needs, such as postgres or redis, and say why. It works only inside a task's container and refuses anywhere else. It returns started with the host and port, refused with a reason, or queued: call again later.

report_issue
Report a problem or suggest an improvement to your tools, skills, sandbox or repository setup when it cost real time or would trip the next agent. Once per issue, then carry on. When blocked, use ask_human instead. Ordinary product bugs belong in the ticket or tracker. Leave secrets out. It returns saved, refused with the reason, or queued; do not send a queued report again.

Heartbeats
Dash follows what you do through hooks. Heartbeats, progress and mission status need nothing from you, so never call a tool to report them.

Subagents
A general-purpose subagent can call these tools. An agent type with its own tool list cannot, so it returns its question to the agent that started it.`;
