import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import { errorMessage } from "../api/client";
import { useAuth } from "../auth/useAuth";

interface LoginLocationState {
  from?: string;
}

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await login({ email: email.trim(), password });
      const state = location.state as LoginLocationState | null;
      const target =
        state?.from && state.from.startsWith("/") && !state.from.startsWith("//")
          ? state.from
          : "/equipment";
      navigate(target, { replace: true });
    } catch (caught) {
      setError(errorMessage(caught));
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-panel" aria-labelledby="login-title">
        <div className="login-panel__brand">
          <span className="brand__mark" aria-hidden="true">
            CE
          </span>
          <span>校园设备预约</span>
        </div>
        <div className="login-panel__intro">
          <p className="eyebrow">共享设备管理</p>
          <h1 id="login-title">登录预约系统</h1>
          <p>查看可用设备、提交预约，并跟踪审批与借还状态。</p>
        </div>
        <form className="form-stack" onSubmit={handleSubmit}>
          {error ? (
            <p className="form-error" role="alert">
              {error}
            </p>
          ) : null}
          <label className="field">
            <span>邮箱</span>
            <input
              type="email"
              name="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="field">
            <span>密码</span>
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          <button className="button button--primary button--full" type="submit" disabled={isSubmitting}>
            {isSubmitting ? "正在登录…" : "登录账号"}
          </button>
        </form>
        <p className="login-panel__hint">
          账号由系统管理员创建。如果无法登录，请联系设备管理部门。
        </p>
      </section>
    </main>
  );
}
