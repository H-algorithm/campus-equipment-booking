import { expect, test, type Page } from "@playwright/test";

const MEMBER_EMAIL = "synthetic-member@example.edu";
const MANAGER_EMAIL = "synthetic-manager@example.edu";
const PASSWORD = "SyntheticE2E!Password123";
const MEMBER_NAME = "合成测试普通成员";
const EQUIPMENT_NAME = "合成测试投影仪";
const PURPOSE = "合成测试课程项目拍摄";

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

async function reservationRow(page: Page) {
  return page.getByRole("row").filter({ hasText: EQUIPMENT_NAME });
}

test("合成成员预约后，设备管理员完成审批、借出与归还", async ({ page }) => {
  await logIn(page, MEMBER_EMAIL);

  const navigation = page.getByRole("navigation", { name: "主导航" });
  await expect(navigation.getByRole("link", { name: "我的预约" })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "预约管理" })).toHaveCount(0);
  await expect(navigation.getByRole("link", { name: "用户管理" })).toHaveCount(0);

  const equipmentCard = page
    .getByRole("article")
    .filter({ hasText: EQUIPMENT_NAME });
  await equipmentCard
    .getByRole("button", { name: `预约 ${EQUIPMENT_NAME}` })
    .click();

  const bookingDialog = page.getByRole("dialog", {
    name: `预约 ${EQUIPMENT_NAME}`,
  });
  await bookingDialog
    .getByLabel("开始时间")
    .fill(futureLocalInput(2, 10));
  await bookingDialog
    .getByLabel("结束时间")
    .fill(futureLocalInput(2, 12));
  await bookingDialog
    .getByRole("button", { name: "检查时段可用性" })
    .click();
  await expect(bookingDialog.getByRole("status")).toHaveText(
    "所选时段可以预约",
  );
  await bookingDialog.getByLabel("预约用途").fill(PURPOSE);
  await bookingDialog
    .getByRole("button", { name: "提交预约申请" })
    .click();

  await expect(page.getByRole("status").filter({ hasText: "已提交" })).toContainText(
    EQUIPMENT_NAME,
  );
  await navigation.getByRole("link", { name: "我的预约" }).click();
  await expect(await reservationRow(page)).toContainText(PURPOSE);
  await expect(await reservationRow(page)).toContainText("待审批");

  await page.getByRole("button", { name: "退出登录" }).click();
  await expect(page).toHaveURL(/\/login$/);

  await logIn(page, MANAGER_EMAIL);
  await expect(navigation.getByRole("link", { name: "预约管理" })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "维护安排" })).toBeVisible();
  await expect(navigation.getByRole("link", { name: "用户管理" })).toHaveCount(0);
  await navigation.getByRole("link", { name: "预约管理" }).click();

  let row = await reservationRow(page);
  await expect(row).toContainText(MEMBER_NAME);
  await expect(row).toContainText("待审批");
  await row.getByRole("button", { name: "批准预约" }).click();

  let dialog = page.getByRole("dialog", { name: "批准预约" });
  await dialog.getByLabel("审批备注（可选）").fill("合成测试审批备注");
  await dialog.getByRole("button", { name: "批准预约", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "批准预约" }),
  ).toBeVisible();

  row = await reservationRow(page);
  await expect(row).toContainText("已批准");
  await row.getByRole("button", { name: "办理借出" }).click();
  dialog = page.getByRole("dialog", { name: "办理设备借出" });
  await dialog.getByRole("button", { name: "办理借出", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "办理借出" }),
  ).toBeVisible();

  row = await reservationRow(page);
  await expect(row).toContainText("使用中");
  await row.getByRole("button", { name: "登记归还" }).click();
  dialog = page.getByRole("dialog", { name: "登记设备归还" });
  await dialog.getByRole("button", { name: "登记归还", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "登记归还" }),
  ).toBeVisible();

  row = await reservationRow(page);
  await expect(row).toContainText("已归还");
  await expect(row).toContainText("流程已结束");
});
