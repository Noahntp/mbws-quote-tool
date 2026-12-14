// Hàng đợi khảo sát dựa trên CSDL: khóa chống chạy trùng, giới hạn số lần thử, timeout,
// ghi kết quả idempotent (chạy lại không nhân đôi dẫn chứng/yêu cầu).
//  - Máy local: vòng lặp nền mỗi 1,5 giây, bộ quét chạy trong TIẾN TRÌNH CON.
//  - Serverless (Vercel): không có vòng lặp nền; mỗi yêu cầu liên quan sẽ "đẩy" hàng đợi bằng waitUntil,
//    bộ quét chạy ngay trong hàm (giới hạn ~300 giây/lần). Job treo quá lâu tự trả lại hàng đợi.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { waitUntil } from '@vercel/functions';
import { one, all, run, tx, audit, DATA_DIR, ROOT, loadJson, IS_SERVERLESS, IS_PG } from './db.js';
import { assessComplexity, measureFromScan } from './complexity.js';
import { estimateStorage } from './volume.js';
import { fetchMbwsScan } from './mbws-scan.js';
import { classify, domainOf, localeStats, localeOf } from './crawler/urls.js';

const MAX_ATTEMPTS = 2;
const BUDGET_MS = Number(process.env.CRAWLER_BUDGET_MS || (IS_SERVERLESS ? 190000 : 240000));
const STALE_MINUTES = Number(process.env.JOB_STALE_MINUTES || (IS_SERVERLESS ? 6 : 15));
let busy = false;

export function runDir(runId) { return path.join(DATA_DIR, 'runs', String(runId)); }

// Đưa một lượt quét vào hàng đợi. analysis_runs hiển thị "đang quét" ngay (status='running')
// nhưng chỉ job_queue quyết định ai chạy — tiến trình code cũ không đọc bảng này.
export async function enqueueRun(runId) {
  await run("UPDATE analysis_runs SET status='running', error=NULL, finished_at=NULL WHERE id=?", runId);
  await run("INSERT INTO job_queue (run_id, status) VALUES (?, 'queued') ON CONFLICT(run_id) DO UPDATE SET status='queued', attempts=0, locked_at=NULL", runId);
  if (!IS_SERVERLESS && !process.env.NODE_TEST_CONTEXT) setImmediate(() => { processNext().catch((e) => console.error('[hàng đợi]', e.message)); });
}

export async function startJobLoop() {
  // server tắt giữa chừng → trả job về hàng đợi; lượt quét kiểu cũ chưa xong → chuyển sang hàng đợi mới
  await run("UPDATE job_queue SET status='queued', locked_at=NULL WHERE status='running'");
  for (const r of await all("SELECT id FROM analysis_runs WHERE status IN ('queued','running') AND id NOT IN (SELECT run_id FROM job_queue)")) await enqueueRun(r.id);
  setInterval(() => { processNext().catch((e) => console.error('[hàng đợi]', e.message)); }, 1500).unref();
}

// Bộ quét riêng (server/scan-worker.js, chạy trên máy ở Việt Nam) báo "còn sống" mỗi 20 giây vào app_kv.
const WORKER_FRESH_MS = 60000;
const WORKER_KNOWN_MS = 30 * 24 * 3600 * 1000; // có bộ quét Việt Nam chạy trong 30 ngày gần đây → đáng chờ nó
export async function scanWorkerKnown() {
  const r = await one("SELECT updated_at FROM app_kv WHERE key IN ('scan_worker','scan_worker_seen') ORDER BY updated_at DESC LIMIT 1");
  const at = r ? Date.parse(String(r.updated_at).replace(' ', 'T') + 'Z') : NaN;
  return Number.isFinite(at) && Date.now() - at < WORKER_KNOWN_MS;
}
export async function scanWorkerStatus() {
  const r = await one("SELECT value, updated_at FROM app_kv WHERE key='scan_worker'");
  if (!r) return null;
  const at = Date.parse(String(r.updated_at).replace(' ', 'T') + 'Z');
  let v = {}; try { v = JSON.parse(r.value); } catch {}
  return { host: v.host || null, started_at: v.started_at || null, busy: v.busy || null, caps: v.caps || [], last_seen: r.updated_at, alive: Number.isFinite(at) && Date.now() - at < WORKER_FRESH_MS };
}

/** Serverless: chạy tiếp hàng đợi sau khi trả lời yêu cầu (trong giới hạn thời gian của hàm).
 *  Bộ quét Việt Nam đang chạy → nhường cho nó (quét bằng IP Việt Nam); bộ quét tắt → Vercel tự quét. */
export function kickQueue() {
  if (!IS_SERVERLESS) return;
  const p = (async () => {
    const w = await scanWorkerStatus().catch(() => null);
    if (w?.alive) return;
    await processNext();
  })().catch((e) => console.error('[hàng đợi]', e.message));
  try { waitUntil(p); } catch { /* ngoài môi trường Vercel */ }
}

const utcMinus = (min) => new Date(Date.now() - min * 60000).toISOString().replace('T', ' ').slice(0, 19);

let runningId = null;
export const currentRunId = () => runningId;
export async function processNext() {
  // Một lượt quét / tiến trình: Vercel có thể cho nhiều request dùng chung 1 máy chủ — 2 trình duyệt cùng lúc dễ hết bộ nhớ.
  // Bật chốt NGAY (trước mọi await) để 2 request gần nhau không cùng lọt qua.
  if (busy) return false;
  busy = true;
  let job;
  try {
    // job "running" quá lâu (hàm bị dừng giữa chừng) → trả lại hàng đợi
    await run("UPDATE job_queue SET status='queued', locked_at=NULL WHERE status='running' AND locked_at < ?", utcMinus(STALE_MINUTES));
    const vnOnly = IS_SERVERLESS && !process.env.SCAN_WORKER ? " AND route <> 'vn'" : ''; // lượt chờ bộ quét Việt Nam: Vercel không nhận
    job = await one(`SELECT run_id FROM job_queue WHERE status='queued'${vnOnly} ORDER BY run_id LIMIT 1`);
    const claimed = job && await run("UPDATE job_queue SET status='running', locked_at=datetime('now'), attempts=attempts+1 WHERE run_id=? AND status='queued'", job.run_id);
    if (!job || !claimed.changes) { busy = false; return false; } // không có việc / tiến trình khác đã nhận
    await run("UPDATE analysis_runs SET status='running', started_at=datetime('now'), attempts=attempts+1, locked_at=datetime('now') WHERE id=?", job.run_id);
  } catch (e) { busy = false; throw e; }
  runningId = job.run_id;
  const t0 = Date.now();
  try {
    const r = await one('SELECT * FROM analysis_runs WHERE id=?', job.run_id);
    console.log(`[quét] bắt đầu #${r.id} ${r.url}`);
    // đánh giá của matbao.ws chạy song song với lượt quét (không làm chậm thêm); lỗi → null, dùng số tự đo
    const mbws = fetchMbwsScan(r.url);
    const result = await executeRun(r);
    if (!result.ok && result.block_kind && IS_SERVERLESS && !process.env.SCAN_WORKER && (await scanWorkerKnown())) {
      const why = `Chờ bộ quét Việt Nam: máy chủ Vercel (Mỹ) bị web chặn — ${String(result.fatal || '').slice(0, 160)}`;
      await run("UPDATE job_queue SET status='queued', route='vn', locked_at=NULL WHERE run_id=?", job.run_id);
      await run("UPDATE analysis_runs SET status='queued', error=?, locked_at=NULL, finished_at=NULL WHERE id=?", why, job.run_id);
      console.log(`[quét] #${r.id} bị chặn trên Vercel (${result.block_kind}) → chờ bộ quét Việt Nam`);
      return true;
    }
    const h0 = result.pages?.[0];
    console.log(`[quét] xong #${r.id}: ${result.ok ? 'ok' : 'lỗi ' + (result.fatal || '')}, ${(result.pages || []).length} trang, ${(result.discovered || []).length} URL, ${Math.round((Date.now() - t0) / 1000)}s${h0 ? ` | trang chủ: ${h0.status ?? '-'} "${(h0.title || '').slice(0, 60)}" ${h0.final_url || ''}${h0.blocked ? ' [chặn: ' + h0.blocked + ']' : ''}` : ''}`);
    // Không để API matbao.ws treo quá lâu sau khi bộ quét đã xong: chờ tối đa thêm 10 giây
    result.mbws = await Promise.race([mbws, new Promise((resolve) => setTimeout(() => resolve(null), 10000).unref?.())]);
    if (result.mbws) console.log(`[quét] #${r.id} matbao.ws: M${result.mbws.m ?? '?'} S${result.mbws.s ?? '?'}, ${result.mbws.products ?? '?'} SP, ${result.mbws.posts ?? '?'} bài, ${result.mbws.hosting_gb ?? '?'} GB`);
    await ingest(r, result);
    const st = (await one('SELECT status FROM analysis_runs WHERE id=?', job.run_id))?.status;
    await run('UPDATE job_queue SET status=?, locked_at=NULL WHERE run_id=?', st === 'failed' ? 'failed' : 'done', job.run_id);
  } catch (e) {
    console.error(`[quét] lỗi #${job.run_id} sau ${Math.round((Date.now() - t0) / 1000)}s:`, e.message);
    const q = await one('SELECT attempts FROM job_queue WHERE run_id=?', job.run_id);
    const retry = (q?.attempts ?? MAX_ATTEMPTS) < MAX_ATTEMPTS;
    await run('UPDATE job_queue SET status=?, locked_at=NULL WHERE run_id=?', retry ? 'queued' : 'failed', job.run_id);
    if (retry) await run('UPDATE analysis_runs SET status=?, error=?, locked_at=NULL, finished_at=NULL WHERE id=?', 'running', e.message, job.run_id);
    else await run("UPDATE analysis_runs SET status=?, error=?, locked_at=NULL, finished_at=datetime('now') WHERE id=?", 'failed', e.message, job.run_id);
  } finally { busy = false; runningId = null; }
  return true;
}

async function executeRun(job) {
  const dir = runDir(job.id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const cfg = {
    url: job.url, maxUrls: IS_SERVERLESS ? Math.min(job.max_urls, 10) : job.max_urls, budgetMs: BUDGET_MS,
    // ảnh lưu vào CSDL dùng chung (Vercel, bộ quét Việt Nam, Postgres) → giới hạn chiều cao để chụp nhanh & gọn dung lượng
    assetDir: dir, outFile: path.join(dir, 'result.json'), shotMaxHeight: IS_SERVERLESS ? 2500 : 3600, shotQuality: IS_PG || IS_SERVERLESS ? 45 : 55,
  };
  if (IS_SERVERLESS || process.env.CRAWLER_IN_PROCESS === '1') {
    const { runSurvey } = await import('./crawler/worker.js');
    let partial = null;
    const timeout = new Promise((resolve) => setTimeout(() => resolve('timeout'), BUDGET_MS + 25000).unref?.());
    const res = await Promise.race([runSurvey(cfg, { log: (...a) => console.log(`[crawler #${job.id}]`, ...a), onResult: (r2) => { partial = r2; } }), timeout]);
    if (res !== 'timeout') return res;
    if (partial?.pages?.length) return { ...partial, ok: true, errors: [...(partial.errors || []), { error: 'Hết thời gian, dùng phần đã quét' }] };
    throw new Error('Quét quá thời gian cho phép');
  }
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(cfg));
  // Worker chỉ nhận biến môi trường tối thiểu — không mang khóa API hay bí mật của ứng dụng.
  const env = {};
  for (const k of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'HOME', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'PLAYWRIGHT_BROWSERS_PATH', 'CRAWLER_TRUST_FAKE_IP', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY']) if (process.env[k]) env[k] = process.env[k];
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(ROOT, 'server/crawler/worker.js'), path.join(dir, 'config.json')], { env, stdio: ['ignore', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-4000); });
    child.on('error', (e) => reject(new Error('Không chạy được bộ quét: ' + e.message)));
    const killer = setTimeout(() => child.kill('SIGKILL'), BUDGET_MS + 60000);
    child.on('exit', () => {
      clearTimeout(killer);
      if (!fs.existsSync(cfg.outFile)) return reject(new Error('Worker không trả kết quả. ' + stderr.slice(-500)));
      try { resolve(JSON.parse(fs.readFileSync(cfg.outFile, 'utf8'))); } catch (e) { reject(e); }
    });
  });
}

export async function nextCode(table, projectId, prefix) {
  const rows = await all(`SELECT code FROM ${table} WHERE project_id=? AND code LIKE ?`, projectId, prefix + '%');
  const max = rows.reduce((m, r) => Math.max(m, Number(r.code.slice(prefix.length)) || 0), 0);
  return prefix + String(max + 1).padStart(3, '0');
}

const RANK = { observed: 3, client: 3, inferred: 2, unverified: 1 };
// Sale đã tự tick / bỏ tick / sửa mục này (có trong lịch sử thao tác) → quét lại không đổi quyết định của sale
const touchedBySale = async (reqId) => !!(await one("SELECT 1 AS x FROM audit_log WHERE entity='requirement' AND entity_id=? AND user_id IS NOT NULL LIMIT 1", reqId));
// Khối lượng tự điền từ web mẫu (sale sửa được; số sale nhập không bị lần quét sau ghi đè)
const AUTO_QTY = ['PAGES', 'DATA_PRODUCTS', 'DATA_POSTS', 'HOSTING_STORAGE'];
// Tên miền kho giao diện dựng sẵn của chính Mắt Bão WS (vd 8186.matbao.website, webdulich826.mbws.vn)
const isMbwsGalleryHost = (u) => /^[^.]+\.(matbao\.website|mbws\.vn)$/i.test(domainOf(u || '') || '');
// Tính năng chỉ có sẵn từ dòng HERO trở lên (dòng ZERO không có sẵn)
const HERO_ONLY_FEATURES = new Set([
  'MULTILANG', 'BOOKING', 'LOYALTY', 'LANDING', 'TRACKING', 'OMNI_CONTENT',
  'AI_ASSISTANT', 'INTERNATIONAL', 'ERP_INTEGRATION', 'PAYMENT_INTL',
  'QR_GAME', 'BRAND_STORY', 'LIVE_TRAINING', 'CACHE_CDN', 'SHIPPING',
]);

// Phạm vi của web mẫu = tính năng THẤY RÕ trên web (dẫn chứng observed) + số mẫu trang đếm được.
// Tính năng khách thêm từ mô tả hay tick tay sau đó là phần PHÁT SINH so với giá gốc này.
export async function baselineFromEvidence(projectId) {
  const runRows = await all('SELECT MAX(id) AS id, url FROM analysis_runs WHERE project_id=? GROUP BY url', projectId);
  const runIds = runRows.map((r) => Number(r.id)).filter(Boolean);
  if (!runIds.length) return {};
  const inRuns = `run_id IN (${runIds.map(() => '?').join(',')})`;
  const seen = new Set((await all(`SELECT DISTINCT feature FROM evidence WHERE project_id=? AND ${inRuns} AND verification='observed' AND feature IS NOT NULL`, projectId, ...runIds)).map((r) => r.feature));
  for (const f of AUTO_QTY) if (await one(`SELECT 1 AS x FROM evidence WHERE project_id=? AND ${inRuns} AND feature=?`, projectId, ...runIds, f)) seen.add(f); // khối lượng web mẫu
  const galleryOnly = runRows.length > 0 && runRows.every((r) => isMbwsGalleryHost(r.url));
  const dlRow = galleryOnly ? await one("SELECT decision FROM requirements WHERE project_id=? AND feature='DESIGN_LEVEL'", projectId) : null;
  if (await one(`SELECT 1 AS x FROM evidence WHERE project_id=? AND ${inRuns} AND kind='complexity'`, projectId, ...runIds)) {
    if (!(galleryOnly && dlRow?.decision === 'exclude')) seen.add('DESIGN_LEVEL'); // mức may đo theo độ phức tạp web mẫu (trừ web kho giao diện ZERO mặc định)
  }
  const features = {};
  for (const r of await all('SELECT feature, quantity FROM requirements WHERE project_id=? AND feature IS NOT NULL', projectId)) if (seen.has(r.feature)) features[r.feature] = r.quantity ?? 1;
  return features;
}
export async function captureBaseline(projectId, url, force = false) {
  const row = await one('SELECT pricing_json FROM projects WHERE id=?', projectId);
  const pricing = JSON.parse(row?.pricing_json || '{}');
  if (pricing.baseline && !force) return pricing.baseline;
  pricing.baseline = { features: await baselineFromEvidence(projectId), domain: url, captured_at: new Date().toISOString() };
  await run('UPDATE projects SET pricing_json=? WHERE id=?', JSON.stringify(pricing), projectId);
  return pricing.baseline;
}

// Lưu ảnh chụp vào CSDL (để xem lại được trên máy chủ không có ổ đĩa cố định)
/** Xóa ảnh chụp của các lượt quét (ảnh nằm trong CSDL). Dẫn chứng giữ lại, chỉ bỏ đường dẫn ảnh. */
export async function pruneRunAssets(runIds) {
  let removed = 0;
  for (const id of runIds) {
    const r = await run('DELETE FROM assets WHERE path LIKE ?', `runs/${Number(id)}/%`);
    removed += r.changes || 0;
    await run('UPDATE evidence SET asset_path=NULL WHERE run_id=? AND asset_path IS NOT NULL', Number(id));
  }
  return removed;
}

/** Dung lượng ảnh chụp; phần "cũ" = ảnh của lượt quét đã có lượt mới hơn cho cùng web mẫu, hoặc lượt quét lỗi. */
export async function assetStats() {
  const all1 = await one('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(data)),0) AS bytes FROM assets');
  const old = await staleRunIds();
  let oldN = 0; let oldBytes = 0;
  for (const id of old) { const r = await one('SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(data)),0) AS bytes FROM assets WHERE path LIKE ?', `runs/${id}/%`); oldN += Number(r.n); oldBytes += Number(r.bytes); }
  return { count: Number(all1.n), mb: Math.round(Number(all1.bytes) / 1048576 * 10) / 10, old_count: oldN, old_mb: Math.round(oldBytes / 1048576 * 10) / 10 };
}
export async function staleRunIds(olderThanDays = 0) {
  const latest = new Set((await all("SELECT MAX(id) AS id FROM analysis_runs WHERE status='done' GROUP BY project_id, url")).map((r) => Number(r.id)));
  const ids = (await all("SELECT id, status, finished_at FROM analysis_runs WHERE status IN ('done','failed')")).filter((r) => !latest.has(Number(r.id))
    || (olderThanDays > 0 && r.finished_at && Date.now() - Date.parse(String(r.finished_at).replace(' ', 'T') + 'Z') > olderThanDays * 86400000));
  return ids.map((r) => Number(r.id));
}

async function storeAsset(relPath, file) {
  if (!file || !fs.existsSync(file)) return;
  await run('INSERT INTO assets (path, content_type, data) VALUES (?,?,?) ON CONFLICT(path) DO UPDATE SET data=excluded.data, content_type=excluded.content_type',
    relPath, 'image/jpeg', fs.readFileSync(file));
}

export async function ingest(job, res) {
  const catalog = loadJson('data/catalog.json');
  const dir = runDir(job.id);
  await tx(async () => {
    // idempotent: xóa dẫn chứng cũ của chính lần chạy này trước khi ghi
    await run('DELETE FROM evidence WHERE run_id=?', job.id);
    const featureEv = {}; // feature → {codes, best}
    const addEv = async (row) => {
      const code = await nextCode('evidence', job.project_id, 'E');
      await run(`INSERT INTO evidence (project_id, run_id, code, url, captured_at, viewport, asset_path, asset_hash, kind, feature, detail, verification) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
        job.project_id, job.id, code, row.url ?? null, row.captured_at ?? null, row.viewport ?? null, row.asset_path ?? null, row.asset_hash ?? null, row.kind, row.feature ?? null, row.detail ?? null, row.verification);
      return code;
    };
    for (const p of res.pages || []) {
      const asset = p.desktop ? `runs/${job.id}/${p.desktop.file}` : null;
      if (p.error || p.blocked) {
        if (p.blocked && p.desktop) await storeAsset(asset, path.join(dir, p.desktop.file)); // giữ ảnh trang chặn làm bằng chứng
        await addEv({ url: p.url, captured_at: p.captured_at, asset_path: p.blocked && p.desktop ? asset : null, asset_hash: p.blocked ? p.desktop?.hash : null, kind: 'unreadable', detail: p.error || `Trang chặn máy quét (${p.blocked}) — cần bổ sung bằng chứng thủ công, không kết luận là không có`, verification: 'unverified' });
        continue;
      }
      if (p.desktop) await storeAsset(asset, path.join(dir, p.desktop.file));
      if (p.mobile) await storeAsset(`runs/${job.id}/${p.mobile.file}`, path.join(dir, p.mobile.file));
      await addEv({ url: p.url, captured_at: p.captured_at, viewport: p.desktop?.viewport, asset_path: asset, asset_hash: p.desktop?.hash, kind: 'page', detail: `${p.template} — ${p.title || ''}`.slice(0, 240), verification: 'observed' });
      if (p.mobile) await addEv({ url: p.url, captured_at: p.captured_at, viewport: p.mobile.viewport, asset_path: `runs/${job.id}/${p.mobile.file}`, asset_hash: p.mobile.hash, kind: 'page_mobile', detail: p.template, verification: 'observed' });
      const seen = new Set();
      for (const f of p.features || []) {
        if (!f.feature || seen.has(f.feature + f.detail)) continue;
        seen.add(f.feature + f.detail);
        const code = await addEv({ url: p.url, captured_at: p.captured_at, viewport: p.desktop?.viewport, asset_path: asset, asset_hash: p.desktop?.hash, kind: 'feature', feature: f.feature, detail: f.detail, verification: f.verification });
        const fe = (featureEv[f.feature] ||= { codes: [], best: 'unverified', details: [] });
        if (fe.codes.length < 8) fe.codes.push(code);
        if (RANK[f.verification] > RANK[fe.best]) fe.best = f.verification;
      }
    }
    if (res.sitemap?.status === 'found' && Number(res.sitemap?.urls || 0) > 0 && !featureEv.GSC_INDEX) {
      const smCode = await addEv({
        url: res.input,
        kind: 'feature',
        feature: 'GSC_INDEX',
        detail: `Sitemap XML hoạt động (${Number(res.sitemap.urls).toLocaleString('vi-VN')} URL) — sẵn sàng lập chỉ mục Google Search Console`,
        verification: 'observed',
      });
      featureEv.GSC_INDEX = { codes: [smCode], best: 'observed', details: [] };
    }
    // Khối lượng suy luận từ nhóm URL
    const tpl = res.templates || [];
    // Web nhiều ngôn ngữ (/vi/… + /en/…, hoặc /… + /en/…): sản phẩm, bài viết, mẫu trang có bản ở mỗi ngôn ngữ → chỉ đếm ngôn ngữ chính.
    // Lượt quét mới có sẵn thống kê trên toàn bộ URL (kể cả phần vượt 5.000); lượt quét cũ tính lại từ URL đã lưu.
    const loc = res.locales || localeStats([...(res.discovered || []), ...(res.robots_seen || [])]);
    const nLoc = Math.max(1, loc.codes.length);
    const urlsOf = (t) => [...(res.discovered || []), ...(res.robots_seen || [])].filter((u) => classify(u).template === t.template);
    const mainCount = (t) => (!loc.main ? (t.url_count || 0) : t.main_count ?? urlsOf(t).filter((u) => localeOf(u, loc) === loc.main).length);
    const translationOnly = (t) => !!loc.main && t.kind !== 'home' && (t.url_count || 0) > 0 && mainCount(t) === 0; // chỉ là bản dịch
    // nhóm URL "phẳng" (không có chữ san-pham trong đường dẫn) nhưng nội dung là trang sản phẩm → coi là chi tiết sản phẩm
    // nhóm "khác" khác độ sâu đường dẫn là các loại trang khác nhau (vd /doi-tac và /doi-tac/sieu-thi) → đếm riêng
    // WordPress đặt bài viết ở đường dẫn phẳng /ten-bai-viet-dai (mặc định /%postname%/) → nhóm "other:d1" toàn slug dài là bài viết
    const isWp = /wordpress/i.test(res.generator || '');
    const wpPostSlug = (u) => { try { const pth = new URL(u).pathname.replace(/\/$/, ''); return /^\/[^/.]+$/.test(pth) && (pth.match(/-/g) || []).length >= 4; } catch { return false; } };
    const wpPostGroup = (t) => isWp && t.template === 'other:d1' && (t.examples || []).length > 0 && (t.examples || []).filter(wpPostSlug).length * 2 >= (t.examples || []).length;
    const isArticleSlug = (u) => { try { const pth = new URL(u).pathname.replace(/\.html?$/i, '').replace(/\/$/, ''); return (pth.match(/-/g) || []).length >= 4; } catch { return false; } };
    const articleGroup = (t) => ['other:d1', 'other:d1:html'].includes(t.template) && !t.detected && (t.examples || []).length > 0 && (t.examples || []).filter(isArticleSlug).length * 2 >= (t.examples || []).length;
    const isProdDetailGroup = (t) => ['other:d2:html', 'other:d2'].includes(t.template) && (t.detected === 'product_detail' || (t.detected !== 'product_list' && (t.examples || []).length >= 3));
    const isCategoryGroup = (t) => t.template === 'other:d1' && (t.examples || []).length > 0 && (t.examples || []).every((u) => u.endsWith('/') || !/\.[a-z0-9]+$/i.test(u));
    const isPostInBlog = (t) => t.kind === 'recruit' && (t.examples || []).some((u) => /\/(tin-tuc|blogs?|news)\//i.test(u));
    const tplKey = (t) => (t.detected === 'product_detail' || isProdDetailGroup(t) ? 'product:detail' : (t.detected === 'product_list' || isCategoryGroup(t)) ? 'product:list' : (wpPostGroup(t) || articleGroup(t) || isPostInBlog(t)) ? 'blog:detail' : t.template);
    // trang lẻ không rõ loại (nhóm "other" chỉ 1 URL) dùng chung mẫu trang nội dung → không tính thành mẫu trang riêng
    const oneOff = (t) => t.kind === 'other' && !t.detected && (t.url_count || 0) < 2;
    const distinct = new Set(tpl.filter((t) => !['policy', 'search', 'account', 'cart', 'junk'].includes(t.kind) && !oneOff(t) && !translationOnly(t)).map(tplKey));
    const quantities = {};
    // Số mẫu trang theo nhóm đường dẫn (ổn định giữa các lần quét). Số kiểu bố cục so theo cấu trúc trang chỉ để sale tham khảo:
    // đếm cấu trúc dao động ±1–2 tùy trang lấy mẫu, mà mỗi cấp gói chênh vài triệu → không dùng để tính tiền.
    const L = res.layouts;
    if (distinct.size) {
      const layoutNote = L?.count ? ` — so cấu trúc trang thấy ${L.count} kiểu bố cục (tham khảo; sửa số mẫu trang nếu khách cần đúng từng bố cục)` : '';
      const code = await addEv({ url: res.input, kind: 'templates', feature: 'PAGES', detail: `${distinct.size} nhóm mẫu trang: ${[...distinct].join(', ')} (từ ${res.coverage?.discovered ?? 0} URL phát hiện)${layoutNote}`, verification: 'inferred' });
      featureEv.PAGES = { codes: [code], best: 'inferred' };
      quantities.PAGES = distinct.size;
    }
    if (res.robots_seen?.length && (res.robots?.disallowed || 0) > 0) await addEv({ url: res.input, kind: 'note', detail: `robots.txt của web mẫu không cho máy quét đọc trang con (${res.robots_seen.length} liên kết) — chỉ đọc trang được phép; số mẫu trang / sản phẩm / bài viết ước theo liên kết thấy trên các trang đó (ít nhất), sale kiểm tra lại.`, verification: 'unverified' });
    if (res.cert_issue) await addEv({ url: res.input, kind: 'note', detail: `Chứng chỉ SSL của ${res.cert_issue.host} bị lỗi (${res.cert_issue.error}) — trình duyệt khách sẽ báo "không an toàn"${res.cert_issue.lax ? '; công cụ vẫn đọc nội dung (bỏ qua chứng chỉ)' : `; công cụ quét bằng ${res.cert_issue.used}`}. Gợi ý tư vấn: cài lại SSL cho cả tên miền có và không có www.`, verification: 'unverified' });
    if (res.static_mode) await addEv({ url: res.input, kind: 'note', detail: `Web mẫu ${res.static_mode.reason} khi chạy JavaScript — đã quét bản HTML tĩnh. Tính năng chỉ hiện khi chạy JavaScript (chat, bộ lọc động…) có thể thiếu: sale kiểm tra lại mục 2.`, verification: 'unverified' });
    if (featureEv.PRODUCT_CATALOG && featureEv.PRODUCT_CATALOG.best !== 'observed' && tpl.some((t) => tplKey(t) === 'product:detail' && t.url_count >= 3)) {
      const n = tpl.filter((t) => tplKey(t) === 'product:detail').reduce((x, t) => x + t.url_count, 0);
      const code = await addEv({ url: res.input, kind: 'feature', feature: 'PRODUCT_CATALOG', detail: `${n} trang chi tiết sản phẩm (web không hiện giá — liên hệ báo giá)`, verification: 'observed' });
      featureEv.PRODUCT_CATALOG.codes.push(code); featureEv.PRODUCT_CATALOG.best = 'observed';
    }
    const sumUrls = (pred) => tpl.filter(pred).reduce((n, t) => n + mainCount(t), 0);
    const prodByTpl = sumUrls((t) => tplKey(t) === 'product:detail' || t.template === 'service:detail'); // gói matbao.ws tính chung sản phẩm / dịch vụ (SP/DV)
    // số mục trên trang danh sách × số trang cuối của phân trang (trang cuối có thể ít hơn → làm tròn xuống nửa trang)
    const listPages = (re) => (res.pages || []).filter((p) => !p.error && !p.blocked && (re.test(p.template || '') || re.test(classify(p.url).template)));
    const listEst = (p) => { const n = p.list_items?.count || 0; const pg = Math.max(1, Number(p.pagination_max) || 1); return pg > 1 ? Math.round(n * (pg - 0.5)) : n; };
    const listMax = (re) => Math.max(0, ...listPages(re).map(listEst));
    const listPaged = (re) => listPages(re).some((p) => (p.pagination_max || 1) > 1 && (p.list_items?.count || 0) > 0);
    const prodByList = listMax(/^(product|service):list$/);
    const prodBySitemap = Math.round((res.sitemap?.product_urls || 0) / nLoc);
    const prodCount = Math.max(prodByTpl, prodBySitemap, prodByList);
    if (prodCount) {
      const how = prodCount === prodByList && prodByList > Math.max(prodByTpl, prodBySitemap) ? (listPaged(/^(product|service):list$/) ? 'số mục trên trang danh sách × số trang phân trang — ước lượng' : 'số sản phẩm / dịch vụ hiện trên trang danh sách — ít nhất') : prodBySitemap >= prodByTpl ? 'sitemap sản phẩm' : 'nhóm URL có nội dung trang sản phẩm';
      const code = await addEv({ url: res.input, kind: 'volume', feature: 'DATA_PRODUCTS', detail: `~${prodCount} sản phẩm trên web mẫu (theo ${how}) — tự điền, sale sửa nếu khách cần số khác`, verification: 'inferred' });
      featureEv.DATA_PRODUCTS = { codes: [code], best: 'inferred' }; quantities.DATA_PRODUCTS = prodCount;
    }
    const wpPosts = isWp ? [...(res.discovered || []), ...(res.robots_seen || [])].filter((u) => classify(u).template === 'other:d1' && wpPostSlug(u)).length : 0;
    const postByUrl = Math.max(sumUrls((t) => t.template === 'blog:detail'), wpPosts, Math.round((res.sitemap?.post_urls || 0) / nLoc));
    const postByList = listMax(/^blog:list$/);
    const postCount = Math.max(postByUrl, postByList);
    if (postCount) {
      const code = await addEv({ url: res.input, kind: 'volume', feature: 'DATA_POSTS', detail: `~${postCount} bài viết trên web mẫu${postByList > postByUrl ? (listPaged(/^blog:list$/) ? ' (số bài trên trang tin tức × số trang phân trang — ước lượng)' : ' (theo số bài hiện trên trang tin tức — ít nhất)') : ''} — tự điền, sale sửa nếu khách cần số khác`, verification: 'inferred' });
      featureEv.DATA_POSTS = { codes: [code], best: 'inferred' }; quantities.DATA_POSTS = postCount;
    }
    // Dự đoán dung lượng lưu trữ theo khối lượng web mẫu (công thức công khai ở volume.js)
    const totalUrls = Math.max(res.coverage?.discovered || 0, res.coverage?.estimated_urls || 0);
    let storage = null;
    if (res.metrics) {
      // bản dịch dùng lại ảnh của ngôn ngữ chính → chỉ tính trang của ngôn ngữ chính
      const locTotal = loc.codes.reduce((n, l) => n + (loc.counts[l] || 0), 0);
      const mainPages = loc.main && locTotal ? Math.round((totalUrls * (loc.counts[loc.main] || 0)) / locTotal) : totalUrls;
      storage = estimateStorage({ pages: mainPages, products: prodCount, posts: postCount, imgBytes: res.metrics.img_bytes, imgSized: res.metrics.img_sized });
      const code = await addEv({ url: res.input, kind: 'storage', feature: 'HOSTING_STORAGE', detail: `Dự đoán ~${storage.gb} GB lưu trữ: ${storage.how}`, verification: 'inferred' });
      featureEv.HOSTING_STORAGE = { codes: [code], best: 'inferred' }; quantities.HOSTING_STORAGE = storage.gb;
    }
    // Trang đọc được có thể không có nút chọn ngôn ngữ dạng chữ (chỉ cờ / ảnh) → đường dẫn bản dịch trong sitemap cũng là bằng chứng
    if (!featureEv.MULTILANG && loc.codes.length >= 2) {
      const name = (l) => (l === 'default' ? 'ngôn ngữ chính (không tiền tố)' : `/${l}/`);
      const detail = `Web có ${loc.codes.length} ngôn ngữ theo đường dẫn: ${loc.codes.map((l) => `${name(l)} ${(loc.counts[l] || 0).toLocaleString('vi-VN')} trang`).join(', ')}`;
      const code = await addEv({ url: res.input, kind: 'feature', feature: 'MULTILANG', detail, verification: 'observed' });
      featureEv.MULTILANG = { codes: [code], best: 'observed', details: [] };
    }
    const nLangs = Math.max(res.metrics?.max_languages || 0, loc.codes.length);
    if (featureEv.MULTILANG) quantities.MULTILANG = Math.max(1, (nLangs || 2) - 1);
    // Đánh giá của matbao.ws (API quét của công cụ "Gói web phù hợp"): có thì dùng sản phẩm, bài viết, dung lượng, bố cục S
    // (và mức M bên dưới) để báo giá khớp với matbao.ws; số công cụ tự đo vẫn ghi trong dẫn chứng để đối chiếu.
    const mb = res.ok ? res.mbws || null : null;
    const own = { products: prodCount || 0, posts: postCount || 0, gb: storage?.gb ?? null, pages: quantities.PAGES ?? null };
    const n0 = (n) => Number(n || 0).toLocaleString('vi-VN');
    const fromMbws = async (feature, qty, kind, detail) => {
      const code = await addEv({ url: res.input, kind, feature, detail, verification: 'inferred' });
      const prev = featureEv[feature];
      featureEv[feature] = { codes: [code, ...(prev?.codes || [])].slice(0, 8), best: prev?.best === 'observed' ? 'observed' : 'inferred', details: [] };
      quantities[feature] = qty;
    };
    if (mb?.products > 0) await fromMbws('DATA_PRODUCTS', mb.products, 'volume', `~${n0(mb.products)} sản phẩm theo matbao.ws (công cụ tự đếm ~${n0(own.products)})`);
    if (mb?.posts > 0) await fromMbws('DATA_POSTS', mb.posts, 'volume', `~${n0(mb.posts)} bài viết theo matbao.ws (công cụ tự đếm ~${n0(own.posts)})`);
    if (mb?.hosting_gb > 0) await fromMbws('HOSTING_STORAGE', mb.hosting_gb, 'storage', `~${n0(mb.hosting_gb)} GB dữ liệu theo matbao.ws${own.gb != null ? ` (công cụ dự đoán ~${n0(own.gb)} GB)` : ''}`);
    // bố cục S quyết định gói qua sức chứa mẫu trang của cấp đó (giống ô "Bố cục (Sitemap)" trên matbao.ws).
    // Dùng nguyên mức S của matbao.ws (14/12/2026: chọn "khớp matbao.ws hoàn toàn", bỏ luật hạ S cho web nhỏ).
    const sCap = mb?.s ? catalog.sitemap_capacity?.[String(mb.s)] : null;
    if (sCap) await fromMbws('PAGES', sCap, 'templates', `Bố cục ${mb.s_label || 'S' + mb.s} theo matbao.ws${mb.pages ? ` (~${n0(mb.pages)} trang)` : ''} → tính ${sCap} mẫu trang theo sức chứa cấp S${mb.s}${own.pages ? `; công cụ đếm ${own.pages} nhóm mẫu trang` : ''}`);
    let volumes = {
      urls: totalUrls, templates: quantities.PAGES ?? null,
      products: mb?.products > 0 ? mb.products : prodCount || 0, posts: mb?.posts > 0 ? mb.posts : postCount || 0,
      storage: mb?.hosting_gb > 0 ? { gb: mb.hosting_gb, how: `Theo đánh giá của matbao.ws${own.gb != null ? ` (công cụ dự đoán ~${own.gb} GB)` : ''}`, source: 'matbao.ws' } : storage,
      ...(mb ? { source: 'matbao.ws', own } : {}),
    };
    // đã "Đếm chính xác" web này → giữ số đếm thật, không thay bằng số ước lượng của lượt quét nhanh
    const exact = JSON.parse((await one('SELECT pricing_json FROM projects WHERE id=?', job.project_id))?.pricing_json || '{}').volumes_exact;
    if (exact && domainOf(exact.url) === domainOf(job.url)) {
      if (exact.products > 0) quantities.DATA_PRODUCTS = exact.products;
      if (exact.posts > 0) quantities.DATA_POSTS = exact.posts;
      if (exact.storage?.gb) quantities.HOSTING_STORAGE = exact.storage.gb;
      volumes = { ...volumes, products: exact.products || volumes.products, posts: exact.posts || volumes.posts, storage: exact.storage || storage, exact: true };
    }
    // Web có bán hàng (thấy rõ giỏ hàng / danh mục sản phẩm) mà không đếm được sản phẩm nào — thường là sàn TMĐT lớn
    // (amazon, shopee…) chặn máy quét, không có sitemap. Báo rõ "không đếm được" thay vì im lặng coi như 0 sản phẩm.
    const sellsProducts = ['CART', 'PRODUCT_CATALOG'].some((f) => featureEv[f]?.best === 'observed');
    if (res.ok && sellsProducts && !(volumes.products > 0) && !quantities.DATA_PRODUCTS) {
      const pages = res.pages || [];
      const refused = pages.filter((p) => p.error || p.blocked).length;
      const why = [
        (res.robots?.disallowed || 0) > 0 && `robots.txt cấm máy quét ${n0(res.robots.disallowed)} đường dẫn`,
        res.sitemap?.status !== 'found' && 'không có sitemap công khai',
        refused > 0 && `${refused}/${pages.length} trang từ chối máy quét`,
        'không đọc được trang chi tiết sản phẩm nào',
        !mb && 'matbao.ws cũng không xác định được',
      ].filter(Boolean).join(', ');
      volumes.products_unknown = why;
      await addEv({ url: res.input, kind: 'note', verification: 'unverified',
        detail: `Không đếm được số sản phẩm: ${why}. Web lớn / sàn TMĐT thường chặn máy quét — nhập số sản phẩm khách cần ở ô "Quy mô sản phẩm" (hoặc thử "Đếm chính xác toàn bộ web").` });
    }

    // Độ phức tạp web mẫu → mức may đo M1–M8 (quyết định gói tối thiểu và vị trí giá trong khoảng của gói)
    // Chỉ dùng bảng tiêu chí công khai (quy mô, độ dày giao diện, menu, ngôn ngữ, nền tảng) — tính năng đã tính qua gói, không cộng lại.
    let complexity = null;
    if (res.metrics) {
      const measured = measureFromScan(res);
      const prevPricing = JSON.parse((await one('SELECT pricing_json FROM projects WHERE id=?', job.project_id))?.pricing_json || '{}');
      const overrides = prevPricing.complexity?.overrides || {}; // giữ phần sale đã chỉnh qua các lần quét lại
      complexity = { ...assessComplexity(measured, overrides), measured, overrides };
      const code = await addEv({ url: res.input, kind: 'complexity', feature: 'DESIGN_LEVEL', verification: 'inferred',
        detail: `Đo lường ${complexity.score}/${complexity.max} điểm → may đo M${complexity.level} ${complexity.name}${complexity.enterprise ? ' (vượt quy mô HERO 8 — Enterprise)' : ''}: ${complexity.rows.map((r) => `${r.title} ${r.value} → ${r.pts}đ`).join('; ')}` });
      featureEv.DESIGN_LEVEL = { codes: [code], best: 'inferred' };
      quantities.DESIGN_LEVEL = complexity.level;
    }
    // mức giao diện M của matbao.ws thay cho bảng đo của công cụ (bảng đo vẫn giữ để sale xem / chỉnh).
    // Dùng nguyên mức M của matbao.ws (14/12/2026: chọn "khớp matbao.ws hoàn toàn", bỏ luật hạ M về bảng đo + 1).
    if (mb?.m) {
      const code = await addEv({ url: res.input, kind: 'complexity', feature: 'DESIGN_LEVEL', verification: 'inferred',
        detail: `Giao diện ${mb.m_label || 'M' + mb.m} theo matbao.ws${complexity ? ` (bảng đo của công cụ: M${complexity.level})` : ''}` });
      featureEv.DESIGN_LEVEL = { codes: [code, ...(featureEv.DESIGN_LEVEL?.codes || [])], best: 'inferred' };
      quantities.DESIGN_LEVEL = mb.m;
    }

    // Web mẫu thuộc kho giao diện dựng sẵn của Mắt Bão WS (*.matbao.website, *.mbws.vn) và toàn bộ tính năng/khối lượng nằm gọn trong dòng ZERO
    // → mặc định báo giá theo dòng ZERO (giao diện mẫu dựng sẵn 2–7 triệu); sale có thể chuyển 1 chạm sang "May đo" (HERO) nếu khách muốn thiết kế tùy biến riêng.
    const isGalleryTemplate = res.ok && isMbwsGalleryHost(job.url);
    const hasHeroOnlyObserved = Object.entries(featureEv).some(([feat, ev]) => ev.best === 'observed' && HERO_ONLY_FEATURES.has(feat));
    const fitsZeroTemplate = isGalleryTemplate
      && !hasHeroOnlyObserved
      && (quantities.PAGES || 0) <= 10
      && (quantities.DATA_PRODUCTS || 0) <= 240
      && (quantities.DATA_POSTS || 0) <= 600
      && (quantities.HOSTING_STORAGE || 0) <= 3.5;
    if (fitsZeroTemplate) {
      await addEv({
        url: res.input, kind: 'note',
        detail: `Web mẫu thuộc kho giao diện dựng sẵn của Mắt Bão WS (${domainOf(job.url)}) và các tính năng đều nằm trong dòng ZERO → mặc định báo giá theo dòng ZERO (2–7 triệu); chuyển sang "May đo" nếu khách muốn thiết kế riêng dòng HERO.`,
        verification: 'observed',
      });
    }

    // Yêu cầu: cập nhật dẫn chứng nếu đã có, tạo mới (thấy rõ → tick sẵn; suy luận → chờ quyết định)
    for (const [feature, ev] of Object.entries(featureEv)) {
      const f = catalog.features.find((x) => x.code === feature);
      if (!f) continue;
      const existing = await one('SELECT * FROM requirements WHERE project_id=? AND feature=?', job.project_id, feature);
      if (existing) {
        const codes = [...new Set([...JSON.parse(existing.evidence_codes), ...ev.codes])];
        await run("UPDATE requirements SET evidence_codes=?, updated_at=datetime('now') WHERE id=?", JSON.stringify(codes), existing.id);
        // quét lại: mức may đo theo đánh giá mới, trừ khi người dùng đã tự chỉnh
        // khối lượng (mẫu trang, sản phẩm, bài viết, dung lượng) theo lần quét mới, trừ khi sale đã tự nhập số
        if (AUTO_QTY.includes(feature) && existing.source_kind !== 'client' && quantities[feature] != null) await run('UPDATE requirements SET quantity=?, decision=? WHERE id=?', quantities[feature], existing.decision === 'pending' ? 'include' : existing.decision, existing.id);
        // (giữ lựa chọn "Tiết kiệm" = đã bỏ mức may đo; chỉ bật lại nếu đang chờ quyết định; web kho giao diện ZERO giữ exclude nếu sale chưa tự bật)
        if (feature === 'DESIGN_LEVEL' && existing.source_kind !== 'client') {
          const nextDec = fitsZeroTemplate && !(await touchedBySale(existing.id))
            ? 'exclude'
            : (existing.decision === 'pending' ? 'include' : existing.decision);
          await run('UPDATE requirements SET quantity=?, decision=? WHERE id=?', quantities.DESIGN_LEVEL, nextDec, existing.id);
        }
        if (!AUTO_QTY.includes(feature) && feature !== 'DESIGN_LEVEL' && existing.source_kind !== 'client' && !(await touchedBySale(existing.id))) {
          if (ev.best === 'observed' && existing.decision === 'pending') await run("UPDATE requirements SET decision='include', source_kind='observed' WHERE id=?", existing.id);
          else if (ev.best !== 'observed' && existing.decision === 'include' && existing.source_kind === 'observed') await run("UPDATE requirements SET decision='pending', source_kind='inferred' WHERE id=?", existing.id);
        }
        continue;
      }
      const code = await nextCode('requirements', job.project_id, 'R');
      const qty = quantities[feature] ?? f.default_qty ?? 1;
      const autoInclude = feature === 'DESIGN_LEVEL'
        ? !fitsZeroTemplate
        : (ev.best === 'observed' || AUTO_QTY.includes(feature));
      const initialDecision = feature === 'DESIGN_LEVEL' && fitsZeroTemplate ? 'exclude' : (autoInclude ? 'include' : 'pending');
      const r = await run(`INSERT INTO requirements (project_id, code, feature, title, source_kind, evidence_codes, decision, quantity, unit) VALUES (?,?,?,?,?,?,?,?,?)`,
        job.project_id, code, feature, f.title, ev.best === 'observed' ? 'observed' : 'inferred', JSON.stringify(ev.codes), initialDecision, qty, f.unit);
      for (const q of f.questions || []) {
        await run('INSERT INTO questions (project_id, code, requirement_id, text, blocking) VALUES (?,?,?,?,?)', job.project_id, await nextCode('questions', job.project_id, 'Q'), Number(r.lastInsertRowid), q.text, q.blocking ? 1 : 0);
      }
    }
    if (res.ok) {
      for (const r of await all("SELECT id, feature FROM requirements WHERE project_id=? AND decision='include' AND source_kind='observed' AND feature IS NOT NULL", job.project_id)) {
        if (featureEv[r.feature] || AUTO_QTY.includes(r.feature) || r.feature === 'DESIGN_LEVEL' || await touchedBySale(r.id)) continue;
        await run("UPDATE requirements SET decision='pending', source_kind='inferred' WHERE id=?", r.id);
      }
    }
    if (complexity || res.ok) {
      const row = await one('SELECT pricing_json FROM projects WHERE id=?', job.project_id);
      const pricing = JSON.parse(row?.pricing_json || '{}');
      if (complexity) pricing.complexity = { ...complexity, url: job.url, at: new Date().toISOString() };
      if (res.ok) pricing.volumes = { ...volumes, url: job.url };
      if (res.ok) { if (mb) pricing.mbws = { ...mb, url: job.url, at: new Date().toISOString() }; else delete pricing.mbws; } // không còn số cũ khi API lỗi
      await run('UPDATE projects SET pricing_json=? WHERE id=?', JSON.stringify(pricing), job.project_id);
    }
    if (res.ok) {
      // giá gốc theo phạm vi web mẫu; cập nhật theo lần quét mới trừ khi đã đặt tay
      const cur = JSON.parse((await one('SELECT pricing_json FROM projects WHERE id=?', job.project_id))?.pricing_json || '{}').baseline;
      await captureBaseline(job.project_id, cur?.domain || job.url, !!cur && !cur.manual);
    }
    await run(`UPDATE analysis_runs SET status=?, finished_at=datetime('now'), locked_at=NULL, coverage_json=?, robots_json=?, templates_json=?, crawler_version=?, error=? WHERE id=?`,
      res.ok ? 'done' : 'failed', JSON.stringify({ ...(res.coverage || {}), sitemap: res.sitemap, generator: res.generator, blocked_requests: res.blocked_requests, errors: (res.errors || []).slice(0, 20) }),
      JSON.stringify(res.robots || {}), JSON.stringify(tpl), res.crawler_version || null, res.fatal || null, job.id);
    await audit({ project_id: job.project_id, entity: 'analysis_run', entity_id: job.id, action: res.ok ? 'survey_done' : 'survey_failed', after: { pages: (res.pages || []).length, features: Object.keys(featureEv) } });
    if (res.ok) await pruneRunAssets((await all('SELECT id FROM analysis_runs WHERE project_id=? AND url=? AND id<>?', job.project_id, job.url, job.id)).map((r) => r.id));
  });
  if (IS_SERVERLESS || process.env.SCAN_WORKER) fs.rmSync(dir, { recursive: true, force: true }); // ảnh đã lưu vào CSDL
}
