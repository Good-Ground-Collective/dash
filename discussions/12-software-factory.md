# 12 · Software factory: tasks, session runners, chat and the Dash agent

## Why now
Dash can see agents (heartbeats, mission status, Needs you) and manage benches (pairing, metrics, daemon and harness updates). It can't start work yet. The next step turns Dash into the place where work begins:

1. **Start tasks from Dash.** A task goes onto a queue, and a bench (or a shared runner) picks it up. Tasks range from a quick research request to a full flight-rules orchestration of an epic or initiative.
2. **Chat with agent sessions from Dash.** Start a session, then talk to its orchestrator in a full chat UI: streaming replies, images both ways, saved attachments, interrupt, approvals.
3. **A Dash agent.** One orchestrator in front of all the other agents. It keeps the owner up to date and can queue and steer work.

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

## Questions

### Tasks and the queue
1. **Task model:** what fields does a task have? Starting point: owner, kind or template, prompt, repository and base, scope (ticket, epic, initiative), priority, budget limits, and where the result goes (PR, artifact, chat reply).
2. **Templates:** which task kinds ship first (research, ticket, `flight-rules mission start`, review)? Who defines a template: code in the repo, or rows in Dash? Does a template pin a model, tools, permission mode and plugins?
3. **Claiming:** do benches pull tasks (long-poll, or the 60 s config poll) or does Dash push them over a held connection? How does a bench advertise what it can run (harnesses, repositories, container support, free capacity)? What happens to a task whose bench dies mid-run? Lease and heartbeat, then requeue?
4. **Wire format:** a new standards kind (`task.assigned`, `task.result`) or new `bench.command` payloads? Keep the "no shell in commands" rule either way.
5. **Concurrency and fairness:** how many sessions per bench, and per engineer? Is the queue FIFO, by priority, or fair-share across engineers using shared runners?
6. **Lifecycle and UI:** states (queued, claimed, running, waiting on you, done, failed, cancelled), cancel and retry, and how a task links to its session, heartbeats, mission status and PR.
7. **Isolation:** does every task run in the #135 container from day one, or on the bench host first?

### Session runner
8. **Shape:** a small Node process per session using the SDK, started by the Go daemon, with the daemon staying the only uplink? Or one long-lived Node runner per bench hosting many sessions?
9. **Daemon ↔ runner protocol:** stdio JSON lines, a local socket, or files like the mailbox?
10. **Permissions:** which permission mode per template? Does `canUseTool` route approvals to Needs you, to the chat, or both? Is there a timeout and default answer?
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
29. **Proactive updates:** a briefing cadence, push notifications, or only when asked? How does it relate to the existing briefing and summaries modules?
30. **Authority:** what may it do without asking (queue research? answer agent questions? stop a session?) and what always goes to Needs you?

### Rollout
31. **First slice:** suggested order: token registration → a one-shot research task on one bench → chat with that session → shared runners → the Dash agent. Agree or reorder?
32. **First end-to-end test:** which small issue in this repo runs first?

## Done when
The task model and claiming flow, the runner shape and protocol, token storage and delivery, the chat transport and the Dash agent's first scope are agreed and written up as issues in the Dash project. The two owner decisions (Claude OAuth tokens stored in Dash, and the Dash agent running inside Dash) are recorded in an issue, and #9 and #100, which hold the "no provider secrets in Dash" rule, are updated or linked to say Claude OAuth tokens are now an exception. #135's Auth section is updated.
