// Draws the carvings as images: red is how deep the stone is cut, green is where light comes out.
// Run: node art/engravings.mjs <path to a playwright-core install>
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const build = path.join(path.dirname(fileURLToPath(import.meta.url)), "build");
const { chromium } = createRequire(import.meta.url)(process.argv[2] ?? "playwright-core");

let seed = 7;
const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const CUT = "#f00", LIT = "#ff0", FAINT = "#a00";

/** One cuneiform wedge: a pressed triangular head with a tail. */
const wedge = (x, y, length, angle, colour) =>
  `<path transform="translate(${x} ${y}) rotate(${angle})" fill="${colour}" d="M0 0 L${length * 0.32} ${-length * 0.2} L${length * 0.24} ${-length * 0.03} L${length} 0 L${length * 0.24} ${length * 0.03} L${length * 0.32} ${length * 0.2} Z"/>`;

function sign(x, y, size, colour) {
  const upright = 1 + Math.floor(random() * 3), flat = Math.floor(random() * 3);
  let marks = "";
  for (let i = 0; i < upright; i++) marks += wedge(x + size * (0.2 + i * 0.27), y + size * 0.08, size * (0.62 + random() * 0.25), 90, colour);
  for (let i = 0; i < flat; i++) marks += wedge(x + size * 0.04, y + size * (0.32 + i * 0.3), size * (0.7 + random() * 0.2), 0, colour);
  if (random() > 0.6) marks += wedge(x + size * 0.5, y + size * 0.12, size * 0.5, 45, colour);
  return marks;
}

const rosette = (x, y, r, colour, points = 8) => {
  let shape = "";
  for (let i = 0; i < points; i++) shape += `<path transform="translate(${x} ${y}) rotate(${(i * 360) / points})" d="M0 ${-r} L${r * 0.17} ${-r * 0.36} L0 ${-r * 0.24} L${-r * 0.17} ${-r * 0.36} Z" fill="${colour}"/>`;
  return shape + `<circle cx="${x}" cy="${y}" r="${r * 0.15}" fill="${colour}"/>`;
};

const palm = (x, y, h) => {
  let shape = `<path d="M${x - h * 0.035} ${y} L${x - h * 0.02} ${y - h * 0.62} H${x + h * 0.02} L${x + h * 0.035} ${y} Z" fill="${CUT}"/>`;
  for (let i = -4; i <= 4; i++) {
    const a = (i * 23 * Math.PI) / 180, r = h * 0.36, top = y - h * 0.62;
    shape += `<path d="M${x} ${top} Q${x + Math.sin(a) * r * 0.7} ${top - Math.cos(a) * r - h * 0.05} ${x + Math.sin(a) * r * 1.15} ${top - Math.cos(a) * r * 0.62 + Math.abs(i) * h * 0.012}" stroke="${CUT}" stroke-width="${h * 0.03}" fill="none" stroke-linecap="round"/>`;
  }
  return shape;
};

const glossary = [["القانون", "Law"], ["المادة", "Article"], ["العقد", "Contract"], ["الطرف", "Party"], ["الالتزام", "Obligation"], ["المحكمة", "Court"], ["الدعوى", "Lawsuit"], ["الشاهد", "Witness"], ["الضمان", "Guarantee"], ["الحكم", "Judgment"], ["التعويض", "Damages"], ["الاستئناف", "Appeal"]];

function stele(w, h) {
  const top = 550, row = 113;
  let out = `<path d="M70 ${h - 70} V${w / 2} A${w / 2 - 70} ${w / 2 - 70} 0 0 1 ${w - 70} ${w / 2} V${h - 70} Z" fill="none" stroke="${CUT}" stroke-width="9"/>`;
  out += rosette(w / 2, 320, 150, CUT) + `<circle cx="${w / 2}" cy="320" r="178" fill="none" stroke="${CUT}" stroke-width="9"/>`;
  out += `<path d="M130 ${top - 34} H${w - 130}" stroke="${CUT}" stroke-width="8"/><path d="M${w / 2} ${top} V${h - 130}" stroke="${FAINT}" stroke-width="6"/>`;
  glossary.forEach(([arabic, english], i) => {
    const y = top + row * (i + 0.68), colour = i === 2 || i === 6 || i === 9 ? LIT : CUT;
    out += `<text x="${w - 130}" y="${y}" direction="rtl" text-anchor="start" font-family="Amiri, 'Noto Naskh Arabic', serif" font-weight="700" font-size="82" fill="${colour}">${arabic}</text>`;
    out += `<text x="130" y="${y}" font-family="'Noto Serif', serif" font-weight="600" font-size="58" fill="${colour}">${english}</text>`;
    if (i) out += `<path d="M130 ${top + row * i - 4} H${w - 130}" stroke="${FAINT}" stroke-width="4"/>`;
  });
  return out;
}

function seal(w, h) {
  let out = "";
  for (const y of [46, h - 46]) out += `<path d="M0 ${y} H${w}" stroke="${CUT}" stroke-width="12"/>`;
  for (let x = 0; x < w; x += 64) for (const y of [92, h - 92]) out += `<path d="M${x} ${y + 26} L${x + 32} ${y - 22} L${x + 64} ${y + 26}" fill="none" stroke="${CUT}" stroke-width="10"/>`;
  const repeat = w / 4;
  for (let i = 0; i < 4; i++) {
    const x = i * repeat;
    out += palm(x + repeat * 0.2, h - 160, h * 0.52);
    out += rosette(x + repeat * 0.52, h * 0.36, 118, LIT) + `<circle cx="${x + repeat * 0.52}" cy="${h * 0.36}" r="142" fill="none" stroke="${CUT}" stroke-width="9"/>`;
    out += `<rect x="${x + repeat * 0.38}" y="${h * 0.6}" width="${repeat * 0.28}" height="${h * 0.23}" fill="none" stroke="${CUT}" stroke-width="10"/>`;
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) out += sign(x + repeat * 0.4 + c * 48, h * 0.62 + r * 100, 44, CUT);
    out += `<path d="M${x + repeat * 0.76} 150 V${h - 150} M${x + repeat * 0.94} 150 V${h - 150}" stroke="${CUT}" stroke-width="8"/>`;
    for (let r = 0; r < 7; r++) out += sign(x + repeat * 0.8, 172 + r * ((h - 350) / 7), 78, CUT);
  }
  return out;
}

function tablet(w, h) {
  let out = "";
  const left = 90, column = (w - 180) / 3, top = 110;
  for (let c = 0; c <= 3; c++) out += `<path d="M${left + c * column} ${top} V${h - 100}" stroke="${CUT}" stroke-width="9"/>`;
  out += `<path d="M${left} ${top} H${w - 90} M${left} ${top + 130} H${w - 90} M${left} ${h - 100} H${w - 90}" stroke="${CUT}" stroke-width="9"/>`;
  const rows = [5, 3, 4], cell = (h - top - 250) / 5;
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < 3; i++) out += sign(left + c * column + 40 + i * 92, top + 26, 80, CUT);
    for (let r = 0; r < rows[c]; r++) {
      const y = top + 148 + r * cell, colour = (c === 1 && r === 1) || (c === 2 && r < 2) ? LIT : CUT;
      for (let i = 0; i < 3 + Math.floor(random() * 2); i++) out += sign(left + c * column + 26 + i * 80, y + 22, 74, colour);
      out += `<path d="M${left + c * column} ${y + cell} h${column}" stroke="${FAINT}" stroke-width="5"/>`;
    }
  }
  return out;
}

function idol(w, h) {
  let out = "";
  for (let i = 0; i < 4; i++) {
    const y = h * (0.3 + i * 0.1);
    let zigzag = `M${w * 0.06} ${y}`;
    for (let x = 1; x <= 14; x++) zigzag += ` L${w * (0.06 + (x * 0.88) / 14)} ${y + (x % 2 ? 44 : 0)}`;
    out += `<path d="${zigzag}" fill="none" stroke="${i === 1 ? LIT : CUT}" stroke-width="13"/>`;
  }
  out += `<path d="M0 ${h * 0.74} H${w} M0 ${h * 0.78} H${w}" stroke="${CUT}" stroke-width="10"/>`;
  for (let i = 0; i < 6; i++) out += sign(w * 0.14 + (i * w * 0.74) / 6, h * 0.82, 100, CUT);
  return out;
}

const drawings = { stele: [1200, 2060, stele], seal: [2400, 1100, seal], tablet: [1280, 1500, tablet], idol: [1100, 1400, idol] };
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
for (const [name, [width, height, draw]] of Object.entries(drawings)) {
  const page = await browser.newPage({ viewport: { width, height } });
  await page.setContent(`<body style="margin:0;background:#000"><svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg" style="display:block">${draw(width, height)}</svg>`);
  await page.screenshot({ path: path.join(build, `${name}.png`) });
  await page.close();
}
await browser.close();
