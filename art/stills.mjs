// Photographs the finished scene for visitors without 3D, for page headers and for link previews.
// Build and serve the site first. Run: node art/stills.mjs <address> <path to a playwright-core install>
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [address, playwright = "playwright-core"] = process.argv.slice(2);
const site = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const temporary = mkdtempSync(path.join(tmpdir(), "stills-"));
const { chromium } = createRequire(import.meta.url)(playwright);

const WAY_IN = 2.4, PER_PIECE = 1.7;
const pieces = ["gatehouse", "double-wall", "seal", "stele", "idol", "tablet"];
const after = WAY_IN + pieces.length * PER_PIECE;
/** [file, scroll in screens, seconds on the clock, crop] */
const shots = [
  ["scene/still-opening.webp", 0, 14, { width: 1600, height: 1000 }],
  ["scene/still-lights.webp", 0.12, 31, { width: 1920, height: 900 }],
  ["scene/still-stairs.webp", 0.75, 22, { width: 1920, height: 900 }],
  ["scene/still-above.webp", 1.15, 18, { width: 1920, height: 900 }],
  ["scene/still-open.webp", after + 0.6, 20, { width: 1920, height: 900 }],
  ["scene/still-dawn.webp", after + 1.2, 26, { width: 1920, height: 900 }],
  ...pieces.map((name, index) => [`scene/still-${name}.webp`, WAY_IN + (index + 0.5) * PER_PIECE, 3 + index, { width: 1400, height: 900, crop: [488, 0, 900, 900] }]),
];

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome", args: ["--use-angle=gl", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage();
await page.goto(address, { waitUntil: "load" });
await page.waitForSelector(".is-live");
await page.waitForLoadState("networkidle");
for (const [file, scroll, seconds, { width, height, crop }] of shots) {
  await page.setViewportSize({ width, height });
  await page.addStyleTag({ content: "header, .steps, .motion, .skip-link { visibility: hidden !important; } canvas { transition: none !important; }" });
  await page.waitForTimeout(400);
  await page.evaluate(([at, clock]) => { window.drawStage(at, clock); window.drawStage(at, clock); }, [scroll, seconds]);
  await page.waitForTimeout(150);
  const picture = path.join(temporary, "still.png");
  await page.screenshot({ path: picture, clip: crop ? { x: crop[0], y: crop[1], width: crop[2], height: crop[3] } : undefined });
  execFileSync("magick", [picture, "-quality", "80", path.join(site, file)]);
}
const phone = await browser.newPage({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 2 });
await phone.goto(address, { waitUntil: "load" });
await phone.waitForSelector(".is-live");
await phone.addStyleTag({ content: "header, .steps, .motion, .skip-link { visibility: hidden !important; } canvas { transition: none !important; }" });
await phone.evaluate(() => window.drawStage(0, 14));
await phone.waitForTimeout(150);
await phone.screenshot({ path: path.join(temporary, "phone.png") });
execFileSync("magick", [path.join(temporary, "phone.png"), "-quality", "78", path.join(site, "scene/still-opening-phone.webp")]);

await page.setViewportSize({ width: 1200, height: 630 });
await page.addStyleTag({ content: ".opening .copy { visibility: visible; } .opening :is(.links, .note) { display: none !important; } .opening .copy { min-height: 630px !important; align-content: center !important; padding: 0 !important; }" });
await page.waitForTimeout(400);
await page.evaluate(() => window.drawStage(0, 14));
await page.waitForTimeout(150);
await page.screenshot({ path: path.join(site, "media/share.jpg"), type: "jpeg", quality: 88 });
await browser.close();
