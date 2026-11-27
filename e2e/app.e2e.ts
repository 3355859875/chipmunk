import { type Browser, type Page, expect, test } from "@playwright/test";
import { join } from "node:path";

// One story, in order, on one fresh server: an admin sets up, builds a
// knowledge base, shares it with a group, and a member and an agent use it.
// SHOTS=1 also saves the screenshots used in the README and docs/.
test.describe.configure({ mode: "serial" });

const SHOTS = !!process.env.SHOTS;
const shotDir = join(import.meta.dirname, "../docs/images");

async function shot(page: Page, name: string) {
  if (!SHOTS) return;
  await page.waitForTimeout(300); // let antd's transitions settle
  await page.screenshot({ path: join(shotDir, `${name}.png`) });
}

let admin: Page;

async function signIn(browser: Browser, username: string, password: string) {
  const page = await browser.newPage();
  await page.goto("/login");
  await page.getByLabel("用户名").fill(username);
  await page.getByLabel("密码").fill(password);
  await page.getByRole("button", { name: "登 录" }).or(page.getByRole("button", { name: "登录" })).click();
  await expect(page.getByText(/你好/)).toBeVisible();
  return page;
}

test("first run: create the admin with the setup code", async ({ browser }) => {
  admin = await browser.newPage();
  await admin.goto("/");
  await expect(admin).toHaveURL(/\/setup$/);
  await shot(admin, "setup");
  await admin.getByLabel("初始化码").fill(process.env.CHIPMUNK_E2E_SETUP_CODE!);
  await admin.getByLabel("用户名").fill("admin");
  await admin.getByLabel("显示名").fill("王管理");
  await admin.getByLabel("密码").fill("admin password 1");
  await admin.getByRole("button", { name: "创建管理员" }).click();
  await expect(admin.getByText("你好，王管理")).toBeVisible();
  await expect(admin.getByRole("menuitem", { name: "审计日志" })).toBeVisible();
});

test("create a knowledge base and write linked notes", async () => {
  await admin.goto("/kbs");
  await admin.getByRole("button", { name: "新建知识库" }).click();
  const dialog = admin.getByRole("dialog");
  await dialog.getByLabel("名称").fill("运维手册");
  await dialog.getByLabel("标识（slug）").fill("ops");
  await dialog.getByLabel("说明").fill("机房巡检、故障处理与值班规范");
  await dialog.getByRole("button", { name: /创\s*建/ }).click();
  await expect(admin).toHaveURL(/\/kb\/ops$/);

  for (const [title, body] of [
    ["逆变器巡检规程", "# 逆变器巡检规程\n\n每周一次，记录温度与告警。异常时按 [[故障处理流程]] 上报，值班安排见 [[值班规范]]。"],
    ["故障处理流程", "# 故障处理流程\n\n1. 确认告警\n2. 隔离设备\n3. 通知值班长，参考 [[逆变器巡检规程]]"],
    ["值班规范", "# 值班规范\n\n7×24 小时轮班，交接时检查 [[逆变器巡检规程]] 的记录。"],
  ]) {
    await admin.getByRole("button", { name: "新建笔记" }).click();
    const editor = admin.getByRole("dialog");
    await editor.getByLabel("Markdown").fill(body!);
    await editor.getByRole("button", { name: /保\s*存/ }).click();
    await expect(admin.getByRole("heading", { name: title })).toBeVisible();
    await admin.goto("/kb/ops");
  }
  await expect(admin.getByRole("row")).toHaveCount(4); // header + 3
  await shot(admin, "kb");

  await admin.getByRole("link", { name: "逆变器巡检规程" }).click();
  await expect(admin.locator(".md a.wikilink", { hasText: "故障处理流程" })).toBeVisible();
  await shot(admin, "doc");
});

test("upload a Markdown file", async () => {
  await admin.goto("/kb/ops");
  await admin.locator("input[type=file]").setInputFiles({
    name: "应急预案.md", mimeType: "text/markdown", buffer: Buffer.from("# 应急预案\n\n断电时启用备用电源，并按 [[故障处理流程]] 处理。"),
  });
  await expect(admin.getByRole("link", { name: "应急预案" })).toBeVisible();
});

test("import a Word file: its pictures become image documents, linked from where they stood", async () => {
  await admin.goto("/kb/ops");
  await admin.locator("input[type=file]").setInputFiles(join(import.meta.dirname, "fixtures/逆变器月度巡检报告.docx"));
  await expect(admin.getByText("已导入 逆变器月度巡检报告.docx，含 2 张图片")).toBeVisible();
  await admin.getByRole("link", { name: "逆变器月度巡检报告" }).click();
  await expect(admin.locator(".md a.imagelink", { hasText: "图 1：七日机柜温度" })).toBeVisible();
  await expect(admin.locator(".md a.wikilink", { hasText: "逆变器巡检规程" })).toBeVisible();
  await expect(admin.getByRole("link", { name: /下载原文件/ })).toBeVisible();
  await shot(admin, "import");
  await admin.locator(".md a.imagelink", { hasText: "图 1" }).click();
  await expect(admin.locator(".md img")).toBeVisible();
  await expect(admin.getByRole("link", { name: "所在的文档" })).toBeVisible();

  await admin.goto("/kb/ops");
  await admin.getByText(/^图片 2$/).click();
  await expect(admin.getByRole("link", { name: "逆变器月度巡检报告 · 图 2" })).toBeVisible();
});

test("import a web page by its address", async () => {
  await admin.goto("/kb/ops");
  await admin.getByRole("button", { name: "导入网页" }).click();
  await admin.getByRole("dialog").getByLabel("网址").fill(`${process.env.CHIPMUNK_E2E_SITE}/handbook`);
  await admin.getByRole("dialog").getByRole("button", { name: /导\s*入/ }).click();
  await expect(admin.getByRole("heading", { level: 4, name: "值班交接规范", exact: true })).toBeVisible();
  await expect(admin.locator(".md a.imagelink")).toBeVisible();
});

test("search from the header", async () => {
  await admin.getByPlaceholder("搜索笔记…").first().fill("巡检");
  await admin.getByPlaceholder("搜索笔记…").first().press("Enter");
  await expect(admin).toHaveURL(/\/search\?q=/);
  await expect(admin.locator("mark", { hasText: "巡检" }).first()).toBeVisible();
  await shot(admin, "search");
});

test("graph draws the notes; images only when asked", async () => {
  await admin.goto("/graph");
  await expect(admin.locator("canvas")).toBeVisible();
  await admin.waitForTimeout(2500); // let the layout settle
  await shot(admin, "graph");
  await admin.getByRole("switch").click();
  await expect(admin.getByText(/显示图片 \(3\)/)).toBeVisible();
  await admin.waitForTimeout(2500);
  await shot(admin, "graph-images");
  await admin.getByRole("switch").click();
});

test("accounts and a group, given a role on the knowledge base", async () => {
  await admin.goto("/admin/members");
  for (const [username, name] of [["zhang", "张工"], ["li", "李工"]]) {
    await admin.getByRole("button", { name: "新建账号" }).click();
    const d = admin.getByRole("dialog");
    await d.getByLabel("用户名").fill(username!);
    await d.getByLabel("显示名").fill(name!);
    await d.getByLabel("密码").fill("member password");
    await d.getByRole("button", { name: /保\s*存/ }).click();
    await expect(admin.getByRole("cell", { name: new RegExp(name!) })).toBeVisible();
  }
  await shot(admin, "members");

  await admin.getByRole("tab", { name: "用户组" }).click();
  await admin.getByRole("button", { name: "新建用户组" }).click();
  await admin.getByRole("dialog").getByLabel("名称").fill("运维部");
  await admin.getByRole("dialog").getByRole("button", { name: /保\s*存/ }).click();
  await admin.getByRole("button", { name: "成员" }).first().click();
  const drawer = admin.locator(".ant-drawer");
  await drawer.getByRole("combobox").click();
  await admin.getByTitle("张工 (@zhang)").click();
  await drawer.getByRole("button", { name: /添\s*加/ }).click();
  await expect(drawer.getByText("@zhang")).toBeVisible();
  await drawer.getByRole("button", { name: "Close" }).or(drawer.locator(".ant-drawer-close")).first().click();

  await admin.goto("/kb/ops?tab=members");
  await admin.getByRole("button", { name: "添加用户组" }).click();
  const d = admin.getByRole("dialog");
  await d.getByLabel("用户组").click();
  await admin.getByTitle(/运维部/).click();
  await d.getByRole("button", { name: /添\s*加/ }).click();
  await expect(admin.getByRole("cell", { name: "运维部" })).toBeVisible();
  await shot(admin, "access");
});

test("a group member sees the knowledge base; someone outside does not", async ({ browser }) => {
  const zhang = await signIn(browser, "zhang", "member password");
  await expect(zhang.getByRole("menuitem", { name: "审计日志" })).toHaveCount(0);
  await zhang.goto("/kbs");
  await expect(zhang.getByRole("link", { name: "运维手册" })).toBeVisible();
  await zhang.goto("/kb/ops");
  await expect(zhang.getByRole("button", { name: "新建笔记" })).toHaveCount(0); // reader
  await zhang.close();

  const li = await signIn(browser, "li", "member password");
  await li.goto("/kbs");
  await expect(li.getByText("还没有知识库")).toBeVisible();
  await li.close();
});

test("a limited API key for an agent", async () => {
  await admin.goto("/agents");
  await admin.getByRole("button", { name: "新建 API Key" }).first().click();
  const d = admin.getByRole("dialog");
  await d.getByLabel("名称").fill("build-server (codex)");
  await d.getByText("仅限以下").click();
  await d.locator(".ant-select").filter({ hasText: "选择知识库" }).click();
  await admin.getByTitle("运维手册").click();
  await d.getByText("名称").click(); // close the dropdown
  await d.getByRole("button", { name: /创\s*建/ }).click();
  await expect(admin.getByRole("dialog").getByText(/^sk-chipmunk-[A-Za-z0-9]{40}$/)).toBeVisible();
  await admin.getByRole("button", { name: /完\s*成/ }).click();
  await expect(admin.getByRole("cell", { name: /build-server/ })).toBeVisible();
  await shot(admin, "agents");
});

test("approving a CLI login hands the code to the loopback address", async () => {
  let callback = "";
  await admin.route("http://127.0.0.1:53682/**", (route) => {
    callback = route.request().url();
    return route.fulfill({ body: "ok" });
  });
  const q = new URLSearchParams({ port: "53682", state: "s".repeat(24), challenge: "c".repeat(43), name: "laptop (cli)", scope: "read", kbs: "ops", ttl: "90" });
  await admin.goto(`/cli/authorize?${q}`);
  await expect(admin.getByText("laptop (cli)")).toBeVisible();
  await expect(admin.getByText("90 天后")).toBeVisible();
  await shot(admin, "cli-authorize");
  await admin.getByRole("button", { name: /授\s*权/ }).click();
  await expect.poll(() => callback).toContain("/callback?code=");
});

test("the audit log has it all; the overview sums it up", async () => {
  await admin.goto("/admin/audit");
  await expect(admin.getByRole("cell", { name: "创建知识库" })).toBeVisible();
  await expect(admin.getByRole("cell", { name: "设置用户组权限" })).toBeVisible();
  await shot(admin, "audit");
  await admin.goto("/");
  await expect(admin.getByText("最近动态")).toBeVisible();
  await shot(admin, "home");
});

test("the API reference lists every endpoint from /api/openapi.json", async () => {
  await admin.getByRole("menuitem", { name: "API 文档" }).click();
  await expect(admin).toHaveURL(/\/docs\/api$/);
  await expect(admin.getByText("/kbs/{ref}/docs").first()).toBeVisible();
  await admin.getByText("Full-text search over what you can read").click();
  await expect(admin.getByText("SearchHit").first()).toBeVisible();
  await shot(admin, "api");
});

test("dark theme", async ({ browser }) => {
  const page = await browser.newPage({ colorScheme: "dark" });
  await page.goto("/login");
  await page.getByLabel("用户名").fill("admin");
  await page.getByLabel("密码").fill("admin password 1");
  await page.getByRole("button", { name: /登\s*录/ }).click();
  await expect(page.getByText(/你好/)).toBeVisible();
  await page.goto("/kb/ops");
  await expect(page.getByRole("link", { name: "逆变器巡检规程" })).toBeVisible();
  await shot(page, "kb-dark");
  await page.close();
});
