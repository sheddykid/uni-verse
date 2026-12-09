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

const targets = [
  { name: "student-dashboard", path: "/student", role: "student" },
  { name: "course-notes", path: "/notes", role: "student" },
  { name: "past-questions", path: "/past-questions", role: "student" },
  { name: "quizzes", path: "/quizzes", role: "student" },
  { name: "academic-timetable", path: "/timetable", role: "student" },
  { name: "quiz-analytics", path: "/quiz-analytics", role: "student" },
  { name: "quiz-history", path: "/quiz-history", role: "student" },
  { name: "flashcards", path: "/flashcards", role: "student" },
  { name: "ai-note-summarizer", path: "/note-summarizer", role: "student" },
  { name: "summary-history", path: "/summary-history", role: "student" },
  { name: "uploaded-videos", path: "/videos", role: "student" },
  { name: "youtube-tutorials", path: "/youtube-videos", role: "student" },
  { name: "settings", path: "/settings", role: "student" },
  { name: "admin-dashboard", path: "/admin", role: "admin" },
  { name: "admin-add-course", path: "/admin-add-course", role: "admin" },
  { name: "admin-resources", path: "/admin-resources", role: "admin" },
  { name: "admin-videos", path: "/admin-videos", role: "admin" },
  { name: "admin-manage", path: "/admin-manage", role: "admin" },
  { name: "admin-verifications", path: "/admin-verifications", role: "admin" }
];

const devices = [
  { name: "mobile", formFactor: "mobile", screenEmulation: { mobile: true, width: 390, height: 844, deviceScaleFactor: 1, disabled: false } },
  { name: "desktop", formFactor: "desktop", screenEmulation: { mobile: false, width: 1365, height: 900, deviceScaleFactor: 1, disabled: false } }
];

const chrome = await launchChrome({
  chromeFlags: ["--headless=new", "--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"]
});
let browser;
const summary = [];
const smoke = [];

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

  for (const target of targets) {
    const url = new URL(target.path, origin).href;
    const pageErrors = [];
    const failedRequests = [];
    const onPageError = error => pageErrors.push(error.message);
    const onRequestFailed = request => {
      const requestUrl = request.url();
      if (!/google-analytics|vercel-insights|fonts\.googleapis|fonts\.gstatic/i.test(requestUrl)) {
        failedRequests.push({ url: requestUrl, reason: request.failure()?.errorText || "request failed" });
      }
    };
    page.on("pageerror", onPageError);
    page.on("requestfailed", onRequestFailed);

    let currentUrl = "";
    let heading = "";
    let title = "";
    let status = "passed";
    let failure = null;
    try {
      const response = await page.goto(url, { waitUntil: "networkidle2" });
      await new Promise(resolve => setTimeout(resolve, 1200));
      currentUrl = page.url();
      title = await page.title();
      heading = await page.$eval("h1", element => element.textContent.trim()).catch(() => "");
      const responseStatus = response?.status() ?? null;
      if (/index\.html|login/i.test(currentUrl)) {
        throw new Error(`Redirected away from protected page (HTTP ${responseStatus ?? "unknown"}): ${currentUrl}`);
      }
      if (!heading) throw new Error("Page did not render an h1 heading.");
      if (responseStatus && responseStatus >= 400) throw new Error(`HTTP ${responseStatus}`);
    } catch (error) {
      status = "failed";
      failure = error.message;
    }
    page.off("pageerror", onPageError);
    page.off("requestfailed", onRequestFailed);
    smoke.push({
      page: target.name, role: target.role, requestedUrl: url, currentUrl,
      title, heading, status, failure, pageErrors, failedRequests
    });

    if (status !== "passed") {
      console.error(`SMOKE FAIL ${target.name}: ${failure}`);
      continue;
    }

    for (const device of devices) {
      try {
        const result = await lighthouse(url, {
          port: chrome.port,
          output: ["html", "json"],
          logLevel: "error",
          onlyCategories: ["performance", "accessibility", "best-practices"],
          disableStorageReset: true,
          formFactor: device.formFactor,
          screenEmulation: device.screenEmulation
        });
        const [htmlReport, jsonReport] = result.report;
        const filename = `${target.name}-${device.name}.html`;
        await fs.writeFile(path.join(outputDir, filename), htmlReport);
        await fs.writeFile(path.join(outputDir, `${target.name}-${device.name}.json`), jsonReport);
        const scores = Object.fromEntries(
          Object.entries(result.lhr.categories).map(([key, category]) => [
            key, category.score == null ? null : Math.round(category.score * 100)
          ])
        );
        summary.push({ page: target.name, role: target.role, device: device.name, url, heading, scores });
        console.log(`LIGHTHOUSE ${target.name} ${device.name}: ${JSON.stringify(scores)}`);
      } catch (error) {
        summary.push({ page: target.name, role: target.role, device: device.name, url, error: error.message });
        console.error(`LIGHTHOUSE FAIL ${target.name} ${device.name}: ${error.message}`);
      }
    }
  }

  await fs.writeFile(path.join(outputDir, "summary.json"), JSON.stringify(summary, null, 2));
  await fs.writeFile(path.join(outputDir, "smoke-tests.json"), JSON.stringify(smoke, null, 2));
  const failedSmoke = smoke.filter(item => item.status !== "passed");
  const failedLighthouse = summary.filter(item => item.error);
  console.log(`Audit finished: ${smoke.length}/${targets.length} page smoke checks passed; ${summary.length} Lighthouse device runs; ${failedLighthouse.length} Lighthouse run failures.`);
  if (failedSmoke.length || failedLighthouse.length) process.exitCode = 1;
} finally {
  try { browser?.disconnect(); } catch {}
  try { await chrome.kill(); } catch {}
}
