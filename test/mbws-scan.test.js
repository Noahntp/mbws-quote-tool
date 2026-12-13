// Lấy đánh giá M, S, sản phẩm, bài viết, dung lượng từ API quét của matbao.ws (không gọi mạng thật: fetch giả lập).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseMbwsItem, fetchMbwsScan, mbwsScanApi } from '../server/mbws-scan.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbws-api-'));
process.env.DATA_DIR = dir; // phải đặt trước khi nạp db.js
const { app } = await import('../server/app.js');
const { ingest } = await import('../server/jobs.js');
const { run, all, one } = await import('../server/db.js');

let server; let base;
before(async () => { await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { server?.close(); const { closeDb } = await import('../server/db.js'); await closeDb(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });
const api = async (url, method = 'GET', body) => {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-user-id': '1' }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};

// Phản hồi thật của matbao.ws cho phutungotovietnam.com.vn (03/12/2026)
const REAL = { ok: true, hasExactData: true, items: [{ host: 'phutungotovietnam.com.vn', origin: 'https://phutungotovietnam.com.vn', reachable: true, isExactScan: true, platform: 'Website', products: 5916, posts: 3187, pagesCount: 7, sitemapLevelNum: 6, sitemap: 'S6 – Phức tạp', uxLevelNum: 2, uxUi: 'M2 – Cơ bản', hostingGb: 20, menuItems: 7, scannedAt: '2026-12-03 21:20:40' }] };
const fakeFetch = (body, status = 200) => async (url, opts) => ({ ok: status < 400, status, json: async () => body, url, opts });

test('đọc kết quả API: số hợp lệ, mức M/S; web matbao.ws không đọc chính xác được thì bỏ qua', () => {
  const m = parseMbwsItem(REAL.items[0]);
  assert.deepEqual([m.products, m.posts, m.pages, m.s, m.m, m.hosting_gb], [5916, 3187, 7, 6, 2, 20]);
  assert.equal(m.s_label, 'S6 – Phức tạp');
  assert.equal(parseMbwsItem({ ...REAL.items[0], isExactScan: false }), null);
  // thiếu số cấp → đọc từ nhãn; số sai → bỏ
  const lbl = parseMbwsItem({ isExactScan: true, sitemap: 'S3 – Tiêu chuẩn', uxUi: 'M5 – Nâng cao', products: -1, hostingGb: 'x' });
  assert.deepEqual([lbl.s, lbl.m, lbl.products, lbl.hosting_gb], [3, 5, null, null]);
});

test('gọi API: gửi đúng địa chỉ & web mẫu; lỗi / quá giờ / tắt → null, không làm hỏng lượt quét', async () => {
  const saved = process.env.MBWS_SCAN_API;
  try {
    delete process.env.MBWS_SCAN_API;
    assert.equal(mbwsScanApi(), null, 'khi chạy kiểm thử không gọi API thật');
    process.env.MBWS_SCAN_API = 'https://api.test/ext/mbwsscan/';
    let sent;
    const r = await fetchMbwsScan('https://phutungotovietnam.com.vn/', { fetchImpl: async (url, opts) => { sent = { url, body: JSON.parse(opts.body) }; return fakeFetch(REAL)(url, opts); } });
    assert.equal(sent.url, 'https://api.test/ext/mbwsscan/scan');
    assert.deepEqual(sent.body, { urls: ['https://phutungotovietnam.com.vn/'] });
    assert.equal(r.m, 2);
    assert.equal(await fetchMbwsScan('https://a.vn/', { fetchImpl: fakeFetch({}, 500) }), null);
    assert.equal(await fetchMbwsScan('https://a.vn/', { fetchImpl: fakeFetch({ ok: false }) }), null);
    assert.equal(await fetchMbwsScan('https://a.vn/', { fetchImpl: async () => { throw new Error('mạng lỗi'); } }), null);
    const slow = (url, opts) => new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(new Error('aborted'))));
    assert.equal(await fetchMbwsScan('https://a.vn/', { fetchImpl: slow, timeoutMs: 20 }), null);
    process.env.MBWS_SCAN_API = 'off';
    let called = false;
    assert.equal(await fetchMbwsScan('https://a.vn/', { fetchImpl: async () => { called = true; } }), null);
    assert.equal(called, false);
  } finally {
    if (saved === undefined) delete process.env.MBWS_SCAN_API; else process.env.MBWS_SCAN_API = saved;
  }
});

test('nhận kết quả quét kèm đánh giá matbao.ws: M, S, SP, bài, GB theo matbao.ws; số tự đo giữ để đối chiếu', async () => {
  const SITE = 'https://phutungotovietnam.com.vn';
  const { id } = await api('/api/projects', 'POST', { ref_urls: [SITE] });
  const runId = (await api(`/api/projects/${id}`)).runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId);
  await ingest({ id: runId, project_id: id, url: `${SITE}/` }, {
    ok: true, input: `${SITE}/`, sitemap: { status: 'found', urls: 21059, estimated_urls: 21059 }, coverage: { discovered: 5000, estimated_urls: 21059 },
    discovered: [`${SITE}/`], templates: [{ template: 'home', kind: 'home', url_count: 1 }, { template: 'other:d1', kind: 'other', url_count: 10515, examples: [`${SITE}/phu-tung-a/`], sampled: 2, detected: 'product_detail' }],
    metrics: { pages: 5, max_elements: 3595, max_nav_links: 653, max_languages: 2, framework: null, img_bytes: 172 * 1024 * 40, img_sized: 40 },
    pages: [{ url: `${SITE}/`, template: 'home', captured_at: new Date().toISOString(), features: [{ feature: 'CART', detail: 'Nút thêm vào giỏ', verification: 'observed' }] }],
    mbws: parseMbwsItem(REAL.items[0]),
  });
  const q = Object.fromEntries((await all('SELECT feature, quantity FROM requirements WHERE project_id=?', id)).map((r) => [r.feature, Number(r.quantity)]));
  assert.equal(q.DATA_PRODUCTS, 5916);
  assert.equal(q.DATA_POSTS, 3187);
  assert.equal(q.HOSTING_STORAGE, 20);
  assert.equal(q.PAGES, 17); // S6 → sức chứa 17 mẫu trang
  assert.equal(q.DESIGN_LEVEL, 2);
  const ev = await one("SELECT detail FROM evidence WHERE project_id=? AND feature='DATA_PRODUCTS' AND detail LIKE '%matbao.ws%'", id);
  assert.match(ev.detail, /công cụ tự đếm ~10\.515/);
  const quick = await api(`/api/projects/${id}/quick`);
  assert.equal(quick.mbws.m, 2);
  assert.equal(quick.mbws.s, 6);
  assert.equal(quick.design_level, 2);
  assert.equal(quick.volumes.source, 'matbao.ws');
  assert.equal(quick.volumes.own.products, 10515);
  assert.equal(quick.baseline.package, 'HERO 8'); // 5.916 SP vượt HERO 7 (3.000) — giống matbao.ws
});

test('ca thật 8186.matbao.website: web kho giao diện nhỏ mà API trả S5/M4 bị hiệu chỉnh, mặc định dòng ZERO kèm lựa chọn May đo HERO', async () => {
  const SITE = 'https://8186.matbao.website';
  const { id } = await api('/api/projects', 'POST', { ref_urls: [SITE] });
  const runId = (await api(`/api/projects/${id}`)).runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId);
  await ingest({ id: runId, project_id: id, url: `${SITE}/` }, {
    ok: true, input: `${SITE}/`, sitemap: { status: 'not_found' }, coverage: { discovered: 23, estimated_urls: 23 },
    discovered: [`${SITE}/`],
    templates: [
      { template: 'home', kind: 'home', url_count: 1 },
      { template: 'contact', kind: 'contact', url_count: 1 },
      { template: 'about', kind: 'about', url_count: 1 },
      { template: 'product:list', kind: 'product', url_count: 2 },
      { template: 'blog:list', kind: 'blog', url_count: 2 },
      { template: 'product:detail', kind: 'product', url_count: 6, detected: 'product_detail' },
    ],
    metrics: { pages: 5, max_elements: 1394, max_nav_links: 28, max_languages: 0, framework: null, img_bytes: 80 * 1024 * 20, img_sized: 20 },
    pages: [{ url: `${SITE}/`, template: 'home', captured_at: new Date().toISOString(), features: [
      { feature: 'SEARCH', detail: 'Ô tìm kiếm', verification: 'observed' },
      { feature: 'CONTACT_FORM', detail: '1 form liên hệ', verification: 'observed' },
      { feature: 'BLOG', detail: '/chuyen-muc/tin-tuc', verification: 'observed' },
      { feature: 'PRODUCT_CATALOG', detail: '6 trang chi tiết', verification: 'observed' },
    ] }],
    mbws: parseMbwsItem({
      host: '8186.matbao.website', isExactScan: true, products: 30, posts: 20, pagesCount: 22, menuItems: 0,
      sitemapLevelNum: 5, sitemap: 'S5 – Nâng cao', uxLevelNum: 4, uxUi: 'M4 – Mở rộng', hostingGb: 1, platform: 'WordPress / WooCommerce',
    }),
  });
  const reqs = await all('SELECT feature, quantity, decision FROM requirements WHERE project_id=?', id);
  const by = Object.fromEntries(reqs.map((r) => [r.feature, r]));
  assert.equal(Number(by.PAGES.quantity), 6, 'không để API S5 thổi 23 URL thành 14 mẫu trang');
  assert.equal(Number(by.DESIGN_LEVEL.quantity), 2, 'không để API M4 thổi web M1 thành M4');
  assert.equal(by.DESIGN_LEVEL.decision, 'exclude', 'web kho giao diện *.matbao.website mặc định dòng ZERO');
  const quick = await api(`/api/projects/${id}/quick`);
  assert.equal(quick.current.package, 'ZERO 2');
  assert.equal(quick.current.price, 2500000);
  assert.equal(quick.extra, 0);
  assert.ok(quick.options && quick.options.mode === 'economy', 'vẫn hiện nút chuyển qua May đo HERO');
  assert.equal(quick.options.economy.package, 'ZERO 2');
  assert.equal(quick.options.match.package, 'HERO 1');
  assert.equal(quick.options.match.price, 9000000);
});

test('web ngoài nhỏ mà API matbao.ws trả M5/S5 vẫn được hiệu chỉnh: không nhảy lên HERO 5 (21tr), giữ HERO 1 (9tr) + tùy chọn Tiết kiệm ZERO', async () => {
  const SITE = 'https://shop-nho.vn';
  const { id } = await api('/api/projects', 'POST', { ref_urls: [SITE] });
  const runId = (await api(`/api/projects/${id}`)).runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId);
  await ingest({ id: runId, project_id: id, url: `${SITE}/` }, {
    ok: true, input: `${SITE}/`, sitemap: { status: 'found', urls: 45 }, coverage: { discovered: 45, estimated_urls: 45 },
    discovered: [`${SITE}/`],
    templates: [
      { template: 'home', kind: 'home', url_count: 1 },
      { template: 'contact', kind: 'contact', url_count: 1 },
      { template: 'about', kind: 'about', url_count: 1 },
      { template: 'product:list', kind: 'product', url_count: 3 },
      { template: 'product:detail', kind: 'product', url_count: 20, detected: 'product_detail' },
      { template: 'blog:list', kind: 'blog', url_count: 2 },
    ],
    metrics: { pages: 5, max_elements: 1200, max_nav_links: 22, max_languages: 0, framework: null, img_bytes: 80 * 1024 * 20, img_sized: 20 },
    pages: [{ url: `${SITE}/`, template: 'home', captured_at: new Date().toISOString(), features: [
      { feature: 'SEARCH', detail: 'Ô tìm kiếm', verification: 'observed' },
      { feature: 'CONTACT_FORM', detail: '1 form', verification: 'observed' },
      { feature: 'BLOG', detail: '/tin-tuc', verification: 'observed' },
      { feature: 'PRODUCT_CATALOG', detail: '20 SP', verification: 'observed' },
    ] }],
    mbws: parseMbwsItem({
      host: 'shop-nho.vn', isExactScan: true, products: 30, posts: 15, pagesCount: 20, menuItems: 5,
      sitemapLevelNum: 5, sitemap: 'S5 – Nâng cao', uxLevelNum: 5, uxUi: 'M5 – Nâng cao', hostingGb: 1, platform: 'WordPress',
    }),
  });
  const quick = await api(`/api/projects/${id}/quick`);
  assert.equal(quick.current.package, 'HERO 1');
  assert.equal(quick.current.price, 9000000);
  assert.ok(quick.options && quick.options.mode === 'match');
  assert.equal(quick.options.economy.package, 'ZERO 2');
  assert.equal(quick.options.economy.price, 2500000);
});
