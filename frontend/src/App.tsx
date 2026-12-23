import { Navigate, Route, Routes, useLocation } from "react-router-dom";

import type { Role } from "./api/types";
import { useAuth } from "./auth/useAuth";
import { AppShell } from "./components/AppShell";
import { LoadingState } from "./components/Feedback";
import { AdminAuditPage } from "./pages/AdminAuditPage";
import { AdminEquipmentPage } from "./pages/AdminEquipmentPage";
import { AdminUsersPage } from "./pages/AdminUsersPage";
import { EquipmentPage } from "./pages/EquipmentPage";
import { LoginPage } from "./pages/LoginPage";
import { MaintenancePage } from "./pages/MaintenancePage";
import { ManageReservationsPage } from "./pages/ManageReservationsPage";
import { MyReservationsPage } from "./pages/MyReservationsPage";
import { NotFoundPage } from "./pages/NotFoundPage";

function ProtectedShell() {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="full-page-state">
        <LoadingState label="正在恢复登录状态…" />
      </div>
    );
  }
  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }
  return <AppShell />;
}

function RoleRoute({
  allowed,
  children,
}: {
  allowed: readonly Role[];
  children: React.ReactNode;
}) {
  const { user } = useAuth();
  if (!user || !allowed.includes(user.role)) {
    return <Navigate to="/equipment" replace />;
  }
  return children;
}

function LoginRoute() {
  const { user, isLoading } = useAuth();
  if (isLoading) {
    return (
      <div className="full-page-state">
        <LoadingState label="正在恢复登录状态…" />
      </div>
    );
  }
  if (user) {
    return <Navigate to="/equipment" replace />;
  }
  return <LoginPage />;
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginRoute />} />
      <Route element={<ProtectedShell />}>
        <Route index element={<Navigate to="/equipment" replace />} />
        <Route path="/equipment" element={<EquipmentPage />} />
        <Route path="/reservations" element={<MyReservationsPage />} />
        <Route
          path="/manage"
          element={
            <RoleRoute allowed={["equipment_manager", "admin"]}>
              <ManageReservationsPage />
            </RoleRoute>
          }
        />
        <Route
          path="/maintenance"
          element={
            <RoleRoute allowed={["equipment_manager", "admin"]}>
              <MaintenancePage />
            </RoleRoute>
          }
        />
        <Route
          path="/admin/users"
          element={
            <RoleRoute allowed={["admin"]}>
              <AdminUsersPage />
            </RoleRoute>
          }
        />
        <Route
          path="/admin/equipment"
          element={
            <RoleRoute allowed={["admin"]}>
              <AdminEquipmentPage />
            </RoleRoute>
          }
        />
        <Route
          path="/admin/audit"
          element={
            <RoleRoute allowed={["admin"]}>
              <AdminAuditPage />
            </RoleRoute>
          }
        />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
