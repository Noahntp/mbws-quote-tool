// Web lớn & nhiều ngôn ngữ (ca thật: phutungotovietnam.com.vn — sitemap một tệp 21.059 URL, tiếng Việt không tiền tố
// + bản /en/; nút chọn ngôn ngữ chỉ là lá cờ). Trước đây: chỉ thấy 5.000 URL, 2.500 SP, "1 ngôn ngữ" → báo giá thấp một nửa.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { urlStore, localeStats, localeOf } from '../server/crawler/urls.js';
import { measureFromScan, assessComplexity } from '../server/complexity.js';
import { majorityKind } from '../server/crawler/worker.js';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbws-multilang-'));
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

const SITE = 'https://phutung-test.vn';
const slugs = (n) => Array.from({ length: n }, (_, i) => `phu-tung-so-${i}-toyota`);

test('kho URL: giữ đủ số để đọc, phần vượt vẫn được đếm, không đếm trùng', () => {
  const s = urlStore(3, 100);
  for (const k of ['a', 'b', 'c', 'd', 'e', 'a', 'd']) s.add(k, `${SITE}/${k}`);
  assert.deepEqual([...s.kept.keys()], ['a', 'b', 'c']);
  assert.deepEqual([...s.extra.keys()], ['d', 'e']);
  assert.equal(s.total, 5);
  assert.equal(s.add('e', 'x'), `${SITE}/e`); // trả về URL đã lưu
  const capped = urlStore(1, 2);
  for (const k of ['a', 'b', 'c', 'd']) capped.add(k, k);
  assert.equal(capped.total, 3); // giới hạn đếm để không tràn bộ nhớ
});

test('loại nhóm URL theo đa số trang đã đọc, không theo trang đọc đầu tiên', () => {
  // phutungotovietnam 13/12: nhóm 10.589 URL đọc 4 trang, trang đầu là danh mục /gip/ → trước đây ra "không rõ loại", 20 SP
  assert.equal(majorityKind(['product_list', 'product_detail', 'product_detail', 'product_detail'], 4), 'product_detail');
  assert.equal(majorityKind(['product_detail', 'product_detail'], 2), 'product_detail');
  assert.equal(majorityKind(['product_list', 'product_detail', null], 3), null); // không loại nào đủ nửa
  assert.equal(majorityKind([], 0), null);
});

test('ngôn ngữ chính không tiền tố + bản /en/ là bản dịch → 2 ngôn ngữ, ngôn ngữ chính là bản không tiền tố', () => {
  const urls = [`${SITE}/`, `${SITE}/en/`, `${SITE}/lien-he/`, ...slugs(50).flatMap((s) => [`${SITE}/${s}/`, `${SITE}/en/${s}/`])];
  const st = localeStats(urls);
  assert.deepEqual(st.codes, ['default', 'en']);
  assert.equal(st.main, 'default');
  assert.equal(localeOf(`${SITE}/abc/`, st), 'default');
  assert.equal(localeOf(`${SITE}/en/abc/`, st), 'en');
});

test('mọi ngôn ngữ có tiền tố (/vi/, /en/) vẫn nhận như trước; web một ngôn ngữ / nhóm 2 chữ cái không phải ngôn ngữ thì không', () => {
  const both = localeStats(slugs(5).flatMap((s) => [`${SITE}/vi/${s}`, `${SITE}/en/${s}`]).concat(`${SITE}/vi/lien-he`));
  assert.deepEqual(both.codes.sort(), ['en', 'vi']);
  assert.equal(both.main, 'vi');
  assert.deepEqual(localeStats(slugs(20).map((s) => `${SITE}/${s}`)).codes, []);
  // /xe/… là danh mục "xe", không phải bản dịch của trang nào
  assert.deepEqual(localeStats([...slugs(20).map((s) => `${SITE}/${s}`), `${SITE}/xe/toyota`, `${SITE}/xe/honda`, `${SITE}/xe/ford`]).codes, []);
});

// Kết quả quét giống bộ quét trả về cho web thật: 5.000 URL giữ lại, 21.059 URL trong sitemap, 2 ngôn ngữ
function scanResult() {
  const vi = slugs(30).map((s) => `${SITE}/${s}/`); const en = slugs(30).map((s) => `${SITE}/en/${s}/`);
  return {
    ok: true, input: `${SITE}/`,
    sitemap: { status: 'found', urls: 21059, estimated_urls: 21059, beyond_cap: 16059, child_sitemaps: 0, product_urls: 0, post_urls: 0 },
    coverage: { discovered: 5000, estimated_urls: 21059 },
    discovered: [`${SITE}/`, ...vi, ...en],
    locales: { codes: ['default', 'en'], counts: { default: 10530, en: 10529 }, main: 'default' },
    templates: [
      { template: 'home', kind: 'home', url_count: 2, main_count: 1, examples: [`${SITE}/`, `${SITE}/en/`], sampled: 1, detected: 'product_list' },
      { template: 'other:d1', kind: 'other', url_count: 10529, main_count: 10529, examples: vi.slice(0, 5), sampled: 2, detected: 'product_detail' },
      { template: 'other:d2', kind: 'other', url_count: 10528, main_count: 0, examples: en.slice(0, 5), sampled: 2, detected: 'product_list' },
    ],
    metrics: { pages: 5, max_elements: 3595, max_nav_links: 653, max_languages: 1, framework: null, img_bytes: 172 * 1024 * 40, img_sized: 40 },
    pages: [{ url: `${SITE}/`, template: 'home', captured_at: new Date().toISOString(), features: [
      { feature: 'CART', detail: 'Nút thêm vào giỏ', verification: 'observed' }, { feature: 'SEARCH', detail: 'Ô tìm kiếm', verification: 'observed' }] }],
  };
}

test('đo lường: quy mô theo toàn bộ sitemap (21.059 trang), ngôn ngữ theo đường dẫn bản dịch (2)', () => {
  const m = measureFromScan(scanResult());
  assert.equal(m.scale, 21059);
  assert.equal(m.languages, 2);
  const a = assessComplexity(m, {});
  assert.equal(a.rows.find((r) => r.key === 'scale').label, '10.000 – 50.000 trang');
  assert.equal(a.rows.find((r) => r.key === 'languages').label, '2 – 3 ngôn ngữ');
  assert.equal(a.level, 7);
  // lượt quét cũ chưa có thống kê ngôn ngữ: tính lại từ URL đã lưu
  const old = scanResult(); delete old.locales;
  assert.equal(measureFromScan(old).languages, 2);
});

test('nhận kết quả quét: sản phẩm chỉ đếm tiếng Việt, tự tick đa ngôn ngữ, bản /en/ không thành mẫu trang riêng', async () => {
  const { id } = await api('/api/projects', 'POST', { ref_urls: [SITE] });
  const runId = (await api(`/api/projects/${id}`)).runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId);
  await ingest({ id: runId, project_id: id, url: `${SITE}/` }, scanResult());
  const req = Object.fromEntries((await all('SELECT feature, quantity, decision FROM requirements WHERE project_id=?', id)).map((r) => [r.feature, r]));
  assert.equal(req.DATA_PRODUCTS.quantity, 10529); // không phải 21.057 (đếm cả bản dịch) hay 2.500 (chỉ 5.000 URL đầu)
  assert.equal(req.MULTILANG?.decision, 'include');
  assert.equal(req.MULTILANG.quantity, 1); // 1 ngôn ngữ bổ sung
  assert.equal(req.PAGES.quantity, 2); // trang chủ + chi tiết sản phẩm; nhóm /en/… chỉ là bản dịch
  const ev = await one("SELECT detail, verification FROM evidence WHERE project_id=? AND feature='MULTILANG'", id);
  assert.equal(ev.verification, 'observed');
  assert.match(ev.detail, /2 ngôn ngữ/);
  const q = await api(`/api/projects/${id}/quick`);
  assert.equal(q.volumes.urls, 21059);
  assert.ok(q.baseline.features.MULTILANG, 'đa ngôn ngữ phải vào giá gốc');
  assert.equal(q.complexity.level, 7);
  // dung lượng: ảnh của bản dịch dùng chung → chỉ tính trang tiếng Việt
  assert.match(q.volumes.storage.how, /10\.529 SP/);
  assert.match(q.volumes.storage.how, /1 trang khác/);
});
