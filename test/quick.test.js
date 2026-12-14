// Kiểm thử tích hợp luồng "nhập tên miền → giá sơ bộ → chọn thêm → phát sinh" (CSDL tạm, không cần mạng).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbws-quick-'));
process.env.DATA_DIR = dir; // phải đặt trước khi nạp db.js
const { app } = await import('../server/app.js');
const { ingest } = await import('../server/jobs.js');
const { run, one } = await import('../server/db.js');

let server; let base;
before(async () => { await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); }); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { server?.close(); const { closeDb } = await import('../server/db.js'); await closeDb(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} });

const api = async (url, method = 'GET', body) => {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-user-id': '1' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, json: await r.json() };
};

test('tên miền sai bị từ chối, tên miền đúng tạo báo giá đặt tên theo tên miền', async () => {
  assert.equal((await api('/api/projects', 'POST', { ref_urls: ['abc'] })).status, 400);
  const r = await api('/api/projects', 'POST', { ref_urls: ['https://www.nhahang-mau.vn/thuc-don'] });
  assert.equal(r.status, 200);
  const p = await api(`/api/projects/${r.json.id}`);
  assert.equal(p.json.project.name, 'nhahang-mau.vn');
  assert.equal(p.json.refs[0].url, 'https://www.nhahang-mau.vn/');
  assert.equal(p.json.runs[0].status, 'running'); // hiện "đang quét" ngay
  // việc quét nằm trong hàng đợi mới; tiến trình chạy code cũ (tìm analysis_runs.status='queued') không giành được
  assert.equal((await one('SELECT status FROM job_queue WHERE run_id=?', p.json.runs[0].id)).status, 'queued');
  assert.equal(Number((await one("SELECT COUNT(*) n FROM analysis_runs WHERE status='queued'")).n), 0);
});

test('giá sơ bộ theo web mẫu, rồi phát sinh khi chọn thêm', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { ref_urls: ['nhahang-test.vn'] });
  const runId = (await api(`/api/projects/${id}`)).json.runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId); // không để vòng lặp quét thật nhận job // không để vòng lặp quét thật nhận job
  // Giả lập kết quả quét: Zalo & đặt bàn thấy rõ; tích điểm chỉ nhắc trong nội dung
  await ingest({ id: runId, project_id: id, url: 'https://nhahang-test.vn/' }, {
    ok: true, input: 'https://nhahang-test.vn/', sitemap: {}, coverage: { discovered: 3 },
    templates: [{ template: 'home', kind: 'home', url_count: 1 }, { template: 'contact', kind: 'contact', url_count: 1 }, { template: 'blog:list', kind: 'blog', url_count: 1 }],
    pages: [{ url: 'https://nhahang-test.vn/', template: 'home', captured_at: new Date().toISOString(), desktop: { file: 'a.jpg', hash: 'h', viewport: '1366x900' },
      features: [
        { feature: 'CHAT_ZALO', detail: 'https://zalo.me/1', verification: 'observed' },
        { feature: 'BOOKING', detail: 'Hệ thống đặt chỗ booking.nhahang-test.vn', verification: 'observed' },
        { feature: 'LOYALTY', detail: 'Nội dung nhắc tới tích điểm', verification: 'inferred' },
      ] }],
  });
  let q = (await api(`/api/projects/${id}/quick`)).json;
  assert.ok(q.baseline, 'phải có giá gốc sau khi quét');
  assert.deepEqual(Object.keys(q.baseline.features).sort(), ['BOOKING', 'CHAT_ZALO', 'PAGES']); // tích điểm (suy luận) không vào giá gốc
  assert.ok(q.baseline.price > 0 && q.baseline.package, 'phải có giá sơ bộ và gói đề xuất');
  assert.equal(q.extra, 0);
  const addLogin = q.marginal.LOYALTY.delta;
  assert.ok(addLogin > 0, 'mục chưa chọn phải ghi giá cộng thêm');
  assert.equal(q.marginal.CHAT_ZALO.delta, 0); // bỏ Zalo không đổi giá (gói nào cũng có)

  await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: 'LOYALTY', include: true });
  q = (await api(`/api/projects/${id}/quick`)).json;
  assert.equal(q.extra, q.current.price - q.baseline.price);
  assert.equal(q.extra, addLogin); // phát sinh đúng bằng giá cộng thêm đã báo trước khi tick
  assert.deepEqual(q.changes.map((c) => c.kind + ':' + c.code), ['added:LOYALTY']);

  await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: 'BOOKING', include: false });
  q = (await api(`/api/projects/${id}/quick`)).json;
  assert.ok(q.changes.some((c) => c.kind === 'removed' && c.code === 'BOOKING'));

  // Chốt lựa chọn hiện tại làm giá gốc mới → phát sinh về 0
  await api(`/api/projects/${id}/baseline`, 'POST', {});
  q = (await api(`/api/projects/${id}/quick`)).json;
  assert.equal(q.extra, 0);
  assert.equal(q.changes.length, 0);
});

test('quét không nhận ra tính năng nào: không có giá gốc ảo, mục chọn thêm không bị âm', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { ref_urls: ['web-trong.vn'] });
  const runId = (await api(`/api/projects/${id}`)).json.runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId);
  await ingest({ id: runId, project_id: id, url: 'https://web-trong.vn/' }, { ok: true, input: 'https://web-trong.vn/', sitemap: {}, coverage: { discovered: 0 }, templates: [], pages: [] });
  const q = (await api(`/api/projects/${id}/quick`)).json;
  assert.equal(q.baseline.count, 0);
  assert.equal(q.baseline.price, 0);
  assert.equal(q.current.price, 0);
  assert.equal(q.extra, 0);
  for (const [code, m] of Object.entries(q.marginal)) assert.ok(m.delta >= 0, `${code}: ${m.delta}`);
  assert.ok(q.marginal.SEARCH.delta > 0);
});

test('dung lượng hosting: tự chọn gói đủ GB theo mốc matbao.ws; sale chọn tay gói nhỏ hơn thì cộng phí mua thêm GB', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { brief: 'web giới thiệu, form liên hệ' });
  const meta = (await api('/api/meta')).json;
  assert.equal(meta.packages.addons.find((a) => a.code === 'ADD_HOSTING_1GB')?.price, 500000);
  await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: 'CONTACT_FORM', include: true });
  await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: 'HOSTING_STORAGE', include: true, quantity: 20 });
  let P = (await api(`/api/projects/${id}`)).json;
  assert.equal(P.meta.auto_package, 'HERO 8'); // matbao.ws: 20 GB → mốc hosting của HERO 8, không mua thêm
  assert.ok(!(P.preview.addons || []).some((a) => a.code === 'ADD_HOSTING_1GB'));
  // sale chọn tay HERO 5 (8 GB) → mua thêm 12 GB theo đơn giá chính sách
  await api(`/api/projects/${id}`, 'PUT', { pricing: { package_code: 'HERO 5' }, rev: P.project.rev });
  P = (await api(`/api/projects/${id}`)).json;
  const ad = (P.preview.addons || []).find((a) => a.code === 'ADD_HOSTING_1GB');
  assert.equal(ad?.qty, 12, 'gói 8 GB, cần 20 GB → mua thêm 12 GB');
});

test('đo lường minh bạch: bảng tiêu chí, sale chỉnh được, hai phương án giá, in kèm báo giá', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { ref_urls: ['web-lon.vn'] });
  const runId = (await api(`/api/projects/${id}`)).json.runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId);
  await ingest({ id: runId, project_id: id, url: 'https://web-lon.vn/' }, {
    ok: true, input: 'https://web-lon.vn/', sitemap: { status: 'not_found' }, coverage: { discovered: 197 },
    templates: [{ template: 'home', kind: 'home', url_count: 1 }],
    metrics: { pages: 3, max_elements: 2388, max_nav_links: 27, max_languages: 0, framework: 'Next.js' },
    pages: [{ url: 'https://web-lon.vn/', template: 'home', captured_at: new Date().toISOString(), features: [
      { feature: 'CART', detail: 'Nút thêm vào giỏ', verification: 'observed' }, { feature: 'SEARCH', detail: 'Ô tìm kiếm', verification: 'observed' }] }],
  });
  let q = (await api(`/api/projects/${id}/quick`)).json;
  // khối lượng web mẫu tự điền: dung lượng dự đoán, số trang
  assert.equal(q.volumes.urls, 197);
  assert.ok(q.volumes.storage.gb >= 0.5 && q.baseline.features.HOSTING_STORAGE === q.volumes.storage.gb);
  assert.equal(q.complexity.rows.length, 5);
  assert.equal(q.complexity.level, 4); // 197 trang (không đọc được sitemap) + Next.js + giao diện vừa
  assert.equal(q.options.mode, 'match');
  assert.ok(q.options.economy.price < q.options.match.price, 'phương án tiết kiệm phải rẻ hơn');
  const base0 = q.baseline.price;

  // sale chỉnh quy mô (sitemap không đọc được, thực tế ~20.000 trang) → mức tăng, giá gốc theo mức mới (không tính là phát sinh)
  assert.equal((await api(`/api/projects/${id}/measure`, 'POST', { key: 'scale', band: 99 })).status, 400);
  assert.equal((await api(`/api/projects/${id}/measure`, 'POST', { key: 'scale', band: 4 })).status, 200);
  q = (await api(`/api/projects/${id}/quick`)).json;
  assert.equal(q.complexity.level, 6);
  assert.equal(q.complexity.rows[0].overridden, true);
  assert.ok(q.baseline.price > base0);
  assert.equal(q.extra, 0);
  // quay về số đo tự động
  await api(`/api/projects/${id}/measure`, 'POST', { key: 'scale', band: null });
  assert.equal((await api(`/api/projects/${id}/quick`)).json.complexity.level, 4);

  // khách chọn "Tiết kiệm" → giá hiện tại = giá phương án tiết kiệm; quét lại không tự bật lại
  await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: 'DESIGN_LEVEL', include: false });
  q = (await api(`/api/projects/${id}/quick`)).json;
  assert.equal(q.options.mode, 'economy');
  assert.equal(q.current.price, q.options.economy.price);
  await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: 'DESIGN_LEVEL', include: true });

  // báo giá sơ bộ gửi khách có bảng đo lường + phương án tiết kiệm
  const html = await (await fetch(base + `/quote/project/${id}`, { headers: { 'x-user-id': '1' } })).text();
  assert.match(html, /Cơ sở xác định mức thiết kế/);
  assert.match(html, /Quy mô web/);
  assert.match(html, /Phương án tiết kiệm/);
});

test('ngân sách khách lưu dạng số; tự điền số sản phẩm / bài viết từ web mẫu, số sale sửa không bị quét lại ghi đè', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { ref_urls: ['shop-mau.vn'] });
  assert.equal((await api(`/api/projects/${id}`, 'PUT', { budget: 10000000 })).status, 200);
  assert.equal((await api(`/api/projects/${id}`)).json.project.budget, 10000000);
  const runId = (await api(`/api/projects/${id}`)).json.runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId);
  const scan = { ok: true, input: 'https://shop-mau.vn/', sitemap: { status: 'found', product_urls: 120, post_urls: 30 }, coverage: { discovered: 180 },
    templates: [{ template: 'home', kind: 'home', url_count: 1 }, { template: 'product:detail', kind: 'product', url_count: 120 }, { template: 'blog:detail', kind: 'blog', url_count: 30 }],
    metrics: { pages: 3, max_elements: 900, max_nav_links: 20, max_languages: 0, framework: null }, pages: [] };
  await ingest({ id: runId, project_id: id, url: 'https://shop-mau.vn/' }, scan);
  let reqs = (await api(`/api/projects/${id}`)).json.requirements;
  const by = (f) => reqs.find((r) => r.feature === f);
  assert.equal(by('DATA_PRODUCTS').decision, 'include'); assert.equal(by('DATA_PRODUCTS').quantity, 120);
  assert.equal(by('DATA_POSTS').quantity, 30);
  assert.equal(by('HOSTING_STORAGE').decision, 'include');
  // sale sửa số sản phẩm → quét lại không ghi đè
  await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: 'DATA_PRODUCTS', include: true, quantity: 50 });
  await ingest({ id: runId, project_id: id, url: 'https://shop-mau.vn/' }, scan);
  reqs = (await api(`/api/projects/${id}`)).json.requirements;
  assert.equal(by('DATA_PRODUCTS').quantity, 50);
  assert.equal(by('DATA_POSTS').quantity, 30);
});

test('vượt ngân sách → đề xuất phương án vừa ngân sách, áp dụng được; gói chọn tay tách riêng khỏi phát sinh', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { ref_urls: ['brand-mau.vn'] });
  const runId = (await api(`/api/projects/${id}`)).json.runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId);
  await ingest({ id: runId, project_id: id, url: 'https://brand-mau.vn/' }, {
    ok: true, input: 'https://brand-mau.vn/', sitemap: { status: 'found' }, coverage: { discovered: 90 },
    templates: [{ template: 'home', kind: 'home', url_count: 1 }, { template: 'about', kind: 'about', url_count: 1 }],
    metrics: { pages: 3, max_elements: 3500, max_nav_links: 70, max_languages: 2, framework: null },
    pages: [{ url: 'https://brand-mau.vn/', template: 'home', captured_at: new Date().toISOString(), features: [
      { feature: 'MULTILANG', detail: 'VI | EN', verification: 'observed' }, { feature: 'BOOKING', detail: 'Đặt lịch', verification: 'observed' },
      { feature: 'LOYALTY', detail: 'Tích điểm', verification: 'observed' }, { feature: 'SEARCH', detail: 'Tìm kiếm', verification: 'observed' }] }],
  });
  // danh sách gói: dòng HERO cho "giống web mẫu" + nhóm ZERO cho phương án tiết kiệm
  const rec = (await api(`/api/projects/${id}/recommend`)).json;
  assert.ok(rec.ranked.every((x) => x.line === 'WEB_HERO'));
  assert.ok(rec.economy.length > 0 && rec.economy.every((x) => x.line === 'WEB_ZERO'));
  // sale chọn tay gói đắt hơn → hiện riêng "gói chọn tay", không tính là phát sinh tính năng
  await api(`/api/projects/${id}`, 'PUT', { pricing: { package_code: 'HERO 8', package_price: null } });
  let q = (await api(`/api/projects/${id}/quick`)).json;
  assert.equal(q.package_choice.manual, 'HERO 8');
  assert.ok(q.package_choice.diff > 0);
  assert.equal(q.changes.length, 0);
  // ngân sách thấp → có phương án vừa ngân sách
  await api(`/api/projects/${id}`, 'PUT', { budget: 12000000 });
  q = (await api(`/api/projects/${id}/quick`)).json;
  const plan = q.budget_plan.plans.find((p) => p.fits);
  assert.ok(plan, JSON.stringify(q.budget_plan));
  assert.ok(plan.price <= q.budget_plan.target);
  assert.equal((await api(`/api/projects/${id}/apply-plan`, 'POST', plan.apply)).status, 200);
  const after = (await api(`/api/projects/${id}`)).json;
  assert.ok(Number(after.preview.total_incl_vat) <= 12000000, `sau khi áp dụng: ${after.preview.total_incl_vat}`);
  assert.equal(after.project.pricing.package_code, null); // bỏ gói chọn tay
  assert.equal((await api(`/api/projects/${id}/quick`)).json.budget_plan, null); // đã vừa ngân sách
});

test('ngân sách: nhiều tính năng cùng cần gói cao → bỏ cả nhóm theo bậc gói, giảm số bài viết về sức chứa, vừa ngân sách', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { brief: 'web bán hàng' });
  for (const f of ['SEARCH', 'FILTER', 'CONTACT_FORM', 'CHAT_ZALO', 'MAP', 'BLOG', 'CART', 'PRODUCT_CATALOG', 'BOOKING', 'LANDING', 'TRACKING'])
    await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: f, include: true });
  await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: 'DATA_POSTS', include: true, quantity: 2000 });
  await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: 'DATA_PRODUCTS', include: true, quantity: 500 });
  await api(`/api/projects/${id}`, 'PUT', { budget: 10000000 });
  const q = (await api(`/api/projects/${id}/quick`)).json;
  const plan = q.budget_plan.plans[0];
  assert.equal(plan.fits, true, JSON.stringify(q.budget_plan.plans.map((p) => p.label)));
  assert.ok(plan.removed.some((x) => ['BOOKING', 'LANDING', 'TRACKING'].includes(x.code)), 'phải bỏ nhóm tính năng cần HERO 3');
  assert.ok(plan.reduced.some((x) => x.code === 'DATA_POSTS' && x.to < 2000), 'phải giảm số bài viết về sức chứa gói');
  assert.equal((await api(`/api/projects/${id}/apply-plan`, 'POST', plan.apply)).status, 200);
  const after = (await api(`/api/projects/${id}`)).json;
  assert.ok(Number(after.preview.total_incl_vat) <= 10000000, `sau áp dụng ${after.preview.total_incl_vat}`);
  assert.equal(after.requirements.find((r) => r.feature === 'DATA_POSTS').quantity, plan.apply.set_qty.DATA_POSTS);
});

test('bộ quét Việt Nam: báo còn sống trong 1 phút thì Vercel nhường việc; quá hạn coi như tắt', async () => {
  const { scanWorkerStatus } = await import('../server/jobs.js');
  await run("DELETE FROM app_kv WHERE key='scan_worker'");
  assert.equal(await scanWorkerStatus(), null);
  await run("INSERT INTO app_kv (key, value, updated_at) VALUES ('scan_worker', ?, datetime('now'))", JSON.stringify({ host: 'may-vn', started_at: 'x' }));
  let w = await scanWorkerStatus();
  assert.equal(w.alive, true); assert.equal(w.host, 'may-vn');
  await run("UPDATE app_kv SET updated_at='2020-01-01 00:00:00' WHERE key='scan_worker'");
  w = await scanWorkerStatus();
  assert.equal(w.alive, false);
  await run("DELETE FROM app_kv WHERE key='scan_worker'");
});

test('quét lại: tính năng máy tick nhầm ở lần trước được bỏ tick, giá gốc theo lần quét mới; tính năng sale tự tick thì giữ', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { ref_urls: ['quet-lai.vn'] });
  const run1 = (await api(`/api/projects/${id}`)).json.runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", run1);
  const page = (feats) => ({ ok: true, input: 'https://quet-lai.vn/', sitemap: {}, coverage: { discovered: 5 }, templates: [{ template: 'home', kind: 'home', url_count: 1 }],
    pages: [{ url: 'https://quet-lai.vn/', template: 'home', captured_at: new Date().toISOString(), features: feats.map((f) => ({ feature: f, detail: f, verification: 'observed' })) }] });
  await ingest({ id: run1, project_id: id, url: 'https://quet-lai.vn/' }, page(['CART', 'LANDING', 'SEARCH']));
  let reqs = (await api(`/api/projects/${id}`)).json.requirements;
  const dec = (f) => reqs.find((r) => r.feature === f)?.decision;
  assert.equal(dec('CART'), 'include'); assert.equal(dec('LANDING'), 'include');
  // sale tự giữ LANDING (bấm chọn) → lần quét sau không đổi
  await api(`/api/projects/${id}/quick-feature`, 'POST', { feature: 'LANDING', include: true });
  // lượt quét mới (bộ quét đã sửa): không còn thấy giỏ hàng và landing
  await run("INSERT INTO analysis_runs (project_id, url, status) VALUES (?, 'https://quet-lai.vn/', 'running')", id);
  const run2 = Number((await one('SELECT MAX(id) AS id FROM analysis_runs WHERE project_id=?', id)).id);
  await ingest({ id: run2, project_id: id, url: 'https://quet-lai.vn/' }, page(['SEARCH']));
  reqs = (await api(`/api/projects/${id}`)).json.requirements;
  assert.equal(dec('CART'), 'pending', 'giỏ hàng tick nhầm phải về chờ xác nhận');
  assert.equal(dec('LANDING'), 'include', 'mục sale đã tự chọn phải giữ');
  assert.equal(dec('SEARCH'), 'include');
  const q = (await api(`/api/projects/${id}/quick`)).json;
  assert.ok(!('CART' in q.baseline.features), 'giá gốc không còn tính giỏ hàng của lần quét cũ');
});

test('hàng đợi có cột route; biết đã từng có bộ quét Việt Nam (30 ngày) để chuyển lượt bị chặn IP sang chờ nó', async () => {
  const { scanWorkerKnown } = await import('../server/jobs.js');
  assert.ok(await one("SELECT route FROM job_queue LIMIT 1") !== null || true); // cột route tồn tại (truy vấn không lỗi)
  await run("DELETE FROM app_kv WHERE key IN ('scan_worker','scan_worker_seen')");
  assert.equal(await scanWorkerKnown(), false);
  await run("INSERT INTO app_kv (key, value, updated_at) VALUES ('scan_worker_seen', '{}', datetime('now'))");
  assert.equal(await scanWorkerKnown(), true);
  await run("UPDATE app_kv SET updated_at='2020-01-01 00:00:00' WHERE key='scan_worker_seen'");
  assert.equal(await scanWorkerKnown(), false);
  await run("DELETE FROM app_kv WHERE key='scan_worker_seen'");
});

test('dọn ảnh: quét lại tự xóa ảnh lượt cũ cùng web mẫu; trang dung lượng + nút dọn chỉ cho quản lý giá', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { ref_urls: ['don-anh.vn'] });
  const run1 = (await api(`/api/projects/${id}`)).json.runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", run1);
  const scan = { ok: true, input: 'https://don-anh.vn/', sitemap: {}, coverage: { discovered: 2 }, templates: [{ template: 'home', kind: 'home', url_count: 1 }],
    pages: [{ url: 'https://don-anh.vn/', template: 'home', captured_at: new Date().toISOString(), features: [{ feature: 'SEARCH', detail: 'x', verification: 'observed' }] }] };
  await ingest({ id: run1, project_id: id, url: 'https://don-anh.vn/' }, scan);
  for (const f of ['001-desktop.jpg', '001-mobile.jpg']) await run('INSERT INTO assets (path, content_type, data) VALUES (?,?,?)', `runs/${run1}/${f}`, 'image/jpeg', Buffer.alloc(50000));
  const stats = async (user) => (await fetch(base + '/api/admin/storage', { headers: { 'x-user-id': String(user) } }));
  assert.equal((await stats(1)).status, 403); // sale không xem / dọn được
  assert.ok((await (await stats(3)).json()).count >= 2);
  // quét lại cùng web mẫu → ảnh lượt 1 tự xóa, dẫn chứng vẫn còn
  await run("INSERT INTO analysis_runs (project_id, url, status) VALUES (?, 'https://don-anh.vn/', 'running')", id);
  const run2 = Number((await one('SELECT MAX(id) AS id FROM analysis_runs WHERE project_id=?', id)).id);
  await ingest({ id: run2, project_id: id, url: 'https://don-anh.vn/' }, scan);
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM assets WHERE path LIKE ?', `runs/${run1}/%`)).n), 0);
  assert.ok(Number((await one('SELECT COUNT(*) AS n FROM evidence WHERE run_id=?', run1)).n) > 0);
  // nút dọn: ảnh của lượt quét lỗi / cũ
  await run("INSERT INTO analysis_runs (project_id, url, status) VALUES (?, 'https://don-anh.vn/', 'failed')", id);
  const run3 = Number((await one('SELECT MAX(id) AS id FROM analysis_runs WHERE project_id=?', id)).id);
  await run('INSERT INTO assets (path, content_type, data) VALUES (?,?,?)', `runs/${run3}/001-desktop.jpg`, 'image/jpeg', Buffer.alloc(30000));
  const r = await (await fetch(base + '/api/admin/cleanup', { method: 'POST', headers: { 'content-type': 'application/json', 'x-user-id': '3' }, body: '{}' })).json();
  assert.ok(r.removed >= 1);
  assert.equal(Number((await one('SELECT COUNT(*) AS n FROM assets WHERE path LIKE ?', `runs/${run3}/%`)).n), 0);
});

test('robots.txt chặn trang con: vẫn ước số mẫu trang / dịch vụ / bài viết theo liên kết thấy trên trang chủ (WordPress: slug dài là bài viết)', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { ref_urls: ['demo-wp.vn'] });
  const runId = (await api(`/api/projects/${id}`)).json.runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId);
  const B = 'https://demo-wp.vn';
  const posts = ['/7-nen-tang-truyen-thong-xa-hoi-moi-ma-ban-khong-biet', '/giup-cong-ty-chuyen-sang-van-hoa-ky-thuat-so', '/nhung-dieu-can-biet-ve-tuong-lai-lam-viec-tu-xa'].map((x) => B + x);
  const services = ['/dich-vu/quan-ly-tai-chinh', '/dich-vu/tu-van-thue'].map((x) => B + x);
  await ingest({ id: runId, project_id: id, url: B + '/' }, {
    ok: true, input: B + '/', generator: 'WordPress', robots: { status: 'found', disallowed: 6 }, discovered: [], robots_seen: [...posts, ...services, B + '/gioi-thieu'],
    sitemap: { status: 'not_found' }, coverage: { discovered: 6 },
    templates: [{ template: 'home', kind: 'home', url_count: 1, examples: [B + '/'] }, { template: 'other:d1', kind: 'other', url_count: 3, examples: posts },
      { template: 'service:detail', kind: 'service', url_count: 2, examples: services }, { template: 'about', kind: 'about', url_count: 1, examples: [B + '/gioi-thieu'] }],
    pages: [{ url: B + '/', template: 'home', captured_at: new Date().toISOString(), features: [] }],
  });
  const p = (await api(`/api/projects/${id}`)).json;
  const qty = (f) => p.requirements.find((r) => r.feature === f)?.quantity;
  assert.equal(qty('DATA_POSTS'), 3);
  assert.equal(qty('DATA_PRODUCTS'), 2); // dịch vụ tính chung SP/DV
  assert.ok(p.evidence.some((e) => e.kind === 'note' && /robots\.txt/.test(e.detail)), 'phải ghi chú cho sale vì sao chỉ ước lượng');
});

test('đếm chính xác: số đếm đủ thay số ước lượng (giữ ô sale nhập tay), quét nhanh lại không ghi đè, "Dùng số này" ghi đè', async () => {
  const { json: { id } } = await api('/api/projects', 'POST', { ref_urls: ['demcx-test.vn'] });
  const runId = (await api(`/api/projects/${id}`)).json.runs[0].id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", runId); // không để vòng lặp quét thật nhận job
  const res = { ok: true, input: 'https://demcx-test.vn/', sitemap: { product_urls: 20, post_urls: 30 }, coverage: { discovered: 60 }, metrics: { img_bytes: 0, img_sized: 0 },
    templates: [{ template: 'home', kind: 'home', url_count: 1 }, { template: 'product:detail', kind: 'product', url_count: 20 }, { template: 'blog:detail', kind: 'blog', url_count: 30 }],
    pages: [{ url: 'https://demcx-test.vn/', template: 'home', captured_at: new Date().toISOString(), features: [] }] };
  await ingest({ id: runId, project_id: id, url: 'https://demcx-test.vn/' }, res);
  const q = (f) => one('SELECT quantity, source_kind FROM requirements WHERE project_id=? AND feature=?', id, f);
  assert.equal((await q('DATA_PRODUCTS')).quantity, 20); // ước lượng của lượt quét nhanh

  const d = await api(`/api/projects/${id}/deep-scan`, 'POST', {});
  assert.equal(d.status, 200);
  assert.equal((await api(`/api/projects/${id}/deep-scan`, 'POST', {})).json.id, d.json.id); // đang đếm thì không tạo lượt trùng
  let p = (await api(`/api/projects/${id}`)).json;
  assert.equal(p.deep.status, 'queued');
  assert.equal((await api(`/api/projects/${id}/deep-scan`, 'POST', { url: 'https://khac.vn/' })).status, 400); // chỉ đếm web mẫu đã thêm vào hồ sơ

  await run("UPDATE requirements SET quantity=45, source_kind='client' WHERE project_id=? AND feature='DATA_POSTS'", id); // sale tự nhập số bài
  await run("UPDATE deep_scans SET status='done', finished_at=datetime('now'), result_json=? WHERE id=?", JSON.stringify({ url: 'https://demcx-test.vn/', pages: 800, products: 84, posts: 578, images: 1120, images_sized: 1096, image_bytes: 513e6, truncated: false, js_only: false, via: { layout: 84, date: 578 } }), d.json.id);
  const { applyDeepResult, storageFromExact } = await import('../server/deep-jobs.js');
  assert.equal((await applyDeepResult(d.json.id)).applied, true);
  assert.deepEqual({ ...(await q('DATA_PRODUCTS')) }, { quantity: 84, source_kind: 'observed' });
  assert.equal((await q('DATA_POSTS')).quantity, 45); // số sale nhập tay giữ nguyên
  assert.equal((await q('HOSTING_STORAGE')).quantity, 1); // 300 MB mã nguồn + 489 MB ảnh đo thật ≈ 0,77 GB → 1 GB
  assert.match(storageFromExact({ image_bytes: 513e6, images: 1120, images_sized: 1096 }).how, /489 MB ảnh/);
  p = (await api(`/api/projects/${id}`)).json;
  assert.equal(p.deep.status, 'done');
  assert.equal(p.project.pricing.volumes_exact.products, 84);
  assert.equal(p.project.pricing.volumes.exact, true);

  // quét nhanh lại: giữ số đếm đủ, không thay bằng ước lượng
  const run2 = (await api(`/api/projects/${id}/survey`, 'POST', { ref_id: p.refs[0].id })).json.id;
  await run("UPDATE job_queue SET status='done' WHERE run_id=?", run2);
  await ingest({ id: run2, project_id: id, url: 'https://demcx-test.vn/' }, res);
  assert.equal((await q('DATA_PRODUCTS')).quantity, 84);
  assert.equal(JSON.parse((await one('SELECT pricing_json FROM projects WHERE id=?', id)).pricing_json).volumes.products, 84);

  // "Dùng số này": ghi đè cả số sale đã nhập
  assert.equal((await api(`/api/deep-scans/${d.json.id}/apply`, 'POST', {})).status, 200);
  assert.equal((await q('DATA_POSTS')).quantity, 578);

  // web giới hạn tốc độ → đếm chưa đủ: không tự điền, nhưng sale bấm "Dùng số này" thì vẫn điền
  await run("UPDATE deep_scans SET result_json=? WHERE id=?", JSON.stringify({ url: 'https://demcx-test.vn/', pages: 26, products: 3, posts: 10, images: 50, image_bytes: 1e6, incomplete: true, rate_limited: 40, limited_failed: 12 }), d.json.id);
  assert.equal((await applyDeepResult(d.json.id)).applied, false);
  assert.equal((await q('DATA_PRODUCTS')).quantity, 84);
  assert.equal((await api(`/api/deep-scans/${d.json.id}/apply`, 'POST', {})).status, 200);
  assert.equal((await q('DATA_PRODUCTS')).quantity, 3);
  await run("UPDATE requirements SET quantity=84 WHERE project_id=? AND feature='DATA_PRODUCTS'", id);

  // web chỉ chạy JavaScript (HTML rỗng): không điền số 0 vào báo giá
  await run("UPDATE deep_scans SET result_json=? WHERE id=?", JSON.stringify({ url: 'https://demcx-test.vn/', pages: 1, products: 0, posts: 0, images: 0, image_bytes: 0, js_only: true }), d.json.id);
  assert.equal((await api(`/api/deep-scans/${d.json.id}/apply`, 'POST', {})).status, 400);
  assert.equal((await q('DATA_PRODUCTS')).quantity, 84);
});

test('đếm chính xác: Vercel chỉ nhường cho bộ quét Việt Nam bản mới (biết đếm đủ); bản cũ chưa khởi động lại thì Vercel tự đếm', async () => {
  const { workerCanDeep } = await import('../server/deep-jobs.js');
  assert.equal(workerCanDeep({ alive: true, caps: ['deep'] }), true);
  assert.equal(workerCanDeep({ alive: true, caps: [] }), false); // bộ quét bản cũ
  assert.equal(workerCanDeep({ alive: false, caps: ['deep'] }), false);
  assert.equal(workerCanDeep(null), false);
});
