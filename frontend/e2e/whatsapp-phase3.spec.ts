import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { APIRequestContext, Page } from "@playwright/test";
import { test, expect, request } from "./fixtures";

const BASE_API = "http://127.0.0.1:8000/api/v1/";
const WEBHOOK_URL = "http://127.0.0.1:8000/whatsapp/webhook/";
const WA_APP_SECRET = process.env.WA_APP_SECRET || "dev-wa-app-secret";
const SCREENSHOT_DIR = path.resolve(process.cwd(), "../docs/evidence/whatsapp");

interface FakeOutboxEntry {
  event_type: string;
  body: string;
  body_params?: string[];
  created_at?: string;
}

async function loginApi(
  email: string,
  password: string
): Promise<{
  ctx: APIRequestContext;
  token: string;
  tenantId: string;
  userObj: Record<string, unknown>;
}> {
  const apiCtx = await request.newContext({ baseURL: BASE_API });
  const res = await apiCtx.post("auth/login/", { data: { email, password } });
  expect(res.ok()).toBeTruthy();
  const data = (await res.json()) as {
    access: string;
    user: { id: string; memberships?: Array<{ id?: string; tenant_id?: string }> };
    memberships?: Array<{ id?: string; tenant_id?: string }>;
    tenants?: Array<{ id: string }>;
  };
  const tenantId =
    data.user?.memberships?.[0]?.tenant_id ||
    data.memberships?.[0]?.tenant_id ||
    data.tenants?.[0]?.id ||
    "";

  const headers: Record<string, string> = {
    Authorization: `Bearer ${data.access}`,
  };
  if (tenantId) {
    headers["X-Tenant-ID"] = tenantId;
  }
  const authed = await request.newContext({ baseURL: BASE_API, extraHTTPHeaders: headers });
  await apiCtx.dispose();
  return { ctx: authed, token: data.access, tenantId, userObj: data.user };
}

async function loginUi(page: Page, email: string, password: string): Promise<void> {
  await page.goto("/login");
  await page.locator('input[type="email"]').fill(email);
  await page.locator('input[type="password"]').fill(password);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL((u) => !u.pathname.includes("/login"), { timeout: 15000 });
}

function signWebhookBody(rawBody: string): string {
  const digest = crypto.createHmac("sha256", WA_APP_SECRET).update(rawBody, "utf8").digest("hex");
  return `sha256=${digest}`;
}

async function pollOutbox(
  ownerCtx: APIRequestContext,
  predicate: (entry: FakeOutboxEntry) => boolean,
  timeoutMs = 15000,
  minIndex = 0
): Promise<FakeOutboxEntry> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const res = await ownerCtx.get("whatsapp/fake-outbox/");
    if (res.ok()) {
      const json = (await res.json()) as { messages?: FakeOutboxEntry[] };
      const msgs = (json.messages || []).slice(minIndex);
      const found = [...msgs].reverse().find(predicate);
      if (found) return found;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error("Timed out waiting for expected message in FakeWhatsAppClient outbox.");
}

test.describe
  .serial("WhatsApp Ordering Phase 3 E2E (Signed Webhook -> Order -> Rider Code -> Demo Receipt)", () => {
  let ownerCtx: APIRequestContext;
  let adminCtx: APIRequestContext;
  const syntheticPhone = `9199${String(Date.now()).slice(-8)}`;
  const createdCustomerIds: string[] = [];

  let trackToken = "";
  let orderNumber = "";
  let orderId = "";
  let deliveryCode = "";

  test.beforeAll(async () => {
    fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
    const ownerAuth = await loginApi("owner@spicegarden.com", "Password123!");
    ownerCtx = ownerAuth.ctx;
    const adminAuth = await loginApi("admin@fusionengine.in", "AdminPassword123!");
    adminCtx = adminAuth.ctx;

    await ownerCtx.patch("whatsapp/config/", {
      data: {
        is_enabled: true,
        delivery_enabled: true,
        takeaway_enabled: true,
        allow_cod: true,
        auto_accept: false,
        delivery_fee_paise: 3000,
        min_order_paise: 5000,
        max_open_orders_per_customer: 10,
        max_orders_per_day: 20,
      },
    });
  });

  test.afterAll(async () => {
    for (const cid of createdCustomerIds) {
      await ownerCtx.post(`whatsapp/customers/${cid}/remove-data/`).catch(() => null);
    }
    if (ownerCtx) await ownerCtx.dispose();
    if (adminCtx) await adminCtx.dispose();
  });

  test("1. Signed webhook ORDER SPICE01 issues /w/<token>, customer places Delivery order, receipt locked before pay", async ({
    browser,
  }) => {
    // 1. Capture current outbox length before posting webhook so we never match stale prior-run messages
    const beforeOutboxRes = await ownerCtx.get("whatsapp/fake-outbox/");
    const beforeOutboxCount = beforeOutboxRes.ok()
      ? (((await beforeOutboxRes.json()) as { messages?: FakeOutboxEntry[] }).messages?.length ?? 0)
      : 0;

    const msgId = `wamid.e2e.${Date.now()}`;
    const webhookPayload = JSON.stringify({
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              value: {
                messages: [
                  {
                    id: msgId,
                    from: syntheticPhone,
                    type: "text",
                    text: { body: "ORDER SPICE01" },
                  },
                ],
              },
            },
          ],
        },
      ],
    });
    const hookCtx = await request.newContext();
    const hookRes = await hookCtx.post(WEBHOOK_URL, {
      data: webhookPayload,
      headers: {
        "Content-Type": "application/json",
        "X-Hub-Signature-256": signWebhookBody(webhookPayload),
      },
    });
    expect(hookRes.status()).toBe(200);
    await hookCtx.dispose();

    const linkMsg = await pollOutbox(
      ownerCtx,
      (m) => m.event_type === "MENU_LINK" && m.body.includes("/w/"),
      15000,
      beforeOutboxCount
    );
    const tokenMatch = linkMsg.body.match(/\/w\/([A-Za-z0-9_-]+)/);
    expect(tokenMatch).toBeTruthy();
    const menuToken = tokenMatch![1];

    const guestCtx = await browser.newContext({ viewport: { width: 412, height: 915 } });
    const guestPage = await guestCtx.newPage();
    await guestPage.goto(`/w/${menuToken}`);
    await guestPage.getByTestId("wa-delivery-address").fill("24 Indiranagar 100ft Rd, Bengaluru");
    const firstAdd = guestPage.locator('[data-testid^="wa-add-"]').first();
    await firstAdd.waitFor({ state: "visible", timeout: 10000 });
    await guestPage.screenshot({
      path: path.join(SCREENSHOT_DIR, "01-whatsapp-menu.png"),
      fullPage: true,
    });
    await firstAdd.click();
    const [orderResp] = await Promise.all([
      guestPage.waitForResponse(
        (r) =>
          r.url().includes("/whatsapp/sessions/") &&
          r.url().includes("/order/") &&
          r.status() === 201
      ),
      guestPage.getByTestId("wa-place-order-btn").click(),
    ]);
    const orderCreatedJson = (await orderResp.json()) as {
      order_id: string;
      order_number: string;
      tracking_token: string;
    };
    orderId = orderCreatedJson.order_id;
    orderNumber = orderCreatedJson.order_number;
    trackToken = orderCreatedJson.tracking_token;

    await guestPage.waitForURL(/\/w\/o\/[A-Za-z0-9_-]+/, { timeout: 15000 });
    await expect(guestPage.getByTestId("wa-receipt-locked")).toBeVisible();
    await expect(guestPage.getByTestId("wa-receipt-locked")).not.toContainText("whatsapp.");
    await guestPage.screenshot({
      path: path.join(SCREENSHOT_DIR, "02-tracker-before-payment.png"),
      fullPage: true,
    });

    const anonCheck = await request.newContext({ baseURL: BASE_API });
    const lockedRes = await anonCheck.get(`whatsapp/orders/${trackToken}/receipt/`);
    expect(lockedRes.status()).toBe(403);
    await anonCheck.dispose();

    const custListRes = await ownerCtx.get("whatsapp/customers/");
    if (custListRes.ok()) {
      const custRows = (await custListRes.json()) as Array<{ id: string }>;
      if (custRows.length > 0) createdCustomerIds.push(custRows[0].id);
    }

    await guestCtx.close();
  });

  test("2. Staff accepts pending WhatsApp order on Live Orders and checks Settings", async ({
    browser,
  }) => {
    expect(trackToken).toBeTruthy();
    const staffCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const staffPage = await staffCtx.newPage();
    await loginUi(staffPage, "owner@spicegarden.com", "Password123!");

    await staffPage.goto("/orders");
    const waBadge = staffPage.getByTestId(`wa-badge-${orderNumber}`);
    await waBadge.waitFor({ state: "visible", timeout: 10000 });
    await staffPage.screenshot({
      path: path.join(SCREENSHOT_DIR, "03-live-orders-whatsapp.png"),
      fullPage: true,
    });

    const card = staffPage.locator("div", { has: waBadge }).filter({ hasText: "Accept" }).first();
    await Promise.all([
      staffPage.waitForResponse((r) => r.url().includes(`/orders/${orderId}/approve/`) && r.ok()),
      card.getByRole("button", { name: "Accept" }).first().click(),
    ]);

    await staffPage.goto("/settings/whatsapp");
    await staffPage
      .getByRole("button", { name: "Save" })
      .waitFor({ state: "visible", timeout: 10000 });
    await staffPage.screenshot({
      path: path.join(SCREENSHOT_DIR, "04-whatsapp-settings.png"),
      fullPage: true,
    });

    await staffCtx.close();
  });

  test("3. Rider starts delivery and receives 4-digit code in FakeWhatsAppClient outbox", async () => {
    expect(orderId).toBeTruthy();
    expect(orderNumber).toBeTruthy();

    const ridersRes = await ownerCtx.get("orders/delivery-riders/");
    expect(ridersRes.ok()).toBeTruthy();
    const riders = (await ridersRes.json()) as Array<{ id: string }>;
    if (riders.length > 0) {
      await ownerCtx.post(`orders/${orderId}/assign-rider/`, {
        data: { rider_id: riders[0].id },
      });
    }
    const startRes = await ownerCtx.post(`orders/${orderId}/start-delivery/`, { data: {} });
    expect(startRes.ok()).toBeTruthy();

    const ofdMsg = await pollOutbox(
      ownerCtx,
      (m) =>
        m.event_type === "OUT_FOR_DELIVERY" &&
        Array.isArray(m.body_params) &&
        m.body_params.includes(orderNumber)
    );
    deliveryCode = ofdMsg.body_params![3];
    expect(deliveryCode).toMatch(/^\d{4}$/);
  });

  test("4. Rider enters 4-digit code on /delivery to complete delivery", async ({ browser }) => {
    expect(orderId).toBeTruthy();
    expect(orderNumber).toBeTruthy();
    expect(deliveryCode).toMatch(/^\d{4}$/);

    const staffCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const staffPage = await staffCtx.newPage();
    await loginUi(staffPage, "owner@spicegarden.com", "Password123!");
    await staffPage.goto("/delivery");
    const codeInput = staffPage.getByTestId(`delivery-code-input-${orderNumber}`);
    await codeInput.waitFor({ state: "visible", timeout: 10000 });
    await codeInput.fill(deliveryCode);
    await Promise.all([
      staffPage.waitForResponse(
        (r) => r.url().includes(`/orders/${orderId}/complete-delivery/`) && r.ok()
      ),
      staffPage.getByTestId(`mark-delivered-btn-${orderNumber}`).click(),
    ]);
    await staffPage.screenshot({
      path: path.join(SCREENSHOT_DIR, "05-delivery-complete.png"),
      fullPage: true,
    });

    await staffCtx.close();
  });

  test("5. Settle unlocks DEMO RECEIPT on tracker", async ({ browser }) => {
    expect(orderId).toBeTruthy();
    expect(trackToken).toBeTruthy();

    const settleRes = await ownerCtx.post(`orders/billing/order/${orderId}/settle/`, {
      data: { payment_method: "CASH" },
    });
    expect(settleRes.ok()).toBeTruthy();

    const guestCtx = await browser.newContext({ viewport: { width: 412, height: 915 } });
    const guestPage = await guestCtx.newPage();
    await guestPage.goto(`/w/o/${trackToken}`);
    await expect(guestPage.getByTestId("wa-demo-receipt")).toBeVisible({ timeout: 10000 });
    await expect(guestPage.getByTestId("wa-demo-receipt")).toContainText(
      "DEMO RECEIPT - NOT A TAX INVOICE"
    );
    await guestPage.screenshot({
      path: path.join(SCREENSHOT_DIR, "06-tracker-paid-demo-receipt.png"),
      fullPage: true,
    });
    await guestCtx.close();
  });

  test("6. Platform Admin inspects WhatsApp Health", async ({ browser }) => {
    const adminPageCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const adminPage = await adminPageCtx.newPage();
    await loginUi(adminPage, "admin@fusionengine.in", "AdminPassword123!");
    await adminPage.goto("/admin/whatsapp-health");
    await expect(adminPage.getByText(/Outbound Messages/i)).toBeVisible({ timeout: 10000 });
    await adminPage.screenshot({
      path: path.join(SCREENSHOT_DIR, "07-platform-whatsapp-health.png"),
      fullPage: true,
    });
    await adminPageCtx.close();
  });
});
