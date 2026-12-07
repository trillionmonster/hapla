# Codex capability inventory

This inventory separates native protocol support from a usable Hapla interface.
The maintained contract is Codex **0.159.0**, pinned in the
[schema snapshot](../packages/hapla-cli/src/codex/codexProtocolSnapshot.json).
The [official App Server reference](https://developers.openai.com/codex/app-server)
describes the RPCs; generated types from the pinned CLI determine exact fields.
Unknown events remain available through the lossless bridge, but transport alone
does not establish a finished product feature.

| Capability | Hapla interface and remaining limits |
| --- | --- |
| Models, reasoning effort, speed tiers | Dynamic catalog and persisted selection, including Ultra when offered by the runtime |
| Execute and plan | Reply settings select native default/plan collaboration; proposed plans are visible answers |
| Normal and Coder views | Explicit view switch; Normal includes plans, delegated task results, questions, media and web sources; Coder includes detailed tools and agent activity |
| Live task plan | `turn/plan/updated` revises one durable step list per turn; stale turns cannot overwrite the active plan |
| Subagent collaboration | Dedicated cards for task, model/effort, returned agent states and results; operation completion is distinct from agent completion |
| Subagent management | No dedicated list/inspect/send/interrupt management panel yet; cards report native operation snapshots and do not claim a live child transcript |
| Web search | Readable query and HTTP(S) source links when present; unknown result formats remain raw |
| Native review | Session menu supports uncommitted changes, base branch, commit and custom targets; uses the normal queue and permissions |
| Manual compaction | Session menu queues native compaction, waits for its terminal event and preserves the thread |
| Branches and resume | Existing fork, branch switching and native resume; rollback remains deliberately unavailable |
| Steering and stop | Existing targeted steering and runtime-scoped interruption |
| Pending inputs | Existing durable Hapla queue with edits, pause and reordering; this is not a mirror of native `thread/queue/*` |
| Side conversations | Existing independent read-only fork; independent stopping and retained messages |
| Skills | Existing catalog, enabling, editing and explicit Skill input |
| MCP tools and embedded Apps | Existing tool cards and scoped interactive Apps; no general MCP server configuration/OAuth dashboard |
| Native persistent goals | No dedicated goal editor or budget/usage panel yet |
| Native memory controls | No dedicated memory status/reset interface yet |
| File/connector mentions | Wire types preserve mentions; no full mention picker in the composer |
| Plugins and marketplaces | Remote installation and management are not advertised as product features |
| Realtime audio | No advertised realtime session or voice interface |
| Unknown future items | Visible generic Coder fallback and retained protocol journal; no invented controls |

Normal/Coder is a presentation choice. Execute/Plan is a native collaboration
choice. Neither implies a change in sandbox or approval policy.

The pinned generated schema deprecates `multiAgentMode` and `personality`:
the former is ignored in favor of Ultra reasoning behavior, while friendly and
pragmatic values no longer select a style. A new toggle for either field would
misrepresent native behavior. Prefer explicit task requests and the available
reasoning catalog.

Follow-up work should preserve this distinction: a child-agent workspace needs
owned-thread discovery, live subscription, transcript reads, action scope and
recovery together. Native queue adoption needs a migration policy for Hapla's
durable pending inputs. Goal, memory and plugin management require their own
state, error and cross-device workflows rather than a generic RPC textbox.

See the [bridge contract](codex-bridge-coverage.md) and
[Web interaction guide](web-interaction-features.md) for existing behavior.
