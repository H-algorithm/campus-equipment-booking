# 校园共享设备预约系统

一个面向高校实验室、社团和公共教学空间的共享设备预约系统。系统覆盖设备目录、预约审批、借出归还、维护窗口、角色权限、会话管理和审计日志，采用前后端分离架构，并提供单元测试、端到端测试、Docker Compose 与 GitHub Actions 配置。

## 功能概览

- 设备目录：按名称、资产编号、位置、分类检索共享设备，并检查指定时段是否可用。
- 预约流程：提交申请，经设备管理员批准或拒绝，再办理借出和归还；申请人可在规定状态内取消。
- 冲突检查：预约之间、预约与维护窗口之间均禁止时间重叠，并通过设备行锁串行化同一设备的并发写入。
- 维护管理：为所负责设备创建、编辑和删除维护窗口。
- 后台管理：管理系统用户、重置密码、撤销会话、维护设备和分配设备管理员。
- 审计追踪：记录登录、用户管理、设备变更、维护变更和预约状态流转。
- 登录保护：按规范化邮箱记录失败尝试，窗口内连续失败后返回 `429` 和 `Retry-After`，成功登录会清除失败记录。
- 安全基线：服务端会话、HttpOnly Cookie、CSRF 校验、来源校验、密码哈希、权限校验、会话撤销、安全响应头和严格的 Web 内容安全策略。

## 角色与权限

| 角色 | 标识 | 主要权限 |
| --- | --- | --- |
| 普通成员 | `member` | 查看设备与维护安排、检查可用性、提交和取消自己的预约、查看自己的预约 |
| 设备管理员 | `equipment_manager` | 包含普通成员权限；管理被分配设备上的预约审批、借出、归还和维护窗口 |
| 系统管理员 | `admin` | 包含所有设备管理权限；管理用户、设备、管理员分配、会话和审计日志 |

权限同时在 FastAPI 依赖层和 React 路由层执行；前端隐藏菜单只用于改善体验，真正的访问控制由后端负责。

## 技术架构

```text
Browser
  │
  ├─ React 19 + Vite + TanStack Query + TypeScript
  │      │ /api, /health
  │      ▼
  └─ FastAPI + Pydantic + SQLAlchemy + Alembic
         │
         └─ SQLite（本地/自动测试）或 PostgreSQL（部署/并发测试）
```

容器化部署时，Caddy 将 `frontend` 的静态页面与 `api` 接口统一暴露在同一个站点下；前端容器内部使用 Nginx 提供构建产物和 SPA 回退。

### 目录结构

```text
.
├─ backend/
│  ├─ app/                 FastAPI 应用、模型、服务和路由
│  ├─ migrations/          Alembic 数据库迁移
│  ├─ scripts/             OpenAPI 导出与 E2E 测试服务
│  ├─ tests/               后端 API、业务与并发测试
│  ├─ Dockerfile
│  └─ pyproject.toml
├─ frontend/
│  ├─ e2e/                 Playwright 端到端测试
│  ├─ scripts/             API 类型生成与 E2E 后端启动器
│  ├─ src/                 React 页面、组件、API 客户端与单元测试
│  ├─ Dockerfile
│  ├─ nginx.conf
│  └─ package.json
├─ docs/                   功能、测试、部署说明与 ADR
├─ .github/workflows/ci.yml
├─ Caddyfile
├─ docker-compose.yml
└─ .env.example
```

## 界面预览

| 设备目录 | 预约时段检查 |
| --- | --- |
| ![合成测试设备目录](docs/screenshots/equipment-catalog.png) | ![合成测试预约对话框](docs/screenshots/reservation-dialog.png) |

| 设备管理员预约流程 | 审计日志 |
| --- | --- |
| ![合成测试设备管理员预约流程](docs/screenshots/manager-reservations.png) | ![合成测试审计日志](docs/screenshots/admin-audit.png) |

| 用户管理 | 设备管理 |
| --- | --- |
| ![合成测试用户管理](docs/screenshots/admin-users.png) | ![合成测试设备管理](docs/screenshots/admin-equipment.png) |

截图均由 Playwright 使用明确标记为“合成测试”的数据生成，全部原图位于 [`docs/screenshots/`](docs/screenshots/)。

## 本地运行

### 环境要求

- Python 3.12+
- [uv](https://docs.astral.sh/uv/)
- Node.js 22+ 与 npm
- Git
- 可选：PostgreSQL 16；本地开发也可直接使用 SQLite

### 1. 启动后端

以下命令以 PowerShell 为例，在仓库根目录执行：

```powershell
cd backend
uv sync --frozen
$env:DATABASE_URL = "sqlite+pysqlite:///./campus-booking.db"
$env:ALLOWED_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"
$env:COOKIE_SECURE = "false"
uv run alembic upgrade head

# 首次启动时创建一个系统管理员（密码至少 12 个字符）
$env:BOOTSTRAP_ADMIN_EMAIL = "admin@example.edu"
$env:BOOTSTRAP_ADMIN_PASSWORD = "change-this-to-at-least-12-characters"
$env:BOOTSTRAP_ADMIN_NAME = "校园设备管理员"
uv run python -m app.bootstrap

uv run uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

后端地址为 `http://127.0.0.1:8000`，交互式接口文档位于 `http://127.0.0.1:8000/api/v1/docs`，健康检查位于 `http://127.0.0.1:8000/health/ready`。

本地示例中的密码仅用于说明启动方式，不应作为真实部署凭据。

### 2. 启动前端

打开新的终端，在仓库根目录执行：

```powershell
cd frontend
npm ci
npm run dev
```

访问 `http://localhost:5173`。Vite 会将 `/api` 和 `/health` 代理到 `http://127.0.0.1:8000`。

### 3. 生成前端 API 类型

后端接口模型变化后执行：

```powershell
cd frontend
npm run generate:api
```

该命令先导出 `frontend/openapi.json`，再生成 `frontend/src/api/schema.d.ts`。两个产物均应提交到版本库。

## 测试

```powershell
# 后端静态检查与测试
cd backend
uv run ruff check .
uv run mypy app
uv run pytest --cov=app --cov-report=term-missing

# 前端检查、单元测试、构建与端到端测试
cd ..\frontend
npm run lint
npm run typecheck
npm run test:coverage
npm run build
npx playwright install chromium
npm run test:e2e
```

后端覆盖率门槛为 85%，前端语句/行覆盖率门槛为 40%、函数为 45%、分支为 65%。完整的测试分层、PostgreSQL 并发测试开关、迁移验证、E2E 合成数据和截图采集命令见 [docs/testing.md](docs/testing.md)。

## 容器化部署

仓库提供 `docker-compose.yml` 和 `Caddyfile`，默认由 5 个服务组成：`db`、`migrate`、`api`、`frontend` 和 `caddy`。基本步骤为：

```powershell
Copy-Item .env.example .env
# 编辑 .env，替换数据库密码、管理员密码和站点配置
docker compose up --build -d
```

本地默认入口为 `http://localhost:8080`。生产环境必须更换所有示例密码、启用 HTTPS、将 `COOKIE_SECURE` 设为 `true`，并把 `ALLOWED_ORIGINS` 改为真实的公开站点地址。详细步骤和验证边界见 [docs/deployment.md](docs/deployment.md)。

## 项目文档

- [功能与业务规则](docs/features.md)
- [测试指南](docs/testing.md)
- [部署与运维](docs/deployment.md)
- [v1.0.0 小规模试运行计划](docs/pilot-testing.md)
- [v1.0.0 发布说明](docs/release-notes-v1.0.0.md)
- [ADR 0001：以设备行锁串行化预约写入](docs/adr/0001-equipment-row-lock.md)
- [ADR 0002：使用服务端会话与 CSRF 双提交令牌](docs/adr/0002-server-side-sessions.md)

## 当前验证边界

后端、前端与 Playwright E2E 均可在本机直接运行。当前交付环境的 Windows 工作站没有 Docker 和 Caddy，因此 Dockerfile、Compose 与 Caddyfile 已完成静态检查，但尚未在本机实际启动；首次正式部署前仍需在预发布环境执行容器启动和代理链路冒烟测试。真人参与的 3～5 人试运行也尚未执行，计划与记录模板见 [docs/pilot-testing.md](docs/pilot-testing.md)。

## 已知限制

- 登录失败限制按规范化邮箱计数，不替代网关层的 IP 或全局限流。
- 当前聚焦单校区共享设备目录，不包含统一身份认证、邮件通知或消息推送。
- 生产并发一致性依赖 PostgreSQL 行锁；SQLite 仅适用于本地开发和自动测试。
- 容器与反向代理链路尚未在本次交付环境实际启动，需在预发布环境完成首次冒烟。

## 许可证

本项目采用 [MIT License](LICENSE)。
