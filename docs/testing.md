# 测试指南

## 测试分层

| 层级 | 工具 | 覆盖内容 |
| --- | --- | --- |
| 后端静态检查 | Ruff、mypy | 代码风格、常见错误、严格类型检查（含 Pydantic 插件） |
| 后端 API/业务测试 | pytest、FastAPI TestClient、SQLite | 认证、CSRF、权限、设备、维护、预约状态机、用户与审计 |
| 数据库并发测试 | pytest + PostgreSQL | 竞争预约在设备行锁下只有一个事务成功 |
| 前端静态检查 | ESLint、TypeScript | 代码规范、严格类型和配置脚本类型 |
| 前端单元测试 | Vitest、Testing Library | 权限路由、界面行为和格式化工具 |
| 端到端测试 | Playwright + Chromium | 真实浏览器中的成员预约、管理员审批/借出/归还流程 |
| 迁移验证 | Alembic | `upgrade head` 与 `downgrade base` 可完整执行 |

## 环境准备

在仓库根目录执行：

```powershell
cd backend
uv sync --frozen

cd ..\frontend
npm ci
npx playwright install chromium
```

若 Python 虚拟环境不在默认位置，API 生成脚本和 E2E 启动器会按以下顺序查找解释器：

1. 环境变量 `BACKEND_PYTHON`
2. `backend/.venv/Scripts/python.exe`（Windows）
3. `backend/.venv/bin/python`（Linux/macOS）
4. `python`（Windows）或 `python3`（其他平台）

## 后端检查与测试

```powershell
cd backend
uv run ruff check .
uv run mypy app
uv run pytest
```

### PostgreSQL 并发测试

`tests/test_concurrency.py` 验证两个线程同时预约同一设备同一时段时，最终恰好一个创建成功、另一个返回 `409`。该测试模拟 PostgreSQL 行锁；SQLite 会忽略 `FOR UPDATE`，不能替代这项验证。

只有设置以 `postgresql` 开头的 `TEST_DATABASE_URL` 时才会执行该测试；未设置时 pytest 会明确跳过，其他后端测试仍正常执行：

```powershell
$env:TEST_DATABASE_URL = "postgresql+psycopg://campus_test:your_password@127.0.0.1:5432/campus_test"
uv run pytest tests/test_concurrency.py -v
```

警告：该测试会对 `TEST_DATABASE_URL` 指向的数据库执行 `drop_all`、`create_all`，并在结束时再次清理表。必须使用专用、可丢弃的测试数据库，严禁指向开发库或生产库。

### 数据库迁移检查

本地 SQLite 验证完整升降级：

```powershell
$env:DATABASE_URL = "sqlite+pysqlite:///./migration-check.db"
uv run alembic upgrade head
uv run alembic downgrade base
Remove-Item -LiteralPath .\migration-check.db
```

`migration-check.db` 已被 `.gitignore` 排除。不要在有价值的数据库上执行降级。

## 前端检查、单元测试与构建

```powershell
cd frontend
npm run generate:api
npm run lint
npm run typecheck
npm run test
npm run build
```

`npm run generate:api` 会重写 `openapi.json` 和 `src/api/schema.d.ts`。CI 会检查生成前后是否产生差异，以防止后端接口与前端类型不一致。

## 端到端测试

```powershell
cd frontend
npm run test:e2e
```

Playwright 配置会自动启动两个独立进程：

- FastAPI E2E 服务：`http://127.0.0.1:8000`
- Vite 开发服务：`http://127.0.0.1:5173`

### 合成测试数据

E2E 使用临时 SQLite 数据库，仅用于自动化测试。账号、密码、人员姓名和设备均为明确的合成数据，不连接任何真实学校系统，也不使用真实用户信息：

| 用途 | 值 |
| --- | --- |
| 普通成员 | `synthetic-member@example.edu` |
| 设备管理员 | `synthetic-manager@example.edu` |
| 合成密码 | `SyntheticE2E!Password123` |
| 合成设备 | `合成测试投影仪` |
| 合成资产编号 | `SYNTH-E2E-PROJ-001` |

这些凭据只存在于测试启动脚本中，数据库文件位于系统临时目录并在服务退出后清理。

### 测试流程

1. 普通成员登录，确认看不到管理员导航。
2. 检查目标时段可用性并提交预约。
3. 在“我的预约”中确认状态为“待审批”，随后退出。
4. 设备管理员登录，确认只能看到设备运营导航。
5. 依次批准预约、办理借出、登记归还。
6. 确认最终状态为“已归还”，流程结束。

失败时会保留 trace、截图、视频和 Playwright HTML 报告，目录为 `frontend/playwright-report` 与 `frontend/test-results`，均不会提交到 Git。

## CI 配置

`.github/workflows/ci.yml` 包含三个并行任务：

- `backend`：启动 PostgreSQL 16 服务，设置 `TEST_DATABASE_URL`，运行 Ruff、mypy 和全部 pytest（含并发测试）。
- `frontend`：同步后端依赖、生成客户端类型、检查无未提交差异，再运行 lint、typecheck、单元测试和 build。
- `e2e`：安装 Chromium 后运行 Playwright，并在失败时上传报告与测试生成物。

CI 配置已纳入仓库，但本机执行结果不能视为 GitHub Actions 已实际运行；首次推送后应在 Actions 页面确认远端环境结果。
