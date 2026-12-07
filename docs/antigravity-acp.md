# Antigravity CLI through ACP

Hapla supports Antigravity as the `antigravity` provider. The command is
`hapla antigravity` (alias `hapla agy`); it launches `agy acp` over stdio using
[ACP v1](https://agentclientprotocol.com/protocol/v1/overview).
The spelling is `agy`, not `apy`.

For deployment choices see [startup modes](startup-modes.md); network domains and
connection diagnostics are maintained separately in the [proxy guide](agent-network-proxy.md).

## Install and authenticate

Install [Antigravity CLI](https://antigravity.google/docs/getting-started/) in
the worker where the session will run. Put `agy` on `PATH`, or set the worker's
`HAPLA_AGY_PATH` to its absolute executable path. Check `agy acp --help` before
starting the Hapla daemon. The machine advertises whether Antigravity is present;
older workers do not expose it in the new-session selector.

Authenticate inside that worker with `hapla agy --login` or `agy acp --login`.
Hapla uses the CLI's native account and does not store provider tokens in shared
session metadata. Credentials and launch environments remain private worker
state. During development, use [dev-hapla](development.md); copying a user's
existing provider credentials requires their explicit instruction.

Create a session from the Web agent selector or run:

```bash
hapla agy
hapla agy --sandbox
hapla agy --resume NATIVE_ACP_SESSION_ID
hapla resume HAPLA_SESSION_ID
```

Native flags follow `agy acp`; Hapla strips its own `--resume`, `--started-by`,
and `--hapla-starting-mode` arguments before launching the native process.
Default keeps native approvals. Select **执行权限 → YOLO** to automatically
approve native tool requests using their exact `allow_once` option (or
`allow_always` when that is the only allow choice). Switching back to Default
restores interactive approvals immediately, without restarting the native session.
Enabling YOLO also resolves any currently pending approvable tool requests.
Requests with no native allow option remain interactive; Hapla never invents one.
The native `--dangerously-skip-permissions` flag explicitly selects this revocable
client policy instead of being passed as a persistent process-wide bypass.
Native sandbox settings are independent and remain unchanged.
When an original conversation link points at a closed process, its settings
address the active replacement with the same conversation and native session ID.
The transcript and draft stay on the original page.

Online resumable sessions offer **休眠** in the conversation menu. This cancels
the current turn, closes the worker process and preserves the native session ID
and configuration. Sending the next message automatically resumes that native
session, using the latest saved model, thinking level and approval policy even
from an older conversation URL. The owning worker must be online and its native
login valid; a failed recovery keeps the draft for retry. Sleeping sessions are
not woken in the background. Wait for queued messages to finish before sleeping.

## Capabilities

| Capability | Hapla behavior |
| --- | --- |
| Text and visible thought chunks | Streamed snapshots followed by durable messages; reasoning is displayed separately |
| Tool calls and patches | Tool cards preserve native titles, categories, file locations, diffs and capped output; partial updates merge with earlier fields |
| Native permission options | Exact labels and opaque option IDs; allow/deny/always choices come from Antigravity |
| YOLO approvals | Shared permission selector before the first prompt and within the session; confirmed policy persists across refresh and native-session recovery |
| Structured questions | ACP form elicitation with editable strings, numbers, booleans, single/multiple choices, required-field and format validation, decline and cancel |
| Plans | Checklists and Markdown plan updates/removals appear in conversation history |
| Model, thinking and other settings | The shared composer settings render the current session’s native select and boolean options; model lists stay inside a single selector |
| Modes | Native available modes and current mode; updates are acknowledged by the native process |
| Slash commands | Native advertised commands insert into the composer for review before sending |
| Follow-ups | Shared four-mode menu: steer, durable queue, independent BTW and stop-and-send; capabilities come from the running adapter |
| Stop and replacement | Cancel pending interactions and all active prompts, wait for their terminal responses, then prioritize replacement input ahead of older queued work; stop an unresponsive cancelled connection after ten seconds |
| Side questions | Advertised `session/fork` creates a native child, resumed through an independent ACP process; its history, cancellation and continuation remain separate from the main conversation |
| Images | Existing pasted/uploaded image inputs become ACP image blocks when the agent advertises image support |
| Context usage | Native `usage_update` supplies context-window consumption |
| Titles | Native session-info updates rename the Hapla session |
| Recovery | Persist native session ID and settings; prefer advertised `session/resume`, otherwise `session/load`, suppressing duplicate history replay |
| Native session list | Capability-gated `acp-sessions` worker RPC with cursor support |
| Close | Use native `session/close` when advertised, then release the process and connection |
| Hapla MCP | Inject the existing stdio bridge for chat titles and development preview tools |
| Workspace, files, terminal and Git | Reuse the existing authenticated Hapla worker handlers |

The composer gear is the single settings entry for Claude, Codex and Antigravity.
Switching conversations selects that session’s provider and configuration together;
ACP controls are not rendered as a separate block above the composer. Native
commands are grouped in a collapsed section in the same panel. The new-session
page embeds the same fields beside the composer, with no second settings popup.
The worker's `get-antigravity-settings` RPC opens a temporary native ACP session
to discover configuration without sending a prompt or creating a Hapla conversation;
it closes the process and caches successful results per workspace for five minutes.
Older workers can supply an actual catalog from their recent ACP session metadata.
Native selections are applied and acknowledged before the initial user message;
setup failure retains the draft and the pending Hapla session for a same-session retry.
The defaults screen uses the same controls and saves independent profiles per agent.
Switching agents on the new-session page retains each agent's unsent configuration,
including Codex preferences; refreshing restores it until the initial message is
successfully submitted. Native ACP drafts remain scoped to their machine and workspace.

Antigravity and Codex share the composer, follow-up toolbar, four-mode delivery
menu, queue editor and side-chat pane. **补充当前任务** uses native concurrent
prompts for steering; **排队下一轮** runs after the current task; **停止并发送**
waits for cancellation before starting the replacement. Explicit stop pauses
pending input; a fresh steer while idle can start without resuming that queue.
A replacement does not
resume an older paused queue. Tab queues only that submission, leaving the saved
mode unchanged. Selecting a mode alone never interrupts the current task.
Older adapters continue to expose only their implemented operations. New adapters
advertise `inputCapabilities`; BTW additionally requires native `session/fork`.

**旁问 BTW** forks the native conversation and resumes the child in a separate
process. It includes a bounded snapshot of the unfinished main turn. Side answers
never become main-session prompts or transcript messages. The shared pane supports
independent stop, continued questions, close and delete. Closing the pane preserves
its history; deleting the side chat removes its local history. After a worker
restart, a continued question resumes the same native child; interrupted questions
are not automatically replayed. Side processes inherit native configuration, use
a read-only instruction and reject tool approval requests instead of inheriting
main-session YOLO. This is not an additional filesystem sandbox; native sandbox
settings still apply.

Mobile menus use the same controls and a viewport-bounded popup layer above the
side pane. Opening settings or history temporarily hides the floating side pane
without discarding its state. A completed send clears only its submitted draft,
so text typed while delivery is finishing remains available.

Changing native configuration waits for an idle session. Failures preserve the
existing selection and form answers so the user can retry. Restoring a session
reapplies saved settings through native APIs and fails visibly if they are no
longer available; it never silently substitutes a new native conversation.

Pending inputs and side chats are persisted privately on the owning worker under
`acp-inputs/` and `acp-sides/`, keyed by the stable conversation root. Queue editing,
pause/resume, reordering and individual injection share the Codex controls and
revision checks. Inputs that were active or being submitted at process death,
and prompts with unknown delivery after a native connection failure, appear in a
separate confirmation group. Continuing the ordinary queue never replays them;
inspect the transcript and explicitly resend or delete each uncertain message.

## Protocol boundaries

ACP and the historical internal `content.type = acp` wire format are different
protocols. This adapter translates real ACP v1 notifications into Hapla's existing
session envelopes; it does not change stored Codex/Claude wire identifiers.

Hapla advertises only implemented client capabilities: boolean session options,
identified plans and form elicitation. Native Antigravity tools perform filesystem
and shell operations; client-side ACP filesystem/terminal execution and URL-mode
elicitation are not advertised. Audio input and non-text assistant content do not
yet have an ACP-specific renderer. Unsupported assistant content is identified
visibly rather than silently discarded.

Codex App Server operations such as reviews, quota/reset and native checkpoint
branching remain Codex features. The shared settings panel switches automatically
with the selected agent and does not present those operations as ACP features.
Antigravity BTW uses ACP `session/fork` and its own recovery contract; it does not
invoke Codex App Server. Unimplemented extensions remain capability metadata.

The [Antigravity ACP guide](https://antigravity.google/docs/ide/extensions/acp/)
documents authentication, native settings, steering and supported sessions.
The worker identifies itself as Hapla. It does not spoof an IDE identity to obtain
models restricted by Antigravity to certain clients.

## Validation

Run the CLI ACP tests in the dev container. They use
[`antigravity.cjs`](../scripts/acceptance/fixtures/antigravity.cjs) as a deterministic
stdio boundary and cover configuration rejection/retry, restoration, replay,
permissions, form validation, cancellation, process death and output mapping.
[`antigravity-acp.mts`](../scripts/acceptance/antigravity-acp.mts) exercises the Web,
relay, daemon and worker together using an isolated account and workspace.
It covers menu-driven sleep and automatic recovery from the original URL after
multiple native resumes, including the latest model, thinking and YOLO policy.
It also covers all four delivery modes, cancellation-before-replacement, queue
editing and pause/resume, failed-fork retry without duplicate chats, main/side
history isolation, independent side cancellation, and native-child recovery after
parent replacement. Desktop, Android Chromium and iPhone WebKit runs check popup
hit targets, low-height side controls and settings while the side pane is open.
It records browser actions and video, and makes no provider requests.

Real-agent acceptance additionally requires an independently authenticated dev
worker. A successful `initialize` handshake and an `Authentication required`
response establish protocol compatibility only; they do not validate a model
turn, model choices, or account-specific tool access.

Set `HAPLA_ACP_ACCEPTANCE_NATIVE=1` on the acceptance script to test a real native
model reply, stdio MCP title-tool invocation, and recovery of the same native
session and settings. This mode makes real provider requests. The deterministic
mode supports `PROFILE=desktop`, `android`, or `iphone`; mobile profiles simulate
those browsers and touch input, rather than physical devices or system keyboards.
Use a separate `HAPLA_HOME_DIR` containing `acp-acceptance` for every run.
`HAPLA_ACP_ACCEPTANCE_IMAGES=1` selects and pastes two images into the initial
prompt and verifies nonempty ACP image blocks at the protocol boundary. It needs
a browser secure context, such as the dev static server served on container
loopback, for the native Clipboard API.
