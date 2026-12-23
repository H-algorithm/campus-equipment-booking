import { mkdir } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test, type Page } from "@playwright/test";

const MEMBER_EMAIL = "synthetic-member@example.edu";
const ADMIN_EMAIL = "synthetic-admin@example.edu";
const PASSWORD = "SyntheticE2E!Password123";
const MEMBER_NAME = "合成测试普通成员";
const NEW_MANAGER_NAME = "合成测试新建设备管理员";
const NEW_MANAGER_EMAIL = "synthetic-new-manager@example.edu";
const NEW_EQUIPMENT_NAME = "合成测试新建示波器";
const NEW_ASSET_TAG = "SYNTH-E2E-SCOPE-002";
const PURPOSE = "合成测试课程项目实验测量";
const SCREENSHOTS_DIRECTORY = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../docs/screenshots",
);

function futureLocalInput(daysFromNow: number, hour: number): string {
  const value = new Date();
  value.setDate(value.getDate() + daysFromNow);
  value.setHours(hour, 0, 0, 0);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}T${pad(
    value.getHours(),
  )}:${pad(value.getMinutes())}`;
}

async function logIn(page: Page, email: string): Promise<void> {
  await page.goto("/login");
  await page.getByLabel("邮箱").fill(email);
  await page.getByLabel("密码").fill(PASSWORD);
  await page.getByRole("button", { name: "登录账号" }).click();
  await expect(page).toHaveURL(/\/equipment$/);
}

async function logOut(page: Page): Promise<void> {
  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page).toHaveURL(/\/login$/);
}

async function captureScreenshot(page: Page, filename: string): Promise<void> {
  if (process.env.CAPTURE_SCREENSHOTS !== "1") {
    return;
  }
  await mkdir(SCREENSHOTS_DIRECTORY, { recursive: true });
  await page.screenshot({
    path: join(SCREENSHOTS_DIRECTORY, filename),
    fullPage: true,
    animations: "disabled",
  });
}

function auditEntry(page: Page, action: string) {
  const escapedAction = action.replace(/\./g, "\\.");
  return page.locator("code").filter({
    hasText: new RegExp(`^${escapedAction}$`),
  });
}

test("管理员配置新设备后，成员预约并由新设备管理员完成全流程", async ({ page }) => {
  await logIn(page, ADMIN_EMAIL);

  const navigation = page.getByRole("navigation", { name: "主导航" });
  await expect(navigation.getByRole("link", { name: "用户管理" })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "设备管理" })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "审计日志" })).toBeVisible();

  await navigation.getByRole("link", { name: "用户管理" }).click();
  await expect(page).toHaveURL(/\/admin\/users$/);
  await page.getByRole("button", { name: "创建用户账号" }).click();

  let dialog = page.getByRole("dialog", { name: "创建用户账号" });
  await dialog.getByLabel("姓名").fill(NEW_MANAGER_NAME);
  await dialog.getByLabel("邮箱").fill(NEW_MANAGER_EMAIL);
  await dialog.getByLabel("角色").selectOption("equipment_manager");
  await dialog.getByLabel("初始密码（至少 12 个字符）").fill(PASSWORD);
  await dialog.getByLabel("确认初始密码").fill(PASSWORD);
  await dialog.getByRole("button", { name: "创建用户账号", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("row").filter({ hasText: NEW_MANAGER_EMAIL }),
  ).toBeVisible();
  await captureScreenshot(page, "admin-users.png");

  await navigation.getByRole("link", { name: "设备管理" }).click();
  await expect(page).toHaveURL(/\/admin\/equipment$/);
  await page.getByRole("button", { name: "新建设备" }).click();

  dialog = page.getByRole("dialog", { name: "新建设备" });
  await dialog.getByLabel("设备名称").fill(NEW_EQUIPMENT_NAME);
  await dialog.getByLabel("资产编号").fill(NEW_ASSET_TAG);
  await dialog.getByLabel("设备分类").fill("实验仪器");
  await dialog.getByLabel("存放地点").fill("合成测试实验室");
  await dialog
    .getByLabel("设备说明")
    .fill("仅用于端到端自动化测试的合成示波器记录。");
  await dialog.getByLabel("单次最长借用时间（小时）").fill("8");
  await dialog.getByLabel("可提前预约天数").fill("45");
  await dialog.getByRole("button", { name: "创建设备" }).click();
  await expect(dialog).toBeHidden();

  const equipmentRow = page
    .getByRole("row")
    .filter({ hasText: NEW_EQUIPMENT_NAME });
  await expect(equipmentRow).toContainText(NEW_ASSET_TAG);
  await expect(equipmentRow).toContainText("暂未分配");
  await equipmentRow.getByRole("button", { name: "分配管理员" }).click();

  dialog = page.getByRole("dialog", {
    name: `分配设备管理员：${NEW_EQUIPMENT_NAME}`,
  });
  await dialog
    .getByRole("checkbox", { name: new RegExp(NEW_MANAGER_NAME) })
    .check();
  await dialog.getByRole("button", { name: "保存管理员分配" }).click();
  await expect(dialog).toBeHidden();
  await expect(equipmentRow).toContainText(NEW_MANAGER_NAME);
  await captureScreenshot(page, "admin-equipment.png");

  await navigation.getByRole("link", { name: "审计日志" }).click();
  await expect(page).toHaveURL(/\/admin\/audit$/);
  await expect(auditEntry(page, "user.created")).toBeVisible();
  await expect(auditEntry(page, "equipment.created")).toBeVisible();
  await expect(auditEntry(page, "equipment.managers_assigned")).toBeVisible();
  await logOut(page);

  await logIn(page, MEMBER_EMAIL);

  await expect(navigation.getByRole("link", { name: "我的预约" })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "预约管理" })).toHaveCount(0);
  await expect(navigation.getByRole("link", { name: "用户管理" })).toHaveCount(0);

  const equipmentCard = page
    .getByRole("article")
    .filter({ hasText: NEW_EQUIPMENT_NAME });
  await expect(equipmentCard).toBeVisible();
  await captureScreenshot(page, "equipment-catalog.png");
  await equipmentCard
    .getByRole("button", { name: `预约 ${NEW_EQUIPMENT_NAME}` })
    .click();

  const bookingDialog = page.getByRole("dialog", {
    name: `预约 ${NEW_EQUIPMENT_NAME}`,
  });
  await bookingDialog.getByLabel("开始时间").fill(futureLocalInput(3, 10));
  await bookingDialog.getByLabel("结束时间").fill(futureLocalInput(3, 12));
  await bookingDialog
    .getByRole("button", { name: "检查时段可用性" })
    .click();
  await expect(bookingDialog.getByRole("status")).toHaveText(
    "所选时段可以预约",
  );
  await bookingDialog.getByLabel("预约用途").fill(PURPOSE);
  await captureScreenshot(page, "reservation-dialog.png");
  await bookingDialog
    .getByRole("button", { name: "提交预约申请" })
    .click();

  await expect(page.getByRole("status").filter({ hasText: "已提交" })).toContainText(
    NEW_EQUIPMENT_NAME,
  );
  await navigation.getByRole("link", { name: "我的预约" }).click();
  let reservation = page
    .getByRole("row")
    .filter({ hasText: NEW_EQUIPMENT_NAME });
  await expect(reservation).toContainText(PURPOSE);
  await expect(reservation).toContainText("待审批");
  await logOut(page);

  await logIn(page, NEW_MANAGER_EMAIL);
  await expect(navigation.getByRole("link", { name: "预约管理" })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "维护安排" })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "用户管理" })).toHaveCount(0);
  await expect(navigation.getByRole("link", { name: "设备管理" })).toHaveCount(0);
  await expect(navigation.getByRole("link", { name: "审计日志" })).toHaveCount(0);
  await navigation.getByRole("link", { name: "预约管理" }).click();

  reservation = page
    .getByRole("row")
    .filter({ hasText: NEW_EQUIPMENT_NAME });
  await expect(reservation).toContainText(MEMBER_NAME);
  await expect(reservation).toContainText("待审批");
  await captureScreenshot(page, "manager-reservations.png");
  await reservation.getByRole("button", { name: "批准预约" }).click();

  dialog = page.getByRole("dialog", { name: "批准预约" });
  await dialog.getByLabel("审批备注（可选）").fill("合成测试审批备注");
  await dialog.getByRole("button", { name: "批准预约", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "批准预约" }),
  ).toBeVisible();

  reservation = page
    .getByRole("row")
    .filter({ hasText: NEW_EQUIPMENT_NAME });
  await expect(reservation).toContainText("已批准");
  await reservation.getByRole("button", { name: "办理借出" }).click();
  dialog = page.getByRole("dialog", { name: "办理设备借出" });
  await dialog.getByRole("button", { name: "办理借出", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "办理借出" }),
  ).toBeVisible();

  reservation = page
    .getByRole("row")
    .filter({ hasText: NEW_EQUIPMENT_NAME });
  await expect(reservation).toContainText("使用中");
  await reservation.getByRole("button", { name: "登记归还" }).click();
  dialog = page.getByRole("dialog", { name: "登记设备归还" });
  await dialog.getByRole("button", { name: "登记归还", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "登记归还" }),
  ).toBeVisible();

  reservation = page
    .getByRole("row")
    .filter({ hasText: NEW_EQUIPMENT_NAME });
  await expect(reservation).toContainText("已归还");
  await expect(reservation).toContainText("流程已结束");
  await logOut(page);

  await logIn(page, ADMIN_EMAIL);
  await navigation.getByRole("link", { name: "审计日志" }).click();
  await expect(auditEntry(page, "reservation.created")).toBeVisible();
  await expect(auditEntry(page, "reservation.approve")).toBeVisible();
  await expect(auditEntry(page, "reservation.checkout")).toBeVisible();
  await expect(auditEntry(page, "reservation.return")).toBeVisible();
  await captureScreenshot(page, "admin-audit.png");
});

test("窄屏下管理员导航可横向滚动且页面没有横向溢出", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await logIn(page, ADMIN_EMAIL);

  const navigation = page.getByRole("navigation", { name: "主导航" });
  await expect(navigation).toBeVisible();
  expect(
    await navigation.evaluate(
      (element) => element.scrollWidth > element.clientWidth,
    ),
  ).toBe(true);

  const viewport = await page.locator("html").evaluate((element) => ({
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(viewport.scrollWidth).toBeLessThanOrEqual(viewport.clientWidth + 1);
});
