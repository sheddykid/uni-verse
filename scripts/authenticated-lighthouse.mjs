import fs from "node:fs/promises";
import path from "node:path";
import { launch as launchChrome } from "chrome-launcher";
import puppeteer from "puppeteer-core";
import lighthouse from "lighthouse";

const origin = process.env.AUDIT_BASE_URL || "https://uni-verse.site";
const email = process.env.AUDIT_EMAIL;
const password = process.env.AUDIT_PASSWORD;
if (!email || !password) throw new Error("Missing AUDIT_EMAIL or AUDIT_PASSWORD GitHub Actions secrets.");

const outputDir = "lighthouse-reports";
await fs.mkdir(outputDir, { recursive: true });

const chrome = await launchChrome({
  chromeFlags: ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]
});
let browser;
const summary = [];

try {
  browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${chrome.port}` });
  const page = await browser.newPage();
  page.setDefaultTimeout(30000);

  await page.goto(`${origin}/`, { waitUntil: "networkidle2" });
  await page.locator("#email").fill(email);
  await page.locator("#password").fill(password);
  await page.locator('#login-form button[type="submit"]').click();
  await page.waitForFunction(
    () => !location.pathname.endsWith("/") && !location.pathname.endsWith("/index.html"),
    { timeout: 30000 }
  );
  await new Promise(resolve => setTimeout(resolve, 2500));
  if (/login|index\.html/i.test(page.url())) {
    throw new Error("Login did not complete. Check the audit account credentials and confirmation status.");
  }

  for (const target of [
    { name: "student-dashboard", path: "/student.html" },
    { name: "admin-dashboard", path: "/admin.html" }
  ]) {
    const url = new URL(target.path, origin).href;
    await page.goto(url, { waitUntil: "networkidle2" });
    await new Promise(resolve => setTimeout(resolve, 1800));
    const currentUrl = page.url();
    const heading = await page.locator("h1").first().textContent().catch(() => "");
    if (/index\.html|login/i.test(currentUrl) || !heading?.trim()) {
      throw new Error(`Could not access ${target.name}. Current URL: ${currentUrl}`);
    }

    for (const device of [
      { name: "mobile", formFactor: "mobile", screenEmulation: { mobile: true, width: 390, height: 844, deviceScaleFactor: 1, disabled: false } },
      { name: "desktop", formFactor: "desktop", screenEmulation: { mobile: false, width: 1365, height: 900, deviceScaleFactor: 1, disabled: false } }
    ]) {
      const result = await lighthouse(url, {
        port: chrome.port,
        output: "html",
        logLevel: "error",
        onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
        disableStorageReset: true,
        formFactor: device.formFactor,
        screenEmulation: device.screenEmulation
      });
      const filename = `${target.name}-${device.name}.html`;
      await fs.writeFile(path.join(outputDir, filename), result.report);
      const scores = Object.fromEntries(
        Object.entries(result.lhr.categories).map(([key, category]) => [key, category.score == null ? null : Math.round(category.score * 100)])
      );
      summary.push({ page: target.name, device: device.name, url, heading: heading.trim(), scores });
      console.log(`${target.name} ${device.name}: ${JSON.stringify(scores)}`);
    }
  }

  await fs.writeFile(path.join(outputDir, "summary.json"), JSON.stringify(summary, null, 2));
  console.log("Authenticated Lighthouse audit completed.");
} finally {
  if (browser) await browser.disconnect().catch(() => {});
  await chrome.kill().catch(() => {});
}
