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

const adminPages = new Set([
  "admin.html",
  "admin-add-course.html",
  "admin-manage.html",
  "admin-resources.html",
  "admin-under-18.html",
  "admin-verifications.html",
  "admin-videos.html"
]);
const studentPages = new Set([
  "flashcard-session.html",
  "flashcards.html",
  "note-summarizer.html",
  "notes.html",
  "past-questions.html",
  "quiz-analytics.html",
  "quiz-history.html",
  "quiz-session.html",
  "quizzes.html",
  "settings.html",
  "student.html",
  "summary-history.html",
  "summary-session.html",
  "switch-accounts.html",
  "timetable.html",
  "verification.html",
  "verify-email.html",
  "videos.html",
  "youtube-videos.html"
]);
const expectedRedirects = new Map([
  ["date-of-birth.html", "/register"],
  ["verification.html", "/student"],
  ["verify-email.html", "/student"]
]);
const targets = (await fs.readdir("."))
  .filter(filename => filename.toLowerCase().endsWith(".html"))
  .sort((a, b) => a.localeCompare(b))
  .map(filename => {
    const name = filename.replace(/\.html$/i, "");
    const role = adminPages.has(filename) ? "admin" : studentPages.has(filename) ? "student" : "public";
    return {
      name,
      path: name === "index" ? "/" : `/${name}`,
      role,
      expectedRedirectPath: expectedRedirects.get(filename)
    };
  });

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

  async function auditTarget(target) {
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
      let response;
      try {
        response = await page.goto(url, { waitUntil: "networkidle2" });
      } catch (error) {
        if (!target.expectedRedirectPath) throw error;
        await page.waitForFunction(
          expectedPath => {
            const currentPath = location.pathname.replace(/\.html$/i, "").replace(/\/$/, "") || "/";
            return currentPath === expectedPath;
          },
          { timeout: 30000 },
          target.expectedRedirectPath
        );
      }
      await new Promise(resolve => setTimeout(resolve, 1200));
      currentUrl = page.url();
      title = await page.title();
      heading = await page.$eval("h1", element => element.textContent.trim()).catch(() => "");
      const responseStatus = response?.status() ?? null;
      const currentPath = new URL(currentUrl).pathname.replace(/\.html$/i, "").replace(/\/$/, "") || "/";
      const requestedPath = target.path.replace(/\/$/, "") || "/";
      const isExpectedRedirect = target.expectedRedirectPath === currentPath;
      if (currentPath !== requestedPath && !isExpectedRedirect) {
        throw new Error(`Redirected away from page (HTTP ${responseStatus ?? "unknown"}): ${currentUrl}`);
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
      return;
    }

    for (const device of devices) {
      try {
        const result = await lighthouse(url, {
          port: chrome.port,
          output: ["html", "json"],
          logLevel: "error",
          onlyCategories: ["performance", "accessibility", "best-practices", "seo"],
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

  for (const target of targets.filter(item => item.role === "public")) {
    await auditTarget(target);
  }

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

  for (const target of targets.filter(item => item.role !== "public")) {
    await auditTarget(target);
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
