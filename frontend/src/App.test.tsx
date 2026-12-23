import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  makeAvailability,
  makeEquipment,
  makeReservation,
  makeUser,
} from "./test/fixtures";
import {
  jsonResponse,
  mockFetch,
  problemResponse,
  renderApp,
  type MockRequest,
} from "./test/utils";

afterEach(() => {
  vi.unstubAllGlobals();
});

function isPath(request: MockRequest, path: string): boolean {
  return request.url.pathname === path;
}

describe("认证与角色路由", () => {
  it("未登录时跳转到登录页", async () => {
    mockFetch((request) => {
      if (request.method === "GET" && isPath(request, "/api/v1/auth/me")) {
        return problemResponse(401, "Unauthorized", "请先登录。");
      }
      throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    renderApp("/reservations");

    expect(
      await screen.findByRole("heading", { name: "登录预约系统" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "登录账号" })).toBeInTheDocument();
  });

  it("普通成员看不到管理入口，访问管理路由会被重定向", async () => {
    const member = makeUser("member");
    mockFetch((request) => {
      if (request.method === "GET" && isPath(request, "/api/v1/auth/me")) {
        return jsonResponse(member);
      }
      if (request.method === "GET" && isPath(request, "/api/v1/equipment")) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    renderApp("/admin/users");

    expect(
      await screen.findByRole("heading", { name: "设备目录" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "设备目录" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "我的预约" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "用户管理" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "预约管理" })).not.toBeInTheDocument();
  });

  it("设备管理员看到运营入口，但不能进入系统管理页", async () => {
    const manager = makeUser("equipment_manager");
    mockFetch((request) => {
      if (request.method === "GET" && isPath(request, "/api/v1/auth/me")) {
        return jsonResponse(manager);
      }
      if (request.method === "GET" && isPath(request, "/api/v1/equipment")) {
        return jsonResponse([]);
      }
      throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    renderApp("/admin/users");

    expect(
      await screen.findByRole("heading", { name: "设备目录" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "预约管理" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "维护安排" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "用户管理" })).not.toBeInTheDocument();
  });

  it("系统管理员可以进入用户管理页并看到完整导航", async () => {
    const admin = makeUser("admin");
    mockFetch((request) => {
      if (request.method === "GET" && isPath(request, "/api/v1/auth/me")) {
        return jsonResponse(admin);
      }
      if (request.method === "GET" && isPath(request, "/api/v1/users")) {
        return jsonResponse({ items: [], total: 0, page: 1, page_size: 25 });
      }
      throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    renderApp("/admin/users");

    expect(
      await screen.findByRole("heading", { name: "用户管理" }),
    ).toBeInTheDocument();
    for (const label of [
      "设备目录",
      "我的预约",
      "预约管理",
      "维护安排",
      "用户管理",
      "设备管理",
      "审计日志",
    ]) {
      expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
    }
  });
});

describe("成员预约流程", () => {
  it("成员可以浏览设备、检查时段并提交预约", async () => {
    const member = makeUser("member");
    const equipment = makeEquipment();
    const reservation = makeReservation(member);
    let submittedBody: unknown;

    mockFetch((request) => {
      if (request.method === "GET" && isPath(request, "/api/v1/auth/me")) {
        return jsonResponse(member);
      }
      if (request.method === "GET" && isPath(request, "/api/v1/equipment")) {
        return jsonResponse([equipment]);
      }
      if (
        request.method === "GET" &&
        isPath(request, `/api/v1/equipment/${equipment.id}/availability`)
      ) {
        return jsonResponse(makeAvailability());
      }
      if (
        request.method === "POST" &&
        isPath(request, "/api/v1/reservations")
      ) {
        submittedBody = request.body;
        return jsonResponse(reservation, 201);
      }
      throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    const user = userEvent.setup();
    renderApp("/equipment");

    expect(
      await screen.findByRole("heading", { name: equipment.name }),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: `预约 ${equipment.name}` }),
    );

    const dialog = await screen.findByRole("dialog", {
      name: `预约 ${equipment.name}`,
    });
    await user.type(
      within(dialog).getByLabelText("预约用途"),
      "课程项目拍摄",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "检查时段可用性" }),
    );
    expect(
      await within(dialog).findByText("所选时段可以预约"),
    ).toBeInTheDocument();

    await user.click(
      within(dialog).getByRole("button", { name: "提交预约申请" }),
    );

    expect(
      await screen.findByText(
        `已提交“${equipment.name}”的预约申请，可在“我的预约”中查看审批进度。`,
      ),
    ).toBeInTheDocument();
    expect(submittedBody).toMatchObject({
      equipment_id: equipment.id,
      purpose: "课程项目拍摄",
    });
    expect(
      (submittedBody as { starts_at: string; ends_at: string }).starts_at,
    ).toMatch(/Z$/);
    expect(
      (submittedBody as { starts_at: string; ends_at: string }).ends_at,
    ).toMatch(/Z$/);
  });

  it("提交时发生预约冲突会显示服务端错误", async () => {
    const member = makeUser("member");
    const equipment = makeEquipment();

    mockFetch((request) => {
      if (request.method === "GET" && isPath(request, "/api/v1/auth/me")) {
        return jsonResponse(member);
      }
      if (request.method === "GET" && isPath(request, "/api/v1/equipment")) {
        return jsonResponse([equipment]);
      }
      if (
        request.method === "GET" &&
        isPath(request, `/api/v1/equipment/${equipment.id}/availability`)
      ) {
        return jsonResponse(makeAvailability());
      }
      if (
        request.method === "POST" &&
        isPath(request, "/api/v1/reservations")
      ) {
        return problemResponse(
          409,
          "预约冲突",
          "所选时段刚刚被另一笔有效预约占用，请重新检查。",
        );
      }
      throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    const user = userEvent.setup();
    renderApp("/equipment");

    await user.click(
      await screen.findByRole("button", { name: `预约 ${equipment.name}` }),
    );
    const dialog = await screen.findByRole("dialog");
    await user.type(
      within(dialog).getByLabelText("预约用途"),
      "课程项目拍摄",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "检查时段可用性" }),
    );
    await within(dialog).findByText("所选时段可以预约");
    await user.click(
      within(dialog).getByRole("button", { name: "提交预约申请" }),
    );

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "所选时段刚刚被另一笔有效预约占用，请重新检查。",
    );
  });
});

interface ActionCase {
  action: "approve" | "reject";
  label: "批准预约" | "拒绝预约";
  noteLabel: "审批备注（可选）" | "拒绝说明（可选）";
}

describe("设备管理员审批", () => {
  it.each<ActionCase>([
    { action: "approve", label: "批准预约", noteLabel: "审批备注（可选）" },
    { action: "reject", label: "拒绝预约", noteLabel: "拒绝说明（可选）" },
  ])("管理员可以$label并填写说明", async ({ action, label, noteLabel }) => {
    const manager = makeUser("equipment_manager");
    const member = makeUser("member");
    const reservation = makeReservation(member, manager);
    let transitionRequest: MockRequest | undefined;

    mockFetch((request) => {
      if (request.method === "GET" && isPath(request, "/api/v1/auth/me")) {
        return jsonResponse(manager);
      }
      if (
        request.method === "GET" &&
        isPath(request, "/api/v1/reservations/manage")
      ) {
        return jsonResponse({
          items: [reservation],
          total: 1,
          page: 1,
          page_size: 25,
        });
      }
      if (
        request.method === "POST" &&
        isPath(
          request,
          `/api/v1/reservations/${reservation.id}/${action}`,
        )
      ) {
        transitionRequest = request;
        const nextStatus = action === "approve" ? "APPROVED" : "REJECTED";
        return jsonResponse({
          ...reservation,
          status: nextStatus,
          review_note: String((request.body as { note?: string }).note),
        });
      }
      throw new Error(`Unexpected request: ${request.method} ${request.url}`);
    });

    const user = userEvent.setup();
    renderApp("/manage");

    const actionButton = await screen.findByRole("button", { name: label });
    await user.click(actionButton);
    const dialog = await screen.findByRole("dialog", { name: label });
    await user.type(within(dialog).getByLabelText(noteLabel), "合成测试说明");
    await user.click(within(dialog).getByRole("button", { name: label }));

    expect(
      await screen.findByText(`操作“${label}”已完成。`),
    ).toBeInTheDocument();
    expect(transitionRequest?.method).toBe("POST");
    expect(transitionRequest?.body).toEqual({ note: "合成测试说明" });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
