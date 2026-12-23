import { useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";

import { useAuth } from "../auth/useAuth";
import { roleLabels } from "../lib/format";
import type { Role } from "../api/types";

interface NavItem {
  to: string;
  label: string;
  roles: readonly Role[];
}

const NAV_ITEMS: NavItem[] = [
  { to: "/equipment", label: "设备目录", roles: ["member", "equipment_manager", "admin"] },
  { to: "/reservations", label: "我的预约", roles: ["member", "equipment_manager", "admin"] },
  { to: "/manage", label: "预约管理", roles: ["equipment_manager", "admin"] },
  { to: "/maintenance", label: "维护安排", roles: ["equipment_manager", "admin"] },
  { to: "/admin/users", label: "用户管理", roles: ["admin"] },
  { to: "/admin/equipment", label: "设备管理", roles: ["admin"] },
  { to: "/admin/audit", label: "审计日志", roles: ["admin"] },
];

export function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  if (!user) {
    return null;
  }

  async function handleLogout() {
    setIsLoggingOut(true);
    try {
      await logout();
    } catch {
      // The local session is cleared even if the server cannot be reached.
    } finally {
      navigate("/login", { replace: true });
      setIsLoggingOut(false);
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        跳到主要内容
      </a>
      <header className="app-header">
        <div className="app-header__inner">
          <NavLink className="brand" to="/equipment" aria-label="校园共享设备预约首页">
            <span className="brand__mark" aria-hidden="true">
              CE
            </span>
            <span>校园设备预约</span>
          </NavLink>

          <nav className="primary-nav" aria-label="主导航">
            {NAV_ITEMS.filter((item) => item.roles.includes(user.role)).map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `nav-link${isActive ? " nav-link--active" : ""}`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="account-bar">
            <div className="account-bar__identity">
              <span className="account-bar__name">{user.full_name}</span>
              <span className="account-bar__role">{roleLabels[user.role]}</span>
            </div>
            <button
              className="button button--secondary button--compact"
              type="button"
              disabled={isLoggingOut}
              onClick={handleLogout}
            >
              {isLoggingOut ? "正在退出…" : "退出登录"}
            </button>
          </div>
        </div>
      </header>
      <main id="main-content" className="page-container" tabIndex={-1}>
        <Outlet />
      </main>
    </div>
  );
}
