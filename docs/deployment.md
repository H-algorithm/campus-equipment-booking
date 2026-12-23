# 部署与运维

## 部署拓扑

`docker-compose.yml` 定义以下服务：

```text
Internet / Browser
        │
        ▼
      caddy
      ├─ /api/*     ─> api:8000 ─> db:5432
      ├─ /health/*  ─> api:8000
      └─ /*         ─> frontend:80（Nginx + React 静态文件）

一次性任务 migrate：alembic upgrade head
                      python -m app.bootstrap
```

- `db`：PostgreSQL 16，使用命名卷 `postgres-data` 持久化数据。
- `migrate`：等待数据库健康后执行迁移，并尝试创建配置的初始系统管理员；成功后退出。
- `api`：FastAPI/Uvicorn，仅在内部网络暴露 8000 端口。
- `frontend`：多阶段构建生成 React 静态文件，由 Nginx 提供并支持 SPA 路由回退。
- `caddy`：统一入口，压缩响应并反向代理 API、健康检查和前端页面。

后端镜像以非 root 用户运行。FastAPI 为 API 响应统一添加 `X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy` 和 `Permissions-Policy`；前端 Nginx 为静态页面与资源添加同样的安全头，并启用限制外部脚本、外部连接和页面嵌入的 CSP。

## 首次部署

### 1. 准备配置

从示例创建环境文件：

```powershell
Copy-Item .env.example .env
```

至少修改以下项：

- `POSTGRES_PASSWORD`：使用足够长的随机密码。
- `DATABASE_URL`：其中数据库密码必须与 `POSTGRES_PASSWORD` 一致。
- `BOOTSTRAP_ADMIN_EMAIL`、`BOOTSTRAP_ADMIN_PASSWORD`、`BOOTSTRAP_ADMIN_NAME`：配置首个系统管理员；密码至少 12 个字符。
- `ALLOWED_ORIGINS`：填写浏览器实际访问的站点源，多个源使用英文逗号分隔。
- `COOKIE_SECURE`：HTTPS 环境必须为 `true`；仅本地 HTTP 调试时使用 `false`。
- `ENVIRONMENT`：生产环境使用 `production`。
- `SITE_ADDRESS`：本地 HTTP 可使用 `:80`；生产环境填写公开域名，例如 `booking.example.edu`。
- `LOGIN_FAILURE_WINDOW_MINUTES`、`LOGIN_MAX_FAILURES`、`LOGIN_LOCKOUT_MINUTES`：按规范化邮箱限制连续登录失败；默认分别为 `15`、`5`、`15`，应根据学校账号策略和网关限流共同调整。

`.env` 已被 `.gitignore` 排除，不得提交真实密码。仓库中的 `replace-with-...` 和 `change-this...` 都是必须替换的占位值。

### 2. 启动服务

需要 Docker Engine 及 Docker Compose v2：

```powershell
docker compose up --build -d
docker compose ps
docker compose logs migrate
```

默认使用本机 HTTP 映射：

- 站点入口：`http://localhost:8080`
- HTTPS 端口映射：`8443`（会映射到 Caddy 的 443）
- API 健康检查：通过统一入口 `http://localhost:8080/health/ready` 检查；API 容器的 8000 端口不直接映射到宿主机

直接验证入口：

```powershell
Invoke-RestMethod http://localhost:8080/health/live
Invoke-RestMethod http://localhost:8080/health/ready
```

`/health/ready` 会实际查询数据库；数据库不可用时返回 `503`，而不是继续把实例标记为就绪。

若本机 8080 或 8443 已被占用，可在 `.env` 修改 `CADDY_HTTP_PORT` 和 `CADDY_HTTPS_PORT`。

### 3. 生产 HTTPS

Caddy 会根据 `SITE_ADDRESS` 请求并续期证书。生产部署通常需要：

- 将域名解析到服务器。
- 将 `SITE_ADDRESS` 设置为公开域名。
- 将 Compose 端口映射调整为公网 80 和 443（例如设置 `CADDY_HTTP_PORT=80`、`CADDY_HTTPS_PORT=443`）。
- 将 `ALLOWED_ORIGINS` 设置为相同的 `https://` 站点地址。
- 设置 `COOKIE_SECURE=true` 和 `ENVIRONMENT=production`。
- 确认防火墙、云安全组和校园网络策略允许所需端口流量。

### 4. 初始管理员与后续维护

`migrate` 每次启动都可以安全执行：

- `alembic upgrade head` 是幂等的。
- `app.bootstrap` 发现邮箱已存在时不会重复创建或修改账号。

首次管理员确认可以登录后，建议从 `.env` 移除 `BOOTSTRAP_ADMIN_*` 三个变量。后续用户由系统管理员在页面中创建和分配角色。

## 数据与升级

- PostgreSQL 数据保存在命名卷 `postgres-data` 中；升级前应先使用 `pg_dump` 备份。
- Caddy 证书与配置数据分别保存在 `caddy-data`、`caddy-config`。
- 更新代码后执行 `docker compose up --build -d`，`migrate` 会先完成数据库迁移，再启动新 API。
- 不要使用 `docker compose down -v`，该命令会删除命名卷及其中数据。

## 网络与安全要点

- 生产环境只通过 HTTPS 入口提供服务，数据库和内部服务不直接映射公网端口。
- `ALLOWED_ORIGINS` 必须与浏览器看到的协议、域名和端口完全一致，否则登录和写操作会因来源校验失败而返回 `403`。
- Cookie 默认启用 `SameSite=Lax` 和可选 `Secure`，生产环境不得关闭 `COOKIE_SECURE`。
- 初始管理员密码和数据库密码不得复用，也不得写入镜像、Compose 文件或版本库。
- 应用已内置按规范化邮箱计的登录失败限制：失败窗口内达到上限后会在锁定期间返回 `429` 和 `Retry-After`，成功登录会清除失败记录。未知邮箱同样受限制，避免通过错误响应差异探测账号。
- 邮箱级限制不能替代 IP/全局限流，也不能阻止攻击者使用大量随机邮箱占用数据库；面向公网部署前仍应在网关或 WAF 层补充访问控制、IP/全局限流、集中式日志与密钥托管，并配置备份和监控策略。

## 本地占位配置说明

`.env.example` 中的账号、密码、数据库名和站点地址均为本地示例值，不是可直接用于生产的秘密。本地 HTTP 示例虽然设置 `COOKIE_SECURE=false`，生产环境必须改为 `true`。

## 配置验证状态

当前仓库交付时所在的 Windows 工作站未安装 Docker 和 Caddy。因此：

- Dockerfile、`docker-compose.yml` 与 `Caddyfile` 已按配置内容做静态检查。
- 尚未在本机执行 `docker compose up`、容器健康检查或 Caddy 反向代理链路测试。
- 首次真实部署前，应在可用的预发布环境执行启动、迁移、登录、预约和管理员操作冒烟测试，并查看 `docker compose ps` 与各服务日志。

应用本体的后端、前端和 Playwright 测试不依赖 Docker，可直接在本机运行，结果记录见 [testing.md](testing.md)。

## CI

`.github/workflows/ci.yml` 在推送到 `main`、`feat/**` 以及创建 Pull Request 时触发，分别运行：

- 后端 PostgreSQL 集成测试与静态检查。
- 前端 OpenAPI 类型漂移检查、静态检查、单元测试与构建。
- Playwright Chromium 端到端测试。

该工作流文件只代表 CI 配置；实际远端执行状态需要在首次推送后的 GitHub Actions 页面确认。
