// Chuẩn hóa URL, loại trùng, nhóm theo mẫu trang, chọn mẫu đại diện. Thuần, không I/O.

const TRACKING = /^(utm_|fbclid$|gclid$|gbraid$|wbraid$|_ga$|_gl$|mc_|ref$|srsltid$|zarsrc$|yclid$)/i;
const SKIP_EXT = /\.(jpe?g|png|gif|webp|svg|ico|bmp|pdf|zip|rar|7z|docx?|xlsx?|pptx?|mp4|mp3|webm|avi|mov|css|js|json|woff2?|ttf|eot|xml|txt|rss|atom)$/i;
const PAGINATION_PARAMS = /^(page|paged|p|pg|trang|offset|start|sort|orderby|order|limit|view|display)$/i;

export function normalizeUrl(raw, base) {
  let u;
  try { u = new URL(String(raw).trim(), base); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  // Bỏ URL chứa giao thức lồng nhau (do web mẫu viết link tương đối sai, VD /tin-tuc/http://...)
  if (/[a-z0-9]+:\/\//i.test(u.pathname)) return null;
  // Bỏ link rác icon mạng xã hội viết tắt dạng href="tw", href="in", href="fb"
  if (/\/(in|tw|fb|print|share)\/?$/i.test(u.pathname)) return null;
  // Bỏ vòng lặp lặp lại đoạn đường dẫn (vòng lặp CMS lỗi: /a/a/ hoặc /nuoc-khoang/nuoc-khoang/)
  if (/(?<=\/)([^/]{3,})\/\1(?:\/|$)/i.test(u.pathname)) return null;
  u.hash = '';
  u.username = ''; u.password = '';
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === 'https:' && u.port === '443') || (u.protocol === 'http:' && u.port === '80')) u.port = '';
  const params = [...u.searchParams.entries()].filter(([k]) => !TRACKING.test(k)).sort(([a], [b]) => a.localeCompare(b));
  u.search = params.length ? '?' + new URLSearchParams(params).toString() : '';
  // giữ nguyên dấu / cuối: nhiều máy chủ coi /san-pham/ và /san-pham là hai trang khác nhau (/san-pham → 404)
  return u.toString();
}

export function normalizeInput(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  return normalizeUrl(s);
}

export function isHtmlCandidate(url) {
  try { return !SKIP_EXT.test(new URL(url).pathname); } catch { return false; }
}

/** Host gốc và biến thể www được coi là cùng phạm vi khảo sát. */
export function sameSite(url, rootHost) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    return h === rootHost.replace(/^www\./, '');
  } catch { return false; }
}

/** Khóa loại trùng: bỏ tham số phân trang/sắp xếp và /page/N để tránh vòng lặp. */
export function dedupeKey(url) {
  const u = new URL(url);
  const params = [...u.searchParams.entries()].filter(([k]) => !PAGINATION_PARAMS.test(k));
  u.search = params.length ? '?' + new URLSearchParams(params).toString() : '';
  u.pathname = u.pathname.replace(/\/?&(page|p|trang)=\d+$/i, '').replace(/\/page\/\d+\/?$/i, '').replace(/\/trang-\d+\/?$/i, '') || '/';
  if (u.pathname.length > 1) u.pathname = u.pathname.replace(/\/+$/, ''); // /a/ và /a là một khi so trùng
  return u.toString();
}

const KINDS = [
  ['cart', /(^|\/)(gio-hang|cart|checkout|thanh-toan|dat-hang)(\/|$|\.)/i],
  ['account', /(^|\/)(dang-nhap|dang-ky|login|register|account|tai-khoan|my-account|signin|signup)(\/|$|\.)/i],
  ['search', /(^|\/)(tim-kiem|search)(\/|$|\.)/i],
  ['contact', /(^|\/)(lien-he|contact|contact-us)(\/|$|\.)/i],
  ['about', /(^|\/)(gioi-thieu|about|about-us|ve-chung-toi)(\/|$|\.)/i],
  ['policy', /(^|\/)(chinh-sach|policy|policies|dieu-khoan|terms|privacy|faq|huong-dan)[^/]*(\/|$|\.)/i],
  ['recruit', /(^|\/)(tuyen-dung|career|careers|jobs)(\/|$|\.)/i],
  ['blog', /(^|\/)(tin-tuc|tin-tuc-su-kien|blog|blogs|news|bai-viet|kien-thuc|cam-nang|chuyen-muc|goc-tu-van|kinh-nghiem|article|articles|post)(\/|$|\.)/i],
  ['product', /(^|\/)(san-pham|product|products|shop|cua-hang|collections|danh-muc|danh-muc-san-pham|nhom-san-pham|loai-san-pham|dong-san-pham|nganh-hang|category|product-category|product-cat|thuong-hieu|brands?|tours?)(\/|$|\.)/i],
  ['service', /(^|\/)(dich-vu|service|services|giai-phap|solutions?)(\/|$|\.)/i],
  ['project', /(^|\/)(du-an|projects?|portfolio|thu-vien|gallery)(\/|$|\.)/i],
  ['booking', /(^|\/)(dat-lich|booking|dat-ban|dat-phong|reservation)(\/|$|\.)/i],
];

// Web PHP kiểu cũ (VD /Lo-Nuong-Banh-Mi-37-Sp.html, /Huong-Dan-...-456-tt.html): loại trang ghi bằng hậu tố sau mã số
const FLAT_SUFFIX = { sp: 'product:detail', p: 'product:detail', pro: 'product:detail', tt: 'blog:detail', tin: 'blog:detail', n: 'blog:detail', news: 'blog:detail', dv: 'service:detail', da: 'project:detail' };

/** Phân loại mẫu trang theo đường dẫn. Trả về {kind, template}. */
export function classify(url) {
  const u = new URL(url);
  // phân trang (/page/2, /page-20, /trang-3) và bản in/chia sẻ (/in, /print, /tw) cùng mẫu với trang danh sách gốc
  const path = u.pathname.replace(/\/?&(page|p|trang)=\d+$/i, '').replace(/\/(page|trang)[-/]?\d+\/?$/i, '').replace(/\/(in|print|tw|fb)\/?$/i, '') || '/';
  // đường dẫn rác của CMS cũ (thực thể HTML bị mã hóa sai: amp%3B…) / điểm gọi xử lý (?file=save) → không phải trang
  if (/amp(%3B|;)|[?&]file=save\b/i.test(u.search)) return { kind: 'junk', template: 'junk' };
  const flat = path.match(/^\/[^/]+-\d+-([a-z]{1,4})\.html?$/i);
  if (flat && FLAT_SUFFIX[flat[1].toLowerCase()]) { const t = FLAT_SUFFIX[flat[1].toLowerCase()]; return { kind: t.split(':')[0], template: t }; }
  if (path === '/' || /^\/(index\.(html?|php))?$/i.test(path) || /^\/[a-z]{2}(-[a-z]{2})?\/?$/i.test(path)) return { kind: 'home', template: 'home' };
  if (u.searchParams.has('s') || u.searchParams.has('q') || u.searchParams.has('keyword')) return { kind: 'search', template: 'search' };
  const segs = path.split('/').filter(Boolean);
  for (const [kind, re] of KINDS) {
    if (re.test(path)) {
      if (['blog', 'product', 'service', 'project'].includes(kind)) {
        // /san-pham → list ; /san-pham/abc → detail ; /danh-muc/abc hoặc /danh-muc-san-pham/cha/con → list
        const idx = segs.findIndex((s) => re.test('/' + s + '/'));
        const rest = segs.length - 1 - idx;
        const isDirectDetail = /\/(products?|san-pham|sp|tours?)\/[^/]+\/?$/i.test(path);
        const isCategory = !isDirectDetail && /danh-muc|nhom-san-pham|loai-san-pham|dong-san-pham|nganh-hang|category|product-cat|collections|thuong-hieu|brands?|chuyen-muc/i.test(path) && rest <= 2;
        return { kind, template: `${kind}:${rest <= 0 || isCategory ? 'list' : 'detail'}` };
      }
      return { kind, template: kind };
    }
  }
  // URL phẳng (ví dụ /gao-st25.html hoặc /abc) — nhóm theo độ sâu + đuôi
  const ext = /\.html?$/i.test(path) ? ':html' : '';
  return { kind: 'other', template: `other:d${segs.length}${ext}` };
}

export function groupTemplates(urls) {
  const groups = new Map();
  for (const url of urls) {
    const c = classify(url);
    if (!groups.has(c.template)) groups.set(c.template, { template: c.template, kind: c.kind, urls: [] });
    groups.get(c.template).urls.push(url);
  }
  return [...groups.values()];
}

/**
 * Kho URL tìm thấy (khóa → URL gốc): giữ tối đa `keep` URL để chọn trang đọc; URL vượt chỉ được đếm
 * (tối đa `count`) để biết quy mô thật của web mà không phải đọc hết.
 */
export function urlStore(keep = 5000, count = 300_000) {
  const kept = new Map(); const extra = new Map();
  return {
    kept, extra,
    add(key, url) {
      if (!kept.has(key) && !extra.has(key)) {
        if (kept.size < keep) kept.set(key, url);
        else if (extra.size < count) extra.set(key, url);
      }
      return kept.get(key) ?? extra.get(key);
    },
    get total() { return kept.size + extra.size; },
  };
}

// ---------- Web nhiều ngôn ngữ ----------
// Hai kiểu hay gặp: mọi ngôn ngữ có tiền tố (/vi/abc, /en/abc), hoặc ngôn ngữ chính không tiền tố (/abc ↔ /en/abc).
const LOCALE_SEG = /^\/([a-z]{2}(?:-[a-z]{2})?)(?=\/|$)/i;
const DEFAULT_LOCALE = 'default'; // ngôn ngữ chính, đường dẫn không có tiền tố
const pathOf = (url) => { try { return new URL(url).pathname; } catch { return null; } };
const trimSlash = (p) => p.replace(/\/+$/, '') || '/';

/**
 * Thống kê ngôn ngữ theo đường dẫn: { codes, counts, main }. codes có ≥ 2 phần tử nghĩa là web nhiều ngôn ngữ.
 * Ngôn ngữ không tiền tố chỉ được tính khi đủ nhiều trang /xx/… là bản dịch của trang không tiền tố
 * (≥ 2 trang và ≥ 30% số trang /xx/) — để nhóm 2 chữ cái không phải ngôn ngữ (vd /xe/…) không bị nhận nhầm.
 */
export function localeStats(urls) {
  const counts = {}; const bare = new Set(); const pref = [];
  for (const u of urls) {
    const p = pathOf(u);
    if (p == null) continue;
    const m = p.match(LOCALE_SEG);
    if (m) { const l = m[1].toLowerCase(); counts[l] = (counts[l] || 0) + 1; pref.push([l, trimSlash(p.slice(m[0].length))]); }
    else bare.add(trimSlash(p));
  }
  const mirrored = {};
  for (const [l, rest] of pref) if (bare.has(rest)) mirrored[l] = (mirrored[l] || 0) + 1;
  const translated = Object.keys(counts).filter((l) => (mirrored[l] || 0) >= 2 && mirrored[l] >= counts[l] * 0.3);
  if (translated.length) {
    counts[DEFAULT_LOCALE] = bare.size;
    return { codes: [DEFAULT_LOCALE, ...translated], counts, main: DEFAULT_LOCALE };
  }
  const codes = Object.keys(counts).filter((l) => counts[l] >= 2);
  if (codes.length < 2) return { codes: [], counts, main: null };
  return { codes, counts, main: [...codes].sort((a, b) => counts[b] - counts[a])[0] };
}

/** Ngôn ngữ của một URL theo thống kê localeStats (null nếu web một ngôn ngữ). */
export function localeOf(url, stats) {
  if (!stats?.codes?.length) return null;
  const m = (pathOf(url) || '').match(LOCALE_SEG);
  const l = m?.[1].toLowerCase();
  if (l && stats.codes.includes(l)) return l;
  return stats.codes.includes(DEFAULT_LOCALE) ? DEFAULT_LOCALE : l || null;
}

const PRIORITY = ['home', 'product:list', 'product:detail', 'blog:list', 'blog:detail', 'service:list', 'service:detail', 'project:list', 'project:detail', 'contact', 'about', 'cart', 'booking', 'account', 'search', 'recruit', 'policy'];

/** Chọn mẫu đại diện: mỗi nhóm lấy URL ngắn nhất & dài nhất (ít/nhiều nội dung khác nhau), tổng ≤ max.
 *  - Không lấy bản dịch (/en/abc) của trang đã chọn (/abc): cùng giao diện & tính năng, chỉ tốn lượt đọc.
 *  - Nhóm trang chi tiết đông (sản phẩm / bài viết ≥ 20 URL) được lấy tới 4 mẫu — nơi có nút mua, phí ship, đánh giá, chia sẻ… */
export function sampleUrls(groups, max = 20, perGroup = 2) {
  const ordered = [...groups].sort((a, b) => rankGroup(a) - rankGroup(b) || b.urls.length - a.urls.length);
  const picked = []; const pickedPaths = new Set();
  const pathKey = (u) => { try { return new URL(u).pathname.replace(/^\/[a-z]{2}(-[a-z]{2})?(?=\/|$)/i, '').replace(/\/+$/, '') || '/'; } catch { return u; } };
  const localeP = (u) => { try { return /^\/[a-z]{2}(-[a-z]{2})?(\/|$)/i.test(new URL(u).pathname) ? 1 : 0; } catch { return 0; } };
  const fresh = (u) => !picked.some((p) => p.url === u) && !pickedPaths.has(pathKey(u));
  const take = (g, u) => { picked.push({ url: u, template: g.template, kind: g.kind }); pickedPaths.add(pathKey(u)); };
  // vòng 1: mỗi nhóm 1 URL (ưu tiên bản ngôn ngữ chính, ngắn nhất) để phủ nhiều nhóm nhất
  for (const g of ordered) {
    if (picked.length >= max) break;
    const u = [...g.urls].sort((a, b) => localeP(a) - localeP(b) || a.length - b.length).find(fresh);
    if (u) take(g, u);
  }
  // vòng 2+: thêm mẫu cho nhóm có nhiều URL (URL dài nhất = nhiều nội dung nhất), bỏ bản dịch của trang đã chọn
  const limitOf = (g) => {
    if (g.urls.slice(0, 5).every((u) => localeP(u))) return 1; // nhóm toàn bản dịch (/en/…): 1 mẫu là đủ
    return g.urls.length >= 20 && /detail|^other:/.test(g.template) ? Math.max(perGroup, 4) : perGroup;
  };
  const maxRounds = Math.max(perGroup, 4);
  for (let k = 1; k < maxRounds; k++) {
    for (const g of ordered) {
      if (picked.length >= max) break;
      if (k >= limitOf(g) || g.urls.length <= k) continue;
      const u = [...g.urls].sort((a, b) => localeP(a) - localeP(b) || b.length - a.length).find(fresh);
      if (u) take(g, u);
    }
  }
  return picked;
}
function rank(t) { const i = PRIORITY.indexOf(t); return i === -1 ? 100 : i; }
// Nhóm URL "phẳng" rất đông (vd /ten-san-pham/ × 10.000) thường là trang chi tiết sản phẩm / bài viết → đọc sớm ngay sau trang danh sách
// (trước đây xếp cuối nên web lớn hết giờ trước khi mở được trang sản phẩm nào). Bản dịch (/en/…) xếp sau bản ngôn ngữ chính.
function rankGroup(g) {
  const base = rank(g.template);
  if (base !== 100 || !/^other:/.test(g.template)) return base;
  let localePrefixed = false;
  try { localePrefixed = g.urls.slice(0, 5).every((u) => /^\/[a-z]{2}(-[a-z]{2})?\/./i.test(new URL(u).pathname)); } catch {}
  if (g.urls.length >= 20) return localePrefixed ? 50 : 2.5;
  return localePrefixed ? 101 : 100;
}

// ---------- robots.txt (RFC 9309, phần cơ bản) ----------
export function parseRobots(text, agent = 'mbws-quotebot') {
  const groups = []; let cur = null; let lastWasAgent = false;
  const sitemaps = [];
  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const key = m[1].toLowerCase(); const val = m[2].trim();
    if (key === 'sitemap') { sitemaps.push(val); continue; }
    if (key === 'user-agent') {
      if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); }
      cur.agents.push(val.toLowerCase()); lastWasAgent = true; continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'allow' || key === 'disallow') cur.rules.push({ allow: key === 'allow', path: val });
  }
  const mine = groups.filter((g) => g.agents.some((a) => a !== '*' && agent.toLowerCase().includes(a)));
  const chosen = mine.length ? mine : groups.filter((g) => g.agents.includes('*'));
  const rules = chosen.flatMap((g) => g.rules).filter((r) => r.path !== '' || r.allow);
  return { rules, sitemaps };
}

export function robotsAllows(robots, url) {
  if (!robots) return true;
  const u = new URL(url);
  const target = u.pathname + u.search;
  let best = null;
  for (const r of robots.rules) {
    if (!r.path) continue;
    const re = new RegExp('^' + r.path.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$'));
    if (re.test(target) && (!best || r.path.length > best.path.length || (r.path.length === best.path.length && r.allow))) best = r;
  }
  return best ? best.allow : true;
}

/**
 * Người dùng chỉ cần gõ tên miền. Nhận "abc.vn", "www.abc.vn", "https://abc.vn/trang-bat-ky"
 * → trả về trang chủ "https://abc.vn/" (hoặc "https://www.abc.vn/"). Không phải tên miền → null.
 */
export function normalizeDomain(raw) {
  let s = String(raw || '').trim().replace(/\s+/g, '');
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s.replace(/^\/+/, '');
  let u;
  try { u = new URL(s); } catch { return null; }
  if (!['http:', 'https:'].includes(u.protocol)) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  const labels = host.split('.');
  const valid = host.length <= 253 && labels.length >= 2 && labels.every((l) => /^[a-z0-9-]{1,63}$/.test(l) && !l.startsWith('-') && !l.endsWith('-'))
    && /^(xn--[a-z0-9-]+|[a-z]{2,63})$/.test(labels[labels.length - 1]); // đuôi tên miền là chữ (không nhận địa chỉ IP)
  if (!valid) return null;
  return `${u.protocol}//${host}${u.port ? ':' + u.port : ''}/`;
}
export const domainOf = (url) => new URL(url).hostname.replace(/^www\./, '');
