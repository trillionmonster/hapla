# 三种启动方式：手动与 Codex 自动部署

个人试用选**简单宿主机模式**；希望助手只接触指定工作区，选**安全沙箱隔离模式**；
一家人或团队共用网页入口，选**多用户模式**。三种方式都运行同一套 Hapla，差别在执行器放在哪里、谁拥有登录状态。

| 模式 | Web / Server | 助手与工作区 | 适合谁 |
| --- | --- | --- | --- |
| 简单宿主机 | Docker | 宿主机，沿用本人现有文件与登录 | 自己的电脑，最快开始 |
| 安全沙箱隔离 | Docker | 非 root Docker 执行器，独立 home 与 `/workspace` | 个人长期使用，减少对宿主文件的暴露 |
| 多用户 | 共用一套 Docker Web / Server | 每人独立执行器、Hapla 账号、助手登录和卷 | 家庭、团队或多账号 |

容器模式是这里推荐的执行隔离方式：模板使用 UID 1000、移除 Linux capabilities、
`no-new-privileges`，不挂载 Docker socket 或宿主 home。容器仍共用宿主内核；
互不信任的租户需要分别使用虚拟机或宿主机。助手的 YOLO 是审批策略，不是隔离手段。

## 推荐顺序：先登录 Codex，再交给它部署

先在有浏览器的本人电脑上登录，确认登录成功，再打开仓库交给 Codex：

```bash
codex login
codex login status
git clone https://github.com/trillionmonster/hapla.git
cd hapla
codex
```

已登录时跳过 `codex login`。自动部署会完成环境检查、镜像构建、独立卷准备和健康检查，
并可将**本人**现有 Codex 登录缓存复制到**本人的**执行器，省去容器内再次登录。
这是官方支持的 [无界面机器登录方法](https://developers.openai.com/codex/auth/#fallback-authenticate-locally-and-copy-your-auth-cache)。

Codex 登录只让助手能工作；Hapla 还需要自己的网页登录和执行器配对。
首次部署时由你完成网页登录、打开配对链接并批准连接，其余安装和启动步骤交给 Codex。
不要把账号密钥或验证码粘贴给助手。多用户共享 Hapla 服务，每位用户保留自己的助手账号。

以下示例统一用实例 `demo` 和回环入口 `http://127.0.0.1:12345`。
端口占用时选择新端口，并在后续环境变量和配对地址中使用脚本实际打印的地址。

<a id="host-mode"></a>

## 一、简单宿主机模式

### 手动启动

需要 Node.js 22+、Git、Docker Compose v2，以及已安装登录的 Codex。
Web / Server 放在 Docker，Hapla CLI 和助手在宿主机运行，能访问当前用户可访问的文件。

```bash
./deploy.sh up --instance demo --port 12345 --non-interactive
corepack enable
pnpm install --frozen-lockfile
pnpm --filter @hapla/wire build
pnpm --filter ./packages/hapla-cli build

export HAPLA_SERVER_URL=http://127.0.0.1:12345
export HAPLA_WEBAPP_URL=http://127.0.0.1:12345
pnpm cli auth login
pnpm cli daemon start
pnpm cli daemon status
```

在脚本打印的网页上选择 **User key sign-in**，用本人独立密钥登录；首次使用会创建账号。
在自己的终端生成兼容登录表单的密钥，保存到密码管理器后用于网页登录：

```bash
node <<'JS'
const { randomBytes } = require('node:crypto');
let key;
do { key = randomBytes(32).toString('base64url'); } while (key.includes('-'));
console.log(key);
JS
```

运行 `auth login` 时，打开其配对链接并在此账号中批准；机器在线后即可新建会话。
重开终端前应重新设置上述地址，或把它们加入本人的 shell / 服务配置。

### 已登录 Codex：自动部署提示词

```text
正式部署更新hapla：仅为我安装“简单宿主机模式”，实例名 demo。
先检查现有服务和空闲端口，保留已有部署；Web/Server 用维护中的 deploy.sh 启动，
Hapla CLI 按文档构建并在本机运行，沿用我当前 Codex 登录，不重复登录。
不要覆盖我的文件、凭据或已有服务。准备好网页登录与 Hapla 配对链接，
需要我在浏览器确认时给出链接，其余安装、构建、启动和健康检查自动完成。
最后报告实际网页地址、执行器在线状态及停止命令。
```

此提示词明确授权个人宿主机安装与运行；开发维护 Hapla 源码仍遵守
[dev-hapla 开发流程](development.md)，不能在正在使用的源码目录重建正式 CLI。

<a id="sandbox-mode"></a>

## 二、安全沙箱隔离模式

### 手动启动

宿主只需 Node.js 22+、Git 和 Docker Compose v2；不需要在宿主构建 Hapla CLI。

```bash
./deploy.sh up --instance demo --port 12345 --non-interactive
./deploy.sh --instance demo worker-add me
./deploy.sh --instance demo worker-run me hapla auth login
```

完成本人的 Hapla 网页登录和配对，再按下节导入本人已经登录的 Codex 缓存。
如果不想复制登录缓存，使用交互登录替代导入：

```bash
./deploy.sh --instance demo worker-run me codex login --device-auth
```

两种登录方法选一种，然后启动：

```bash
./deploy.sh --instance demo worker-run me codex login status
./deploy.sh --instance demo worker-up me
./deploy.sh --instance demo status
```

网页 **Machines** 中确认自己的机器在线；新会话选择容器里的 `/workspace`。
该执行器的 home、助手登录和工作区分别保存在自己的持久卷内，重建镜像不删除它们。

### 复制本人已有 Codex 登录缓存

先在宿主执行 `codex login status`。只有缓存文件存在时才使用下面的导入命令：

```bash
HAPLA_CODEX_AUTH_SOURCE="${CODEX_HOME:-$HOME/.codex}/auth.json"
test -s "$HAPLA_CODEX_AUTH_SOURCE" &&
  ./deploy.sh --instance demo worker-run me node -e '
    const fs = require("node:fs"), path = require("node:path");
    const auth = fs.readFileSync(0);
    JSON.parse(auth.toString());
    const directory = process.env.CODEX_HOME;
    if (!directory) throw new Error("Missing worker CODEX_HOME");
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(directory, "auth.json"), auth, { mode: 0o600, flag: "wx" });
    console.log("Imported own Codex login cache; contents were not printed.");
  ' < "$HAPLA_CODEX_AUTH_SOURCE"
```

内容经标准输入进入一次性容器，落到该执行器持久卷中的 `CODEX_HOME/auth.json`，
不进入镜像、命令参数或 Git。目标文件已存在时命令拒绝覆盖；已登录的执行器可跳过导入。
不复制整个 `.codex`、宿主 `.hapla`、机器 ID、其他用户登录或未审查的全局配置。

若登录在系统钥匙串中，`auth.json` 可能不存在。可改用容器设备码登录；
需要文件缓存时，在宿主运行 `codex -c 'cli_auth_credentials_store="file"' login` 后再导入。
复制后以容器中的 `codex login status` 为准；登录失效时在该执行器重新登录。

### 已登录 Codex：自动部署提示词（推荐）

```text
正式部署更新hapla：仅为我安装“安全沙箱隔离模式”，实例 demo，执行器 me。
按 docs/startup-modes.md 和维护中的 deploy.sh 操作，先检查服务和端口，不替换已有部署。
我明确授权将当前本人已登录的 Codex auth.json 复制到本人 me 执行器的私有状态卷，
仅复制登录缓存，权限设为 0600；不要输出内容、提交 Git、写入镜像，或复制宿主 .hapla。
目标已有登录时先保留；若当前登录在钥匙串而没有文件缓存，再指导我选择登录方式。
执行器必须非 root，保留模板的独立 home/workspace、cap_drop 和 no-new-privileges，
不挂载 Docker socket、整个宿主 home 或其他用户目录。
自动构建启动服务并验证健康、Codex 登录状态及机器在线。
首次 Hapla 网页登录/配对由我在浏览器确认，请提供链接。
最后报告实际访问地址、所用实例/执行器、持久卷和停止恢复命令。
```

<a id="multi-user-mode"></a>

## 三、多用户模式

### 手动启动

管理员只部署一次 Web / Server。为每位用户创建不同执行器名：

```bash
./deploy.sh up --instance team --port 12347 --non-interactive
./deploy.sh --instance team worker-add account-a
./deploy.sh --instance team worker-add account-b
```

随后由各用户以**自己的 Hapla 网页账号**分别配对：

```bash
./deploy.sh --instance team worker-run account-a hapla auth login
./deploy.sh --instance team worker-run account-b hapla auth login
```

每位用户可先在自己的电脑登录 Codex，再使用上节导入命令，将实例和执行器分别改为
`team / account-a` 或 `team / account-b`。也可分别交互登录，再启动：

```bash
./deploy.sh --instance team worker-run account-a codex login --device-auth
./deploy.sh --instance team worker-up account-a

./deploy.sh --instance team worker-run account-b codex login --device-auth
./deploy.sh --instance team worker-up account-b
```

如果已经导入本人的登录缓存，跳过对应的 `codex login --device-auth`。
从不同电脑使用时，先按 [局域网和远程入口](quickstart.md#局域网和远程入口)
配置真实可达地址；`127.0.0.1` 只适合服务器本机。公网入口使用 HTTPS，可再配置独立入口密码。

同一入口登录不同 Hapla 账号，服务端按账号隔离机器、会话、文件和 RPC。
各执行器的 `worker-home`、`worker-workspace`、机器 ID 和助手登录都独立；
共享的是网页、中继和网络，不是登录缓存、工作文件或模型额度。
多账号使用不同浏览器 profile，避免把执行器配对到错误账号。

### 已登录 Codex：自动部署提示词

```text
正式部署更新hapla：为我安装“多用户模式”，共享实例 team，执行器 account-a、account-b，
按 docs/startup-modes.md 和 deploy.sh 创建；先检查端口与已有部署。
每人独立 Hapla 账号、机器 ID、home/workspace 卷和助手登录，保留模板的非 root 隔离。
先自动完成服务、镜像、网络和两套执行器配置。
我只授权导入我当前本人 Codex 登录到 account-a；不要复制给 account-b。
account-b 由该用户自己提供本人的登录缓存或完成设备码登录，并在自己的 Hapla 账号中配对。
登录内容不显示、不写镜像、不提交 Git；不要复用任何宿主 .hapla 或其他用户状态卷。
提供各自的网页登录/配对步骤，确认后启动对应执行器，核对账号归属和机器在线状态。
最后报告共享入口、两个执行器的隔离情况、健康检查和各自停止/恢复方法。
```

## 使用 Antigravity，以及后续管理

宿主机模式在运行执行器的同一用户下安装并登录 `agy`，确认 `agy acp --help` 可用，
再在 Hapla 中选择 Antigravity。标准 Docker 执行器目前自带 Codex，**不自带 agy**；
需先准备安装了原生 agy 的自定义执行器镜像，持久化该用户自己的 Google 登录目录，
再在该执行器运行 `agy acp --login`。不要把宿主机可用误认为容器里也已安装。
详见 [Antigravity ACP](antigravity-acp.md)。

- [网络与代理排查](agent-network-proxy.md)：Codex、agy 的域名、代理示例和分层检查。
- [环境与账号隔离](environment-isolation.md)：独立部署、共享中继及持久状态。
- [部署与配置](quickstart.md)：入口、密码、健康检查、日志和数据保留。

停止本人执行器用 `./deploy.sh --instance demo worker-down me`；重新启动用 `worker-up me`。
停止 Web / Server 用 `./deploy.sh down --instance demo`，保留数据库且不自动停止独立执行器。
新增测试环境使用另一个实例、端口、主密钥和卷；不要把两个 Server 指向同一数据库目录。
升级前保留配置及各用户的状态/工作区，数据库在停止对应 Server 后冷备。
