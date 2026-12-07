<div align="center">
  <img src="packages/hapla-web/public/brand/hapla-icon-192-v1.png" width="88" height="88" alt="Hapla logo">
  <h1>Hapla</h1>
  <p><strong>Run Codex, Claude Code, and Antigravity from your browser.</strong></p>
  <p>A self-hosted workspace for the coding agents, project files, and sessions on your own machines.</p>
</div>

**English** · [简体中文](docs/readme/README.zh-CN.md)

[Recent updates](#recent-updates) · [Quick start](#quick-start) · [Normal and Coder mode](#normal-and-coder-mode) · [Session guide](#everyday-workflow) · [Media and downloads](#media-and-downloads) · [Worker isolation](#isolate-cli-workers) · [Architecture](#architecture)

Start coding on a workstation and pick up the same conversation on your phone.
Inspect the commands your agent ran, browse project files, and play or download
the outputs straight from your browser. The agent runs on a paired machine and
Hapla synchronizes conversation history through a relay you can host yourself.

![Hapla in a desktop browser, with the project session list and a Codex conversation summarizing an invite regression test](docs/assets/normal-mode.webp)

*Hapla running locally with an example project and synthetic conversation data.*

## Recent updates

- **Antigravity through native ACP.** Stream replies and tools, answer approvals
  and forms, choose native models/thinking/modes, use YOLO, and resume the same
  native conversation after sleep. [ACP support](docs/antigravity-acp.md)
- **One set of agent controls.** New-session defaults and conversation settings
  follow the selected agent. Codex and Antigravity share the composer, four-way
  delivery menu, queue editor, and BTW pane.
- **Reliable interruption and side questions.** Stop-and-send waits for native
  cancellation; BTW has independent context, stop, and recovery. Pending inputs
  persist, and uncertain deliveries require individual confirmation.
- **A lighter conversation view.** Web sources initially show three links;
  compact tool records and mobile menus leave more space for the conversation.
- **Three documented startup modes.** Start on the host, isolate a personal
  worker, or share one relay across independent user workers. Sign into Codex
  first and let it reuse your own login for deployment.

[Full update notes](packages/hapla-web/CHANGELOG.md) · [Codex capability coverage](docs/codex-capabilities.md)

## Quick start

Choose where the agent should run. Web and Server run in Docker in all three modes.

| Mode | Agent and files | Best fit |
| --- | --- | --- |
| [Simple host](docs/startup-modes.md#host-mode) | Your current OS user, local files and existing agent login | Fastest personal setup |
| [Sandbox isolation](docs/startup-modes.md#sandbox-mode) | Non-root Docker worker with its own home and workspace | Recommended personal isolation |
| [Multi-user](docs/startup-modes.md#multi-user-mode) | Shared Web/Server; separate account, worker, credentials and volumes per person | Family or team |

Workers use dropped capabilities, `no-new-privileges`, and no Docker socket or
host-home mount. Containers share the host kernel; use separate VMs or machines
for mutually untrusted tenants. YOLO changes approvals, not this isolation.

### Recommended: sign into Codex first, then automate deployment

Install Node.js 22+, Git, Docker with Compose v2, and Codex on your computer.
Sign in once, clone the repository, and open Codex inside it:

```bash
codex login
codex login status
git clone https://github.com/trillionmonster/hapla.git
cd hapla
codex
```

Skip login if already signed in. Paste this prompt into Codex:

```text
I explicitly authorize deployment ("正式部署更新hapla") only for my demo instance.
Use sandbox isolation mode with worker me.
Follow docs/startup-modes.md and the maintained deploy.sh commands.
Inspect existing deployments and free ports first; preserve existing services.
I authorize copying only my own existing Codex auth.json into my worker's private
state volume, with mode 0600. Do not print it, commit it, bake it into an image,
or copy host .hapla state. Preserve an existing worker login instead of overwriting it.
Keep the non-root worker, separate home/workspace, and template security settings.
Automate installation, builds, startup, and health checks. Give me the browser
links for first Hapla sign-in and worker-pairing approval; I will confirm those.
Report the actual Web URL, worker status, persistent storage and stop/resume commands.
```

Copying your own existing Codex cache avoids another container login. If it is
stored in an OS credential store, use the file-cache or device-login alternatives
in the [complete startup guide](docs/startup-modes.md). Codex authentication and
Hapla account pairing are separate; first Hapla browser approval remains yours.
The guide also includes copyable automation prompts for host and multi-user mode.

### Manual deployment

Start the common Web/Server stack from the checkout:

```bash
./deploy.sh up --instance demo --port 12345 --non-interactive
```

Open the printed URL and select **User key sign-in**. Use your own saved key;
first sign-in creates an account. The [startup guide](docs/startup-modes.md)
includes local key generation; save your key in a password manager.
The examples below assume the printed URL is `http://127.0.0.1:12345`.

**Simple host mode:** reuse the agent already installed and signed in on your machine.

```bash
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @hapla/wire build
pnpm --filter ./packages/hapla-cli build
export HAPLA_SERVER_URL=http://127.0.0.1:12345
export HAPLA_WEBAPP_URL=http://127.0.0.1:12345
pnpm cli auth login
pnpm cli daemon start
```

**Sandbox isolation mode:** keep the agent and files inside your own worker.

```bash
./deploy.sh --instance demo worker-add me
./deploy.sh --instance demo worker-run me hapla auth login
# Prefer importing your own existing login using the startup guide.
# Alternatively, sign in directly in the worker:
./deploy.sh --instance demo worker-run me codex login --device-auth
./deploy.sh --instance demo worker-up me
```

**Multi-user mode:** share the same Web/Server stack and repeat this for each
person with a different worker name and that person's Hapla and agent accounts:

```bash
./deploy.sh --instance demo worker-add account-a
./deploy.sh --instance demo worker-run account-a hapla auth login
./deploy.sh --instance demo worker-run account-a codex login --device-auth
./deploy.sh --instance demo worker-up account-a
# Repeat for account-b using account-b's own logins, or import each owner's cache.
```

The worker image includes Codex. Claude Code is optional; Antigravity requires
installing native `agy` in the selected host or custom worker image and signing
in there. [Agent setup](docs/antigravity-acp.md) · [Worker isolation](docs/environment-isolation.md)

Defaults bind to loopback. For another computer or phone, configure a reachable
Web URL; use HTTPS for public access. Repeated starts preserve configuration,
master key and data. Use another instance, port and volumes for a test environment.

[Complete manual and automatic startup guide](docs/startup-modes.md) ·
[Deployment options](docs/quickstart.md) ·
[Separate Codex/agy proxy and troubleshooting guide](docs/agent-network-proxy.md)

## Normal and Coder mode

Both views use the same session. Select **`>_`** in the workspace toolbar to
switch to Coder or back to Normal. The view choice is separate from the agent's
permissions.

| | Normal | Coder |
| --- | --- | --- |
| Conversation | Prompts, replies, attachments, and results | The same conversation with detailed tool activity |
| Agent interaction | Questions, approval requests, and interactive Skills | The same interactions with tool inputs and results visible |
| Workspace | Web and HTML previews | Previews, file browser, and a persistent terminal on the worker |
| Code review | Read the agent's summary | Changes, Git actions, and Codex checkpoints |
| When to use it | Give direction and review progress, including on a phone | Inspect commands, browse files, and diagnose results |

Model, thinking depth, permissions, and follow-up behavior belong to the session
in both views. Paired browsers synchronize these settings, so continuing on a
phone keeps the session's choices. Controls distinguish the next turn's settings
from those the running agent actually uses.

![Coder mode shows the Bash tool call, file browser and terminal controls for the same example session](docs/assets/coder-mode.webp)

<details>
<summary>See tests running in the browser terminal</summary>

![The browser terminal on the demo Docker worker, showing two passing invite tests](docs/assets/workspace-terminal.webp)

</details>

<details>
<summary>See the same conversation on a phone-sized browser</summary>

<img src="docs/assets/mobile-conversation.webp" width="320" alt="The Normal view of the example Codex conversation in a phone-sized browser">

</details>

## Everyday workflow

1. In **New session**, pick the paired machine, project directory, and **Codex**,
   **Claude Code**, or **Antigravity**. Choose a model and thinking depth when your CLI offers them.
2. Send a scoped task, for example *“Add a test that rejects expired invites. Run
   the invite test suite and summarize the result.”*
3. Read the answer in Normal mode. Switch to Coder to inspect the test command,
   open **Files** to review the project, or use **Terminal** to run a follow-up
   command on the worker. Open **Preview** to inspect a local Web page or HTML.
4. Reopen the same conversation when you want to continue. For reports or other
   outputs, Hapla also previews supported image, video, audio, and PDF files.

Your workspace can be an ordinary folder. Conversations, file browsing, and
agent file operations work without a Git repository, and Hapla does not
initialize one automatically. Git is required for the Git review and checkpoint
actions described below.

To try a task on a fresh Docker worker, clone a public repository into its workspace.
Then choose `/workspace/hapla` in **New session** and ask *“What starts the relay
and Web UI? Show me the commands and the health check.”*

```bash
./deploy.sh --instance demo worker-run me git clone https://github.com/trillionmonster/hapla.git /workspace/hapla
```

Try a Skill with a UI inside a conversation. The **Character composer** example
pairs a Codex Skill with an MCP app for choosing image references and sends the
confirmed selection to the next agent turn.
[Runnable Character composer example](examples/interactive-skills/character-composer/README.md) · [Interactive Skills](docs/interactive-skills.md)

### Review code changes

Open **Coder → Changes** to review working, staged, branch, commit, and turn diffs.
Stage files, commit, push a branch, and inspect draft GitHub pull requests and checks.
Codex checkpoints can restore files and conversation together inside an exclusive
worktree. The workbench supports light and dark themes, a compact phone layout,
and large diffs with access to the complete raw patch.
Git review and checkpoint actions require an existing Git repository and an
updated Hapla CLI on its worker. Loading failures show their cause and a retry action.
Automatic and manual checkpoints also work before the repository's first commit,
preserving its uncommitted files and staged baseline.
A clean worktree links directly to the latest commit. Preserved older session
processes explain when turn capture needs a continuation with the updated CLI;
updating the daemon alone does not add historical checkpoints.
[Coding workbench guide](docs/coding-workbench.md)

![Coder Changes showing the file list, a complete code diff, Git actions, and Codex checkpoints](docs/assets/coding-workbench.png)

*The development acceptance workspace uses a synthetic repository and a local agent fixture.*

### Follow up while the agent works

Codex and Antigravity share four delivery choices: **Steer**, **Queue**, **BTW**,
and **Stop and send**. Edit and pause the queue from the input toolbar. BTW uses
an independent native conversation and can stop or continue without interrupting
the main task; stop-and-send waits for cancellation before starting the replacement.
Failed sends retain drafts, and unknown delivery requires individual confirmation.
[Follow-up and recovery guide](docs/web-interaction-features.md)

### Manage development previews

Use the preview manager to reopen registered local applications and choose
private, signed-in-site, or public-key access. Shared applications use a separate
preview origin configured by the deployment administrator; access can be revoked
or its key reset. [Preview configuration](docs/configuration.md)

### Set the default model

Open **Settings → New session defaults**. Pick **Codex**, **Claude Code**, or **Antigravity**, then
select **Model**, **Thinking depth**, and **Permissions**. Codex also offers a
response-speed preference, subject to the selected model's capabilities.
**Environment default** delegates the model choice to the CLI. The model catalog
comes from a paired machine, and you can override the defaults for a session.
The same settings panel follows the selected agent; Antigravity uses its native
model, thinking, mode and approval options.

![New session defaults with Codex selected and settings for model, thinking depth, response speed, and permissions](docs/assets/new-session-defaults.webp)

### Check Codex quota and reset times

Open **Settings → Codex 额度** and select the executor whose Codex login you want
to inspect. The screen shows remaining quota percentages, reset times in your
browser's timezone, any credit balance reported by Codex, and available earned
resets. These values belong to that executor's Codex account and are shared by
its sessions. A ChatGPT login and a Codex version supporting quota queries are
required; unavailable data and connection failures are shown explicitly.

While the screen is visible, it refreshes every minute and at a reported reset
time. **Refresh** bypasses the one-minute cache. Failed refreshes mark retained
values as stale. Consuming an earned reset requires a confirmation identifying
the executor, account, and reset opportunity; cancelling consumes nothing.
Retries reuse the operation ID to prevent duplicate consumption, and Hapla reads
the updated quota after a reset. [Quota details](docs/web-interaction-features.md#codex-account-quota)

### Update the CLI

- **Codex used by Hapla.** Open **Machines → your machine → Codex CLI** and select
  **Update CLI** (`更新 CLI`). This installs the managed version on that machine
  and refreshes its model catalog. Newly launched Codex processes pick up the new
  version, while running processes keep their current version. Select
  **Refresh models and effort levels** (`刷新模型与档位`) to sync the catalog
  alone. The Web installer supports Linux and macOS. Update a Windows installation
  through its package manager. [Codex CLI updates](docs/codex-cli-update.md)
- **Hapla CLI built from source.** From the checkout, run `git pull --ff-only`,
  `pnpm install --frozen-lockfile`, and `pnpm --filter ./packages/hapla-cli build` if you run
  the built CLI. Restart the daemon when convenient. For a Docker worker,
  rerun `worker-up` for that worker after pulling the changes.
  [CLI commands](packages/hapla-cli/README.md)

For an existing deployment, update Web, relay, and workers together to use the
shared session settings and recovery protocol. Preserve the original server key
and each worker's login and workspace, and take a database backup with the relay
stopped. A worker container restart ends its agent processes; restore previously
online conversations by their saved session IDs when the worker is ready.
[Upgrade and isolation guidance](docs/environment-isolation.md#更新停止与恢复)

### Continue a session

Reopen a conversation in Web and send your next message. Closing the browser
leaves the worker running. Use **Sleep** to release the agent process while keeping
its history. Opening a sleeping conversation asks the original online worker to
resume the saved Codex thread, Claude Code session, or Antigravity native session. If the worker is offline,
the history remains readable. Start the worker again to resume.

Continuation retains the saved branch, model, thinking depth, and permissions;
Hapla passes the saved permission policy to the native agent explicitly. Updating
the daemon preserves running session processes on their current build. To load
new checkpoint behavior in an existing session, put it to sleep and continue it
with the updated worker. Earlier turn checkpoints cannot be reconstructed.

You can also use the Hapla session ID from the conversation URL on the original
worker.

```bash
hapla resume HAPLA_SESSION_ID
# From the Hapla source checkout:
pnpm cli resume HAPLA_SESSION_ID
```

[Session lifecycle and recovery](docs/session-lifecycle.md)

**Voice input is currently unsupported.** We welcome contributors who want to
build and test microphone input with us, including browser permissions,
transcription, and clear audio-handling controls.
[Contributing](CONTRIBUTING.md)

## Media and downloads

- **Generated outputs.** Hapla collects artifacts beside completed steps in the
  conversation. Generated images upload automatically. Workspace video and audio
  use file references so their originals are opened on demand. Open a file card
  to inspect a result or expand an artifact collection to see intermediate files.
- **Preview and download.** Open **Coder → Files** to browse the worker's workspace.
  Play supported video and audio, preview images and PDFs, or download the original
  file in any format the worker can access within its workspace and the deployment's
  transfer limits. A preview codec is only needed for playback.
- **Large-file delivery.** For a low-bandwidth or low-cost setup, connect a private
  Cloudflare R2-backed file service. Temporary signed URLs let browsers download
  large originals directly from R2, offloading the transfer from your relay.
  Direct R2 egress carries no bandwidth charge. Storage and operation charges may
  apply. The optional experimental download Worker can stream existing signed R2
  URLs. Actual throughput depends on the deployment and client network.
  [Cloudflare configuration](docs/cloudflare.md) · [R2 pricing](https://developers.cloudflare.com/r2/pricing/)

![Hapla's video player showing a release walkthrough from the worker alongside the original binary download status](docs/assets/workspace-video-preview.webp)

<details>
<summary>See the file browser and audio player</summary>

![The worker's output directory with MP4, MP3, and binary files and their download actions](docs/assets/workspace-files.webp)

![Hapla's audio player with playback controls for a six-second MP3 from the worker](docs/assets/workspace-audio-preview.webp)

</details>

For a media review, ask the agent to summarize the result and link the final
video or audio file. Open that link to preview it, or download the original
from **Files**.

Enable an existing compatible R2-backed service with the deployment wizard or
pass its URL explicitly.

```bash
./deploy.sh up --file-service https://files.example.com --non-interactive
```

Set private-bucket CORS for the exact origin of the Hapla Web client so downloads
and media seeking can use Range requests. Keep R2 credentials with your file
service. For local delivery, use the authenticated same-origin file route.
[Private bucket CORS](docs/cloudflare.md#private-bucket-cors) · [Local file delivery](docs/lan-file-delivery.md) · [Artifact collections](docs/artifact-collections.md)

## Architecture

```mermaid
flowchart LR
    Browser["Hapla Web<br/>Browser and local keys"]
    Relay["Hapla relay<br/>Account-scoped sync and RPC"]
    DB[("PGlite<br/>Encrypted session records")]
    A["Worker A<br/>Daemon, agent CLIs, workspace"]
    B["Worker B<br/>Daemon, agent CLIs, workspace"]
    Providers["Agent providers"]
    Browser <-->|"Encrypted session sync"| Relay
    Relay --- DB
    Relay <-->|"Encrypted sync and RPC"| A
    Relay <-->|"Encrypted sync and RPC"| B
    A --> Providers
    B --> Providers
```

- **Browser.** Decrypts and renders sessions, sends prompts, and opens workspace
  tools. A paired browser can read durable history even when a worker disconnects.
- **Relay.** Authenticates accounts, persists encrypted session records in
  embedded PGlite, and routes live updates and RPC to the right worker.
- **CLI worker.** Publishes machine capabilities, runs Codex, Claude Code, or Antigravity with
  its own credentials, and serves terminal and workspace requests. Code execution
  and provider access happen on the worker.

### Encryption and data boundaries

| Purpose | Algorithm |
| --- | --- |
| Session payloads with per-record keys | AES-256-GCM |
| Legacy session payloads | XSalsa20-Poly1305 via NaCl secretbox |
| Pairing and wrapped content keys | X25519 key agreement with XSalsa20-Poly1305 via NaCl box |
| User key authentication | Ed25519 challenge signatures |

Paired clients keep the content keys. The relay sees operational metadata
including account and session identifiers, sequence numbers, and timestamps.
Attachments and originals follow an authenticated file-delivery path, where
configured file services can process the bytes. Agent providers receive the
prompts and context the CLI sends. Serve remote installations over HTTPS.
[Privacy and data handling](PRIVACY.md) · [Deployment](docs/deployment.md)

### Isolate CLI workers

Give each user a separate browser account and worker. Workers can share one Web
and relay deployment while keeping project files and logins in separate volumes.
For example, set up two workers on a `team` instance.

```bash
./deploy.sh up --instance team --non-interactive

# Each user completes these commands with their own Web and Codex logins.
for name in account-a account-b; do
  ./deploy.sh --instance team worker-add "$name" || break
  ./deploy.sh --instance team worker-run "$name" hapla auth login || break
  ./deploy.sh --instance team worker-run "$name" codex login --device-auth || break
  ./deploy.sh --instance team worker-up "$name" || break
done
```

Each worker has its own Compose project, `/workspace` volume, and home volume
for `.hapla`, `.codex`, and `.claude`. It runs as a non-root user and joins the
relay network without mounting the Docker socket. Use separate `--instance`
names for independent relays, ports, server keys, and databases. For mutually
untrusted users who need a stronger boundary than a shared host kernel, use
separate hosts or VMs. [Environment isolation](docs/environment-isolation.md)

## Contributing

Install development dependencies with `corepack enable` and
`pnpm install --frozen-lockfile`, then run `pnpm build`. The repository contains
the [Web client](packages/hapla-web), [CLI](packages/hapla-cli),
[relay](packages/hapla-server), and [shared protocol](packages/hapla-wire).
Deployment templates live in `deploy/`, including optional Cloudflare integration
for file delivery. The default deployment runs with Docker Compose and embedded
PGlite. [Development](docs/development.md) · [Testing](docs/testing.md) · [Repository layout](docs/repository-layout.md)

[Documentation index](docs/README.md) · [Configuration](docs/configuration.md) ·
[Cloudflare](docs/cloudflare.md) · [Maintenance Skill](.agents/skills/hapla-maintenance/SKILL.md)

Issues and pull requests are welcome. Follow the contribution guide and code of
conduct, and use the security policy for vulnerability reports.
[Contribution guide](CONTRIBUTING.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security policy](SECURITY.md)

## License and acknowledgements

Hapla is open source under the **MIT License**. It builds on the original
implementation by **slopus/happy** and retains the upstream MIT license and
copyright notice. Thank you to Slopus and the Happy contributors for making that
work available. [MIT License](LICENSE) · [Happy upstream](https://github.com/slopus/happy)
