# v1.0.0 发布说明

发布日期：2026-12-23

## 发布概述

首个可演示、可测试的完整版本，覆盖校园共享设备从检索、预约、审批、借出到归还的完整流程，并提供维护窗口、用户与设备管理、角色权限、会话安全和审计追踪。

## 新增能力

- 设备目录：搜索、筛选、查看详情和检查指定时段可用性。
- 预约流程：提交、取消、批准、拒绝、借出与归还，以及完整的预约冲突检查。
- 维护管理：为受管设备创建、编辑和删除维护窗口。
- 后台管理：用户创建与维护、密码重置、会话撤销、设备归档与恢复、设备管理员分配。
- 审计日志：分页和筛选查看认证、用户、设备、维护与预约操作。
- 前端体验：基于角色的路由与导航、桌面与窄屏布局、统一问题提示和 OpenAPI 生成类型。

## 安全与可靠性加固

- 登录失败按规范化邮箱计数；窗口内达到上限后返回 `429` 和 `Retry-After`，成功登录后清除记录。
- API 与静态页面统一补充 `X-Content-Type-Options`、`X-Frame-Options`、`Referrer-Policy` 和 `Permissions-Policy`，前端 Nginx 启用严格 CSP。
- `/health/ready` 在数据库不可用时返回 `503 application/problem+json`。
- 参数校验、业务错误、限流和服务不可用响应统一使用问题详情格式。
- 写操作异常时回滚事务，避免部分写入。
- 后端新增登录失败表与索引迁移，支持完整升级、降级和再次升级检查。

## 自动化与质量门槛

- 后端使用 Ruff、mypy、pytest 和覆盖率门槛；覆盖 API、认证、权限、预约状态机、并发锁、登录锁定、健康检查与事务回滚。
- 前端使用 ESLint、TypeScript、Vitest/V8 coverage 和 Vite 构建，并配置行、语句、函数与分支覆盖率门槛。
- Playwright E2E 覆盖管理员创建用户和设备、分配管理员、普通成员预约、设备管理员审批/借出/归还、审计复核和窄屏布局。
- Playwright 使用明确标记为“合成测试”的数据，并在启用 `CAPTURE_SCREENSHOTS=1` 时生成仓库文档截图。
- GitHub Actions 配置后端 PostgreSQL 并发测试、前端类型漂移检查、覆盖率、构建和 Playwright E2E。
- 数据库迁移在临时 SQLite 上完成 `upgrade head`、`downgrade base`、再次 `upgrade head` 验证。

## 文档与交付物

- `README.md`：项目概述、架构、本地启动、测试、部署入口与已知限制。
- `docs/features.md`：角色权限和业务规则。
- `docs/testing.md`：测试分层、PostgreSQL 并发测试、迁移、E2E 与截图说明。
- `docs/deployment.md`：Docker Compose、Caddy、HTTPS、备份与安全配置边界。
- `docs/pilot-testing.md`：3～5 人试运行任务、隐私说明、反馈和验收模板。
- `docs/screenshots/`：由真实 Playwright 运行生成的 6 张合成数据截图。

## 验证记录

以下结果来自 v1.0.0 提交前在同一工作树上的完整复验：

| 范围 | 命令/检查 | 结果 |
| --- | --- | --- |
| 后端静态检查 | `ruff check .` | 通过 |
| 后端类型检查 | `mypy app` | 通过，21 个源文件无问题 |
| 后端测试与覆盖率 | `pytest --cov=app --cov-report=term-missing` | 25 passed、1 skipped，总覆盖率 90.52%，达到 85% 门槛 |
| 数据库迁移 | 临时 SQLite 上执行 upgrade → downgrade → upgrade | 两次迁移与完整降级/再升级均通过，临时库已删除 |
| 前端 API 类型 | `npm run generate:api` 后检查生成文件差异 | 无意外漂移 |
| 前端静态与类型检查 | `npm run lint`、`npm run typecheck` | 通过 |
| 前端单元测试与覆盖率 | `npm run test:coverage` | 12 passed；语句/行 42.14%、分支 69.4%、函数 49.28%，均达到门槛 |
| 前端生产构建 | `npm run build` | 通过 |
| 生产依赖审计 | `npm audit --omit=dev` | 0 vulnerabilities |
| 端到端测试 | `CAPTURE_SCREENSHOTS=1 npm run test:e2e` | 2 passed，6 张截图已重新生成并确认可读取 |
| 容器与代理 | `docker`、`caddy` 可用性及配置静态检查 | 本机未安装 Docker/Caddy，仅完成静态检查，未实际启动 |

本地后端测试中的 1 项跳过项是依赖 PostgreSQL 的并发行锁测试；CI 工作流配置了 PostgreSQL 16 服务来执行该项，但工作流尚未在远端 GitHub Actions 上实际运行验证。

## 已知限制

- 登录失败限制以邮箱为维度，不替代网关或 WAF 层的 IP 与全局限流。
- 当前不包含统一身份认证、邮件通知或即时消息推送。
- 生产并发一致性依赖 PostgreSQL 行锁，SQLite 仅用于本地开发和自动测试。
- 3～5 人真人试运行尚未执行；该计划只提供任务和记录模板。
- 当前交付环境未安装 Docker 和 Caddy，容器构建、Compose 编排及代理链路只完成了静态配置检查，尚未实际启动。

## 升级与部署注意事项

- 首次正式部署前必须在预发布环境执行 `docker compose up --build -d`，检查 `migrate`、`api`、`frontend`、`caddy` 日志和 `/health/ready`。
- 必须替换 `.env.example` 中的数据库密码、初始管理员密码、站点地址与来源列表。
- HTTPS 环境必须设置 `COOKIE_SECURE=true` 和 `ENVIRONMENT=production`。
- 升级前备份 PostgreSQL；不要使用 `docker compose down -v` 删除持久化卷。
- GitHub Actions 工作流需要首次推送到远端后确认实际执行结果。
