// Worker khảo sát website tham khảo.
//  - Máy local: chạy như TIẾN TRÌNH CON riêng (cô lập, không mang khóa/secret): node worker.js <config.json>
//    → ghi kết quả (manifest dẫn chứng) ra config.outFile.
//  - Serverless (Vercel): gọi trực tiếp runSurvey(cfg) trong hàm — mỗi lần gọi hàm đã là một môi trường cô lập.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { launchChromium, devicesPreset, IS_SERVERLESS } from './browser.js';
import { normalizeInput, normalizeUrl, isHtmlCandidate, sameSite, dedupeKey, groupTemplates, sampleUrls, parseRobots, robotsAllows, classify, localeStats, localeOf, urlStore } from './urls.js';
import { assertPublicUrl, assertPublicHost, safeFetchText } from './ssrf.js';
import { detectInPage } from './detect.js';
import { layoutSignatureInPage, clusterLayouts } from './layout.js';

export const CRAWLER_VERSION = 'mbws-crawler/0.1 (playwright 1.56)';
const UA_TOKEN = 'MBWS-QuoteBot';
// Tên tự xưng công khai của bộ quét. Trước dùng "Chrome … + MBWS-QuoteBot/0.1 (+…)": tường lửa (Plesk / nền tảng Mắt Bão)
// coi kiểu "giả trình duyệt nhưng có chữ bot" là công cụ tấn công → HTTP 403. Đúng chuỗi "MBWS-QuoteBot" thì được phép.
const BOT_UA = process.env.CRAWLER_USER_AGENT || UA_TOKEN;

/** Quét một web mẫu. Trả về manifest dẫn chứng; ảnh chụp ghi vào cfg.assetDir. */

// ---------- Nhận diện trang chặn bot (CAPTCHA / tường lửa chống bot) ----------
// Web lớn (alibaba, shopee...) thường trả trang này cho IP máy chủ đám mây. Không vượt qua — chỉ báo rõ.
const WALL_URL = /_____tmd_____|\/punish\b|captcha|\/cdn-cgi\/challenge|__cf_chl|validate\.perfdrive|\/sorry\/index|\/verify\/(traffic|captcha|human)|\/(anti-?bot|bot-?check)\b/i;
// Script nặng của bên thứ ba (quảng cáo, đo lường, chat, video nhúng): chặn khi quét chế độ nhẹ — bộ nhận diện chỉ đọc thẻ HTML nên không ảnh hưởng
const HEAVY_3P = /(^|\.)(googletagmanager\.com|google-analytics\.com|doubleclick\.net|googlesyndication\.com|googleadservices\.com|facebook\.net|hotjar\.com|clarity\.ms|analytics\.tiktok\.com|criteo\.(com|net)|adnxs\.com|taboola\.com|outbrain\.com|subiz\.(com|xyz)|tawk\.to|crisp\.chat|intercom(cdn)?\.io|zopim\.com|onesignal\.com|youtube\.com|ytimg\.com|vimeo\.com)$/i;
const WALL_TITLE = /captcha|just a moment|attention required|access denied|are you a robot|security check|interception|verif(y|ying) you are human|robot check|request blocked|bị chặn|xác minh/i;
const WALL_TEXT = /captcha|verify you are human|are you a robot|unusual traffic|slide to verify|press (&|and) hold|access denied|request (was )?blocked|checking your browser|enable javascript and cookies to continue|xác minh bạn không phải|lưu lượng truy cập bất thường/i;
// Dấu hiệu DOM đặc trưng của trang chặn (không tính reCAPTCHA trong form liên hệ thông thường)
const WALL_MARKER_JS = () => !!document.querySelector('#px-captcha, #challenge-form, .cf-challenge, #cf-challenge-running, [id^="nc_1_"], .nc-container, #nocaptcha, iframe[src*="captcha-delivery"], iframe[src*="/punish"], #baxia-punish');
/**
 * Loại trang của một nhóm URL = loại xuất hiện NHIỀU NHẤT trong các trang đã đọc mẫu, khi chiếm ≥ nửa số trang đọc.
 * (Trước đây lấy loại của trang đọc ĐẦU TIÊN: nhóm 10.589 trang sản phẩm có trang đầu là danh mục /gip/
 * → 1/4 không đủ nửa → "không rõ loại" → không đếm sản phẩm nào.)
 */
export function majorityKind(kinds, sampledCount) {
  const tally = new Map();
  for (const k of kinds) if (k) tally.set(k, (tally.get(k) || 0) + 1);
  let best = null; let n = 0;
  for (const [k, c] of tally) if (c > n) { best = k; n = c; }
  return best && n * 2 >= sampledCount ? best : null;
}

export function botWall({ url = '', title = '', text = '', marker = false }) {
  const len = text.length;
  if (WALL_URL.test(url)) return 'chuyển tới trang xác minh';
  if (marker && len < 5000) return 'CAPTCHA chống bot';
  if (WALL_TITLE.test(title) && len < 5000) return `trang "${title.slice(0, 40)}"`;
  if (WALL_TEXT.test(text) && len < 3000) return 'yêu cầu xác minh không phải robot';
  return null;
}

export async function runSurvey(cfg, opts = {}) {
const MAX_URLS = Math.min(Math.max(Number(cfg.maxUrls) || 20, 1), 40);
const SHOT_MAX_H = Math.min(Math.max(Number(cfg.shotMaxHeight) || 6000, 900), 8000);
const SHOT_Q = Math.min(Math.max(Number(cfg.shotQuality) || 55, 30), 80);
const BUDGET_MS = Math.min(Number(cfg.budgetMs) || 240000, 600000);
// Chế độ nhẹ (Vercel/Lambda: Chromium một tiến trình, ít bộ nhớ): không tải ảnh/phông, cuộn ít, bỏ ảnh mobile
const LIGHT = cfg.light ?? IS_SERVERLESS;
const MAX_REQUESTS = 2500; // trần request MỖI TRANG (trước đây tính chung cả lượt quét → 1 trang chủ bắn ~2.800 request làm chặn hết trang sau)
const BLANK_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const started = Date.now();
const timeLeft = () => BUDGET_MS - (Date.now() - started);

const result = {
  crawler_version: CRAWLER_VERSION, input: cfg.url, started_at: new Date().toISOString(),
  robots: { status: 'unknown' }, sitemap: { status: 'unknown', urls: 0 },
  discovered: [], templates: [], pages: [], errors: [], blocked_requests: 0, generator: null,
};

opts.onResult?.(result); // cho phép bên gọi lấy kết quả dở dang khi hết giờ
const log = opts.log || ((...a) => process.stderr.write(`[crawler +${Math.round((Date.now() - started) / 1000)}s] ${a.join(' ')}\n`));
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const finish = (ok, fatal) => {
  result.ok = ok; if (fatal) result.fatal = fatal;
  result.finished_at = new Date().toISOString();
  return result;
};
fs.mkdirSync(cfg.assetDir, { recursive: true });

  let start = normalizeInput(cfg.url);
  if (!start) return finish(false, 'URL không hợp lệ');
  try { await assertPublicUrl(start); } catch (e) {
    // Tên miền gốc không có địa chỉ (nhiều web chỉ chạy ở www.) → thử www. trước khi báo lỗi
    const u0 = new URL(start);
    if (!e.dns || e.transient || u0.hostname.startsWith('www.')) return finish(false, e.message);
    const alt = new URL(start); alt.hostname = 'www.' + u0.hostname;
    try { await assertPublicUrl(alt.toString()); start = alt.toString(); log('tên miền gốc không có địa chỉ → quét', start); }
    catch { return finish(false, `${e.message} Đã thử cả www.${u0.hostname} cũng không được. Kiểm tra lại tên miền với khách, hoặc tick tính năng tay ở mục 2.`); }
  }
  try { await safeFetchText(start, { userAgent: UA_TOKEN, maxBytes: 4000 }); } catch (e) {
    const code = String(e?.cause?.code || e?.code || e?.message || '');
    if (/CERT|SSL|TLS/i.test(code)) {
      const alt = new URL(start); alt.hostname = alt.hostname.startsWith('www.') ? alt.hostname.slice(4) : 'www.' + alt.hostname;
      try { await assertPublicUrl(alt.toString()); await safeFetchText(alt.toString(), { userAgent: UA_TOKEN, maxBytes: 4000 }); log('chứng chỉ SSL lỗi ở', start, '→ dùng', alt.toString()); start = alt.toString(); } catch { /* cả hai lỗi: để bước mở trang chủ xử lý */ }
    }
  }
  const root = new URL(start);
  const rootHost = root.hostname;

  // Khởi động Chromium song song trong lúc đọc robots.txt & sitemap (tiết kiệm 1–3 giây khởi động)
  const browserPromise = launchChromium().catch((e) => ({ __err: e }));

  // robots.txt — chỉ dẫn cho crawler, không phải giấy phép truy cập
  let robots = null;
  try {
    const r = await safeFetchText(`${root.origin}/robots.txt`, { userAgent: UA_TOKEN, timeoutMs: 8000 });
    if (r.status === 200) { robots = parseRobots(r.text, UA_TOKEN); result.robots = { status: 'found', rules: robots.rules.length, sitemaps: robots.sitemaps }; }
    else result.robots = { status: r.status >= 500 ? 'server_error' : 'not_found', http: r.status };
  } catch (e) { result.robots = { status: 'error', error: e.message }; }
  if (result.robots.status === 'server_error') {
    const b0 = await browserPromise; if (b0 && !b0.__err) await b0.close().catch(() => {});
    return finish(false, 'robots.txt trả lỗi 5xx — theo RFC 9309 tạm coi như cấm toàn bộ; thử lại sau.');
  }

  // Giữ 5.000 URL để chọn trang đọc; URL vượt chỉ đếm (theo nhóm mẫu, ngôn ngữ) để biết quy mô thật —
  // sitemap một tệp có thể chứa hàng chục nghìn URL (vd 21.059 URL song ngữ).
  const store = urlStore(5000, 300_000);
  const discovered = store.kept; // dedupeKey → url (được chọn để đọc)
  const counted = store.extra; // dedupeKey → url (chỉ đếm)
  const addUrl = (raw, base) => {
    const u = normalizeUrl(raw, base);
    if (!u || !sameSite(u, rootHost) || !isHtmlCandidate(u) || classify(u).kind === 'junk') return; // bỏ đường dẫn rác của CMS cũ
    if (!robotsAllows(robots, u)) {
      result.robots.disallowed = (result.robots.disallowed || 0) + 1;
      const kb = dedupeKey(u).replace(/^(https?:\/\/)www\./, '$1');
      if (robotsSeen.size < 2000) robotsSeen.set(kb, dedupeKey(u));
      return;
    }
    const k = dedupeKey(u);
    const key = k.replace(/^(https?:\/\/)www\./, '$1'); // www.x.vn và x.vn là một trang
    return store.add(key, u); // giữ đường dẫn gốc để mở đúng trang
  };
  const sitemapOf = new Map(); // URL → tên file sitemap chứa nó
  const robotsSeen = new Map(); // liên kết thấy trên trang đã đọc nhưng robots.txt không cho máy quét vào — chỉ dùng để đếm

  log('robots', result.robots.status);
  // sitemap (tải song song tối đa 4 tệp / lượt, giới hạn 12 giây cho bước đọc sitemap để không treo trên web chậm)
  try {
    const candidates = robots?.sitemaps?.length ? robots.sitemaps.slice(0, 5) : [`${root.origin}/sitemap.xml`, `${root.origin}/sitemap_index.xml`, `${root.origin}/wp-sitemap.xml`];
    let fetched = 0; const queue = [...candidates]; const smDeadline = Date.now() + 12000;
    let childSitemaps = 0; let urlsetCount = 0; let urlsetLocs = 0; // để ước lượng quy mô thật
    while (queue.length && fetched < 12 && Date.now() < smDeadline && timeLeft() > 50000) {
      const batch = [];
      while (batch.length < 4 && queue.length && fetched + batch.length < 12) {
        const sm = queue.shift();
        if (sameSite(sm, rootHost)) batch.push(sm);
      }
      if (!batch.length) break;
      fetched += batch.length;
      const resList = await Promise.all(batch.map((sm) => safeFetchText(sm, { userAgent: UA_TOKEN, maxBytes: 5_000_000, timeoutMs: 7000 }).catch(() => null)));
      for (let bi = 0; bi < batch.length; bi++) {
        const sm = batch[bi]; const r = resList[bi];
        if (!r || r.status !== 200 || !/<(urlset|sitemapindex)/i.test(r.text)) continue;
        const locs = [...r.text.matchAll(/<loc>\s*(?:<!\[CDATA\[)?\s*([^<\]]+?)\s*(?:\]\]>)?\s*<\/loc>/gi)].map((m) => m[1].trim());
        if (/<sitemapindex/i.test(r.text)) {
          childSitemaps += locs.length;
          const prio = (u) => (/product|san-?pham|sanpham/i.test(u) ? 3 : /post|bai-?viet|tin-?tuc|news|blog|article/i.test(u) ? 2 : 1);
          const sorted = [...locs].sort((a, b) => prio(b) - prio(a));
          queue.push(...sorted.slice(0, 10));
        } else {
          urlsetCount++; urlsetLocs += locs.length;
          const name = sm.split('/').pop().toLowerCase(); locs.forEach((l) => { const k = addUrl(l); if (k) sitemapOf.set(k, name); });
        }
        result.sitemap = { ...result.sitemap, status: 'found', urls: discovered.size + counted.size };
      }
    }
    if (result.sitemap.status !== 'found') result.sitemap = { status: 'not_found', urls: 0 };
    // Sitemap chính liệt kê N sitemap con mà mới đọc được vài cái → ước lượng tổng URL = N × trung bình URL/sitemap con
    if (childSitemaps > urlsetCount && urlsetCount) result.sitemap.estimated_urls = Math.min(5_000_000, Math.round((urlsetLocs / urlsetCount) * childSitemaps));
    if (counted.size) { // đọc đủ sitemap nhưng vượt 5.000 URL → quy mô thật là tổng số URL đếm được
      result.sitemap.beyond_cap = counted.size;
      result.sitemap.estimated_urls = Math.max(result.sitemap.estimated_urls || 0, discovered.size + counted.size);
    }
    result.sitemap.child_sitemaps = childSitemaps;
  } catch (e) { result.sitemap = { status: 'error', error: e.message }; }

  log('sitemap', result.sitemap.status, discovered.size);
  const resolvedBrowser = await browserPromise;
  if (resolvedBrowser?.__err) throw resolvedBrowser.__err;
  let browser = resolvedBrowser;
  // trần request tính theo từng tab (nhiều trang đọc song song)
  const pageReqs = new WeakMap();
  const guard = async (route) => {
    const req = route.request();
    let u; try { u = new URL(req.url()); } catch { return route.abort(); }
    if (u.protocol === 'data:' || u.protocol === 'blob:') return route.continue();
    if (!['http:', 'https:'].includes(u.protocol)) return route.abort('blockedbyclient');
    // không gửi form / ghi dữ liệu
    if (!['GET', 'HEAD'].includes(req.method())) { result.blocked_requests++; return route.abort('blockedbyclient'); }
    const isMainNav = req.isNavigationRequest() && req.frame().parentFrame() === null;
    if (!isMainNav) { // không bao giờ chặn điều hướng trang chính
      let pg = null; try { pg = req.frame().page(); } catch {}
      if (pg) { const n = (pageReqs.get(pg) || 0) + 1; pageReqs.set(pg, n); if (n > MAX_REQUESTS) return route.abort('blockedbyclient'); }
    }
    // điều hướng khung chính chỉ trong host được duyệt
    if (req.isNavigationRequest() && req.frame().parentFrame() === null && !sameSite(req.url(), rootHost)) { result.blocked_requests++; return route.abort('blockedbyclient'); }
    try { await assertPublicHost(u.hostname); } catch { result.blocked_requests++; return route.abort('blockedbyclient'); }
    if (req.resourceType() === 'media' || (LIGHT && req.resourceType() === 'font')) return route.abort();
    // chế độ nhẹ: trả ảnh 1×1 thay vì hủy — web có onerror tải lại ảnh sẽ lặp vô hạn nếu ảnh bị hủy
    if (LIGHT && req.resourceType() === 'image') return route.fulfill({ status: 200, contentType: 'image/gif', body: BLANK_GIF });
    // luôn chặn tracker/quảng cáo/video bên thứ 3 (detectInPage đọc trực tiếp thẻ script/iframe trong HTML nên không ảnh hưởng nhận diện)
    if (HEAVY_3P.test(u.hostname) && !sameSite(req.url(), rootHost)) return route.abort();
    return route.continue();
  };
  const mkContext = async (opts) => {
    const ctx = await browser.newContext({ ...opts, javaScriptEnabled: !staticMode, ignoreHTTPSErrors: certLax, userAgent: BOT_UA, acceptDownloads: false, serviceWorkers: 'block', locale: 'vi-VN' });
    await ctx.route('**/*', guard);
    return ctx;
  };
  let desktop; let mobile; let staticMode = false; // staticMode: chỉ đọc HTML máy chủ trả về (không chạy JavaScript)
  let certLax = false; // web mẫu lỗi chứng chỉ SSL → vẫn đọc trang (bộ quét chỉ đọc, không gửi dữ liệu)
  const openContexts = async () => {
    desktop = await mkContext({ viewport: { width: 1366, height: 900 } });
    mobile = LIGHT ? null : await mkContext({ ...(await devicesPreset('iPhone 13')) });
  };
  await openContexts();
  // Trình duyệt sập (trang quá nặng) → mở lại để quét tiếp
  const ensureBrowser = async (force = false) => {
    if (!force && browser.isConnected()) return;
    log(force ? 'khởi động lại trình duyệt' : 'mở lại trình duyệt sau khi sập');
    await browser.close().catch(() => {});
    browser = await launchChromium();
    await openContexts();
  };
  // Chromium serverless (một tiến trình) có thể tắt hẳn khi đóng hết tab → mở tab thất bại thì khởi động lại 1 lần
  const newPage = async () => {
    try { return await desktop.newPage(); } catch (e) { log('mở tab lỗi:', e.message.split('\n')[0].slice(0, 120)); await ensureBrowser(true); return desktop.newPage(); }
  };
  // Web cắt kết nối / không phản hồi máy quét (thường chặn IP máy chủ đám mây, nước ngoài) — quét tĩnh cũng không giúp
  const NET_BLOCK = /ERR_CONNECTION_RESET|ERR_CONNECTION_REFUSED|ERR_CONNECTION_CLOSED|ERR_EMPTY_RESPONSE|ERR_TIMED_OUT|ERR_CONNECTION_TIMED_OUT|ERR_ADDRESS_UNREACHABLE|ERR_SSL_PROTOCOL_ERROR/i; // (quá thời gian chờ không tính: web chậm vẫn có thể đọc bằng HTML tĩnh)
  const CRASH = /Target page, context or browser has been closed|Target closed|browser has disconnected|has crashed|Page crashed/i;

  const visited = new Set();
  let shot = 0;
  async function visit(url, template, kind, retry = true) {
    const vkey = url.replace(/^(https?:\/\/)www\./, '$1');
    if (visited.has(vkey) || timeLeft() < 15000) return null;
    visited.add(vkey);
    log('visit', url);
    const page = { url, template, kind, captured_at: new Date().toISOString(), features: [] };
    let p;
    try { await ensureBrowser(); p = await newPage(); } catch (e) {
      page.error = e.message.split('\n')[0]; log('lỗi trình duyệt', url, page.error.slice(0, 160));
      page.error = 'Trình duyệt quét không khởi động được trên máy chủ đám mây'; result.errors.push({ url, error: page.error }); result.pages.push(page); return page;
    }
    try {
      const isHome = template === 'home';
      const resp = await p.goto(url, { waitUntil: 'domcontentloaded', timeout: isHome ? 22000 : 16000 });
      page.status = resp?.status() ?? null;
      if (page.status >= 400) throw new Error(`HTTP ${page.status}`);
      page.cdn = (() => { const h = resp?.headers() || {}; return h['cf-ray'] ? 'Cloudflare' : h['x-amz-cf-id'] ? 'Amazon CloudFront' : /bunnycdn/i.test(h.server || '') ? 'BunnyCDN' : h['x-fastly-request-id'] || /fastly/i.test(h['x-served-by'] || '') ? 'Fastly' : /akamai/i.test(h.server || '') || h['x-akamai-transformed'] ? 'Akamai' : h['x-cache'] && /hit/i.test(h['x-cache']) ? `CDN/cache (${h['x-cache']})` : null; })();
      await p.waitForLoadState('networkidle', { timeout: isHome ? 1800 : 800 }).catch(() => {});
      await p.evaluate(async (maxSteps) => {
        const step = Math.max(500, window.innerHeight * 0.95);
        for (let y = 0, i = 0; y < document.documentElement.scrollHeight && i < maxSteps; y += step, i++) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 80)); }
        window.scrollTo(0, 0);
      }, LIGHT ? 4 : (isHome ? 6 : 4)).catch(() => {});
      await p.waitForLoadState('networkidle', { timeout: isHome ? 700 : 350 }).catch(() => {});
      await p.waitForTimeout(150);
      const finalUrl = p.url();
      if (!sameSite(finalUrl, rootHost)) throw new Error(`Chuyển hướng ra ngoài phạm vi: ${finalUrl}`);
      page.final_url = finalUrl;
      const pageTitle = await p.title().catch(() => '');
      if (/\/(404|error-?404|not-?found)(\.(php|html?|aspx?))?\/?$/i.test(new URL(finalUrl).pathname) || /^(404\b|không tìm thấy trang|page not found|not found\b)/i.test(pageTitle.trim())) throw new Error('HTTP 404 (trang không tồn tại — máy chủ trả về trang báo lỗi)');
      const text = (await p.evaluate(() => document.body?.innerText || '')).toLowerCase();
      const wall = botWall({ url: finalUrl, title: await p.title().catch(() => ''), text, marker: await p.evaluate(WALL_MARKER_JS).catch(() => false) });
      if (wall) {
        page.blocked = wall;
        page.features.push({ feature: null, detail: `Trang chặn máy quét (${wall}) — không vượt qua`, verification: 'unverified' });
      }
      const d = await p.evaluate(detectInPage);
      page.title = d.title; page.lang = d.lang; page.text_excerpt = d.text_excerpt; page.price_count = d.price_count; page.page_kind = d.page_kind; page.metrics = d.metrics;
      page.layout = await p.evaluate(layoutSignatureInPage).catch(() => null);
      page.list_items = d.list_items; // số mục bài viết / sản phẩm / dịch vụ hiện trên trang (trang danh sách)
      page.pagination_max = d.pagination_max; // số trang cuối của phân trang (ước tổng = số mục × số trang)
      if (!page.blocked) page.features = d.features;
      if (!page.blocked && page.cdn) page.features.push({ feature: 'CACHE_CDN', detail: `Máy chủ trả về qua ${page.cdn}`, verification: 'inferred' });
      if (d.generator && !result.generator) result.generator = d.generator;
      page.links_count = d.links.length;
      d.links.forEach((h) => addUrl(h, finalUrl));
      // ảnh desktop (6 trang đầu chụp toàn trang gọn, trang 7–10 chụp màn hình đầu, sau đó bỏ chụp để tiết kiệm thời gian mà vẫn quét đủ tính năng)
      // + ảnh mobile cho 2 trang chính chạy song song với ảnh desktop
      const shotIdx = ++shot;
      const n = String(shotIdx).padStart(3, '0');
      const mobileTask = mobile && shotIdx <= 2 ? (async () => {
        const pm = await mobile.newPage();
        try {
          await pm.goto(finalUrl, { waitUntil: 'domcontentloaded', timeout: 14000 });
          await pm.waitForLoadState('networkidle', { timeout: 1200 }).catch(() => {});
          const bufM = await pm.screenshot({ type: 'jpeg', quality: SHOT_Q, timeout: 10000 });
          const mFile = path.join(cfg.assetDir, `${n}-mobile.jpg`);
          fs.writeFileSync(mFile, bufM);
          page.mobile = { file: path.basename(mFile), hash: sha256(bufM), viewport: '390x844' };
        } catch (e) { page.mobile_error = e.message.split('\n')[0]; } finally { await pm.close().catch(() => {}); }
      })() : null;
      if (shotIdx <= 10) {
        try {
          const dFile = path.join(cfg.assetDir, `${n}-desktop.jpg`);
          let bufD;
          if (shotIdx <= 6) {
            const height = await p.evaluate((maxH) => Math.min(document.documentElement.scrollHeight, maxH), SHOT_MAX_H);
            try { bufD = await p.screenshot({ type: 'jpeg', quality: SHOT_Q, clip: { x: 0, y: 0, width: 1366, height: Math.max(height, 900) }, fullPage: true, timeout: 10000 }); }
            catch { bufD = await p.screenshot({ type: 'jpeg', quality: SHOT_Q, timeout: 8000 }); }
          } else {
            bufD = await p.screenshot({ type: 'jpeg', quality: SHOT_Q, timeout: 8000 });
          }
          fs.writeFileSync(dFile, bufD);
          page.desktop = { file: path.basename(dFile), hash: sha256(bufD), viewport: '1366x900' };
        } catch (e) { page.shot_error = e.message.split('\n')[0]; log('không chụp được ảnh', url, page.shot_error.slice(0, 120)); }
      }
      if (mobileTask) await mobileTask;
    } catch (e) {
      page.error = e.message.split('\n')[0]; page.error_raw = page.error;
      log('lỗi trang', url, staticMode ? '(HTML tĩnh)' : '(JS)', page.error.slice(0, 200));
      if (CRASH.test(page.error)) {
        page.error = 'Trình duyệt quét bị quá tải khi mở trang này (trang quá nặng cho máy chủ đám mây)';
        if (retry && timeLeft() > 40000) { // mở lại trình duyệt, thử lại một lần
          await p.close().catch(() => {});
          visited.delete(vkey);
          await ensureBrowser().catch(() => {});
          return visit(url, template, kind, false);
        }
      }
      result.errors.push({ url, error: page.error });
    } finally { await p.close().catch(() => {}); }
    result.pages.push(page);
    return page;
  }

  let homeFail = null;
  try {
    let home = await visit(start, 'home', 'home');
    const CERT = /ERR_CERT_|ERR_SSL_|SSL_ERROR|SSL_PROTOCOL|certificate/i;
    if (home?.error && CERT.test(home.error_raw || home.error) && timeLeft() > 40000) {
      const certErr = (home.error_raw || home.error).match(/ERR_[A-Z_]+/)?.[0] || 'lỗi chứng chỉ';
      const firstUrl = start;
      const drop = (pg, url) => { result.pages = result.pages.filter((x) => x !== pg); result.errors = result.errors.filter((x) => x.url !== url); visited.delete(url.replace(/^(https?:\/\/)www\./, '$1')); };
      drop(home, start);
      // 1) chứng chỉ thường chỉ cấp cho tên miền có hoặc không có www → thử dạng còn lại
      const alt = new URL(start); alt.hostname = alt.hostname.startsWith('www.') ? alt.hostname.slice(4) : 'www.' + alt.hostname;
      let h2 = null;
      try { await assertPublicUrl(alt.toString()); h2 = await visit(alt.toString(), 'home', 'home'); } catch { h2 = null; }
      if (h2 && !h2.error && !h2.blocked) { home = h2; start = alt.toString(); }
      else {
        // 2) vẫn lỗi → đọc trang bỏ qua lỗi chứng chỉ (chỉ đọc nội dung công khai)
        if (h2) drop(h2, alt.toString());
        certLax = true; await ensureBrowser(true);
        home = await visit(start, 'home', 'home');
      }
      result.cert_issue = { host: new URL(firstUrl).hostname, error: certErr, used: start, lax: certLax };
      log('lỗi chứng chỉ SSL', certErr, '→', certLax ? 'đọc bỏ qua chứng chỉ' : 'dùng ' + start);
    }
    // Trang chủ bị chặn (trang chống bot) hoặc quá nặng làm sập trình duyệt → quét lại bản HTML tĩnh (tắt JavaScript):
    // nhẹ, tránh được script chống bot; web dựng sẵn HTML (WordPress, sàn lớn có SSR…) vẫn đọc được tính năng.
    const netBlock = home?.error && NET_BLOCK.test(home.error_raw || home.error);
    const denied = home?.error && /^HTTP (401|403|429|451)\b/.test(home.error_raw || home.error); // web từ chối truy cập: quét tĩnh hay quét từ máy khác cũng vậy
    if (home && (home.blocked || home.error) && !netBlock && !denied && timeLeft() > 40000) {
      const why = home.blocked ? `bị chặn (${home.blocked})` : home.error;
      log('chuyển sang quét HTML tĩnh:', why);
      result.pages = result.pages.filter((x) => x !== home);
      result.errors = result.errors.filter((x) => x.url !== start);
      visited.delete(start.replace(/^(https?:\/\/)www\./, '$1'));
      staticMode = true;
      await ensureBrowser(true); // khởi động lại sạch (đóng tab trên Chromium một tiến trình có thể làm tắt trình duyệt)
      const st = await visit(start, 'home', 'home');
      const usable = st && !st.error && !st.blocked && ((st.metrics?.elements || 0) >= 300 || (st.links_count || 0) >= 20);
      log('HTML tĩnh:', st?.status, JSON.stringify(st?.title || ''), st?.final_url || '', 'phần tử', st?.metrics?.elements, 'link', st?.links_count, st?.blocked || st?.error || '', usable ? '→ dùng được' : '→ không dùng được');
      if (usable) { home = st; result.static_mode = { reason: why }; }
      else if (st?.blocked) home = { ...home, error: null, blocked: `${st.blocked}, cả khi tắt JavaScript` };
      else if (st && !st.error) home = { ...home, error: null, blocked: `chỉ trả trang gần như rỗng cho máy quét (~${st.metrics?.elements || 0} phần tử) — có thể chặn IP máy chủ đám mây / nước ngoài` };
    }
    // Vẫn không đọc được → dừng: kết quả rỗng sẽ cho giá sai
    if (home?.blocked) homeFail = `Web mẫu chặn máy quét (${home.blocked}). Thử "Quét lại" sau, quét bằng bản chạy trên máy, hoặc tick tính năng tay.`;
    else if (denied && /429/.test(home.error)) homeFail = 'Web mẫu đang giới hạn số lượt truy cập (HTTP 429). Thử "Quét lại" sau vài phút, hoặc tick tính năng tay.';
    else if (denied) homeFail = `Web mẫu từ chối máy quét (${home.error}: tường lửa của web chặn công cụ tự động — quét từ máy khác cũng bị). Tick tính năng tay ở mục 2, hoặc nhờ quản trị web cho phép "MBWS-QuoteBot".`;
    else if (netBlock) homeFail = `Web mẫu từ chối kết nối từ máy chủ quét (${(home.error_raw || home.error).match(NET_BLOCK)?.[0] || 'mất kết nối'}) — thường do web chặn IP máy chủ đám mây / nước ngoài. Quét bằng bản chạy trên máy (mạng Việt Nam), hoặc tick tính năng tay.`;
    else if (home?.error && /quá tải/.test(home.error)) homeFail = `Không mở được trang chủ: ${home.error}. Quét bằng bản chạy trên máy, hoặc tick tính năng tay.`;
    else if (home?.error && /ERR_CERT_|ERR_SSL_|certificate/i.test(home.error_raw || home.error)) homeFail = `Chứng chỉ bảo mật (SSL) của web mẫu bị lỗi (${(home.error_raw || home.error).match(/ERR_[A-Z_]+/)?.[0] || 'chứng chỉ'}) — trình duyệt của khách cũng sẽ báo "không an toàn". Kiểm tra lại địa chỉ web với khách, hoặc tick tính năng tay.`;
    else if (home?.error) homeFail = `Không mở được trang chủ: ${home.error}. Thử "Quét lại", kiểm tra địa chỉ web, hoặc tick tính năng tay.`;
    if (homeFail) {
      // loại chặn có thể do IP máy quét (nước ngoài / máy chủ đám mây) → bên gọi có thể chuyển cho bộ quét đặt tại Việt Nam
      result.block_kind = netBlock ? 'net' : denied ? 'denied' : home?.blocked ? 'wall' : null;
      return finish(false, homeFail);
    }
    // Đọc nhiều trang song song (máy local: 5 tab; máy chủ đám mây ít bộ nhớ: 1 tab) để hoàn tất quét nhanh trong ~10–25 giây
    const CONC = LIGHT ? 1 : Math.min(5, Math.max(1, Number(cfg.concurrency) || 5));
    const pool = async (items, fn) => {
      let i = 0;
      const worker = async () => {
        while (i < items.length && visited.size < MAX_URLS && timeLeft() > 15000) { const it = items[i++]; await fn(it); }
      };
      await Promise.all(Array.from({ length: CONC }, worker));
    };
    const visitWithAlt = async (s, groupsRef) => {
      const resPage = await visit(s.url, s.template, s.kind);
      // Nếu trang mẫu bị lỗi (404/500), thử 1 URL khác trong nhóm để không bỏ lỡ cả nhóm mẫu trang
      if (resPage?.error && visited.size < MAX_URLS && timeLeft() > 15000) {
        const grp = groupsRef.find((g) => g.template === s.template);
        const alt = grp?.urls?.find((u) => !visited.has(u.replace(/^(https?:\/\/)www\./, '$1')));
        if (alt) await visit(alt, s.template, s.kind);
      }
    };
    // mở rộng khám phá qua một số trang menu khác loại (lấy trên cả discovered + counted để sitemap > 5.000 URL đầu không làm sót trang danh mục/liên hệ)
    const firstGroups = groupTemplates([...discovered.values(), ...counted.values()]).filter((g) => g.template !== 'home');
    await pool(sampleUrls(firstGroups, Math.min(6, MAX_URLS - 1), 1), (s) => visitWithAlt(s, firstGroups));
    const groups = groupTemplates([...discovered.values(), ...counted.values()]);
    result.templates = groups.map((g) => ({ template: g.template, kind: g.kind, url_count: g.urls.length, examples: g.urls.slice(0, 5) }));
    await pool(sampleUrls(groups, MAX_URLS, 2), (s) => visitWithAlt(s, groups));
  } finally {
    await browser.close().catch(() => {});
  }
  log('done', visited.size);
  result.discovered = [...discovered.values()];
  // đếm mẫu trang / sản phẩm / bài viết gồm cả liên kết robots.txt cấm vào (thấy trên trang đã đọc, không truy cập)
  const seenOnly = [...robotsSeen.entries()].filter(([k]) => !discovered.has(k) && !counted.has(k)).map(([, u]) => u);
  result.robots_seen = seenOnly;
  // nhóm mẫu & số URL tính trên toàn bộ URL đã biết (kể cả phần vượt 5.000 chỉ đếm, không đọc)
  const allUrls = [...result.discovered, ...seenOnly, ...counted.values()];
  const loc = localeStats(allUrls);
  result.locales = loc;
  const groupsFinal = groupTemplates(allUrls);
  result.templates = groupsFinal.map((g) => {
    const sampled = result.pages.filter((p) => !p.error && classify(p.url).template === g.template);
    const detected = majorityKind(sampled.map((p) => p.page_kind), sampled.length);
    // web nhiều ngôn ngữ: số URL thuộc ngôn ngữ chính (bản dịch không tính thêm sản phẩm / bài viết / mẫu trang)
    const main_count = loc.main ? g.urls.filter((u) => localeOf(u, loc) === loc.main).length : undefined;
    return { template: g.template, kind: g.kind, url_count: g.urls.length, main_count, examples: g.urls.slice(0, 5), sampled: sampled.length, detected };
  });
  // Bố cục theo cấu trúc trang thật + nhóm URL chưa kịp quét (mỗi nhóm coi như có thể là 1 bố cục riêng)
  const lay = clusterLayouts(result.pages);
  const unsampled = result.templates.filter((t) => !t.sampled && !['policy', 'search', 'account', 'cart', 'junk'].includes(t.kind) && !(t.kind === 'other' && t.url_count < 2));
  result.layouts = { count: lay.length + unsampled.length, groups: lay, unsampled: unsampled.map((t) => t.template) };
  const isSmProduct = (url, name) => /product|san-?pham|sanpham/i.test(name) || classify(url).kind === 'product' || classify(url).template === 'product:detail';
  const isSmPost = (url, name) => /post|bai-?viet|tin-?tuc|news|blog|article/i.test(name) || classify(url).kind === 'blog' || classify(url).template === 'blog:detail';
  result.sitemap.product_urls = [...sitemapOf.entries()].filter(([url, name]) => isSmProduct(url, name)).length;
  result.sitemap.post_urls = [...sitemapOf.entries()].filter(([url, name]) => isSmPost(url, name)).length;
  result.coverage = {
    discovered: result.discovered.length + seenOnly.length,
    robots_seen_only: seenOnly.length,
    estimated_urls: Math.max(result.discovered.length + seenOnly.length, result.sitemap?.estimated_urls || 0),
    read: result.pages.filter((p) => !p.error && !p.blocked).length,
    failed: result.pages.filter((p) => p.error || p.blocked).length,
    template_groups: groupsFinal.length,
    unsampled_groups: result.templates.filter((t) => !t.sampled).map((t) => t.template),
    budget_exhausted: timeLeft() < 15000,
    note: 'Không biết tổng số trang thực tế nên không ghi tỷ lệ hoàn tất 100%.',
  };
  const ms = result.pages.filter((p) => p.metrics && !p.error && !p.blocked).map((p) => p.metrics);
  const mx = (k) => ms.reduce((m, x) => Math.max(m, x[k] || 0), 0);
  result.metrics = ms.length ? {
    pages: ms.length, max_elements: mx('elements'), avg_elements: Math.round(ms.reduce((n, x) => n + x.elements, 0) / ms.length),
    max_nav_links: mx('nav_links'), max_carousels: mx('carousels'), max_animated: mx('animated'), max_height: mx('height'),
    max_forms: mx('forms'), max_languages: mx('languages'), framework: ms.find((x) => x.framework)?.framework || null,
    img_bytes: ms.reduce((n, x) => n + (x.img_bytes || 0), 0), img_sized: ms.reduce((n, x) => n + (x.img_sized || 0), 0),
  } : null;
  return finish(true);
}

// ---------- Chạy như tiến trình con: node worker.js <config.json> ----------
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cfg = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  let partial = null;
  const write = (r) => fs.writeFileSync(cfg.outFile, JSON.stringify(r));
  const budget = Math.min(Number(cfg.budgetMs) || 240000, 600000);
  // watchdog: không để worker chạy quá ngân sách thời gian — ghi phần đã quét được rồi dừng
  setTimeout(() => {
    const r = partial || { pages: [], errors: [] };
    r.errors = [...(r.errors || []), { error: 'Vượt ngân sách thời gian, dừng cưỡng bức' }];
    write({ ...r, ok: (r.pages || []).length > 0, fatal: (r.pages || []).length ? undefined : 'Hết thời gian', finished_at: new Date().toISOString() });
    process.exit(0);
  }, budget + 30000).unref();
  runSurvey(cfg, { onResult: (r) => { partial = r; } })
    .then((r) => { write(r); process.exit(0); })
    .catch((e) => { write({ ...(partial || {}), ok: false, fatal: e.message, finished_at: new Date().toISOString() }); process.exit(1); });
}
