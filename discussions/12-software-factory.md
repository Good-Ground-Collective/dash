# 12 · Software factory: agent tools, mission memory, tasks, session runners, chat and the Dash agent

## Why now
Dash can see agents (heartbeats, mission status, Needs you) and manage benches (pairing, metrics, daemon and harness updates). It can't start work yet. The next step turns Dash into the place where work begins:

1. **Start tasks from Dash.** A task goes onto a queue, and a bench (or a shared runner) picks it up. Tasks range from a quick research request to a full flight-rules orchestration of an epic or initiative.
2. **Chat with agent sessions from Dash.** Start a session, then talk to its orchestrator in a full chat UI: streaming replies, images both ways, saved attachments, interrupt, approvals.
3. **A Dash agent.** One orchestrator in front of all the other agents. It keeps the owner up to date and can queue and steer work.

Two more parts came out of a scoping session on 2026-12-16. Both also help the sessions people already start themselves:

4. **Agent tools.** A local MCP server that gives any agent on a bench a direct way to ask a person, show them something and write to memory.
5. **Mission memory.** Decisions, problems, observations and a handoff, kept per epic and initiative, so a restarted mission picks up what the last session knew.

## What we know
- **Harness: the Claude Agent SDK (TypeScript), not bare `claude -p`.** The SDK runs the same Claude Code binary, so hooks, plugins, skills, CLAUDE.md and local MCP servers still load (`settingSources` defaults to user, project and local), and heartbeats keep flowing. It adds the things chat needs: streaming input on one live session, `interrupt()`, image content blocks in user messages, `resume` / `forkSession`, and a `canUseTool` permission callback. Headless `claude -p` with `--input-format stream-json` is what the SDK speaks underneath, but that protocol is barely documented. The SDK is the supported contract. Starting recommendation: use the SDK for one-shot tasks too (`query()` with a string), so there is one runner, not two.
- **Auth: each engineer's own Claude OAuth token** (`claude setup-token`, sent as `CLAUDE_CODE_OAUTH_TOKEN`). The CLI's credential order applies to the SDK because the SDK runs the CLI. Limits of the token: it can't start Remote Control sessions or load claude.ai connectors; local MCP servers work; `--bare` ignores it.
- **Decided (owner, 2026-12-16): tokens may be stored in Dash.** Engineers register their own token in Dash, and shared runners pick up work using the token of the engineer who queued it. This is compliant because each token belongs to one engineer's personal account and is used only for that engineer's work. Tokens are never shared or pooled. This supersedes the "no provider secrets in Dash" line from discussion 09 (#9, #100) for Claude OAuth tokens.
- **Decided (owner, 2026-12-16): the Dash agent may run inside Dash** (on the Mission Control side), with the secrets it needs held in Dash, as well as on a bench.
- **What exists to build on:**
  - `bench.command` already carries Dash → bench commands, and its schema forbids `command`, `commandLine` and `args`. Commands name allowlisted things; they never carry shell.
  - DBOS queues in Mission Control.
  - The daemon is the bench's single sender (`relay.pid`). It forwards heartbeats, mailbox envelopes, artifacts (content-addressed, 2 MiB cap) and mission status. It brings back answers, stops and presence by polling (2 s while a question is open, 30 s otherwise).
  - SSE for realtime to the web app (discussion 05).
  - Service-account API keys (#45) for non-human callers.
  - #135: a throwaway `agent-run` container per task.
- **Options considered and set aside:** Remote Control and Claude Code on the web only work through Anthropic's own apps, need subscription login, and expose no documented API for an outside dashboard. Managed Agents (Anthropic-hosted agent loop and sandbox) needs an API key and is in beta; revisit only if we want sessions off our own hardware.
- **Correction for #135:** its Auth section says to "plan on an API key" if we move to the SDK. With the decisions above, the SDK runs on each engineer's OAuth token instead. Update the issue when this discussion concludes.
- **Decided (owner, 2026-12-16): agents get a local MCP server.** It ships in the Dash plugin and is served by `dash-hooks`. This reverses #222's choice of "not a Dash MCP server". See Agent tools.
- **Decided (owner, 2026-12-16): mission memory needs no approval before recall.** An agent can recall notes only inside the epic or initiative they were written for. #319's rule that only approved records are injected still applies to long-term memory. See Mission memory.
- **Decided (owner, 2026-12-16): the epics live in the "Software factory v1" project (GitHub Project 2), tasks first.** Its November notes describe many pipelines, each with its own steps, triggers and gates. That stays the long-term direction. A task is the simplest pipeline, with one step, and the task format leaves room for more.
- **Decided (owner, 2026-12-16): the first tasks run directly on the engineer's own bench, without a container, and are limited to research.** Tasks that change code wait for epic 5.
- **Decided (owner, 2026-12-16): a running mission always asks in Dash,** even when the owner is at the terminal. Its permission prompts go there too. Other sessions use the terminal dialog unless "I'm away" is on.
- **More to build on, and gaps, found while scoping:**
  - Permission prompts can already be answered from Dash (#904–#907), which is a base for question 10.
  - `TokenCipher` (`apps/mission-control/src/connections/services/token-cipher`) already seals provider tokens before they reach Postgres. Its key is derived from an app secret, and rotating that secret makes the sealed tokens unreadable. It bears on question 15.
  - `bench.command` requires a `harnessId` and is built for updates, which favours a new message kind in question 4.
  - Dash is single-tenant and has no way to invite a second person. Shared runners need at least a small piece of Workspaces (#309) first.

## Agent tools

### Why
Agents rarely choose Dash on their own. We looked at 8 recent sessions on one bench, subagents included:

- They published about 100 artifacts. The titles we saw were all QA evidence, which `execute-work` scripts step by step.
- None of them ran `flight-rules ask`. The main agents called `AskUserQuestion` 26 times.
- None had the `session.json` descriptor that marks an orchestrator, so the "orchestrators always ask through Dash" rule never applied.
- At least two sessions did ask through Dash, by writing the question envelope by hand in the shell. One of those, with a page attached, we followed from question to answer. The owner had told that session to use Dash.

The mailbox works when an agent is told to use it. What's missing is awareness and an easy way in: no hook tells a session that Dash exists, and asking with an artifact means generating a UUID, hand-writing JSON, renaming it into the outbox and starting a background wait.

### Shape
- **A local stdio server, not a remote one.** It writes to the existing mailbox, and the daemon stays the only sender. The agent passes a file path and the server reads the file; a remote server can't see the bench's disk. On a bench the agent needs no Dash credential.
- **Tools, with types from the standards package.** The tool schemas live in the standards, so flight-rules can say "use `ask_human` if it's available" without depending on Dash. Bad input fails in the call, with an error the agent can fix, instead of coming back later as a refusal.

  | Tool | Input | Output |
  |---|---|---|
  | `ask_human` | `agent.question` without the session ID, agent ID and harness | the question ID |
  | `get_answer` | the question ID | `agent.answer` |
  | `publish_artifact` | `agent.artifact` with file paths in place of hashes and sizes | `artifact.status` and a link |
  | `remember`, `recall` | see Mission memory | |

- **Asking returns at once, and waiting is a separate step.** Claude Code moves long MCP calls to the background, and in `claude -p` the result of a backgrounded call is lost.
- **Telling the agent.** Server instructions load at session start (Claude Code cuts them at 4,096 characters), and the main tools are marked to load upfront. A SessionStart hook adds a line about flight-rules when that plugin is present. Dash then knows about flight-rules, and flight-rules still doesn't depend on Dash.
- **Redirecting `AskUserQuestion`.** While a mission is running, or when the owner is away, the PreToolUse hook denies the call and points to `ask_human`. In any other session the normal dialog stays. A mission's permission prompts go to Dash by the same rule (#995). Sessions Dash starts have nobody at a terminal, so where their questions go is part of question 10.
- **Dash recognizes orchestrators itself,** from the mission start its hooks already track, instead of relying on `session.json`.
- **IDs are filled in for the agent.** Hooks or the runner add the session, repository, ticket, epic and initiative. `agentLinks` has no epic or initiative field yet, and while Claude Code gives a stdio MCP server its session ID, that ID goes stale after `/clear`, so a hook supplies the current one (question 33).
- **Hooks keep heartbeats and mission status.** Hooks report what happens to an agent; tools carry what it chooses to say.
- **flight-rules changes too.** `orchestrate` should name the moments to show something, such as a wave plan or a design choice, and ask about it in the same step.

### Artifacts nobody can find
An artifact is only reachable through a question it's attached to, or from the objective page of the ticket it names. With no question it can't be opened in Studio. With neither, only its direct address opens it, and nothing in Dash links to that. `dash-hooks artifact` also reports success when the file is queued, before Dash has accepted it. The owner has asked for an artifact that the agent said it made and that never appeared; we didn't find that session, but either gap would explain it.

- **Decided (owner, 2026-12-16):** an artifact made for the owner without a question gets a quiet "to look at" card in Needs you, with no push. One made for the record, such as QA evidence, stays on its ticket.
- `publish_artifact` waits briefly for the verdict, then returns a link, the reasons for a rejection, or "queued, not visible yet".
- An Artifacts page lists everything. This is a gap today, so it can be its own ticket before the rest.

### Set aside for now
- **MCP Events for comments and answers.** Claude Code's support is in beta and needs an interactive session signed in to claude.ai. Comments stay in the inbox.
- **AskPM and AskEng,** which would route a question to someone else, for example in Slack. `ask_human` reserves a `to` field. Today only the owner can answer, so this first needs a rule for what another person's answer can authorize.

## Mission memory

### Why
When a mission restarts, flight-rules still has the go-ahead and the items it gave up on, and the tracker has ticket status. Nothing holds what was decided or what already failed. Dash stores every question it receives with its answer, but not which epic or initiative it belonged to.

This is episodic memory in the sense of [CoALA](https://arxiv.org/abs/2309.02427): a record of what happened. Turning it into general knowledge comes later.

### Shape
Four kinds of note, each attached to an epic or initiative, and to a ticket when there is one:

| Kind | Holds | Written by |
|---|---|---|
| **Decision** | the question, the choice, who decided, the owner's reason if they gave one, a link to the question, and what it replaces | Dash, from answers; the agent, for its own calls and for things said in chat |
| **Problem** | what broke, what was tried, whether it's fixed, and the area (harness, prompt, tooling, code) | the agent, when it happens |
| **Observation** | one short note and when it would be useful | the agent, with a small cap per ticket |
| **Handoff** | where things stand and what's next | the orchestrator; each one replaces the last |

- **Decisions leave out how we got there.** They must make sense alone. The agent flags which questions are worth keeping, so "what next?" doesn't become a lasting decision.
- **Problems are for review as well as recall.** The area lets the owner find what to fix in the harness or the prompts after a run.
- **Observations are the likeliest to fill up with noise,** because they are conclusions more than events. They stay raw notes until something reviews them.
- **Recall** returns the handoff, the current decisions and the open problems in full, and observations as one-liners. The hooks may be able to add it when a mission starts and after compaction; that needs a test.
- **Trust.** Notes are labelled as agent notes. Only an answer the owner gave in Dash is marked as decided by the owner.
- **In Dash,** the objective page lists the notes, and the owner can edit or delete them.

Follow-up work becomes a ticket, not a note. Outcomes come from the tracker and pull requests.

### Not in the first version
Consolidation, search and repository-wide memory. #319 and #320 become the later, long-term phase. There is one store: mission memory builds it, and #319 adds approved long-term memory on top. Both issues link to #979, and #319 gets its rewrite once mission memory has shipped.

## Questions

### Tasks and the queue
1. **Task model:** what fields does a task have? Starting point: owner, kind or template, prompt, repository and base, scope (ticket, epic, initiative), priority, budget limits, and where the result goes (PR, artifact, chat reply).
2. **Templates:** research ships first (see What we know). Which kinds follow: ticket, `flight-rules mission start`, review? Who defines a template: code in the repo, or rows in Dash? Does a template pin a model, tools, permission mode and plugins?
3. **Claiming:** do benches pull tasks (long-poll, or the 60 s config poll) or does Dash push them over a held connection? How does a bench advertise what it can run (harnesses, repositories, container support, free capacity)? What happens to a task whose bench dies mid-run? Lease and heartbeat, then requeue?
4. **Wire format:** a new standards kind (`task.assigned`, `task.result`) or new `bench.command` payloads? Keep the "no shell in commands" rule either way.
5. **Concurrency and fairness:** how many sessions per bench, and per engineer? Is the queue FIFO, by priority, or fair-share across engineers using shared runners?
6. **Lifecycle and UI:** states (queued, claimed, running, waiting on you, done, failed, cancelled), cancel and retry, and how a task links to its session, heartbeats, mission status and PR.
7. **Isolation:** answered. Research tasks run on the engineer's own bench first, and tasks that change code wait for the #135 container. Still open: which tools a research task may use on the host.

### Session runner
8. **Shape:** a small Node process per session using the SDK, started by the Go daemon, with the daemon staying the only uplink? Or one long-lived Node runner per bench hosting many sessions?
9. **Daemon ↔ runner protocol:** stdio JSON lines, a local socket, or files like the mailbox?
10. **Permissions:** which permission mode per template? Does `canUseTool` route approvals and `AskUserQuestion` calls to Needs you, to the chat, or both? Is there a timeout and default answer?
11. **Settings and plugins:** do runner sessions load the bench's user settings, or a pinned set per template (`settingSources`, explicit plugin paths)?
12. **Transcripts and resume:** the bench holds the JSONL transcript. Does Dash keep its own copy? Can a session resume on a different runner (an SDK `SessionStore` adapter backed by Dash)?
13. **Limits:** max turns, wall clock, spend per task. Where is spend checked (usage from OTLP, `spend` module)?

### Shared runners and tokens
14. **Registration:** where does an engineer add their token in Dash? Settings, with a passkey step like pairing? How do we show expiry (tokens last about a year) and warn before it?
15. **Storage:** how is a token encrypted at rest (envelope encryption with a KMS key, or a key held outside Postgres)? Who and what can decrypt it, and is every decrypt audited?
16. **Delivery to a runner:** how does the token for a task reach the runner? Sent only with a claimed task, held in memory only, passed as the session's env (the SDK's `env` replaces the process env, so merge it), never written to disk, gone when the session ends?
17. **Runner trust:** which benches may receive other engineers' tokens? A "shared runner" flag set by an admin? Is an engineer's own bench limited to that engineer's tasks?
18. **Isolation between engineers on one runner:** separate containers per task (#135), separate `~/.claude` homes per session, no shared transcript directories, no cross-task MCP state.
19. **One token, one owner:** how do we enforce that a task only ever runs on its owner's token, including retries, resumes and tasks a Dash agent queues on someone's behalf?
20. **Revocation:** what happens to running tasks when an engineer removes or rotates a token, or leaves?

### Chat
21. **Transport:** runner → daemon → Mission Control → web over SSE for output; what carries user messages down fast enough? A held daemon connection (WebSocket or long-poll) instead of the 2 s mailbox poll?
22. **What the UI shows:** streamed text, tool calls (collapsed), thinking, subagent activity, diffs, cost, and the same session's heartbeat state. Which of these at launch?
23. **Images and attachments:** upload from the web, paste, and agent-produced images. Reuse the artifact content routes (sha256 addressed) with a larger cap? Where are they stored, and for how long? What does "save image" mean: to an artifact, a ticket, or a download?
24. **Controls:** interrupt, stop, fork, resume, change model, and approve or deny from the chat.
25. **Which sessions can I chat with?** Only runner-started ones, or also sessions started in a terminal (which have no streaming input today)?
26. **Storage:** are chat messages stored in Postgres, or replayed from the transcript? What retention?

### The Dash agent
27. **Where it runs:** inside Mission Control (allowed, see What we know), on a bench, or both? Whose token does it use, and can it act for more than one engineer?
28. **Tools:** an MCP server over Dash's API (heartbeats, mission status, questions, tasks, benches). Read-only first, then queueing and steering tasks?
29. **Proactive updates:** a briefing cadence, push notifications, or only when asked? Until this agent exists, a mission asks each question as soon as it comes up (owner, 2026-12-16). Later, this agent should decide whether to batch questions or notify right away. How does it relate to the existing briefing and summaries modules?
30. **Authority:** what may it do without asking (queue research? answer agent questions? stop a session?) and what always goes to Needs you?

### Rollout
31. **First slice:** is the order in the draft breakdown below right? It moves token registration from first to the start of epic 6 (shared runners), because an engineer's own bench can use its own Claude login.
32. **First end-to-end test:** which small issue in this repo runs first?

### Agent tools (answered 2026-12-16 except 33, now in #978)
33. **Session ID:** settled. Claude Code sets `CLAUDE_CODE_SESSION_ID` for the server, but it goes stale after `/clear`. A PreToolUse hook adds the current ID to the tool's input. The experiment (#983) showed this works after `/clear`, resume and compaction, and in subagents.
34. **Reading from Dash:** the bench daemon keeps a local copy of the running mission's notes, and `recall` reads that. The agent needs no Dash credential, and a container can mount the same folder. Asking and publishing work on every machine from the start; `recall` works only on benches at first.
35. **Waking up:** keep the background wait. Sessions started from Dash switch to the chat channel once epic 4 exists.
36. **One question, several places:** it keeps one ID, and the first answer counts. The other places then show it as answered.
37. **Two ways to ask:** `flight-rules ask` stays as the backup where `ask_human` isn't available.

### Mission memory (answered 2026-12-16, now in #979)
38. **Limits:** 500 characters per note and 3 observations per ticket, to be adjusted after the first missions. Decisions and problems have no count limit.
39. **Who writes:** the orchestrator and the ticket agents. Workers put lessons in their reports, and the ticket agent picks what to keep.
40. **Scope:** work on an epic recalls that epic's notes and its initiative's. Work on an initiative recalls decisions and open problems from all its epics, but not their observations.
41. **Terminal answers:** recorded, and marked as answered in the terminal.
42. **Retention:** notes stay readable in Dash after the work closes, but are no longer recalled. Reopening it turns recall back on.
43. **Planted notes:** notes are recalled as quoted text with their author and source, and Dash shows what's new when a mission resumes, without pausing it. This lowers the risk but doesn't remove it.

### GitHub access for runners
44. **Credentials:** how does a runner clone, push and open pull requests, and how are its commits signed? #135 suggests a short-lived, repository-scoped token and leaves signing open.

## Draft breakdown
One initiative with seven epics. Epics 1 and 2 are written up as #978 and #979, and epic 1 is split into tickets #981 to #997. The edges of 3 to 7 depend on the questions still open.

| # | Epic | What it delivers | Needs |
|---|---|---|---|
| 1 | **Agent tools** (#978) | the local MCP server, sending a mission's questions and permission prompts to Dash, "to look at" cards and the flight-rules change | |
| 2 | **Mission memory** (#979) | the four kinds of note, `remember` and `recall`, and the list on the objective page | 1 |
| 3 | **Start a task from Dash** | the queue, claiming, and an Agent SDK runner on the engineer's own bench, starting with one-shot research | |
| 4 | **Chat with a session** | streaming replies, images, interrupt, and approvals in the chat | 3 |
| 5 | **Sandboxed runs** | #135's container per task, the mounted mailbox, GitHub access and commit signing | 1, 3 |
| 6 | **Shared runners** | Claude token registration, storage, delivery and revocation, and isolation between engineers | 5, and part of #309 |
| 7 | **The Dash agent** | read-only updates first, then queueing and steering work | 1, 3, 4 |

Epics 1 and 3 can start in parallel. Mission memory isn't required for the Dash agent, but makes it more useful.

Decided (owner, 2026-12-16) to leave out for now: long-term memory (#319, #320), AskPM and AskEng, tasks started by a schedule or an event, and a Codex runner.

## Done when
The agent tools and their standards types, the mission memory model, the task model and claiming flow, the runner shape and protocol, token storage and delivery, the chat transport and the Dash agent's first scope are agreed and written up as issues in the "Software factory v1" project (GitHub Project 2). The decisions marked "Decided (owner)" above are recorded in issues, and #9 and #100, which hold the "no provider secrets in Dash" rule, are updated or linked to say Claude OAuth tokens are now an exception. #135's Auth section is updated. #222, #319 and #320 already link to the epics that change them.
