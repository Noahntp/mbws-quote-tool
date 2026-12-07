// Đồng bộ dữ liệu các gói dịch vụ từ https://www.matbao.ws/ về data/packages.json
// Website là SPA nên phải render bằng trình duyệt (Playwright) rồi đọc DOM.
// Chạy: npm run sync:packages
import { launchChromium } from '../server/crawler/browser.js';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'packages.json');
const BASE = 'https://www.matbao.ws';

export function parseVnd(text) {
  if (!text) return null;
  const t = text.replace(/\s+/g, ' ').trim();
  const trieu = t.match(/([\d.,]+)\s*[–-]\s*([\d.,]+)\s*triệu/i);
  if (trieu) return { min: num(trieu[1]) * 1e6, max: num(trieu[2]) * 1e6 };
  const one = t.match(/([\d.]+)\s*₫/);
  if (one) { const v = Number(one[1].replace(/\./g, '')); return { min: v, max: v }; }
  return null;
}
const num = (s) => Number(s.replace(',', '.'));
const lines = (t) => t.split('\n').map((s) => s.trim()).filter(Boolean);

// Phí gia hạn: "1.200.000₫/năm" (dưới nhãn "Gia hạn:") hoặc "1.750.000₫/tháng" (dưới nhãn "Gia hạn từ:", HERO 6–8)
export function parseRenewal(text, label = '') {
  const v = parseVnd(text);
  if (!v) return null;
  const period = /\/\s*tháng/i.test(text) ? 'month' : 'year';
  // \b của JS không nhận chữ có dấu ("từ") → tự so ranh giới bằng khoảng trắng / dấu hai chấm
  return { amount: v.min, period, from: /(?:^|\s)từ(?=[\s:]|$)/i.test(`${label} ${text}`), per_year: period === 'month' ? v.min * 12 : v.min };
}

// Hosting "Theo dự án" (HERO 6–8) không ghi số GB trên thẻ gói; công cụ "Gói web phù hợp" của matbao.ws
// dùng các mốc này (HOSTING_PRESET_MILESTONES) → dùng cùng mốc để báo giá khớp với matbao.ws.
export const PROJECT_HOSTING_GB = { 'HERO 6': 10, 'HERO 7': 15, 'HERO 8': 20 };
const gbOfText = (v) => { const m = String(v || '').match(/(\d+(?:[.,]\d+)?)\s*GB/i); return m ? Number(m[1].replace(',', '.')) : null; };

// Thẻ gói (HERO / ZERO): code, tên, giá, gia hạn, hosting, SP, bài viết, đơn vị tin, nhu cầu, giá trị
export function parseHeroCard(text) {
  const L = lines(text);
  const code = L[0];
  // nhãn giá trên thẻ: "ĐĂNG KÝ MỚI" (từ 12/2026), trước đó "GIÁ ĐẦU TƯ BAN ĐẦU"
  const iPrice = L.findIndex((s) => s === 'ĐĂNG KÝ MỚI' || s === 'GIÁ ĐẦU TƯ BAN ĐẦU');
  if (iPrice < 0) return { code, price: null };
  const name = L[1];
  const tagline = iPrice > 2 ? L[2] : null;
  const price = parseVnd(L[iPrice + 1]);
  const iRenew = L.findIndex((s) => /^Gia hạn( từ)?:$/.test(s));
  const renewal = iRenew < 0 ? null : parseRenewal(L[iRenew + 1], L[iRenew]);
  const hosting = iRenew < 0 ? null : L[iRenew + 2];
  const products = (L.find((s) => s.startsWith('📦')) || '').replace('📦', '').trim();
  const posts = (L.find((s) => s.startsWith('📝')) || '').replace('📝', '').trim();
  // hạn mức chung SP + bài viết (vd ZERO 1: 30 + 100 = "130 đơn vị tin")
  const newsUnits = L.find((s) => /đơn vị tin$/.test(s)) || null;
  const iNeed = L.findIndex((s) => s === 'NHU CẦU' || s === 'ĐỐI TƯỢNG');
  // "GIÁ TRỊ" hoặc "GIÁ TRỊ - ZERO 1" (từ 07/12/2026); cuối danh sách "+ (4)" hoặc "+ Xem thêm (4)"
  const iVal = L.findIndex((s) => /^GIÁ TRỊ(\s*[-–].*)?$/.test(s));
  const need = L.slice(iNeed + 1, iVal < 0 ? undefined : iVal).join(' ');
  const values = [];
  for (let i = iVal + 1; iVal >= 0 && i < L.length; i++) {
    if (/^\d+$/.test(L[i]) && L[i + 1]) { values.push(L[i + 1]); i++; }
    else if (L[i].startsWith('⚡') || /^\+ (\(|Xem thêm)/.test(L[i])) break;
  }
  return {
    code, name, tagline, price,
    renewal_per_year: renewal?.per_year ?? null,
    renewal: renewal && { amount: renewal.amount, period: renewal.period, from: renewal.from },
    hosting, hosting_gb: gbOfText(hosting) ?? PROJECT_HOSTING_GB[code] ?? null,
    products, posts, news_units: newsUnits, need, highlights: values,
  };
}

// Trang chi tiết gói hiển thị một dòng (ZERO hoặc HERO) tùy nút chuyển. Nút nằm trong thanh dính và bị ẩn
// khi chưa cuộn tới nên Playwright không bấm được → bấm bằng JS rồi chờ thẻ gói đầu tiên đổi sang đúng dòng.
async function scrapeHeroLine(page, line) {
  const showing = () => page.evaluate(() => document.querySelector('.hero-col')?.innerText.trim().split('\n')[0] || '');
  if (!(await showing()).startsWith(line)) {
    const clicked = await page.evaluate((id) => { const b = document.getElementById(id); b?.click(); return !!b; }, `btn-switch-to-${line.toLowerCase()}`);
    if (!clicked) await page.getByText(`WEB ${line}`, { exact: true }).first().click({ force: true });
    await page.waitForFunction((l) => document.querySelector('.hero-col')?.innerText.trim().startsWith(l), line, { timeout: 20000 });
    await page.waitForTimeout(1000);
  }
  return page.evaluate(() => {
    const cards = [...document.querySelectorAll('.hero-col')].map((c) => c.innerText);
    const table = document.querySelector('table.hero-table, table.ws-table');
    const header = [...(table?.querySelectorAll('thead th, thead td') || [])].map((c) => c.innerText.trim());
    const rows = [];
    let group = null;
    for (const tr of table?.tBodies[0]?.rows || []) {
      const cells = [...tr.cells].map((c) => c.innerText.trim());
      if (cells.length <= 2) { group = cells.join(' ').split('\n')[1] || cells[0].split('\n')[0]; continue; }
      rows.push({ group, head: cells[0], values: cells.slice(1) });
    }
    return { cards, header, rows };
  });
}

function buildLine(id, title, sourceUrl, raw) {
  const pkgs = raw.cards.map(parseHeroCard).filter((p) => p.price);
  const criteria = [];
  for (const r of raw.rows) {
    const h = lines(r.head);
    const no = /^\d+$/.test(h[0]) ? Number(h.shift()) : null;
    if (!no) continue; // dòng nút "Đăng ký"
    criteria.push({ no, group: r.group, title: h[0], desc: h.slice(1).join(' '), values: r.values.slice(0, pkgs.length).map((v) => v.replace(/\s+/g, ' ')) });
  }
  // gắn bảng tiêu chí vào từng gói
  pkgs.forEach((p, i) => { p.features = Object.fromEntries(criteria.map((c) => [c.no, c.values[i] ?? null])); });
  return { id, title, source_url: sourceUrl, unit: 'one_time', packages: pkgs, criteria: criteria.map(({ values, ...c }) => c) };
}

function parseCare(text) {
  const re = /CARE (\d)\n([^\n]+)\n([^\n]+)\n([\d.]+)₫\/tháng\nNHU CẦU\n([^\n]+)\n[^\n]*\nGIÁ TRỊ - CARE \d\n([\s\S]*?)ĐĂNG KÝ CARE/g;
  const out = [];
  for (const m of text.matchAll(re)) {
    const highlights = lines(m[6]).filter((s) => !/^\d+$/.test(s));
    out.push({ code: `CARE ${m[1]}`, name: m[2], tagline: m[3], price: { min: Number(m[4].replace(/\./g, '')), max: Number(m[4].replace(/\./g, '')) }, need: m[5], highlights });
  }
  return out;
}

function parseAudit(text) {
  const re = /\n(Audit [^\n]+)\n([^\n]+)\n([\d.]+)₫[\s ]*\/[\s ]*lần\n[^\n]*\n((?:✓\n[^\n]+\n)+)/g;
  const out = [];
  for (const m of text.matchAll(re)) {
    const v = Number(m[3].replace(/\./g, ''));
    out.push({ code: m[1].toUpperCase(), name: m[1], tagline: m[2], price: { min: v, max: v }, highlights: lines(m[4]).filter((s) => s !== '✓') });
  }
  const full = text.match(/([\d.]+)₫ \(Trọn Gói 4 Phân Hệ\)/);
  if (full) { const v = Number(full[1].replace(/\./g, '')); out.push({ code: 'AUDIT FULL', name: 'Audit Full (trọn gói 4 phân hệ)', tagline: 'Pháp lý + Chuyển đổi + UX-UI + SEO & Tốc độ', price: { min: v, max: v }, highlights: [] }); }
  return out;
}

// Bảng "Mua thêm mail": mua thêm hạn mức email tự động, trả theo năm. Bảng nằm trong popup (ẩn) nên đọc textContent.
async function scrapeMailAddons(page) {
  const rows = await page.evaluate(() => {
    const t = [...document.querySelectorAll('table')].find((x) => x.rows[0]?.cells.length === 4 && /^Mua thêm mail/i.test(x.rows[0].cells[0].textContent.trim()));
    return t ? [...t.rows].slice(1).map((r) => [...r.cells].map((c) => c.textContent.replace(/\s+/g, ' ').trim())) : [];
  });
  const int = (s) => Number(String(s).replace(/[.,\s]/g, ''));
  const fmt = (n) => n.toLocaleString('vi-VN');
  return rows.map(([name, month, year, price]) => {
    const no = name.match(/(\d+)/)?.[1];
    const tr = String(price).match(/([\d.,]+)\s*triệu/i);
    if (!no || !tr || !int(month)) return null;
    return { code: `ADD_EMAIL_${no}`, name: `Mua thêm email tự động – ${name}: ${fmt(int(month))} email/tháng (${fmt(int(year))}/năm)`, price: Math.round(num(tr[1]) * 1e6), unit: 'năm', recurring: 'yearly', source: 'Bảng "Mua thêm mail" trang chi tiết gói' };
  }).filter(Boolean);
}

// Giá add-on niêm yết ngay trong tên tiêu chí, vd "Nâng cấp số lượng sản phẩm: 500.000đ/20 sản phẩm"; không đọc được → giá mặc định
function titlePrice(line, prefix, fallback) {
  const m = line.criteria.find((c) => c.title.startsWith(prefix))?.title.match(/([\d.]+)\s*(?:đ|₫)/);
  return m ? Number(m[1].replace(/\./g, '')) : fallback;
}
// Giá trong ô bảng tiêu chí của gói, vd ZERO 1 "Kết nối phần mềm ... Omni" = "500.000₫"
function cellPrice(line, prefix, fallback) {
  const c = line.criteria.find((x) => x.title.startsWith(prefix));
  const v = c && line.packages.map((p) => parseVnd(p.features?.[c.no])?.min).find((x) => x > 0);
  return v || fallback;
}

// innerText đã bỏ dòng trống và khoảng trắng đầu/cuối dòng để regex ổn định
const bodyText = async (page) => '\n' + lines(await page.evaluate(() => document.body.innerText)).join('\n') + '\n';

async function gotoText(page, p) {
  await page.goto(BASE + p, { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(1500);
  for (let i = 0; i < 12; i++) { await page.mouse.wheel(0, 2000); await page.waitForTimeout(120); }
}

export async function syncPackages({ log = console.log } = {}) {
  const browser = await launchChromium();
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const heroUrl = BASE + '/web-hero/chi-tiet-7-goi-web-hero';
    await gotoText(page, '/web-hero/chi-tiet-7-goi-web-hero');
    const hero = buildLine('WEB_HERO', 'Web HERO (thiết kế website, đầu tư một lần)', heroUrl, await scrapeHeroLine(page, 'HERO'));
    log(`HERO: ${hero.packages.length} gói, ${hero.criteria.length} tiêu chí`);
    const zero = buildLine('WEB_ZERO', 'Web ZERO (website khởi đầu, đầu tư một lần)', heroUrl, await scrapeHeroLine(page, 'ZERO'));
    log(`ZERO: ${zero.packages.length} gói, ${zero.criteria.length} tiêu chí`);
    const mail = await scrapeMailAddons(page);
    log(`Mua thêm mail: ${mail.length} mức`);

    await gotoText(page, '/web-care');
    const care = { id: 'WEB_CARE', title: 'Web Care (chăm sóc website, trả hàng tháng)', source_url: BASE + '/web-care', unit: 'monthly', packages: parseCare(await bodyText(page)), criteria: [] };
    log(`CARE: ${care.packages.length} gói`);

    await gotoText(page, '/audit-web');
    const audit = { id: 'AUDIT', title: 'Audit Web (kiểm định website, trả theo lần)', source_url: BASE + '/audit-web', unit: 'per_run', packages: parseAudit(await bodyText(page)), criteria: [] };
    log(`AUDIT: ${audit.packages.length} gói`);

    const all = [zero, hero, care, audit];
    if (zero.packages.length < 8 || hero.packages.length < 8) throw new Error('Không đọc đủ gói ZERO/HERO — cấu trúc trang có thể đã đổi, giữ nguyên dữ liệu cũ.');
    return {
      source: BASE,
      captured_at: new Date().toISOString(),
      note: 'Giá niêm yết công khai trên matbao.ws tại thời điểm đồng bộ, chưa gồm VAT. Đây là bảng giá bán (đã gồm lợi nhuận), dùng cho chế độ tính giá theo bảng giá bán.',
      addons: [
        { code: 'ADD_PRODUCTS_20', name: 'Nâng cấp thêm 20 sản phẩm (gia hạn hằng năm)', price: titlePrice(hero, 'Nâng cấp số lượng sản phẩm', 500000), unit: '20 sản phẩm', recurring: 'yearly', source: '#8 bảng so sánh' },
        { code: 'ADD_POSTS_200', name: 'Nâng cấp thêm 200 bài viết (gia hạn hằng năm)', price: titlePrice(hero, 'Nâng cấp số lượng bài viết', 500000), unit: '200 bài', recurring: 'yearly', source: '#9 bảng so sánh' },
        { code: 'ADD_OMNI', name: 'Kết nối phần mềm đa kênh Omni (gói ZERO 1–4)', price: cellPrice(zero, 'Kết nối phần mềm quản lý bán hàng đa kênh Omni', 500000), unit: 'lần', recurring: null, source: '#18 bảng so sánh ZERO' },
        ...mail,
      ],
      lines: all,
    };
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const data = await syncPackages();
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(data, null, 2));
  console.log('Đã ghi', OUT);
}
