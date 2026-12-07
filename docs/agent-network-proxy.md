# Codex、Antigravity CLI 的网络与代理排查

本文独立于 [启动方式](startup-modes.md)。需要代理时，规则要配置在**实际运行助手的执行器**上；
网页登录成功、宿主 curl 成功或 Web 能访问，不代表容器里的原生 CLI 可以访问模型服务。
以下规则用于选择出站线路，不替代厂商账号资格或访问控制。

## Codex 域名

| 分组 | 域名 | 用途 |
| --- | --- | --- |
| ChatGPT 登录与刷新 | `auth.openai.com`、`auth0.openai.com`、`setup.auth.openai.com` 及相关 `*.auth.openai.com` | 浏览器 OAuth、设备码和令牌更新 |
| ChatGPT 订阅调用 | `chatgpt.com`、`*.chatgpt.com` | Codex 模型请求与长连接 |
| OpenAI API | `api.openai.com` | API key 模式；自定义服务商还需放行其实际 base URL |
| 登录页面与文件 | `*.oaistatic.com`、`*.oaiusercontent.com` | 页面资源、上传与下载；按所用功能补充 |
| 浏览器挑战 | `challenges.cloudflare.com` | 登录页面遇到挑战时需要 |

运维上可用 `openai.com`、`chatgpt.com`、`oaistatic.com`、`oaiusercontent.com` 的
根域后缀规则覆盖前四组，而不是只匹配一个 API 主机。
Codex 的 ChatGPT 调用还需要 TCP 443 上的 WebSocket Upgrade 和持续连接；
能打开网页不能证明流式响应链路正常。
参见 [OpenAI 网络要求](https://help.openai.com/en/articles/9247338-network-recommendations-for-chatgpt-errors-on-web-and-apps)。

使用自定义 `OPENAI_BASE_URL`、Codex provider 或 MCP 服务时，另外检查其真实目标域名。
Codex 登录与模型服务不是同一个端点，第三方 API 可用也不等于 ChatGPT 登录已通。

## Antigravity / agy 域名

下面的 Google 后缀分组是部署建议，不是固定、穷尽的官方白名单。
2026-12-07 对原生 agy 1.5.25 的普通入口及 ACP 链路观察到了表内列出的后端样例；
版本、功能与账号不同，实际请求可能变化，应结合本人的连接记录核对。

| 分组 | 建议匹配 | 说明 |
| --- | --- | --- |
| 后端、资格和 OAuth 刷新 | `googleapis.com` 及其子域 | 实测含 `cloudcode-pa.googleapis.com`、`daily-cloudcode-pa.googleapis.com`、`aicode.googleapis.com`、`play.googleapis.com`、`www.googleapis.com`；还覆盖 `oauth2.googleapis.com` 等登录后端 |
| Google 登录与条款 | `google.com` 及其子域 | 包含 `accounts.google.com`、`policies.google.com`；浏览器登录与执行器都需检查 |
| CLI 文档、安装与服务资源 | `antigravity.google`、`google.dev` 及其子域 | 不能用 `google.com` 后缀代替不同的顶级域名 |
| 认证页面静态资源 | `gstatic.com` 及其子域 | 实测 `www.gstatic.com` |
| 账号图片与文件 | `googleusercontent.com` 及其子域 | 实测 `lh3.googleusercontent.com`；其他附件主机按连接记录补充 |
| 可选分发资源 | `gvt1.com`、`gvt2.com` 及其子域 | 部件/更新下载卡住时检查，不代表每轮对话都访问 |
| 可选证书验证 | `pki.goog` 及其子域 | 证书链或证书状态检查涉及该域时补充，不能替代正确的系统 CA |

`storage.googleapis.com`、可能出现的 `*.sandbox.googleapis.com` 也属于
`googleapis.com` 后缀规则；仅给 `cloudcode-pa.googleapis.com` 单点加规则容易漏掉另一入口。
Antigravity 通过原生 `agy acp` 运行，复用 CLI 自己的登录；
参见 [Google ACP 文档](https://antigravity.google/docs/cli/acp/)。

## Clash / Mihomo 示例

将 `AGENT_PROXY` 替换为**已有的代理策略组**，把规则加入现有 `rules`，放在会抢先匹配的
`GEOIP`、`GEOSITE` 或 `MATCH` 规则前。不要用此片段覆盖整份配置：

```yaml
rules:
  # Codex：根域及子域
  - DOMAIN-SUFFIX,openai.com,AGENT_PROXY
  - DOMAIN-SUFFIX,chatgpt.com,AGENT_PROXY
  - DOMAIN-SUFFIX,oaistatic.com,AGENT_PROXY
  - DOMAIN-SUFFIX,oaiusercontent.com,AGENT_PROXY
  - DOMAIN,challenges.cloudflare.com,AGENT_PROXY

  # Antigravity：后端、登录、资源
  - DOMAIN-SUFFIX,googleapis.com,AGENT_PROXY
  - DOMAIN-SUFFIX,google.com,AGENT_PROXY
  - DOMAIN-SUFFIX,antigravity.google,AGENT_PROXY
  - DOMAIN-SUFFIX,google.dev,AGENT_PROXY
  - DOMAIN-SUFFIX,gstatic.com,AGENT_PROXY
  - DOMAIN-SUFFIX,googleusercontent.com,AGENT_PROXY

  # 下载或证书验证需要时补充
  - DOMAIN-SUFFIX,gvt1.com,AGENT_PROXY
  - DOMAIN-SUFFIX,gvt2.com,AGENT_PROXY
  - DOMAIN-SUFFIX,pki.goog,AGENT_PROXY
```

`DOMAIN-SUFFIX` 同时覆盖根域与子域，不填 `https://`、URL 路径或 `*.`。
加载配置后，在连接页核对**请求主机、命中规则、实际出站节点**，不能仅检查配置文件里存在该条规则。

## 宿主与 Docker 分别设置

宿主例子（端口按本人代理修改）：

```bash
export HTTP_PROXY=http://127.0.0.1:7890
export HTTPS_PROXY=http://127.0.0.1:7890
export http_proxy="$HTTP_PROXY"
export https_proxy="$HTTPS_PROXY"
export NO_PROXY=localhost,127.0.0.1,::1,server,web
export no_proxy="$NO_PROXY"
```

把私有 Hapla 入口的主机名/IP 加入 `NO_PROXY`，避免本机配对、RPC 与中继绕到外部代理。
已运行 daemon 不会自动继承新终端的变量；空闲时按 [会话生命周期](session-lifecycle.md)
停止并恢复本人的执行器，让新进程使用新配置。systemd / Docker 也需在自己的启动环境里配置。

容器里的 `127.0.0.1` 是容器自身，不是宿主。Docker Desktop 通常提供
`host.docker.internal`；Linux bridge 可通过私有 Compose 覆盖文件配置：

```yaml
services:
  worker:
    extra_hosts:
      - "host.docker.internal:host-gateway"
    environment:
      HTTP_PROXY: http://host.docker.internal:7890
      HTTPS_PROXY: http://host.docker.internal:7890
      http_proxy: http://host.docker.internal:7890
      https_proxy: http://host.docker.internal:7890
      NO_PROXY: localhost,127.0.0.1,::1,server,web
      no_proxy: localhost,127.0.0.1,::1,server,web
```

宿主代理还必须允许来自该 Docker 网桥的连接；只监听宿主 `127.0.0.1` 时网关地址也访问不到。
按实际网桥和防火墙限制访问范围。上述代理地址不要加到 Web 的浏览器 API 配置里。

一键入口不会自动加载自定义 worker 覆盖文件，也不会把 worker `.env` 中任意变量注入容器。
自定义代理需始终使用完整 Compose 文件列表，例如先验证配置：

```bash
docker compose --project-name hapla-demo-worker-me \
  --env-file .runtime/selfhost/demo/workers/me.env \
  -f deploy/compose.worker.yml \
  -f /absolute/private/worker-proxy.yml config --quiet
```

后续的 `run`、`up` 和更新也使用相同列表，沿用该执行器既有卷、项目名和网络。
Docker daemon 拉镜像、Docker build 下载依赖与执行器运行时是三层不同代理设置；
一个通了不会自动配置另外两个。

## 分层排查

1. **确认运行位置。** 找到实际执行器、用户、原生 CLI 路径和版本。Docker 中用
   `worker-run NAME codex --version`、`worker-run NAME codex login status`；
   agy 安装在该镜像后检查 `agy --version` 与 `agy acp --help`。
2. **确认 DNS 与代理可达。** 在实际执行环境解析目标主机，检查代理监听与 Docker 网关。
   标准 worker 带 Node，可用 `node -e 'require("node:dns").lookup("auth.openai.com", console.log)'`。
3. **确认 TLS / HTTP。** 在有 curl 的同一执行环境中运行下列无凭据检查；不要使用 `-k` 隐藏证书错误。
4. **复现原生入口。** 先排查 CLI 本身，再判断 Hapla；`codex login status` 只检查登录状态，
   `agy acp --help` 只检查安装，都不能证明真实模型请求可用。
5. **核对连接证据。** 清空本次筛选后的 Clash 连接日志，分别重现登录、普通 CLI、ACP，记录域名、
   命中规则、实际节点、时间和 HTTP 错误分类。DNS 缓存、共享 IP 和加密流量使单凭 IP 或 DNS 抓包不足以确认完整域名集合。

```bash
# 代理是否能建立 TLS；401/403/404 等 HTTP 响应仍表示已到达某个服务端，需继续读错误分类
curl --proxy http://127.0.0.1:7890 --connect-timeout 10 --max-time 20 \
  -sS -o /dev/null -w '%{http_code}\n' https://auth.openai.com/
curl --proxy http://127.0.0.1:7890 --connect-timeout 10 --max-time 20 \
  -sS -o /dev/null -w '%{http_code}\n' https://oauth2.googleapis.com/
```

容器检查时把代理 URL 改为容器可达地址；宿主的 curl 结果只证明宿主链路。
检查诊断记录时只保留主机、状态码、耗时与错误类别，不发布 Authorization、Cookie、
完整登录回调、`validation_url` 查询参数或登录缓存。不要把完整抓包和原生日志提交仓库。

| 现象 | 优先检查 |
| --- | --- |
| DNS、连接超时、连接拒绝 | 请求是否真的经过代理、规则优先级、网关与监听地址 |
| TLS / 证书错误 | 时间、系统 CA、企业 TLS 检查，以及是否给该进程正确设置代理 |
| 浏览器能登录，但模型无响应 / 流断开 | 后端域名、WebSocket Upgrade、代理的空闲超时和长连接 |
| Codex 已登录却仍 401 | 实际 `CODEX_HOME`、执行器用户、过期缓存；不要只查看宿主的登录状态 |
| agy `VALIDATION_REQUIRED` | 在本人浏览器完成 Google 给出的验证；如需从原生日志找链接，仅在本地使用 |
| agy `not available in your location` | 同时核对出口和 Google 账号关联地区、年龄/账号条件，不能只继续补域名 |
| 只在 Docker 构建或安装时失败 | Docker daemon / build 的网络和证书，不要只改运行时代理 |

Antigravity 官方资格说明要求账号关联可用国家/地区，可在同一账号的
[Google 条款页面](https://policies.google.com/terms) 核对。Pro 订阅不等于其他资格条件均满足。
网络出站地区与账号关联地区是不同信息；后端已经明确返回资格错误时，继续增加代理域名
不能证明能解决该错误。参见 [Antigravity FAQ](https://antigravity.google/docs/faq/)。

## 安装与更新时另外检查

| 操作 | 常见目标 |
| --- | --- |
| 克隆 Hapla、读取 GitHub 发布 | `github.com`、`*.githubusercontent.com`、`*.githubassets.com` |
| npm / pnpm 安装 | `registry.npmjs.org`，以及包安装脚本实际访问的下载域名 |
| Docker 镜像 | 所用镜像仓库的认证、registry 和分发 CDN；按 Docker daemon 的连接记录核对 |
| agy 下载 | 安装脚本/manifest 指定的真实下载地址；Google Storage 属于 `googleapis.com` 后缀 |

这些属于安装/分发链路，不应因一次 CLI 请求失败就把所有互联网流量改为同一路由。
