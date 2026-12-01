# Cloudflare Tunnel 部署指南（Sub2API）

用 `cloudflared` 把本机 Sub2API 暴露到公网，**不需要公网 IP、不需要开 80/443、不需要自备证书**。
Cloudflare 负责 DNS、TLS、WAF 与限流，源站只允许隧道入站。

> 说明：Sub2API 是 Go 二进制 + PostgreSQL + Redis，**不能运行在 Cloudflare Workers / Pages 上**。
> Cloudflare 在这里只承担边缘接入，后端仍跑在你自己的服务器或内网机器上。

---

## 1. 架构

```
客户端 ──TLS──> Cloudflare 边缘 ──隧道──> cloudflared 容器 ──HTTP──> sub2api:8080
                                              （出站连接，无需入站端口）
```

- `cloudflared` 主动向 Cloudflare 建立出站长连接，因此防火墙无需放行任何入站端口。
- 应用端口仍发布在宿主机 `127.0.0.1:8080`，仅供本机排障，公网不可达。
- `cloudflared` 与应用同处 `sub2api-network`，通过服务名 `sub2api:8080` 访问。

---

## 2. 前置条件

1. 一个已托管在 Cloudflare 的域名（NS 已指向 Cloudflare）。
2. 服务器已安装 Docker 20.10+ 与 Docker Compose v2。
3. 已按 `deploy/README.md` 准备好 `deploy/.env`（`POSTGRES_PASSWORD`、`JWT_SECRET`、`TOTP_ENCRYPTION_KEY`、`ADMIN_EMAIL/PASSWORD`）。

---

## 3. 创建隧道

推荐用 Zero Trust 控制台的**托管隧道**（token 方式），无需在服务器上保存凭证文件。

1. 打开 Cloudflare Dashboard → **Zero Trust** → **Networks** → **Tunnels**。
2. **Create a tunnel** → 选择 **Cloudflared** → 命名（如 `sub2api`）。
3. 在 **Public Hostname** 页添加：
   - **Subdomain**: `api`
   - **Domain**: 你的域名
   - **Service Type**: `HTTP`
   - **URL**: `sub2api:8080`（注意是容器服务名，不是 `localhost`）
4. 保存后复制页面给出的 **token**（形如 `eyJhIjoi...`）。

> 用 token 方式时，控制台下发的入口规则会覆盖本地 `config.yml`，所有路由都在面板维护。

<details>
<summary>备选：CLI 方式（本地凭证文件）</summary>

```bash
cloudflared tunnel login
cloudflared tunnel create sub2api
cloudflared tunnel route dns sub2api api.example.com
```

然后把 `<UUID>.json` 挂载进容器，并把 `command` 换成：

```yaml
command: tunnel --no-autoupdate --config /etc/cloudflared/config.yml run
```

`config.yml` 中 `ingress` 指向 `http://sub2api:8080`。

</details>

---

## 4. 配置 .env

在 `deploy/.env` 中追加（或修改）：

```bash
# 应用端口只绑定本机，公网无法直连
BIND_HOST=127.0.0.1

# Cloudflare Tunnel token（Zero Trust 控制台获取）
CLOUDFLARE_TUNNEL_TOKEN=eyJhIjoi...

# 可选：使用自建镜像（含本地定制功能）
# SUB2API_IMAGE=ghcr.io/<your-account>/sub2api:local
```

> **重要**：`SECURITY_TRUST_FORWARDED_IP_FOR_API_KEY_ACL` 环境变量虽然能被读取，
> 但首次启动时数据库会写入 `api_key_acl_trust_forwarded_ip=true` 的默认值，
> 之后每次启动都以数据库里的值为准，**环境变量会被覆盖**。
> 真正生效的开关在后台：**设置 → API Key ACL → 信任反代传递的客户端 IP**。
> 隧道场景下建议**手动关掉**它，让 `server.trusted_proxies` 的可信代理链成为权威来源。
> 若保持开启，应用会无条件相信 `CF-Connecting-IP` / `X-Forwarded-For`——只要源站不可直连（`BIND_HOST=127.0.0.1` 已保证），
> 实际风险可控，但严格模式更稳妥。

---

## 5. 启动

```bash
cd deploy
mkdir -p data postgres_data redis_data

docker compose \
  -f docker-compose.local.yml \
  -f docker-compose.cloudflare.yml \
  up -d

# 查看日志
docker compose -f docker-compose.local.yml -f docker-compose.cloudflare.yml logs -f sub2api cloudflared

# 本机健康检查
curl -sI http://127.0.0.1:8080/health
```

首次启动后从日志获取自动生成的管理员密码（若未在 `.env` 指定）：

```bash
docker compose -f docker-compose.local.yml logs sub2api | grep "Generated admin"
```

---

## 6. 客户端 IP 还原（已内置）

`docker-compose.cloudflare.yml` 只做一件事：把 `cloudflared` 所在子网声明为可信代理：

| 变量 | 值 | 作用 |
|---|---|---|
| `SERVER_TRUSTED_PROXIES` | `172.31.250.0/24` | 只信任 `cloudflared` 所在子网作为代理解析链 |

`cloudflared` 会写入 `X-Forwarded-For` / `X-Forwarded-Proto`。应用侧还要在后台把
**设置 → API Key ACL → 信任反代传递的客户端 IP** 关掉，Gin 才会按可信代理链解析真实客户端 IP；
开着也能拿到正确的 IP（直接读 `CF-Connecting-IP`），但那是"无条件信任"模式，仅适合源站完全不可直连的场景。

API Key ACL、登录失败封禁、会话绑定、限流桶都复用同一套客户端 IP 解析结果，因此改完一处即可全局生效。

> **子网冲突**：若 `172.31.250.0/24` 与本机已有网段重叠，修改 compose 里的 `subnet`，并同步修改
> `SERVER_TRUSTED_PROXIES` 为相同 CIDR。

> **验证方式**：登录后台查看登录日志中的 IP，应当是你的真实公网 IP，而不是 `172.28.x.x`。

---

## 7. Cloudflare 面板必须调整

### 7.1 缓存

**Cloudflare → Caching → Cache Rules**，新增一条规则：

- 匹配：`URI Path` starts with `/api/` 或 `/v1/` 或 `/auth/`，或 equals `/health`
- 操作：**Bypass cache**

再为静态资源单独放行（可选）：

- 匹配：`URI Path` starts with `/assets/`
- 操作：**Cache eligible**，Edge TTL 1 年

### 7.2 性能与功能开关

| 项目 | 设置 | 原因 |
|---|---|---|
| **Rocket Loader** | 关 | 会改写入站 JS，SPA 可能白屏 |
| **Auto Minify** | 关 | 对已构建产物无意义，可能破坏代码 |
| **Mirage** | 关 | 图片优化对 API 无用 |
| **WebSockets** | 开 | 部分客户端（Codex 等）需要 |
| **Bot Fight Mode** | 对 `/v1/*` 加 Skip 规则 | 会误杀 SDK / CLI |
| **Under Attack Mode** | 平时关 | 会让所有 API 客户端拿到挑战页 |
| **SSL/TLS 模式** | **Full** | 边缘到 `cloudflared` 已是加密隧道；`cloudflared` 到应用是 Docker 内网明文 HTTP，属预期 |

> 无需为隧道主机名准备源站证书：证书由 Cloudflare 边缘自动签发（Universal SSL）。
> Public Hostname 的 Service Type 选 `HTTP` 是刻意的——容器内网只有应用本身，明文即可。

### 7.3 WAF 限流（建议）

免费版提供 1 条限流规则（付费版更多）：

| 路径 | 阈值建议 |
|---|---|
| `/auth/login`、`/auth/register`、`/auth/send-verify-code` | 每 IP 10 次 / 分钟 |
| `/v1/*` | 每 IP 600 次 / 分钟（按实际业务调整） |

应用内已有服务端兜底限流（Redis 故障时 fail-close），CF 规则是外层加固。

### 7.4 Turnstile（可选，免费）

后台 → **设置** → **安全** → 启用 Turnstile，填入 Site Key / Secret Key。
CSP 已预置 `challenges.cloudflare.com`，无需改配置。

---

## 8. 三个硬限制

### 8.1 源站 100 秒超时（524）

Cloudflare 边缘等待源站**响应头**超过 100 秒即返回 524（Enterprise 才可调整）。
隧道不会绕过这一点，因为流量仍经过边缘。

应对方式：

1. **AI 聊天请求必须开 `stream: true`** —— 首字节很快返回，之后可持续流式输出；
2. 生图等长耗时任务走仓库自带的**异步接口**：`/v1/images/generations/async`（见 `docs/ASYNC_IMAGE_TASKS.md`），先返回 `task_id` 再轮询；
3. 仍有长非流式请求时，把 API 子域改为 **DNS only（灰云）** 直连源站，Web UI 继续走 CF。

### 8.2 上传体积 100MB

免费/Pro 版请求体上限 100MB（Business 200MB，Enterprise 500MB）。
应用本身允许 256MB（`server.max_request_body_size`），超过 CF 限制会直接收到 413。
需要传大图/音频时，只能走灰云直连或升级套餐。

### 8.3 免费版对非 HTML 内容的 ToS 限制

Cloudflare 免费 CDN 的服务条款对视频、大文件等非 HTML 内容有限制。纯 API 流量属于灰区，
商用规模建议使用 Business 套餐或先与 Cloudflare 确认。

---

## 9. 验收清单

```bash
# 1. 外部可达
curl -sI https://api.example.com/health

# 2. SSE 逐块返回（不应憋到最后一次性输出）
curl -N https://api.example.com/v1/chat/completions \
  -H "Authorization: Bearer sk-xxx" \
  -H "Content-Type: application/json" \
  -d '{"model":"your-model","stream":true,"messages":[{"role":"user","content":"hi"}]}'

# 3. 缓存未命中 API
curl -sI https://api.example.com/api/v1/settings/public | grep -i cf-cache-status   # 应为 BYPASS / DYNAMIC

# 4. 上传边界
# 传一个 ~90MB 与 ~110MB 的文件，确认后者返回 413
```

后台侧：

- [ ] 登录日志中的客户端 IP 是真实公网 IP
- [ ] 关闭注册后 `/auth/register` 被拒
- [ ] 管理员合规确认弹窗可正常签署
- [ ] 备份到 R2 成功（如已配置）

---

## 10. 运维注意事项

- **升级镜像**：`docker compose ... pull && docker compose ... up -d`。
  注意 `cloudflared` 同样会被 `pull` 更新；如需固定版本，把 `image` 改成具体 tag。
- **不要使用后台"在线更新"按钮**：它会用官方 release 覆盖运行中的二进制，自建镜像的定制改动会丢失，
  容器重建后才会复原。自建镜像应把 `BuildType` 设为 `source` 或直接不使用该功能。
- **日志**：`cloudflared` 日志里 `ERR` 多为边缘连接抖动，持续出现再排查；
  隧道状态可在 Zero Trust 控制台的 Tunnel 页面查看（Healthy / Degraded）。
- **备份**：隧道配置本身无需备份（托管在 CF 面板），但要记录 `CLOUDFLARE_TUNNEL_TOKEN` 的存放位置。

---

## 11. 常见故障

| 现象 | 排查方向 |
|---|---|
| 502 / 1033 | `cloudflared` 连不上 `sub2api:8080`；确认两者在同一网络、服务名正确、应用已 healthy |
| 524 | 请求超过 100 秒；改用流式或异步接口 |
| 一直 403 | WAF / Bot Fight / Under Attack 拦截；对 `/v1/*` 加 Skip 规则 |
| 登录后立刻掉线 | 会话绑定 IP/UA 不匹配：多为 `server.trusted_proxies` 未覆盖 `cloudflared` 子网，或用了会改写 UA 的中间层 |
| 所有用户 IP 都是同一个 | 未还原真实 IP；确认后台「API Key ACL → 信任反代传递的客户端 IP」设置与 `SERVER_TRUSTED_PROXIES` 子网一致 |
| 静态资源 404 | 缓存规则误命中 HTML；确认 `/assets/*` 之外的路径没有被强缓存 |
