import { chromium } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
const assets = process.env.FORGETME_TEST_ARCH ? ".local/arch-dist" : "dist";
const path = process.env.FORGETME_TEST_ARCH
  ? ".local/arch-shots"
  : "docs/screenshots";
mkdirSync(path, { recursive: true });
const build = execFileSync(
  "cargo",
  [
    "test",
    "--offline",
    "--manifest-path",
    "src-tauri/Cargo.toml",
    "--no-run",
    "--message-format=json",
  ],
  { encoding: "utf8", maxBuffer: 40_000_000 },
);
const bin = build
  .trim()
  .split("\n")
  .map((line) => JSON.parse(line))
  .find((r) => r.executable && r.target.name === "forgetme").executable;
const driver = spawn(
  bin,
  ["tests::ui_driver", "--exact", "--ignored", "--nocapture"],
  { stdio: ["pipe", "pipe", "inherit"] },
);
const waiting = [];
await new Promise((done, reject) => {
  driver.once("exit", (code) => reject(new Error("Driver exited " + code)));
  createInterface({ input: driver.stdout }).on("line", (line) => {
    if (line.includes("READY")) done();
    if (line.startsWith("REPLY ")) {
      const reply = JSON.parse(line.slice(6));
      const { resolve, reject } = waiting.shift();
      if (reply.error) reject(Error(reply.error));
      else resolve(reply.data);
    }
  });
});
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    headless: true,
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 },
  });
  page.setDefaultTimeout(11000);
  const errors = [];
  page.on("pageerror", (err) => {
    errors.push(String(err));
    console.error(err);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") console.error(msg.text());
  });
  await page.exposeFunction(
    "dispatch",
    (_cmd, v) =>
      new Promise((resolve, reject) => {
        waiting.push({ resolve, reject });
        driver.stdin.write(JSON.stringify(v) + "\n");
      }),
  );
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = { invoke: window.dispatch };
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const file = resolve(
      assets,
      "." + (url.pathname === "/" ? "/index.html" : url.pathname),
    );
    if (
      !file.startsWith(resolve(assets) + "/") ||
      url.host !== "forgetme.local"
    )
      return route.abort();
    return route.fulfill({ path: file });
  });
  const shot = async (name) => {
    await page.waitForTimeout(470);
    await page.screenshot({ path: path + "/" + name + ".png" });
    const err = await page.locator(".toast").allTextContents();
    if (err.length) console.log("Notice:", err);
  };
  const click = async (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const nav = async (name) =>
    page.locator("nav button").filter({ hasText: name }).first().click();
  await page.goto("http://forgetme.local/");
  await page.locator(".intro").waitFor();
  await shot("welcome");
  await click("Далее");
  await click("Добавить папку");
  await click("Далее");
  await click("Сканировать");
  await page.locator(".metrics").waitFor();
  await shot("overview");
  await click("Начать разбор");
  await page.locator(".reviewCard").waitFor();
  await shot("review");
  await page.keyboard.press("Space");
  await page.locator(".dialog").waitFor();
  await shot("preview");
  await page.keyboard.press("Escape");
  await page.keyboard.press("ArrowLeft");
  await page.getByText("1 просмотрено").waitFor();
  await page.waitForTimeout(350);
  await page.keyboard.press("Control+z");
  await page.getByText("0 просмотрено").waitFor();
  await page.waitForTimeout(400);
  const card = await page.locator(".reviewCard").boundingBox();
  await page.mouse.move(card.x + 300, card.y + 120);
  await page.mouse.down();
  await page.mouse.move(card.x + 80, card.y + 115, { steps: 15 });
  await page.mouse.up();
  await page.getByText("1 просмотрено").waitFor();
  await nav("Корзина");
  await click("Проверить и переместить");
  await click("Подтверждаю перемещение");
  await page.locator(".files .empty").waitFor();
  await nav("История");
  await click("Восстановить");
  await page.waitForTimeout(300);
  await page.locator(".toast").click();
  await page.locator("header button.soft").click();
  await page.waitForTimeout(700);
  await nav("Дубликаты");
  await shot("duplicates");
  await nav("Карта диска");
  await page.locator("canvas").waitFor();
  await shot("map");
  await click("Sunburst");
  await page.locator("canvas").waitFor();
  await shot("sunburst");
  await click("Таблица");
  await page.locator("button").filter({ hasText: "Downloads" }).first().click();
  await page
    .locator("button")
    .filter({ hasText: "Иконка.png" })
    .first()
    .waitFor();
  await page.keyboard.press("Control+k");
  await page.locator(".dialog input").fill("АРХИВ");
  await page
    .locator(".palette button")
    .filter({ hasText: "Архив проекта.txt" })
    .first()
    .waitFor();
  await page.keyboard.press("Escape");
  await nav("Забытые файлы");
  await page.locator(".file").first().waitFor();
  await shot("files");
  await page
    .locator(".files button:has(svg.lucide-sliders-horizontal)")
    .first()
    .click();
  await page.getByPlaceholder("Имя фильтра").fill("Проверка");
  await page.locator(".formgrid button:has(svg.lucide-bookmark-plus)").click();
  await page.locator("button.soft").filter({ hasText: "Проверка" }).waitFor();
  await page.locator(".toast").click();
  await nav("Заброшенные проекты");
  await page.getByText("Code · Cargo · Rust").waitFor();
  await shot("projects");
  await nav("Археология");
  await page.locator(".content button.panel").first().click();
  await page.locator(".file").first().waitFor();
  await page.setViewportSize({ width: 1000, height: 650 });
  await nav("Настройки");
  await shot("settings");
  for (const tab of [
    "Сканирование",
    "Карточки",
    "Forget Score",
    "Данные",
    "Общие",
  ]) {
    await click(tab);
    await page.locator(".settings .panel").waitFor();
  }
  await nav("Обзор");
  await shot("compact");
  await nav("Статистика");
  await page.locator(".metrics").waitFor();
  await shot("statistics");
  await nav("Настройки");
  await page.locator(".settings select").first().selectOption("uk");
  await click("Сохранить");
  await page.getByRole("heading", { name: "Налаштування" }).waitFor();
  await page.reload();
  await nav("Налаштування");
  await page.locator(".settings select").first().selectOption("en");
  await click("Зберегти");
  await page.getByRole("heading", { name: "Settings" }).waitFor();
  await nav("Review");
  await page.locator(".reviewCard").waitFor();
  await page.getByText("1 reviewed").waitFor();
  await page.keyboard.press("ArrowUp");
  await page.getByText("2 reviewed").waitFor();
  await nav("Favorites");
  await page.locator(".file").first().waitFor();
  await nav("Review");
  await page.locator(".reviewCard").waitFor();
  await page.keyboard.press("Space");
  await page.locator("input[type=date]").fill("2099-01-01");
  await click("Defer until date");
  await page.getByText("3 reviewed").waitFor();
  await click("Finish");
  await page.locator(".files").waitFor();
  await nav("Review");
  await click("5 minutes");
  await page.locator(".reviewCard").waitFor();
  await page.getByText(/^(05:00|04:5[0-9])$/).waitFor();
  await click("Pause");
  await page.locator(".dashboard").waitFor();
  assert.deepEqual(errors, []);
  console.log("UI integration passed");
} finally {
  driver.stdin.end();
  await browser?.close();
}
