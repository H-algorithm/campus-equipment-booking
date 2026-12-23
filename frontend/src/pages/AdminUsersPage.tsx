import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";

import { api, errorMessage } from "../api/client";
import type { Role, User, UserCreateInput } from "../api/types";
import { ConfirmDialog, Dialog } from "../components/Dialog";
import {
  EmptyState,
  ErrorNotice,
  LoadingState,
  Pagination,
} from "../components/Feedback";
import { PageHeader } from "../components/PageHeader";
import { formatDateTime, roleLabels } from "../lib/format";

const PAGE_SIZE = 25;
const ROLES: Role[] = ["member", "equipment_manager", "admin"];

function UserFormDialog({
  user,
  onClose,
}: {
  user: User | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const isEditing = user !== null;
  const [email, setEmail] = useState(user?.email ?? "");
  const [fullName, setFullName] = useState(user?.full_name ?? "");
  const [role, setRole] = useState<Role>(user?.role ?? "member");
  const [isActive, setIsActive] = useState(user?.is_active ?? true);
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (fullName.trim().length === 0) {
        throw new Error("请填写用户姓名。");
      }
      if (!isEditing) {
        if (!email.trim()) {
          throw new Error("请填写邮箱地址。");
        }
        if (password.length < 12) {
          throw new Error("初始密码至少需要 12 个字符。");
        }
        if (password !== passwordConfirmation) {
          throw new Error("两次输入的密码不一致。");
        }
        const payload: UserCreateInput = {
          email: email.trim(),
          full_name: fullName.trim(),
          role,
          password,
        };
        return api.users.create(payload);
      }
      return api.users.update(user.id, {
        full_name: fullName.trim(),
        role,
        is_active: isActive,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      onClose();
    },
    onError: (error) => setFormError(errorMessage(error)),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    saveMutation.mutate();
  }

  return (
    <Dialog
      title={isEditing ? `编辑用户：${user.full_name}` : "创建用户账号"}
      description={
        isEditing
          ? "修改姓名、角色或启用状态。角色变更会立即撤销该用户的现有会话。"
          : "创建后，用户可以使用邮箱和初始密码登录。"
      }
      onClose={onClose}
      wide
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}
        <div className="form-grid form-grid--two">
          <label className="field">
            <span>姓名</span>
            <input
              type="text"
              maxLength={160}
              required
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
            />
          </label>
          <label className="field">
            <span>邮箱</span>
            <input
              type="email"
              required
              disabled={isEditing}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
        </div>
        <div className="form-grid form-grid--two">
          <label className="field">
            <span>角色</span>
            <select
              value={role}
              onChange={(event) => setRole(event.target.value as Role)}
            >
              {ROLES.map((item) => (
                <option key={item} value={item}>
                  {roleLabels[item]}
                </option>
              ))}
            </select>
          </label>
          {isEditing ? (
            <label className="checkbox-field">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(event) => setIsActive(event.target.checked)}
              />
              <span>账号处于启用状态</span>
            </label>
          ) : null}
        </div>
        {!isEditing ? (
          <div className="form-grid form-grid--two">
            <label className="field">
              <span>初始密码（至少 12 个字符）</span>
              <input
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <label className="field">
              <span>确认初始密码</span>
              <input
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={128}
                required
                value={passwordConfirmation}
                onChange={(event) => setPasswordConfirmation(event.target.value)}
              />
            </label>
          </div>
        ) : null}
        <div className="dialog-actions">
          <button className="button button--secondary" type="button" onClick={onClose}>
            取消
          </button>
          <button
            className="button button--primary"
            type="submit"
            disabled={saveMutation.isPending}
          >
            {saveMutation.isPending
              ? "正在保存…"
              : isEditing
                ? "保存用户信息"
                : "创建用户账号"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

function ResetPasswordDialog({
  user,
  onClose,
  onReset,
}: {
  user: User;
  onClose: () => void;
  onReset: () => void;
}) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [formError, setFormError] = useState<string | null>(null);

  const resetMutation = useMutation({
    mutationFn: async () => {
      if (password.length < 12) {
        throw new Error("新密码至少需要 12 个字符。");
      }
      if (password !== confirmation) {
        throw new Error("两次输入的密码不一致。");
      }
      return api.users.resetPassword(user.id, password);
    },
    onSuccess: onReset,
    onError: (error) => setFormError(errorMessage(error)),
  });

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    resetMutation.mutate();
  }

  return (
    <Dialog
      title={`重置密码：${user.full_name}`}
      description="重置密码后，该用户的所有现有会话都会立即失效。"
      onClose={onClose}
    >
      <form className="form-stack" onSubmit={handleSubmit}>
        {formError ? (
          <p className="form-error" role="alert">
            {formError}
          </p>
        ) : null}
        <label className="field">
          <span>新密码（至少 12 个字符）</span>
          <input
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </label>
        <label className="field">
          <span>确认新密码</span>
          <input
            type="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={128}
            required
            value={confirmation}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </label>
        <div className="dialog-actions">
          <button className="button button--secondary" type="button" onClick={onClose}>
            取消
          </button>
          <button
            className="button button--danger"
            type="submit"
            disabled={resetMutation.isPending}
          >
            {resetMutation.isPending ? "正在重置…" : "重置用户密码"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

export function AdminUsersPage() {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [activeFilter, setActiveFilter] = useState("");
  const [formTarget, setFormTarget] = useState<User | "create" | null>(null);
  const [resetTarget, setResetTarget] = useState<User | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<User | null>(null);
  const [revokeError, setRevokeError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ["users", { page, search, roleFilter, activeFilter }],
    queryFn: () =>
      api.users.list({
        page,
        page_size: PAGE_SIZE,
        search: search.trim() || undefined,
        role: roleFilter ? (roleFilter as Role) : undefined,
        is_active:
          activeFilter === "" ? undefined : activeFilter === "true",
      }),
  });

  const revokeMutation = useMutation({
    mutationFn: (userId: string) => api.users.revokeSessions(userId),
    onSuccess: async () => {
      setRevokeTarget(null);
      setRevokeError(null);
      setSuccessMessage("已撤销该用户的所有登录会话。");
      await queryClient.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (error) => setRevokeError(errorMessage(error)),
  });

  return (
    <>
      <PageHeader
        eyebrow="系统管理"
        title="用户管理"
        description="创建账号、调整角色与启用状态，并管理密码重置和登录会话。"
        actions={
          <button
            className="button button--primary"
            type="button"
            onClick={() => setFormTarget("create")}
          >
            创建用户账号
          </button>
        }
      />
      {successMessage ? (
        <div className="notice notice--success" role="status">
          {successMessage}
        </div>
      ) : null}
      <section className="filter-bar filter-bar--three" aria-label="筛选用户">
        <label className="field field--search">
          <span className="sr-only">搜索用户</span>
          <input
            type="search"
            placeholder="搜索姓名或邮箱"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="field field--compact">
          <span className="sr-only">用户角色</span>
          <select
            value={roleFilter}
            onChange={(event) => {
              setRoleFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">全部角色</option>
            {ROLES.map((role) => (
              <option key={role} value={role}>
                {roleLabels[role]}
              </option>
            ))}
          </select>
        </label>
        <label className="field field--compact">
          <span className="sr-only">账号状态</span>
          <select
            value={activeFilter}
            onChange={(event) => {
              setActiveFilter(event.target.value);
              setPage(1);
            }}
          >
            <option value="">全部状态</option>
            <option value="true">已启用</option>
            <option value="false">已停用</option>
          </select>
        </label>
      </section>

      {usersQuery.isPending ? (
        <LoadingState label="正在加载用户列表…" />
      ) : usersQuery.isError ? (
        <ErrorNotice
          message={errorMessage(usersQuery.error)}
          onRetry={() => usersQuery.refetch()}
        />
      ) : usersQuery.data.items.length === 0 ? (
        <EmptyState title="没有匹配的用户">
          可以调整搜索关键词或筛选条件。
        </EmptyState>
      ) : (
        <>
          <div className="table-wrap">
            <table>
              <caption className="sr-only">用户列表</caption>
              <thead>
                <tr>
                  <th scope="col">姓名</th>
                  <th scope="col">邮箱</th>
                  <th scope="col">角色</th>
                  <th scope="col">状态</th>
                  <th scope="col">创建时间</th>
                  <th scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                {usersQuery.data.items.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.full_name}</strong>
                    </td>
                    <td>{user.email}</td>
                    <td>{roleLabels[user.role]}</td>
                    <td>
                      <span
                        className={`badge ${
                          user.is_active ? "badge--active" : "badge--archived"
                        }`}
                      >
                        {user.is_active ? "已启用" : "已停用"}
                      </span>
                    </td>
                    <td>{formatDateTime(user.created_at)}</td>
                    <td>
                      <div className="row-actions">
                        <button
                          className="button button--secondary button--compact"
                          type="button"
                          onClick={() => setFormTarget(user)}
                        >
                          编辑用户
                        </button>
                        <button
                          className="button button--secondary button--compact"
                          type="button"
                          onClick={() => setResetTarget(user)}
                        >
                          重置密码
                        </button>
                        <button
                          className="button button--danger-outline button--compact"
                          type="button"
                          onClick={() => {
                            setRevokeError(null);
                            setRevokeTarget(user);
                          }}
                        >
                          撤销会话
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination
            page={page}
            pageSize={PAGE_SIZE}
            total={usersQuery.data.total}
            onPageChange={setPage}
          />
        </>
      )}

      {formTarget ? (
        <UserFormDialog
          key={formTarget === "create" ? "create" : formTarget.id}
          user={formTarget === "create" ? null : formTarget}
          onClose={() => setFormTarget(null)}
        />
      ) : null}
      {resetTarget ? (
        <ResetPasswordDialog
          user={resetTarget}
          onClose={() => setResetTarget(null)}
          onReset={async () => {
            setResetTarget(null);
            setSuccessMessage("用户密码已重置，原有会话已失效。");
            await queryClient.invalidateQueries({ queryKey: ["users"] });
          }}
        />
      ) : null}
      {revokeTarget ? (
        <ConfirmDialog
          title="撤销该用户的全部会话？"
          description={`${revokeTarget.full_name} 将立即退出所有已登录设备，需要重新登录。`}
          confirmLabel="确认撤销会话"
          pending={revokeMutation.isPending}
          error={revokeError}
          destructive
          onClose={() => setRevokeTarget(null)}
          onConfirm={() => revokeMutation.mutate(revokeTarget.id)}
        />
      ) : null}
    </>
  );
}
