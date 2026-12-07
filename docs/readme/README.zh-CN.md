<div align="center">
  <img src="../../packages/hapla-web/public/brand/hapla-icon-192-v1.png" width="88" height="88" alt="Hapla">
  <h1>Hapla</h1>
  <p><strong>在浏览器里运行 Codex、Claude Code 和 Antigravity。</strong></p>
  <p>自托管工作台，连接你自己机器上的编程助手、项目文件和会话。</p>
</div>

[English](../../README.md) · **简体中文**

[近期更新](#recent-updates) · [快速开始](#quick-start) · [Normal 与 Coder 模式](#normal-and-coder-mode) · [日常使用](#everyday-workflow) · [媒体与下载](#media-and-downloads) · [执行器隔离](#isolate-cli-workers) · [架构](#architecture)

在工作站开始编程，在手机上接着同一段对话。通过浏览器检查助手运行过的命令、浏览项目文件、播放或下载交付物。助手在你配对的机器上运行，会话通过可自托管的 Hapla 中继同步。

![桌面浏览器里的 Hapla，左侧为项目会话，右侧为 Codex 汇报邀请链接的回归测试结果](../assets/normal-mode.webp)

*本地运行的 Hapla，使用示例项目和虚构会话数据。*

<a name="recent-updates"></a>

## 近期更新

- **新增 Antigravity 原生 ACP 接入。** 流式回复与工具、审批与表单、原生模型/思考/工作模式、YOLO，以及休眠后恢复同一原生对话。[ACP 支持](../antigravity-acp.md)
- **统一 Agent 配置和提问框。** 新建、默认设置与会话配置随 Agent 自动切换；Codex 和 Antigravity 共用四种发送方式、队列编辑和旁聊面板。
- **补齐停止、旁问和恢复。** 停止并发送会等取消完成，旁问独立保留上下文、停止和续问；队列持久化，送达不明的消息逐条确认重发。
- **更轻的对话页面。** 搜索来源默认三条，工具记录和手机操作菜单收紧，让正文占据主要空间。
- **三种启动方式与自动部署。** 简单宿主机、安全沙箱隔离、多用户；推荐先登录 Codex，再让它复制本人登录并完成部署。

[完整更新说明](../../packages/hapla-web/CHANGELOG.md) · [Codex 能力清单](../codex-capabilities.md)

<a name="quick-start"></a>

## 快速开始

先选助手在哪里运行。三种方式的 Web / Server 都在 Docker 中。

| 模式 | 助手与文件 | 适合谁 |
| --- | --- | --- |
| [简单宿主机](../startup-modes.md#host-mode) | 当前系统用户，沿用本机文件与登录 | 个人最快上手 |
| [安全沙箱隔离](../startup-modes.md#sandbox-mode) | 非 root Docker 执行器，独立 home 和工作区 | 推荐的个人隔离方式 |
| [多用户](../startup-modes.md#multi-user-mode) | 共用 Web/Server；每人独立账号、执行器、登录与卷 | 家庭、团队、多账号 |

容器模板移除 capabilities、启用 `no-new-privileges`，不挂载 Docker socket 或整个宿主 home。
容器仍共用内核，互不信任的租户使用独立虚拟机或机器。YOLO 改变审批，不等于安全隔离。

### 推荐：先登录 Codex，再交给它自动部署

准备 Node.js 22+、Git、Docker Compose v2 和 Codex。在自己的电脑先登录，再进入仓库：

```bash
codex login
codex login status
git clone https://github.com/trillionmonster/hapla.git
cd hapla
codex
```

已经登录就跳过登录步骤，把以下提示词交给 Codex：

```text
正式部署更新hapla：仅为我安装“安全沙箱隔离模式”，实例 demo，执行器 me。
按 docs/startup-modes.md 和维护中的 deploy.sh 操作，先检查服务和端口，不替换已有部署。
我明确授权仅将当前本人 Codex auth.json 复制到本人执行器的私有状态卷，设为 0600；
不显示内容、不提交 Git、不写镜像、不复制宿主 .hapla。目标已有登录时保留原登录。
保留非 root、独立 home/workspace、cap_drop 和 no-new-privileges，不挂载 Docker socket。
自动完成安装、镜像构建、启动和健康检查。
首次 Hapla 网页登录与执行器配对由我在浏览器确认，请提供链接。
最后报告实际网页地址、机器在线状态、持久存储和停止/恢复命令。
```

**复制本人已有登录比进入容器重新登录更省事。** 若登录保存在系统钥匙串，按
[完整启动指南](../startup-modes.md) 选择文件缓存或设备码登录。Codex 登录与 Hapla 账号配对是两件事，
首次 Hapla 浏览器确认仍由你完成。指南也提供宿主机、多用户的完整自动部署提示词。

### 手动启动

先在仓库目录启动共用的 Web / Server：

```bash
./deploy.sh up --instance demo --port 12345 --non-interactive
```

打开脚本打印的网址，选择 **User key sign-in**，使用本人保存的密钥；首次登录会创建账号。
[完整指南](../startup-modes.md) 提供本机生成密钥的方法，请保存到密码管理器。以下命令假设实际入口为 `http://127.0.0.1:12345`。

**简单宿主机：** 沿用本机已经安装并登录的助手。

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

**安全沙箱隔离：** 助手和文件放在本人的独立执行器中。

```bash
./deploy.sh --instance demo worker-add me
./deploy.sh --instance demo worker-run me hapla auth login
# 优先按完整指南导入本人已有 Codex 登录；也可选择在容器中登录：
./deploy.sh --instance demo worker-run me codex login --device-auth
./deploy.sh --instance demo worker-up me
```

**多用户：** 共用前面的 Web / Server；每个人使用不同执行器名称和自己的两套账号重复以下流程。

```bash
./deploy.sh --instance demo worker-add account-a
./deploy.sh --instance demo worker-run account-a hapla auth login
./deploy.sh --instance demo worker-run account-a codex login --device-auth
./deploy.sh --instance demo worker-up account-a
# account-b 使用自己的 Hapla / Codex 登录；也可分别导入各自的登录缓存。
```

标准执行器自带 Codex；Claude Code 可选安装，Antigravity 需在目标宿主机或自定义执行器镜像
安装原生 `agy` 并登录。[Agent 接入](../antigravity-acp.md) · [多账号隔离](../environment-isolation.md)

默认只绑定本机回环地址；手机或其他电脑访问需配置可达的 Web 地址，公网使用 HTTPS。
重复启动保留配置、主密钥和数据；测试环境使用不同实例、端口和卷。

[三种模式的手动/自动完整指南](../startup-modes.md) · [部署选项](../quickstart.md) ·
[独立的 Codex/agy 代理与排查文档](../agent-network-proxy.md)

<a name="normal-and-coder-mode"></a>

## Normal 与 Coder 模式

两种界面共用同一个会话。点击工作台工具栏的 **`>_`** 在 Normal 和 Coder 间切换。视图设置与助手的执行权限独立。

| | Normal | Coder |
| --- | --- | --- |
| 对话 | 提示词、回复、附件和结果 | 同一段对话加上详细的工具活动 |
| 助手交互 | 问题、审批请求和交互式 Skill | 保留这些交互，并展示工具输入和结果 |
| 工作区 | 网页和 HTML 预览 | 预览、文件浏览器和执行器上的持久终端 |
| 使用场景 | 下达任务和查看进展，适合手机上使用 | 检查命令、浏览文件和排查问题 |

![同一个示例会话的 Coder 视图显示 Bash 调用、文件入口和终端按钮](../assets/coder-mode.webp)

<details>
<summary>查看浏览器终端里运行的测试</summary>

![演示 Docker 执行器的浏览器终端显示两项邀请链接测试通过](../assets/workspace-terminal.webp)

</details>

<details>
<summary>查看手机尺寸浏览器里的同一会话</summary>

<img src="../assets/mobile-conversation.webp" width="320" alt="手机尺寸浏览器里 Codex 示例会话的 Normal 视图">

</details>

<a name="everyday-workflow"></a>

## 日常使用

1. 在 **New session**（新建会话）中选中已配对的机器、项目目录和 **Codex**、**Claude Code** 或 **Antigravity**。如果 CLI 提供相关选项，选择模型和思考深度。
2. 发一条范围明确的任务，比如*“添加一项拒绝过期邀请的测试。运行邀请相关测试并总结结果。”*
3. 在 Normal 里读回复。切换到 Coder 查看测试命令，打开 **Files** 浏览项目，或进入 **Terminal** 在执行器上运行后续命令。用 **Preview** 预览本地网页或 HTML。
4. 需要继续时重新打开同一个会话。Hapla 还可预览支持的图片、视频、音频和 PDF。

工作目录可以是普通文件夹。提问、浏览文件和助手的文件操作都能在非 Git 目录中进行，Hapla 不会自动初始化仓库。下方的 Git 审阅与检查点操作需要已有 Git 仓库。

在全新的 Docker 执行器上，可以先把一个公开仓库克隆到工作区，再在 **New session** 中选择 `/workspace/hapla`，询问*“如何启动中继和 Web 界面？请给出命令和健康检查方式。”*

```bash
./deploy.sh --instance demo worker-run me git clone https://github.com/trillionmonster/hapla.git /workspace/hapla
```

你也可以在对话里试用带界面的 Skill。**Character composer** 示例用 MCP 应用为 Codex Skill 提供图片参考选择器，并把确认后的选择传给下一轮助手。[可运行的 Character composer 示例](../../examples/interactive-skills/character-composer/README.md) · [交互式 Skill](../interactive-skills.md)

### 审阅代码变更

打开 **Coder → Changes**，查看工作区、暂存区、分支、提交和轮次差异，完成暂存、提交、推送，以及 GitHub 草稿 PR 与检查状态查看。Codex 检查点可在独占 worktree 中一起恢复文件和对话。工作台支持浅色、深色、手机布局及大差异浏览，并可查看完整原始补丁。

Git 审阅与检查点操作需要已有 Git 仓库，以及执行器上更新后的 Hapla CLI。加载失败会显示原因和重试入口。首次提交前也能自动或手动保存检查点，保留未提交文件和暂存区状态。工作区为空时，可直接打开最近提交查看实际变更。已保留的旧会话进程会说明何时需要用新版 CLI 接续；只更新守护进程不会补建历史检查点。[编码工作台](../coding-workbench.md)

![Coder Changes 的文件列表、完整代码差异、Git 操作和 Codex 检查点](../assets/coding-workbench.png)

*截图来自开发验收，使用虚构仓库和本地助手夹具。*

### 换端与任务中的追问

模型、思考深度、权限和追问行为在 Normal 与 Coder 中共用，已配对浏览器会同步会话设置；换到手机继续时保留原选择。控件区分下一轮设置和助手当前实际采用的配置。

Codex 与 Antigravity 共用 **补充当前任务**、**排队下一轮**、**旁问 BTW**、**停止并发送**。队列可编辑和暂停；旁问独立保留上下文，可单独停止、续问与恢复。停止并发送会等原生取消完成。发送失败保留草稿，送达不明的消息逐条确认重发。[追问与恢复说明](../web-interaction-features.md)

### 管理开发预览

通过预览管理器重新打开已注册的本地应用，选择仅自己、全站已登录用户或公网凭密钥访问。共享应用运行在管理员配置的独立预览来源，可撤销访问或重置密钥。[预览配置](../configuration.md)

### 设置默认模型

进入 **Settings → New session defaults**（设置 → 新会话默认值）。选择 **Codex**、**Claude Code** 或 **Antigravity** 后设置 **Model**、**Thinking depth** 和 **Permissions**。Codex 的响应速度选项取决于模型能力。选择 **Environment default** 会沿用 CLI 的模型设置。模型列表由已配对的机器提供，每个会话也可以单独调整。三种 Agent 共用同一面板，切换后自动展示对应设置；Antigravity 使用原生模型、思考深度、工作模式和审批选项。

![新会话默认设置页，已选择 Codex，显示模型、思考深度、响应速度和权限选项](../assets/new-session-defaults.webp)

### 查看 Codex 额度与重置时间

打开 **系统设置 → Codex 额度**，选择需要查询的执行器，查看其 Codex 登录账户的剩余百分比、按浏览器本地时区显示的重置时间、Codex 返回的余额和可用重置次数。额度属于该执行器登录的 Codex 账户，由该账户的会话共用。需要使用 ChatGPT 账户登录，并安装支持额度查询的 Codex 版本；数据不可用或连接失败时会明确提示。

页面可见时每分钟刷新，也会在已知的重置时间刷新；点击 **刷新** 可绕过一分钟缓存。刷新失败时，保留的数据会标记为过期。使用已获得的重置机会前，需要确认执行器、账户及本次消耗，取消不会消耗次数。重试沿用同一个操作编号，避免重复消耗，完成后重新读取实际额度。[额度功能说明](../web-interaction-features.md#codex-account-quota)

### 更新 CLI

- **Hapla 使用的 Codex。** 打开 **Machines → 目标机器 → Codex CLI**，选择 **更新 CLI**。Hapla 会在该机器上安装托管版本并刷新模型列表。新启动的 Codex 进程使用更新后的版本，运行中的进程继续使用原版本。只需同步模型时使用 **刷新模型与档位**。网页安装支持 Linux 和 macOS，Windows 上请使用原安装渠道的包管理器。[Codex CLI 更新](../codex-cli-update.md)
- **从源码构建的 Hapla CLI。** 在仓库中运行 `git pull --ff-only` 和 `pnpm install --frozen-lockfile`。使用构建产物时再执行 `pnpm --filter ./packages/hapla-cli build`，并在合适时重启守护进程。使用 Docker 执行器时，拉取改动后为该执行器重跑 `worker-up`。[CLI 命令](../../packages/hapla-cli/README.md)

升级已有部署时，应配套更新 Web、中继和执行器以使用共享会话设置与恢复协议。保留原服务端密钥、各执行器登录和工作区，并在中继停止后冷备数据库。执行器容器重启会结束助手进程；执行器就绪后，按保存的会话 ID 恢复原本在线的对话。[更新与隔离说明](../environment-isolation.md#更新停止与恢复)

### 继续会话

在网页重新打开同一段对话并发送下一条消息。关闭浏览器后执行器会继续运行。选择 **Sleep**（休眠）可结束助手进程并保留对话记录。打开休眠会话时，Hapla 会请求原来在线的执行器恢复对应的 Codex 线程、Claude Code 会话或 Antigravity 原生会话。执行器离线时仍能阅读历史，重新启动执行器后可继续。

接续会话时保留已保存的分支、模型、思考深度和权限，并将原权限策略显式传给原生助手。更新守护进程会保留使用旧构建的会话进程；已有会话需要先休眠，再由更新后的执行器接续，才能启用新的检查点行为。过去轮次的检查点无法补建。

也可以在原执行器上使用会话网址中的 Hapla 会话 ID。

```bash
hapla resume HAPLA_SESSION_ID
# 从 Hapla 源码目录运行。
pnpm cli resume HAPLA_SESSION_ID
```

[会话生命周期与恢复](../session-lifecycle.md)

**目前暂不支持语音输入。** 欢迎一起开发和测试麦克风输入、权限管理、语音转写，以及清晰的音频处理控制。[参与贡献](../../CONTRIBUTING.md)

<a name="media-and-downloads"></a>

## 媒体与下载

- **生成产物。** Hapla 会把产物收集到对话中已完成的步骤旁。生成的图片会自动上传。工作区视频和音频通过文件引用保存，打开时按需读取原件。点击文件卡片查看交付物，展开产物集合查看过程文件。
- **预览和下载。** 在 **Coder → Files** 中浏览执行器工作区。对支持的格式可播放音视频、预览图片和 PDF。只要文件在工作区内、执行器有权访问且符合部署的传输限制，即可下载原格式文件。解码器用于播放。
- **大文件交付。** 可接入私有的 Cloudflare R2 文件服务，通过临时签名 URL 从 R2 直接下载大文件，减轻中继的传输负担。直接从 R2 下载不收取出站流量费用，存储和操作可能计费。可选的实验性下载 Worker 能流转现有的 R2 签名 URL。实际速度取决于部署和客户端网络。[Cloudflare 配置](../cloudflare.md) · [R2 计费](https://developers.cloudflare.com/r2/pricing/)

![Hapla 播放执行器上的发布演示视频，旁边显示二进制原件下载状态](../assets/workspace-video-preview.webp)

<details>
<summary>查看文件浏览器和音频播放器</summary>

![执行器产物目录包含 MP4、MP3 和二进制文件，以及各自的下载入口](../assets/workspace-files.webp)

![Hapla 的音频播放器可播放执行器上的六秒 MP3](../assets/workspace-audio-preview.webp)

</details>

评审媒体时，可以请助手总结结果并给出最终视频或音频的链接。打开链接可预览，也可从 **Files** 下载原件。

在部署向导中启用已有的兼容 R2 文件服务，或显式传入其 URL。

```bash
./deploy.sh up --file-service https://files.example.com --non-interactive
```

把 Hapla Web 客户端的确切来源加入私有桶的 CORS 配置，以便下载和媒体拖动进度时使用 HTTP Range。R2 凭据保存在文件服务中。本地交付使用同源且经过身份验证的文件接口。[私有桶 CORS](../cloudflare.md#private-bucket-cors) · [本地文件交付](../lan-file-delivery.md) · [产物集合](../artifact-collections.md)

<a name="architecture"></a>

## 架构

```mermaid
flowchart LR
    Browser["Hapla Web<br/>浏览器与本地密钥"]
    Relay["Hapla 中继<br/>按账号隔离的同步和 RPC"]
    DB[("PGlite<br/>加密会话记录")]
    A["执行器 A<br/>守护进程、助手 CLI 和工作区"]
    B["执行器 B<br/>守护进程、助手 CLI 和工作区"]
    Providers["助手服务提供商"]
    Browser <-->|"加密会话同步"| Relay
    Relay --- DB
    Relay <-->|"加密同步与 RPC"| A
    Relay <-->|"加密同步与 RPC"| B
    A --> Providers
    B --> Providers
```

- **浏览器。** 解密并渲染会话、发送提示词和打开工作区工具。执行器断开时，配对浏览器仍可读取持久保存的历史。
- **中继。** 验证账号，将加密会话记录存入内嵌的 PGlite，并把实时更新和 RPC 路由到对应执行器。
- **CLI 执行器。** 上报机器能力，以自己的凭据运行 Codex、Claude Code 或 Antigravity，并响应终端和文件请求。代码执行及对助手服务的访问都发生在执行器上。

### 加密与数据边界

| 用途 | 算法 |
| --- | --- |
| 按记录使用独立密钥的会话载荷 | AES-256-GCM |
| 旧版会话载荷 | NaCl secretbox 的 XSalsa20-Poly1305 |
| 配对及封装内容密钥 | X25519 密钥协商与 NaCl box 的 XSalsa20-Poly1305 |
| 用户密钥身份验证 | Ed25519 挑战签名 |

内容密钥由已配对的客户端持有。中继可以看到账号和会话标识、序号及时间戳等运行元数据。附件和原件走有身份验证的文件交付链路，已配置的文件服务可以处理文件字节。助手服务提供商会收到 CLI 发出的提示词与上下文。远程部署请使用 HTTPS。[隐私与数据处理](../../PRIVACY.md) · [部署](../deployment.md)

<a name="isolate-cli-workers"></a>

### 隔离 CLI 执行器

为每位用户分配独立的浏览器账号和执行器。同一套 Web 和中继可服务多个执行器，每位用户的项目文件和登录状态保存在各自的卷中。以下示例在 `team` 实例下配置两个执行器。

```bash
./deploy.sh up --instance team --non-interactive

# 每位用户使用自己的 Web 和 Codex 登录完成下列步骤。
for name in account-a account-b; do
  ./deploy.sh --instance team worker-add "$name" || break
  ./deploy.sh --instance team worker-run "$name" hapla auth login || break
  ./deploy.sh --instance team worker-run "$name" codex login --device-auth || break
  ./deploy.sh --instance team worker-up "$name" || break
done
```

每个执行器有独立的 Compose 项目、`/workspace` 卷，以及存放 `.hapla`、`.codex` 和 `.claude` 的 home 卷。执行器以非 root 用户运行，接入中继网络且不挂载 Docker socket。用不同的 `--instance` 名称分别管理独立中继、端口、服务端密钥和数据库。互不信任的用户可用独立主机或虚拟机获得强于共享宿主内核的隔离。[环境隔离](../environment-isolation.md)

## 参与贡献

运行 `corepack enable` 和 `pnpm install --frozen-lockfile` 安装开发依赖，然后运行 `pnpm build`。仓库包含 [Web 客户端](../../packages/hapla-web)、[CLI](../../packages/hapla-cli)、[中继](../../packages/hapla-server) 和 [共享协议](../../packages/hapla-wire)。`deploy/` 下有部署模板和可选的 Cloudflare 文件交付配置。默认部署使用 Docker Compose 和内嵌的 PGlite。[开发](../development.md) · [测试](../testing.md) · [仓库结构](../repository-layout.md)

[文档索引](../README.md) · [配置](../configuration.md) · [Cloudflare](../cloudflare.md) · [维护 Skill](../../.agents/skills/hapla-maintenance/SKILL.md)

欢迎提交 Issue 或 Pull Request。请遵循贡献指南和行为准则，发现漏洞时按安全政策报告。[贡献指南](../../CONTRIBUTING.md) · [行为准则](../../CODE_OF_CONDUCT.md) · [安全政策](../../SECURITY.md)

## 开源协议与鸣谢

Hapla 采用 **MIT 许可证**开源。项目基于 **slopus/happy** 的初版实现，继承上游的 MIT 许可证并保留版权声明。感谢 Slopus 和 Happy 的所有贡献者开放这项工作。[MIT 许可证](../../LICENSE) · [Happy 上游项目](https://github.com/slopus/happy)
