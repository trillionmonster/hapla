# Codex App Server compatibility contract

Audit target: the locally installed Codex CLI App Server schema, regenerated during every `pnpm check:codex-protocol` run. The exact CI version is recorded in [`codexProtocolSnapshot.json`](../packages/hapla-cli/src/codex/codexProtocolSnapshot.json); see [testing](testing.md) before checking a different local CLI version.

Hapla uses the official stdio JSONL App Server transport. Compatibility has two layers: typed first-class handling for every surface that affects a Web conversation, and raw request/notification transport plus lossless unknown-notification forwarding for newly added protocol methods. This avoids the original Happy failure mode where unknown items silently disappeared.

## Contract gates

- Complete `initialize` / `initialized` handshake before any other operation.
- Generate the current CLI schema and enumerate all client requests, client notifications, server requests, server notifications and `UserInput` variants.
- Require first-class current-schema coverage for model discovery, start/resume/read/fork, start/steer turn, Skills and MCP Apps.
- Require an explicit response path for every current server request; unknown requests fail with JSON-RPC `-32601` instead of fake success.
- Preserve unknown notifications as `codex_notification` and unknown item types as generic visible tool envelopes.
- Reject executable use of deprecated `thread/rollback`; root-message edits start an empty sibling thread and preserve the old thread.

## Required interactive Skill path

| App Server surface | Hapla status | Web behavior |
| --- | --- | --- |
| `initialize` capability negotiation | Supported | Experimental App Server APIs enabled; attestation and OpenAI-only form mode are not advertised |
| `model/list` | Supported | Dynamic model and reasoning effort catalog |
| `skills/list`, `skills/config/write`, `skills/changed` | Supported | Catalog, editor, enable switch, interactive badge, forced refresh |
| `UserInput.text`, `image`, `localImage` | Supported | Normal and multimodal turns |
| `UserInput.skill`, `mention` | Supported in wire types | Interactive submission uses explicit `skill`; mentions are preserved for future composer UI |
| `item/mcpToolCall` | Supported | Tool card plus lazy MCP App surface when `appContext.resourceUri` exists |
| `mcpServer/resource/read` | Supported | Reads `ui://` HTML through encrypted session RPC |
| `mcpServer/tool/call` | Supported | Implements iframe `tools/call` with scope, size, rate, and concurrency checks |
| MCP Apps `ui/initialize` | Supported | Negotiates protocol and host capabilities |
| Tool input and result notifications | Supported | Hydrates the iframe from the Codex item and subsequent tool calls |
| `ui/message` | Supported | Queues a text follow-up in the main Codex conversation |
| `ui/update-model-context` | Supported | Holds bounded ephemeral context until submission |
| Explicit Skill hand-off | Supported Hapla extension | `hapla/submit` queues text, selected images, and an enabled `skill` input item |
| Generated image item and path mentions | Supported | Uploads and renders in the main conversation, not the iframe card |
| `thread/fork` and branch switching | Supported | A persisted sibling thread is created and the selected thread is resumed before future turns |
| Unknown future notifications | Lossless fallback | Forwarded with method and params instead of being dropped |

## Follow-up controls

`turn/steer` targets the expected active turn without canceling it. Independent
queued inputs are durable and editable in Hapla. BTW uses its own App Server
connection and a forked thread, with copied goals cleared before its read-only
turn; side cancellation is scoped independently of main permissions and turns.
Explicit stop and stop-and-send validate the captured runtime identity. See the
[Web interaction guide](web-interaction-features.md) for the controls, queue
recovery behavior, commands, and branch semantics.

## Server requests

| Request | Status | Notes |
| --- | --- | --- |
| Command execution approval | Supported | Web permission state returns v2 decision values |
| File change approval | Supported | Uses item changes captured from App Server |
| `item/tool/requestUserInput` | Supported | Option, free-form, secret, and multi-answer UI; returns official answer map |
| MCP `form` elicitation | Supported | Primitive strings, numbers, booleans, single and multi enums are converted back to structured content |
| MCP URL elicitation | Approval fallback | URL and message are shown as a permission request; Hapla does not navigate automatically |
| `item/permissions/requestApproval` | Supported | Returns only the requested network or filesystem subset and selected turn/session scope |
| `item/tool/call` dynamic tools | Explicitly unavailable | Hapla advertises no client dynamic tools and returns `success:false` if Codex calls one |
| Unknown request | Safe error | Returns JSON-RPC `-32601`, never a fake successful `{}` |

## Thread items

| Item | Status |
| --- | --- |
| User and agent messages | First-class |
| Command execution and file change | First-class tool cards |
| MCP tool call | First-class tool card and optional app surface |
| Image generation | First-class generated media path |
| Plan and reasoning | Thinking text through provider events or completed v2 items |
| Dynamic tool call | Generic tool card; execution is rejected because Hapla advertises none |
| Collaboration and subagent activity | Dedicated task, model, agent-state and result views; detailed activity stays in Coder mode |
| Web search | Query and safe HTTP(S) source links; opaque future results remain in the raw protocol |
| Image view, sleep | Generic v2 tool-card fallback |
| Proposed plan | Ordinary visible answer in both workspace modes |
| `turn/plan/updated` | One durable step list per turn, revised in place |
| Review mode and compaction | Native operations with visible review results and completion events |

Previously, every unknown `item/*` notification returned early and disappeared. The App Server client now emits a `codex_item` fallback, and the session mapper turns completed text items, service transitions, and remaining tool-like items into Web-visible envelopes.

## Native conversation actions

The follow-up toolbar's session menu exposes code review and context compaction.
Reviews can target uncommitted changes, a base branch, a commit, or custom
instructions. These actions enter Hapla's durable input queue with an idempotent
operation ID and the captured runtime/thread identity. They wait for the current
turn, retain branch ownership, and use the same stop/completion barrier as other
native turns. A successful enqueue is not reported as a completed review.

`review/start` runs inline after `thread/settings/update` applies the queued
review's model and permission settings to that thread. `thread/compact/start`
preserves the existing configuration; its empty acknowledgement does not finish
the operation. Both await the authoritative native `turn/completed` event.
Native actions cannot be edited into ordinary prompts or injected as steering text.

Agent status shown on a collaboration card is the snapshot returned by that
operation. A completed spawn or wait call does not establish that its child tasks
completed. See the [capability inventory](codex-capabilities.md) for remaining
product gaps and the [acceptance runner](../scripts/acceptance/README.md#app-server-capability-regressions)
for validation boundaries.

## Deliberately unadvertised optional capabilities

- iOS native MCP App container
- Codex realtime voice items
- ChatGPT connector OAuth and account token refresh UI
- Client-provided experimental dynamic tools
- Remote marketplace plugin install and uninstall
- Attestation generation

These surfaces are not advertised in `initialize`, so App Server must not depend on them. Unknown server requests fail closed and never receive a fabricated success response.

## Version maintenance

The checked-in types are a deliberate subset of generated Codex types. On each Codex CLI upgrade:

```bash
pnpm check:codex-protocol
```

The checker creates an isolated temporary schema with `codex app-server generate-ts --experimental`, compares it with the executable bridge, and deletes it afterward. Add a regression fixture before accepting a new request or item discriminator.
