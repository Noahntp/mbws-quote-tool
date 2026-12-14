import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { one, all, run, tx, audit, loadJson, activeSetting, ready, ROOT, DATA_DIR, IS_SERVERLESS, PERSISTENT, DRIVER } from './db.js';
import { computeQuote, toJSONSafe } from './pricing.js';
import { buildAutoLines, applyPackage, findPackage, recommendPackages, featureByCode, featureTiers, packagePrice, coverage, packageList, customProjectValuation, resolvePackageFit } from './estimate.js';
import { normalizeDomain, domainOf } from './crawler/urls.js';
import { renderCustomerQuote } from './quote-html.js';
import { suggestFromBrief, suggestFromDocument } from './brief.js';
import { extractRequirementFile, MAX_FILE_BYTES } from './file-reader.js';
import { refreshAssessment, assessComplexity, RUBRIC, assessFileComplexity, FILE_RUBRIC } from './complexity.js';
import { deepScanAndAnalyzeFile } from './file-complexity.js';
import { mountAuth } from './auth.js';
import { captureBaseline, enqueueRun, kickQueue, scanWorkerStatus, assetStats, staleRunIds, pruneRunAssets } from './jobs.js';
import { queueDeepScan, kickDeep, latestDeep, applyDeepResult, stopDeep } from './deep-jobs.js';

export const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(ROOT, 'public'), {
  setHeaders(res, filePath) {
    if (/\.(?:html|js|css)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
  },
}));
app.set('trust proxy', true);
mountAuth(app); // APP_PASSWORD → mọi API / báo giá / ảnh cần đăng nhập
const h0 = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
app.get('/storage/runs/:run/:file', h0(async (req, res) => {
  const rel = `runs/${Number(req.params.run)}/${path.basename(req.params.file)}`;
  const a = await one('SELECT content_type, data FROM assets WHERE path=?', rel);
  if (a) return res.type(a.content_type).set('Cache-Control', 'private, max-age=86400').send(Buffer.from(a.data));
  const file = path.join(DATA_DIR, rel);
  if (fs.existsSync(file)) return res.sendFile(file);
  res.status(404).end();
}));
app.get('/storage/files/:pid/:fid', h0(async (req, res) => {
  const f = await one('SELECT * FROM project_files WHERE id=? AND project_id=?', Number(req.params.fid), Number(req.params.pid));
  if (!f) return res.status(404).end();
  const ascii = f.filename.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^a-zA-Z0-9._-]+/g, '-');
  const disp = `attachment; filename="${ascii || 'file'}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`;
  if (f.asset_path) {
    const a = await one('SELECT content_type, data FROM assets WHERE path=?', f.asset_path);
    if (a) return res.type(a.content_type || f.content_type).set('Content-Disposition', disp).send(Buffer.from(a.data));
  }
  res.type('text/plain; charset=utf-8').set('Content-Disposition', `attachment; filename="${ascii || 'file'}.txt"`).send(f.extracted_text || '');
}));

const catalog = () => loadJson('data/catalog.json');
let PKG = { data: null, at: 0 };
async function refreshPackages(force = false) {
  if (!force && PKG.data && Date.now() - PKG.at < 60000) return;
  const bundled = loadJson('data/packages.json');
  const row = await one("SELECT value FROM app_kv WHERE key='packages'");
  const dbPkg = row ? JSON.parse(row.value) : null;
  const useDb = dbPkg && (!bundled.captured_at || String(dbPkg.captured_at || '') >= String(bundled.captured_at));
  PKG = { data: useDb ? dbPkg : bundled, at: Date.now() };
}
const packagesData = () => PKG.data || loadJson('data/packages.json');
app.use((req, res, next) => (/^\/(api|quote)\//.test(req.path) ? refreshPackages().then(() => next(), next) : next()));

// ---------- Người dùng & phân quyền ----------
// Phiên bản thử nghiệm: chọn người dùng qua header X-User-Id. Khi đưa vào core admin, thay bằng đăng nhập của core.
const PERMS = {
  'project.edit': ['sales', 'tech', 'admin'],
  'project.archive': ['sales', 'tech', 'pricing_manager', 'admin'],
  'project.delete': ['sales', 'tech', 'pricing_manager', 'admin'],
  'survey.run': ['sales', 'tech', 'admin'],
  'requirement.decide': ['sales', 'admin'],
  'requirement.edit': ['sales', 'tech', 'admin'],
  'estimate.edit': ['tech', 'admin'],
  'pricing.edit': ['sales', 'pricing_manager', 'admin'],
  'settings.edit': ['pricing_manager', 'admin'],
  'version.create': ['sales', 'tech', 'pricing_manager', 'admin'],
  'version.approve': ['pricing_manager', 'admin'],
  'actuals.edit': ['tech', 'pricing_manager', 'admin'],
  'packages.sync': ['pricing_manager', 'admin'],
  'internal.view': ['sales', 'tech', 'pricing_manager', 'admin'],
};
class HttpError extends Error { constructor(status, msg, extra) { super(msg); this.status = status; this.extra = extra; } }
const need = (req, perm) => { if (!PERMS[perm].includes(req.user.role)) throw new HttpError(403, `Vai trò "${req.user.role}" không có quyền ${perm}`); };
const h = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

app.get('/api/users', h(async (req, res) => res.json(await all('SELECT * FROM users ORDER BY id'))));
app.use('/api', h(async (req, res, next) => {
  const u = await one('SELECT * FROM users WHERE id=?', Number(req.get('x-user-id') || 0));
  if (!u) return res.status(401).json({ error: 'Chọn người dùng (X-User-Id).' });
  req.user = u; next();
}));

// ---------- Danh mục, gói, cấu hình ----------
app.get('/api/meta', h(async (req, res) => {
  const pkgs = pkgDataWith(parseSetting(await activeSetting('policy'))?.data);
  res.json({
    catalog: catalog(), packages: pkgs, feature_tiers: featureTiers(catalog(), pkgs),
    rate_card: parseSetting(await activeSetting('rate_card')), policy: parseSetting(await activeSetting('policy')),
    settings: (await all('SELECT s.*, u.name approved_by_name FROM settings_versions s LEFT JOIN users u ON u.id=s.approved_by ORDER BY kind, effective_from DESC, id DESC')).map(parseSetting),
    perms: Object.fromEntries(Object.entries(PERMS).map(([k, roles]) => [k, roles.includes(req.user.role)])),
    storage: { persistent: PERSISTENT, driver: DRIVER },
    scanner: IS_SERVERLESS ? { worker: await scanWorkerStatus().catch(() => null), cloud: 'Vercel (Mỹ)' } : { local: true },
    measure_rubric: RUBRIC.map((r) => ({ key: r.key, title: r.title, how: r.how, bands: r.bands.map((b) => ({ label: b.label, pts: b.pts })) })),
    file_measure_rubric: FILE_RUBRIC.map((r) => ({ key: r.key, title: r.title, how: r.how, bands: r.bands.map((b) => ({ label: b.label, pts: b.pts })) })),
  });
}));
const parseSetting = (s) => (s ? { ...s, data: JSON.parse(s.data_json), data_json: undefined } : null);
// Giá thêm 1 GB hosting/năm: matbao.ws chưa niêm yết → lấy từ chính sách giá (giả định, quản lý giá sửa được).
const HOSTING_GB_PRICE_DEFAULT = 500000;
const BCT_PRICE_DEFAULT = 1000000;
function pkgDataWith(policy) {
  const d = packagesData();
  const price = Number(policy?.hosting_gb_price_year ?? HOSTING_GB_PRICE_DEFAULT);
  const bctPrice = Number(policy?.bct_notify_price ?? BCT_PRICE_DEFAULT);
  const ad = { code: 'ADD_HOSTING_1GB', name: 'Thêm 1 GB dung lượng hosting (gia hạn hằng năm)', price, unit: '1 GB', recurring: 'yearly', source: 'Giả định nội bộ (matbao.ws chưa niêm yết) — sửa ở Đơn giá & chính sách' };
  const lang = { code: 'ADD_LANGUAGE', name: 'Dựng nội dung ngôn ngữ bổ sung (dịch, dàn trang, nhập liệu)', pct: Number(policy?.extra_language_pct ?? 30), price: 0, unit: '% giá gói', recurring: null, source: 'Giả định nội bộ — sửa ở Đơn giá & chính sách; bỏ nếu khách tự cung cấp bản dịch' };
  const bct = { code: 'ADD_BCT', name: 'Dịch vụ Thông báo website với Bộ Công Thương (ưu đãi khách MBWS; miễn phí cho gói từ 30 triệu)', price: bctPrice, unit: 'website', recurring: null, source: 'Niêm yết tại matbao.ws/gia-website/khai-bao-bct' };
  return { ...d, addons: [...(d.addons || []).filter((a) => ![ad.code, lang.code, bct.code].includes(a.code)), ad, lang, bct] };
}

// Dung lượng ảnh chụp của các lượt quét (lưu trong CSDL) và dọn ảnh lượt quét cũ
app.get('/api/admin/storage', h(async (req, res) => { need(req, 'settings.edit'); res.json(await assetStats()); }));
app.post('/api/admin/cleanup', h(async (req, res) => {
  need(req, 'settings.edit');
  const days = Math.max(0, Number(req.body?.older_than_days || 0));
  const before = await assetStats();
  const ids = await staleRunIds(days);
  const removed = await pruneRunAssets(ids);
  await audit({ entity: 'assets', user_id: req.user.id, action: 'cleanup', after: { runs: ids.length, removed, older_than_days: days || null } });
  const after = await assetStats();
  res.json({ removed, freed_mb: Math.round((before.mb - after.mb) * 10) / 10, ...after });
}));

app.post('/api/settings', h(async (req, res) => {
  need(req, 'settings.edit');
  const { kind, version, data, effective_from, note } = req.body;
  if (!['rate_card', 'policy'].includes(kind) || !version || !effective_from || typeof data !== 'object') throw new HttpError(400, 'Thiếu kind/version/effective_from/data');
  if (kind === 'policy') {
    const g = Number(data.target_margin_pct), gm = Number(data.min_margin_pct);
    if (!(g >= 0 && g < 100 && gm >= 0 && gm < 100 && gm <= g)) throw new HttpError(400, 'Biên phải trong [0,100) và biên tối thiểu ≤ biên mục tiêu');
  } else if (Object.values(data).some((v) => !(Number(v) > 0))) throw new HttpError(400, 'Đơn giá vai trò phải > 0');
  await tx(async () => {
    // kết thúc hiệu lực bản trước khi bản mới bắt đầu (bản cũ vẫn giữ để tái hiện báo giá đã duyệt)
    const prev = new Date(new Date(effective_from).getTime() - 86400000).toISOString().slice(0, 10);
    await run('UPDATE settings_versions SET effective_to=? WHERE kind=? AND effective_to IS NULL AND effective_from<?', prev, kind, effective_from);
    const r = await run('INSERT INTO settings_versions (kind, version, data_json, effective_from, approved_by, note) VALUES (?,?,?,?,?,?)', kind, version, JSON.stringify(data), effective_from, req.user.id, note || null);
    await audit({ entity: 'settings', entity_id: Number(r.lastInsertRowid), user_id: req.user.id, action: 'create', after: { kind, version, data, effective_from } });
  });
  res.json({ ok: true });
}));

app.post('/api/packages/sync', h(async (req, res) => {
  need(req, 'packages.sync');
  const { syncPackages } = await import('../scripts/sync-packages.js');
  const before = packagesData();
  const data = await syncPackages({ log: () => {} });
  await run("INSERT INTO app_kv (key, value, updated_at) VALUES ('packages', ?, datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at", JSON.stringify(data));
  if (!IS_SERVERLESS) fs.writeFileSync(path.join(ROOT, 'data/packages.json'), JSON.stringify(data, null, 2));
  await refreshPackages(true);
  const changes = [];
  for (const l of data.lines) for (const p of l.packages) {
    const old = before.lines.find((x) => x.id === l.id)?.packages.find((x) => x.code === p.code);
    if (!old) changes.push(`${p.code}: mới`);
    else if (old.price.min !== p.price.min || old.price.max !== p.price.max) changes.push(`${p.code}: ${old.price.min}→${p.price.min}`);
  }
  await audit({ entity: 'packages', user_id: req.user.id, action: 'sync', after: { captured_at: data.captured_at, changes } });
  res.json({ ok: true, captured_at: data.captured_at, changes });
}));

// ---------- Hồ sơ ----------
const STATUS_LABEL = { draft: 'Nháp', clarify: 'Cần làm rõ', estimating: 'Dự toán', pending: 'Chờ duyệt', approved: 'Đã duyệt' };

async function nextProjectCode() {
  const prefix = `HS${new Date().toISOString().slice(2, 7).replace('-', '')}-`;
  const rows = await all('SELECT code FROM projects WHERE code LIKE ?', `${prefix}%`);
  const maxSeq = rows.reduce((m, r) => Math.max(m, Number(String(r.code || '').slice(prefix.length)) || 0), 0);
  const maxId = Number((await one('SELECT COALESCE(MAX(id), 0) AS m FROM projects'))?.m || 0);
  let seq = Math.max(maxSeq, maxId) + 1;
  while (await one('SELECT 1 AS x FROM projects WHERE code=?', `${prefix}${String(seq).padStart(3, '0')}`)) seq++;
  return `${prefix}${String(seq).padStart(3, '0')}`;
}

async function deleteProjectCompletely(pid, user) {
  let deletedProject = null;
  let runIds = [];
  await tx(async () => {
    const p = await one('SELECT id, code, name, customer_name FROM projects WHERE id=?', pid);
    if (!p) throw new HttpError(404, 'Không tìm thấy báo giá');
    deletedProject = p;
    runIds = (await all('SELECT id FROM analysis_runs WHERE project_id=?', pid)).map((r) => Number(r.id));
    await run('DELETE FROM assets WHERE path LIKE ?', `files/${pid}/%`);
    for (const rid of runIds) {
      await run('DELETE FROM assets WHERE path LIKE ?', `runs/${rid}/%`);
      await run('DELETE FROM job_queue WHERE run_id=?', rid);
    }
    await run('DELETE FROM actuals WHERE project_id=?', pid);
    await run('DELETE FROM quote_versions WHERE project_id=?', pid);
    await run('DELETE FROM estimate_lines WHERE project_id=?', pid);
    await run('DELETE FROM questions WHERE project_id=?', pid);
    await run('DELETE FROM requirements WHERE project_id=?', pid);
    await run('DELETE FROM evidence WHERE project_id=?', pid);
    await run('DELETE FROM analysis_runs WHERE project_id=?', pid);
    await run('DELETE FROM deep_scans WHERE project_id=?', pid);
    await run('DELETE FROM project_files WHERE project_id=?', pid);
    await run('DELETE FROM refs WHERE project_id=?', pid);
    await run('DELETE FROM risks WHERE project_id=?', pid);
    await run('DELETE FROM external_costs WHERE project_id=?', pid);
    await run('DELETE FROM projects WHERE id=?', pid);
    await audit({
      project_id: pid,
      entity: 'project',
      entity_id: pid,
      user_id: user.id,
      action: 'delete',
      before: { code: p.code, name: p.name, customer_name: p.customer_name },
    });
  });
  if (!IS_SERVERLESS) {
    for (const rid of runIds) {
      try { fs.rmSync(path.join(DATA_DIR, 'runs', String(rid)), { recursive: true, force: true }); } catch {}
    }
  }
  return deletedProject;
}

app.get('/api/projects', h(async (req, res) => {
  const mode = req.query.include_archived === '1' ? 'all' : req.query.archived === '1' ? 'archived' : 'active';
  const where = mode === 'all' ? '' : mode === 'archived' ? 'WHERE p.archived_at IS NOT NULL' : 'WHERE p.archived_at IS NULL';
  const rows = await all(`SELECT p.*, u.name owner_name FROM projects p LEFT JOIN users u ON u.id=p.owner_id ${where} ORDER BY p.updated_at DESC`);
  const out = [];
  for (const p of rows) {
    const st = await projectState(p.id);
    out.push({ ...p, is_archived: !!p.archived_at, pricing_json: undefined, status: st.status, status_label: STATUS_LABEL[st.status], price_net: st.preview?.price_net ?? null });
  }
  res.json(out);
}));

app.post('/api/projects', h(async (req, res) => {
  need(req, 'project.edit');
  const b = req.body;
  const rawDomains = [].concat(b.ref_urls || []).map((x) => String(x || '').trim()).filter(Boolean);
  const bad = rawDomains.find((x) => !normalizeDomain(x));
  if (bad) throw new HttpError(400, `"${bad}" không phải tên miền hợp lệ — ví dụ: bachhoaxanh.com`);
  if (!rawDomains.length && !String(b.brief || '').trim() && !String(b.customer_name || '').trim()) throw new HttpError(400, 'Nhập tên miền web mẫu (ví dụ: bachhoaxanh.com)');
  const firstUrl = rawDomains.map(normalizeDomain)[0];
  b.name = (b.name || '').trim() || (firstUrl ? domainOf(firstUrl) : '') || (b.customer_name || '').trim() || 'Báo giá mới';
  const pol = parseSetting(await activeSetting('policy'));
  const id = await tx(async () => {
    const code = await nextProjectCode();
    const r = await run(`INSERT INTO projects (code, name, customer_name, customer_contact, project_type, site_kind, brief, budget, owner_id, pricing_json) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      code, b.name, b.customer_name || null, b.customer_contact || null, b.project_type || 'new', b.site_kind || 'catalog', b.brief || null, b.budget ? Number(b.budget) : null, req.user.id,
      JSON.stringify({ mode: 'package', package_code: null, package_price: null, discount_pct: 0, extra_addons: [], recurring: [], risk_override: {}, valid_days: pol?.data.quote_valid_days ?? 30, payment_terms: pol?.data.default_payment_terms || '' }));
    const pid = Number(r.lastInsertRowid);
    const seen = new Set();
    for (const u of rawDomains) {
      const url = normalizeDomain(u);
      if (!url || seen.has(domainOf(url))) continue;
      seen.add(domainOf(url));
      const rr = await run('INSERT INTO refs (project_id, url, learn_notes) VALUES (?,?,?)', pid, url, null);
      if (PERMS['survey.run'].includes(req.user.role)) await queueSurvey(pid, Number(rr.lastInsertRowid), url, 20, req.user.id);
    }
    for (const rk of catalog().default_risks) await run('INSERT INTO risks (project_id, title, prob_pct, impact) VALUES (?,?,?,?)', pid, rk.title, rk.prob_pct, rk.impact);
    for (const [i, q] of catalog().general_questions.entries()) await run('INSERT INTO questions (project_id, code, text, blocking) VALUES (?,?,?,?)', pid, `Q${String(i + 1).padStart(3, '0')}`, q.text, q.blocking ? 1 : 0);
    await audit({ project_id: pid, entity: 'project', entity_id: pid, user_id: req.user.id, action: 'create', after: b });
    return pid;
  });
  if (b.brief && String(b.brief).trim()) await applyBrief(id, req.user, b.brief);
  kickQueue();
  res.json({ id });
}));

// ---------- Upload file tính năng của khách → đọc & đưa ra giá ----------
function readRawStream(req, limitBytes) {
  if (Buffer.isBuffer(req.body)) {
    if (req.body.length > limitBytes) throw new HttpError(413, `File tải lên vượt quá ${(limitBytes / 1048576).toFixed(0)} MB.`);
    return Promise.resolve(req.body);
  }
  if (req.rawBody && Buffer.isBuffer(req.rawBody)) {
    if (req.rawBody.length > limitBytes) throw new HttpError(413, `File tải lên vượt quá ${(limitBytes / 1048576).toFixed(0)} MB.`);
    return Promise.resolve(req.rawBody);
  }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > limitBytes) {
        reject(new HttpError(413, `File tải lên vượt quá ${Math.floor(MAX_FILE_BYTES / 1048576)} MB.`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// Fallback bóc tách multipart/form-data trực tiếp trên Buffer khi header Content-Disposition có ký tự tiếng Việt / đặc biệt khiến Fetch Response.formData() từ chối
function parseMultipartBufferFallback(raw, contentType) {
  const bMatch = String(contentType || '').match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  if (!bMatch) return null;
  const boundary = Buffer.from(`--${bMatch[1] || bMatch[2]}`, 'utf8');
  const headerSep = Buffer.from('\r\n\r\n', 'utf8');
  const fields = {};
  let file = null;

  let pos = raw.indexOf(boundary);
  while (pos >= 0) {
    const start = pos + boundary.length;
    if (raw[start] === 0x2d && raw[start + 1] === 0x2d) break; // -- kết thúc
    const partStart = (raw[start] === 0x0d && raw[start + 1] === 0x0a) ? start + 2 : (raw[start] === 0x0a ? start + 1 : start);
    const nextPos = raw.indexOf(boundary, partStart);
    if (nextPos < 0) break;
    const hEnd = raw.indexOf(headerSep, partStart);
    if (hEnd >= 0 && hEnd < nextPos) {
      const headStr = raw.subarray(partStart, hEnd).toString('utf8');
      let bodyEnd = nextPos;
      if (raw[bodyEnd - 2] === 0x0d && raw[bodyEnd - 1] === 0x0a) bodyEnd -= 2;
      else if (raw[bodyEnd - 1] === 0x0a) bodyEnd -= 1;
      const bodyBuf = raw.subarray(hEnd + 4, bodyEnd);
      const nameM = headStr.match(/\bname="([^"]+)"/i);
      const fileStarM = headStr.match(/\bfilename\*=UTF-8''([^\r\n;]+)/i);
      const fileM = headStr.match(/\bfilename="([^"]*)"/i);
      const ctM = headStr.match(/Content-Type:\s*([^\r\n;]+)/i);
      const fieldName = nameM ? nameM[1] : '';
      if (fileStarM || fileM) {
        let fname = 'yeu-cau.txt';
        if (fileStarM) { try { fname = decodeURIComponent(fileStarM[1].trim()); } catch { fname = fileStarM[1].trim(); } }
        else if (fileM && fileM[1]) fname = fileM[1];
        file = { filename: fname, contentType: ctM ? ctM[1].trim() : '', buf: Buffer.from(bodyBuf) };
      } else if (fieldName) {
        fields[fieldName] = bodyBuf.toString('utf8');
      }
    }
    pos = nextPos;
  }
  return { file, fields };
}

async function parseUploadedRequirement(req) {
  const ct = String(req.headers['content-type'] || '');
  let filename = '';
  let contentType = '';
  let fileBuf = null;
  const fields = {};

  if (/multipart\/form-data/i.test(ct)) {
    const raw = await readRawStream(req, MAX_FILE_BYTES + 1024 * 1024);
    let parsedOk = false;
    try {
      const fd = await new Response(raw, { headers: { 'content-type': ct } }).formData();
      for (const [k, v] of fd.entries()) {
        if (k === 'file' && v && typeof v === 'object' && typeof v.arrayBuffer === 'function') {
          filename = v.name || 'yeu-cau.txt';
          contentType = v.type || '';
          fileBuf = Buffer.from(await v.arrayBuffer());
        } else if (typeof v === 'string') {
          fields[k] = v;
        }
      }
      parsedOk = !!fileBuf;
    } catch {
      parsedOk = false;
    }
    if (!parsedOk) {
      const fb = parseMultipartBufferFallback(raw, ct);
      if (!fb?.file) throw new HttpError(400, 'Dữ liệu tải file lên không hợp lệ (multipart/form-data).');
      filename = fb.file.filename;
      contentType = fb.file.contentType;
      fileBuf = fb.file.buf;
      Object.assign(fields, fb.fields);
    }
  } else if (req.body && typeof req.body === 'object') {
    for (const [k, v] of Object.entries(req.body)) {
      if (!['content_base64', 'text'].includes(k)) fields[k] = v;
    }
    filename = String(req.body.filename || 'yeu-cau.txt');
    contentType = String(req.body.content_type || '');
    if (typeof req.body.content_base64 === 'string') fileBuf = Buffer.from(req.body.content_base64, 'base64');
    else if (typeof req.body.text === 'string') fileBuf = Buffer.from(req.body.text, 'utf8');
  }

  if (!fileBuf || !fileBuf.length) throw new HttpError(400, 'Vui lòng chọn file tính năng của khách để tải lên.');
  let doc;
  try {
    doc = await extractRequirementFile(filename, fileBuf, contentType);
  } catch (e) {
    throw new HttpError(400, e.message);
  }
  return { fileBuf, doc, fields };
}

const safeAssetName = (s) => String(s || 'file').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'file';

function buildFileAnalysisPayload(doc, sug, scopeMode, overrides = {}) {
  const { complexity, deep_scan: deepScan } = deepScanAndAnalyzeFile(catalog(), {
    text: doc.text || '',
    filename: doc.filename,
    kind: doc.kind,
    pages: doc.pages || null,
    sug,
    overrides,
  });
  const unmappedMap = new Map();
  for (const c of deepScan.custom_items || []) {
    unmappedMap.set(c.title.toLowerCase(), {
      title: c.title,
      evidence: c.evidence,
      section: c.section,
      kind: c.kind,
      tier: c.tier,
      tier_label: c.tier_label,
      reason: c.reason,
      wbs_hint: c.wbs_hint,
    });
  }
  for (const u of sug.unmapped || []) {
    const k = String(u.title || '').toLowerCase();
    if (k && !unmappedMap.has(k)) unmappedMap.set(k, u);
  }
  return {
    kind: doc.kind,
    pages: doc.pages || null,
    char_count: (doc.text || '').length,
    scope_mode: scopeMode,
    engine: sug.engine,
    warning: sug.warning || null,
    items: sug.items || [],
    unmapped: [...unmappedMap.values()].slice(0, 25),
    open_questions: sug.open_questions || [],
    meta: sug.meta || null,
    complexity,
    deep_scan: deepScan,
  };
}

async function applyFileAnalysisToProjectTx(pid, user, fid, doc, analysisPayload, scopeMode) {
  const sugItems = analysisPayload.items || [];
  const cx = analysisPayload.complexity;
  const ds = analysisPayload.deep_scan;
  const rec = ds?.recommendations || {};

  if (scopeMode === 'suggest') return;

  const wantedSet = new Set(sugItems.filter((x) => x.wanted).map((x) => x.feature));
  if (scopeMode === 'replace' && (wantedSet.size > 0 || sugItems.length > 0)) {
    const keepAuto = new Set(['PAGES', 'HOSTING_STORAGE', 'DESIGN_LEVEL']);
    const curReqs = await all('SELECT id, feature FROM requirements WHERE project_id=?', pid);
    for (const r of curReqs) {
      if (!r.feature || (!wantedSet.has(r.feature) && !keepAuto.has(r.feature))) {
        await run("UPDATE requirements SET decision='exclude', updated_at=datetime('now') WHERE id=?", r.id);
        await run("UPDATE questions SET status='dropped' WHERE requirement_id=? AND status='open'", r.id);
      }
    }
    const pRow = await one('SELECT pricing_json FROM projects WHERE id=?', pid);
    if (pRow) {
      const pr = JSON.parse(pRow.pricing_json || '{}');
      pr.package_code = null; pr.package_price = null;
      await run('UPDATE projects SET pricing_json=? WHERE id=?', JSON.stringify(pr), pid);
    }
  }

  for (const it of sugItems) {
    const ex = await one('SELECT * FROM requirements WHERE project_id=? AND feature=?', pid, it.feature);
    if (it.inferred_basic && ex && ex.decision !== 'pending' && scopeMode !== 'replace') {
      continue;
    }
    const decision = it.wanted ? 'include' : 'exclude';
    const note = `Từ file "${doc.filename}": ${it.evidence}`;
    let qtyToSet = it.quantity ?? null;
    let srcKind = it.inferred_basic ? 'inferred' : 'client';
    if (it.feature === 'DESIGN_LEVEL') {
      const recLv = rec.design_level || cx?.recommended_design_level || cx?.level || 3;
      if (!it.wanted) {
        qtyToSet = ex?.quantity || recLv;
      } else if (!it.explicit_level) {
        qtyToSet = Math.max(Number(it.quantity || 3), recLv);
        srcKind = 'inferred';
      }
    }
    let rid = ex?.id;
    if (ex) {
      await run(
        "UPDATE requirements SET decision=?, source_kind=?, quantity=COALESCE(?, quantity), acceptance=COALESCE(?, acceptance), notes=?, updated_at=datetime('now') WHERE id=?",
        decision, srcKind, qtyToSet, it.acceptance || null, note, ex.id,
      );
      await run('UPDATE questions SET status=? WHERE requirement_id=? AND status=?', it.wanted ? 'open' : 'dropped', ex.id, it.wanted ? 'dropped' : 'open');
    } else {
      rid = await addRequirement(pid, user, {
        feature: it.feature, quantity: qtyToSet ?? undefined, acceptance: it.acceptance,
        notes: note, decision, source_kind: srcKind,
      });
    }
    if (it.wanted && qtyToSet != null && rid && ['PAGES', 'DATA_PRODUCTS', 'DATA_POSTS', 'HOSTING_STORAGE'].includes(it.feature)) {
      await run(
        "UPDATE questions SET answer=?, status='answered' WHERE requirement_id=? AND status='open' AND blocking=1",
        `Số lượng: ${qtyToSet} (đọc từ file ${doc.filename})`, rid,
      );
    }
  }

  // Tự điền ước lượng PAGES, HOSTING_STORAGE & DESIGN_LEVEL từ phân tích độ phức tạp tài liệu (nếu khách chưa chốt số riêng)
  const hasExplicit = (code) => sugItems.some((x) => x.feature === code && x.wanted);
  const hasAnyDesignItem = sugItems.some((x) => x.feature === 'DESIGN_LEVEL');

  if (!hasExplicit('PAGES') && rec.estimated_pages) {
    const exP = await one("SELECT * FROM requirements WHERE project_id=? AND feature='PAGES'", pid);
    if (!exP || exP.decision !== 'include' || exP.source_kind === 'inferred' || scopeMode === 'replace') {
      const noteP = `Ước lượng ~${rec.estimated_pages} mẫu trang (cấp S${rec.sitemap_level}) từ quét cấu trúc file "${doc.filename}"`;
      let ridP = exP?.id;
      if (exP) {
        await run("UPDATE requirements SET decision='include', quantity=?, source_kind='inferred', notes=?, updated_at=datetime('now') WHERE id=?", rec.estimated_pages, noteP, exP.id);
      } else {
        ridP = await addRequirement(pid, user, { feature: 'PAGES', quantity: rec.estimated_pages, notes: noteP, decision: 'include', source_kind: 'inferred' });
      }
      if (ridP) await run("UPDATE questions SET answer=?, status='answered' WHERE requirement_id=? AND status='open' AND blocking=1", `Ước lượng ~${rec.estimated_pages} mẫu trang từ file ${doc.filename}`, ridP);
    }
  }

  if (!hasExplicit('HOSTING_STORAGE') && rec.estimated_storage_gb) {
    const exH = await one("SELECT * FROM requirements WHERE project_id=? AND feature='HOSTING_STORAGE'", pid);
    if (!exH || exH.decision !== 'include' || exH.source_kind === 'inferred' || scopeMode === 'replace') {
      const noteH = `Dự đoán ~${rec.estimated_storage_gb} GB lưu trữ từ quy mô dữ liệu file "${doc.filename}"`;
      let ridH = exH?.id;
      if (exH) {
        await run("UPDATE requirements SET decision='include', quantity=?, source_kind='inferred', notes=?, updated_at=datetime('now') WHERE id=?", rec.estimated_storage_gb, noteH, exH.id);
      } else {
        ridH = await addRequirement(pid, user, { feature: 'HOSTING_STORAGE', quantity: rec.estimated_storage_gb, notes: noteH, decision: 'include', source_kind: 'inferred' });
      }
    }
  }

  const pRow = await one('SELECT brief, pricing_json FROM projects WHERE id=?', pid);
  const pricing = JSON.parse(pRow?.pricing_json || '{}');
  const hasWebComplexity = pricing.complexity && pricing.complexity.source !== 'file' && pricing.complexity.url;

  if (!hasAnyDesignItem && cx?.level) {
    const exDl = await one("SELECT * FROM requirements WHERE project_id=? AND feature='DESIGN_LEVEL'", pid);
    if ((!exDl || exDl.source_kind === 'inferred' || scopeMode === 'replace') && (!hasWebComplexity || scopeMode === 'replace')) {
      const recLv = rec.design_level || cx.recommended_design_level || cx.level;
      // Tài liệu phức tạp từ M4 trở lên hoặc có nhiều phân hệ nghiệp vụ riêng → bật chế độ nền tảng HERO tương ứng; vẫn luôn mở thẻ so sánh Tiết kiệm (ZERO)
      const autoMatch = recLv >= 4 || (ds?.custom_items?.length >= 3 && recLv >= 3);
      const dlDec = autoMatch ? 'include' : 'exclude';
      const dlQty = Math.max(2, recLv);
      const dlNote = `Phân tích độ phức tạp file "${doc.filename}": ${cx.score}/${cx.max} điểm → M${recLv} (${cx.name})`;
      if (exDl) {
        await run("UPDATE requirements SET decision=?, quantity=?, source_kind='inferred', notes=?, updated_at=datetime('now') WHERE id=?", dlDec, dlQty, dlNote, exDl.id);
      } else {
        await addRequirement(pid, user, { feature: 'DESIGN_LEVEL', quantity: dlQty, notes: dlNote, decision: dlDec, source_kind: 'inferred' });
      }
    }
  }

  // Tự động đồng bộ các phân hệ lập trình đặc thù đã gom nhóm từ file vào dòng dự toán (source='manual', đánh dấu code='F<fid>_<idx>')
  // để tương thích 100% ràng buộc CHECK(source IN ('auto','manual')) trên cả SQLite & Postgres cũ mà không cần migrate bảng.
  if (scopeMode === 'replace') {
    await run("DELETE FROM estimate_lines WHERE project_id=? AND source='manual' AND code LIKE 'F%'", pid);
  } else {
    await run("DELETE FROM estimate_lines WHERE project_id=? AND source='manual' AND code LIKE ?", pid, `F${fid}_%`);
  }
  const existingTitles = new Set((await all("SELECT title FROM estimate_lines WHERE project_id=? AND source='manual'", pid)).map((l) => String(l.title || '').toLowerCase()));
  for (const [idx, cm] of (ds?.custom_items || []).entries()) {
    const h = cm.wbs_hint;
    if (!h) continue;
    const key = h.title.toLowerCase();
    if (existingTitles.has(key)) continue;
    existingTitles.add(key);
    await run(
      "INSERT INTO estimate_lines (project_id, code, title, grp, role, unit, qty, o, m, p, source, manual_reason, billing_override, include, sort) VALUES (?,?,?,?,?,?,?,?,?,?,'manual',?,'extra',1,?)",
      pid, `F${fid}_${idx + 1}`, h.title, h.grp, h.role, h.unit || 'module', Number(h.qty || 1), Number(h.o || 6), Number(h.m || 9), Number(h.p || 14),
      `${h.manual_reason} (tự động từ file "${doc.filename}")`, 500 + idx,
    );
  }

  if (cx) {
    const cxWithFile = { ...cx, file_id: fid, filename: doc.filename };
    pricing.file_complexity = cxWithFile;
    if (!hasWebComplexity || scopeMode === 'replace') {
      pricing.complexity = cxWithFile;
    }
    await run('UPDATE projects SET pricing_json=? WHERE id=?', JSON.stringify(pricing), pid);
  }

  // Lưu các yêu cầu đặc thù ngoài danh mục, cảnh báo rủi ro độ phức tạp và câu hỏi AI gợi ý vào Câu hỏi làm rõ (không tạo trùng)
  const existingQs = new Set((await all('SELECT text FROM questions WHERE project_id=?', pid)).map((q) => q.text));
  for (const u of (analysisPayload.unmapped || []).slice(0, 10)) {
    const tierTag = u.tier_label ? ` [${u.tier_label}]` : '';
    const qText = `[Từ file ${doc.filename}]${tierTag} Yêu cầu đặc thù ngoài danh mục chuẩn cần làm rõ / bóc tách riêng: ${u.title}`;
    if (!existingQs.has(qText)) {
      existingQs.add(qText);
      await run('INSERT INTO questions (project_id, code, text, blocking) VALUES (?,?,?,0)', pid, await nextCode('questions', pid, 'Q'), qText);
    }
  }
  for (const rk of (ds?.risks || []).slice(0, 5)) {
    const qText = `[Cảnh báo độ phức tạp file ${doc.filename}] ${rk.title} — ${rk.mitigation}`;
    if (!existingQs.has(qText)) {
      existingQs.add(qText);
      await run('INSERT INTO questions (project_id, code, text, blocking) VALUES (?,?,?,0)', pid, await nextCode('questions', pid, 'Q'), qText);
    }
  }
  for (const q of (analysisPayload.open_questions || []).slice(0, 8)) {
    const qText = `[Từ file ${doc.filename}] ${q}`;
    if (!existingQs.has(qText)) {
      existingQs.add(qText);
      await run('INSERT INTO questions (project_id, code, text, blocking) VALUES (?,?,?,0)', pid, await nextCode('questions', pid, 'Q'), qText);
    }
  }

  if (pRow && !String(pRow.brief || '').trim() && doc.text) {
    const summary = `[Đính kèm file: ${doc.filename}]\n${doc.text.slice(0, 2500)}${doc.text.length > 2500 ? '\n…' : ''}`;
    await run('UPDATE projects SET brief=? WHERE id=?', summary, pid);
  }
  await run("UPDATE projects SET rev=rev+1, updated_at=datetime('now') WHERE id=?", pid);
  await syncAutoLines(pid);
}

async function saveAndApplyRequirementFile(pid, user, fileBuf, doc, { scopeMode = 'merge', preSug = null } = {}) {
  const sug = preSug || await suggestFromDocument(catalog(), doc);
  const analysisPayload = buildFileAnalysisPayload(doc, sug, scopeMode);

  let fileRow;
  await tx(async () => {
    const ins = await run(
      'INSERT INTO project_files (project_id, filename, content_type, size, extracted_text, analysis_json, uploaded_by) VALUES (?,?,?,?,?,?,?)',
      pid, doc.filename, doc.contentType, doc.size, doc.text || null, JSON.stringify(analysisPayload), user.id,
    );
    const fid = Number(ins.lastInsertRowid);
    const assetPath = `files/${pid}/${fid}-${safeAssetName(doc.filename)}`;
    await run(
      'INSERT INTO assets (path, content_type, data) VALUES (?,?,?) ON CONFLICT(path) DO UPDATE SET data=excluded.data, content_type=excluded.content_type',
      assetPath, doc.contentType, fileBuf,
    );
    await run('UPDATE project_files SET asset_path=? WHERE id=?', assetPath, fid);
    fileRow = { id: fid, project_id: pid, filename: doc.filename, content_type: doc.contentType, size: doc.size, uploaded_by: user.id, analysis: analysisPayload };

    await applyFileAnalysisToProjectTx(pid, user, fid, doc, analysisPayload, scopeMode);

    await audit({
      project_id: pid, entity: 'project_file', entity_id: fid, user_id: user.id, action: 'upload',
      after: {
        filename: doc.filename, size: doc.size, kind: doc.kind, scope_mode: scopeMode,
        matched: (analysisPayload.items || []).length, unmapped: (analysisPayload.unmapped || []).length,
        complexity_level: analysisPayload.complexity?.level || null, complexity_score: analysisPayload.complexity?.score ?? null,
      },
    });
  });

  return { file: fileRow, analysis: analysisPayload };
}

// Tạo hồ sơ mới trực tiếp từ file tính năng của khách (1 bước từ trang chủ → có giá ngay)
app.post('/api/projects/from-file', h(async (req, res) => {
  need(req, 'project.edit');
  const { fileBuf, doc, fields } = await parseUploadedRequirement(req);
  const rawDomains = [].concat(fields.ref_urls || []).flatMap((x) => String(x || '').split(/[\s,;]+/)).map((x) => x.trim()).filter(Boolean);
  const bad = rawDomains.find((x) => !normalizeDomain(x));
  if (bad) throw new HttpError(400, `"${bad}" không phải tên miền hợp lệ — ví dụ: bachhoaxanh.com`);

  const sug = await suggestFromDocument(catalog(), doc);
  const firstUrl = rawDomains.map(normalizeDomain)[0];
  const custName = String(fields.customer_name || '').trim() || sug.meta?.customer_name || null;
  const custContact = String(fields.customer_contact || '').trim() || sug.meta?.customer_contact || null;
  const budgetRaw = fields.budget ? Number(String(fields.budget).replace(/[^\d]/g, '')) : (sug.meta?.budget || null);
  const budget = Number.isFinite(budgetRaw) && budgetRaw > 0 ? budgetRaw : null;
  const fileTitle = path.basename(doc.filename, path.extname(doc.filename)).replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  const projName = String(fields.name || '').trim() || (firstUrl ? domainOf(firstUrl) : '') || custName || fileTitle || 'Báo giá từ file yêu cầu';
  const userBrief = String(fields.brief || '').trim();
  const pol = parseSetting(await activeSetting('policy'));

  const id = await tx(async () => {
    const code = await nextProjectCode();
    const r = await run(
      'INSERT INTO projects (code, name, customer_name, customer_contact, project_type, site_kind, brief, budget, owner_id, pricing_json) VALUES (?,?,?,?,?,?,?,?,?,?)',
      code, projName, custName, custContact, fields.project_type || 'new', fields.site_kind || 'catalog', userBrief || null, budget, req.user.id,
      JSON.stringify({ mode: 'package', package_code: null, package_price: null, discount_pct: 0, extra_addons: [], recurring: [], risk_override: {}, valid_days: pol?.data.quote_valid_days ?? 30, payment_terms: pol?.data.default_payment_terms || '' }),
    );
    const pid = Number(r.lastInsertRowid);
    const seen = new Set();
    for (const u of rawDomains) {
      const url = normalizeDomain(u);
      if (!url || seen.has(domainOf(url))) continue;
      seen.add(domainOf(url));
      const rr = await run('INSERT INTO refs (project_id, url, learn_notes) VALUES (?,?,?)', pid, url, null);
      if (PERMS['survey.run'].includes(req.user.role)) await queueSurvey(pid, Number(rr.lastInsertRowid), url, 20, req.user.id);
    }
    for (const rk of catalog().default_risks) await run('INSERT INTO risks (project_id, title, prob_pct, impact) VALUES (?,?,?,?)', pid, rk.title, rk.prob_pct, rk.impact);
    for (const [i, q] of catalog().general_questions.entries()) await run('INSERT INTO questions (project_id, code, text, blocking) VALUES (?,?,?,?)', pid, `Q${String(i + 1).padStart(3, '0')}`, q.text, q.blocking ? 1 : 0);
    await audit({ project_id: pid, entity: 'project', entity_id: pid, user_id: req.user.id, action: 'create_from_file', after: { name: projName, customer_name: custName, filename: doc.filename } });
    return pid;
  });

  const saved = await saveAndApplyRequirementFile(id, req.user, fileBuf, doc, { scopeMode: 'merge', preSug: sug });
  if (userBrief) await applyBrief(id, req.user, userBrief);
  kickQueue();
  const st = await projectState(id);
  res.json({
    id,
    file: saved.file,
    analysis: saved.analysis,
    preview: {
      package_code: st.build.input.package?.code || null,
      price_net: st.preview.price_net ?? 0,
      total_incl_vat: st.preview.total_incl_vat ?? 0,
    },
  });
}));

// Upload file yêu cầu tính năng vào hồ sơ đang mở → đọc & cập nhật giá ngay
app.post('/api/projects/:id/requirement-file', h(async (req, res) => {
  need(req, 'requirement.edit');
  const pid = Number(req.params.id);
  await projectOr404(pid, 'id');
  const { fileBuf, doc, fields } = await parseUploadedRequirement(req);
  const scopeMode = ['merge', 'replace', 'suggest'].includes(fields.scope_mode) ? fields.scope_mode : 'merge';
  const saved = await saveAndApplyRequirementFile(pid, req.user, fileBuf, doc, { scopeMode });
  const st = await projectState(pid);
  res.json({
    ok: true,
    file: saved.file,
    analysis: saved.analysis,
    preview: {
      package_code: st.build.input.package?.code || null,
      price_net: st.preview.price_net ?? 0,
      total_incl_vat: st.preview.total_incl_vat ?? 0,
    },
  });
}));

app.get('/api/projects/:id/files/:fid/download', h(async (req, res) => {
  const pid = Number(req.params.id);
  const fid = Number(req.params.fid);
  const f = await one('SELECT * FROM project_files WHERE id=? AND project_id=?', fid, pid);
  if (!f) throw new HttpError(404, 'Không tìm thấy file đính kèm.');
  const disp = `attachment; filename="${safeAssetName(f.filename)}"; filename*=UTF-8''${encodeURIComponent(f.filename)}`;
  if (f.asset_path) {
    const a = await one('SELECT content_type, data FROM assets WHERE path=?', f.asset_path);
    if (a) return res.type(a.content_type || f.content_type).set('Content-Disposition', disp).send(Buffer.from(a.data));
  }
  return res.type('text/plain; charset=utf-8').set('Content-Disposition', `attachment; filename="${safeAssetName(f.filename)}.txt"`).send(f.extracted_text || '');
}));

// Quét chi tiết lại file tính năng đã tải lên & phân tích lại độ phức tạp mà không cần upload lại
app.post('/api/projects/:id/files/:fid/rescan', h(async (req, res) => {
  need(req, 'requirement.edit');
  const pid = Number(req.params.id);
  const fid = Number(req.params.fid);
  await projectOr404(pid, 'id');
  const f = await one('SELECT * FROM project_files WHERE id=? AND project_id=?', fid, pid);
  if (!f) throw new HttpError(404, 'Không tìm thấy file đính kèm.');

  const prevAnalysis = JSON.parse(f.analysis_json || 'null') || {};
  const scopeMode = ['merge', 'replace', 'suggest'].includes(req.body?.scope_mode)
    ? req.body.scope_mode
    : (prevAnalysis.scope_mode || 'merge');

  let doc = {
    filename: f.filename,
    contentType: f.content_type || 'text/plain',
    size: Number(f.size || 0),
    kind: prevAnalysis.kind || 'txt',
    pages: prevAnalysis.pages || null,
    text: f.extracted_text || '',
    rawBlock: null,
  };
  if (f.asset_path) {
    const asset = await one('SELECT content_type, data FROM assets WHERE path=?', f.asset_path);
    if (asset?.data) {
      try {
        doc = await extractRequirementFile(f.filename, Buffer.from(asset.data), asset.content_type || f.content_type);
      } catch {
        // giữ nguyên extracted_text đã lưu nếu giải nén lại gặp lỗi
      }
    }
  }

  const keepOverrides = req.body?.reset_overrides ? {} : (prevAnalysis.complexity?.overrides || {});
  const sug = await suggestFromDocument(catalog(), doc);
  const analysisPayload = buildFileAnalysisPayload(doc, sug, scopeMode, keepOverrides);

  await tx(async () => {
    await run(
      'UPDATE project_files SET extracted_text=?, analysis_json=? WHERE id=?',
      doc.text || f.extracted_text || null, JSON.stringify(analysisPayload), fid,
    );
    await applyFileAnalysisToProjectTx(pid, req.user, fid, doc, analysisPayload, scopeMode);
    await audit({
      project_id: pid, entity: 'project_file', entity_id: fid, user_id: req.user.id, action: 'rescan',
      after: {
        filename: f.filename, scope_mode: scopeMode,
        matched: (analysisPayload.items || []).length,
        custom: analysisPayload.deep_scan?.doc_stats?.custom_item_count ?? 0,
        complexity_level: analysisPayload.complexity?.level || null,
        complexity_score: analysisPayload.complexity?.score ?? null,
      },
    });
  });

  const st = await projectState(pid);
  res.json({
    ok: true,
    file: { id: fid, project_id: pid, filename: f.filename, size: f.size, analysis: analysisPayload },
    analysis: analysisPayload,
    preview: {
      package_code: st.build.input.package?.code || null,
      price_net: st.preview.price_net ?? 0,
      total_incl_vat: st.preview.total_incl_vat ?? 0,
    },
  });
}));

// Chuyển / chốt các hạng mục đặc thù phát hiện từ file sang dòng dự toán WBS chính thức (dành cho Kỹ thuật / Quản trị)
app.post('/api/projects/:id/files/:fid/add-custom-lines', h(async (req, res) => {
  need(req, 'estimate.edit');
  const pid = Number(req.params.id);
  const fid = Number(req.params.fid);
  await projectOr404(pid, 'id');
  const f = await one('SELECT * FROM project_files WHERE id=? AND project_id=?', fid, pid);
  if (!f) throw new HttpError(404, 'Không tìm thấy file đính kèm.');
  const analysis = JSON.parse(f.analysis_json || 'null') || {};
  const customItems = analysis.deep_scan?.custom_items || (analysis.unmapped || []).filter((u) => u.wbs_hint);
  if (!customItems.length) throw new HttpError(400, 'File này không có hạng mục đặc thù ngoài gói cần thêm vào WBS.');

  const pickedIdx = Array.isArray(req.body?.indices) ? new Set(req.body.indices.map(Number)) : null;
  const targets = customItems.filter((c, i) => c.wbs_hint && (!pickedIdx || pickedIdx.has(i)));
  if (!targets.length) throw new HttpError(400, 'Chưa chọn hạng mục đặc thù hợp lệ.');

  let added = 0; let skipped = 0;
  await tx(async () => {
    const curLines = await all('SELECT id, code, title, source FROM estimate_lines WHERE project_id=?', pid);
    const byTitle = new Map(curLines.map((l) => [String(l.title || '').toLowerCase(), l]));
    for (const c of targets) {
      const h = c.wbs_hint;
      const ex = byTitle.get(h.title.toLowerCase());
      if (ex) {
        if (/^F\d+_/.test(ex.code || '')) {
          await run('UPDATE estimate_lines SET code=NULL, include=1 WHERE id=?', ex.id);
          ex.code = null;
          added++;
        } else {
          skipped++;
        }
        continue;
      }
      const ins = await run(
        "INSERT INTO estimate_lines (project_id, code, title, grp, role, unit, qty, o, m, p, source, manual_reason, billing_override, sort) VALUES (?,?,?,?,?,?,?,?,?,?,'manual',?,'extra',999)",
        pid, null, h.title, h.grp, h.role, h.unit || 'module', Number(h.qty || 1), Number(h.o || 6), Number(h.m || 10), Number(h.p || 18),
        `${h.manual_reason} (từ file "${f.filename}")`,
      );
      byTitle.set(h.title.toLowerCase(), { id: Number(ins.lastInsertRowid), code: null, title: h.title, source: 'manual' });
      added++;
    }
    if (added > 0) {
      await run("UPDATE projects SET rev=rev+1, updated_at=datetime('now') WHERE id=?", pid);
      await audit({
        project_id: pid, entity: 'project_file', entity_id: fid, user_id: req.user.id, action: 'add_custom_wbs',
        after: { filename: f.filename, added, skipped },
      });
    }
  });

  const st = await projectState(pid);
  res.json({
    ok: true,
    added,
    skipped,
    preview: {
      package_code: st.build.input.package?.code || null,
      price_net: st.preview.price_net ?? 0,
      extras_sell: st.preview.extras_sell ?? 0,
      total_incl_vat: st.preview.total_incl_vat ?? 0,
    },
  });
}));

// Bật / tắt một phân hệ đặc thù bóc tách từ file ngay trên màn hình Báo giá nhanh (dành cho cả Sale, Kỹ thuật & Quản trị)
app.post('/api/projects/:id/file-lines/:lid/toggle', h(async (req, res) => {
  need(req, 'requirement.edit');
  const pid = Number(req.params.id);
  const lid = Number(req.params.lid);
  const line = await one("SELECT * FROM estimate_lines WHERE id=? AND project_id=? AND source='manual'", lid, pid);
  if (!line) throw new HttpError(404, 'Không tìm thấy dòng phân hệ đặc thù.');
  const inc = req.body?.include ? 1 : 0;
  await tx(async () => {
    await run('UPDATE estimate_lines SET include=? WHERE id=?', inc, lid);
    await run("UPDATE projects SET rev=rev+1, updated_at=datetime('now') WHERE id=?", pid);
    await audit({
      project_id: pid, entity: 'estimate_line', entity_id: lid, user_id: req.user.id, action: 'toggle_file_module',
      before: { include: line.include }, after: { include: inc, title: line.title },
    });
  });
  const st = await projectState(pid);
  res.json({
    ok: true,
    include: !!inc,
    preview: {
      package_code: st.build.input.package?.code || null,
      price_net: st.preview.price_net ?? 0,
      extras_sell: st.preview.extras_sell ?? 0,
      total_incl_vat: st.preview.total_incl_vat ?? 0,
    },
  });
}));

app.delete('/api/projects/:id/files/:fid', h(async (req, res) => {
  need(req, 'requirement.edit');
  const pid = Number(req.params.id);
  const fid = Number(req.params.fid);
  const f = await one('SELECT id, filename, asset_path FROM project_files WHERE id=? AND project_id=?', fid, pid);
  if (!f) throw new HttpError(404, 'Không tìm thấy file đính kèm.');
  await tx(async () => {
    if (f.asset_path) await run('DELETE FROM assets WHERE path=?', f.asset_path);
    await run("DELETE FROM estimate_lines WHERE project_id=? AND source='manual' AND code LIKE ?", pid, `F${fid}_%`);
    await run('DELETE FROM project_files WHERE id=?', fid);
    await audit({ project_id: pid, entity: 'project_file', entity_id: fid, user_id: req.user.id, action: 'delete', before: { filename: f.filename } });
  });
  res.json({ ok: true });
}));

// ---------- Báo giá nhanh ----------
// Phân tích mô tả và áp dụng: khách muốn → Làm, khách nói không → Bỏ (không ghi đè quyết định đã có).
async function applyBrief(pid, user, brief) {
  const sug = await suggestFromBrief(catalog(), brief);
  await tx(async () => {
    for (const it of sug.items) {
      const ex = await one('SELECT * FROM requirements WHERE project_id=? AND feature=?', pid, it.feature);
      if (ex && ex.decision !== 'pending') continue;
      const srcKind = it.inferred_basic ? 'inferred' : 'client';
      if (ex) await run("UPDATE requirements SET decision=?, source_kind=?, quantity=COALESCE(?, quantity), updated_at=datetime('now') WHERE id=?", it.wanted ? 'include' : 'exclude', srcKind, it.quantity ?? null, ex.id);
      else await addRequirement(pid, user, { feature: it.feature, quantity: it.quantity ?? undefined, acceptance: it.acceptance, notes: 'Từ mô tả: ' + it.evidence, decision: it.wanted ? 'include' : 'exclude', source_kind: srcKind });
    }
    await syncAutoLines(pid);
  });
  return sug;
}

// Nếu đã từng "Sinh dự toán" thì sinh lại dòng tự động để giá luôn theo yêu cầu mới (giữ dòng thêm tay).
async function syncAutoLines(pid, force = false) {
  if (!force && !await one("SELECT 1 FROM estimate_lines WHERE project_id=? AND source='auto' LIMIT 1", pid)) return 0;
  const lines = buildAutoLines(catalog(), await all('SELECT * FROM requirements WHERE project_id=?', pid));
  await run("DELETE FROM estimate_lines WHERE project_id=? AND source='auto'", pid);
  for (const [i, l] of lines.entries()) await run('INSERT INTO estimate_lines (project_id, code, title, grp, role, unit, qty, o, m, p, feature, requirement_id, source, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    pid, l.code, l.title, l.group, l.role, l.unit, l.qty, l.o, l.m, l.p, l.feature, l.requirement_id, 'auto', i);
  return lines.length;
}

app.post('/api/projects/:id/brief-apply', h(async (req, res) => {
  need(req, 'requirement.edit');
  const pid = Number(req.params.id);
  await run("UPDATE projects SET brief=?, rev=rev+1, updated_at=datetime('now') WHERE id=?", req.body.brief || null, pid);
  const sug = await applyBrief(pid, req.user, req.body.brief || '');
  res.json({ ok: true, engine: sug.engine, found: sug.items.length, warning: sug.warning });
}));

// Tick / bỏ tick một tính năng, hoặc đổi khối lượng
app.post('/api/projects/:id/quick-feature', h(async (req, res) => {
  need(req, 'requirement.decide');
  const pid = Number(req.params.id);
  const { feature, include } = req.body;
  const quantity = req.body.quantity === '' || req.body.quantity == null ? null : Number(req.body.quantity);
  if (!featureByCode(catalog(), feature)) throw new HttpError(400, 'Tính năng không có trong danh mục');
  await tx(async () => {
    const ex = await one('SELECT * FROM requirements WHERE project_id=? AND feature=?', pid, feature);
    const decision = include ? 'include' : 'exclude';
    let rid = ex?.id;
    if (ex) {
      await run("UPDATE requirements SET decision=?, quantity=COALESCE(?, quantity), updated_at=datetime('now') WHERE id=?", decision, quantity, ex.id);
      await run(`UPDATE questions SET status=? WHERE requirement_id=? AND status=?`, include ? 'open' : 'dropped', ex.id, include ? 'dropped' : 'open');
      await audit({ project_id: pid, entity: 'requirement', entity_id: ex.id, user_id: req.user.id, action: 'quick_update', before: { decision: ex.decision, quantity: ex.quantity }, after: { decision, quantity } });
    } else if (include) {
      rid = await addRequirement(pid, req.user, { feature, quantity: quantity ?? undefined, decision: 'include' });
    }
    // Nhập số lượng = đã trả lời câu hỏi "bao nhiêu" của mục đó
    // số do sale/khách nhập → đánh dấu 'client' để lần quét lại không ghi đè
    if (['DESIGN_LEVEL', 'PAGES', 'DATA_PRODUCTS', 'DATA_POSTS', 'HOSTING_STORAGE'].includes(feature) && quantity != null && rid) await run("UPDATE requirements SET source_kind='client' WHERE id=?", rid);
    if (include && quantity != null && rid && ['PAGES', 'DATA_PRODUCTS', 'DATA_POSTS', 'HOSTING_STORAGE'].includes(feature)) {
      await run("UPDATE questions SET answer=?, status='answered' WHERE requirement_id=? AND status='open' AND blocking=1", `Số lượng: ${quantity} (nhập ở báo giá nhanh)`, rid);
    }
    await syncAutoLines(pid);
  });
  res.json({ ok: true });
}));

app.get('/api/projects/:id', h(async (req, res) => {
  const id = Number(req.params.id);
  const p = await one('SELECT p.*, u.name owner_name FROM projects p LEFT JOIN users u ON u.id=p.owner_id WHERE p.id=?', id);
  if (!p) await projectOr404(id);
  const st = await projectState(id);
  kickQueue(); // serverless: tiếp tục lượt quét đang chờ (nếu có)
  kickDeep(); // serverless: chạy tiếp một chặng "Đếm chính xác" (nếu có)
  res.json({
    deep: await latestDeep(id),
    project: { ...p, pricing: JSON.parse(p.pricing_json), pricing_json: undefined },
    status: st.status, status_label: STATUS_LABEL[st.status],
    refs: await all('SELECT * FROM refs WHERE project_id=? ORDER BY id', id),
    files: (await all('SELECT id, project_id, filename, content_type, size, uploaded_by, created_at, analysis_json FROM project_files WHERE project_id=? ORDER BY id DESC', id))
      .map((f) => ({ ...f, analysis: JSON.parse(f.analysis_json || 'null'), analysis_json: undefined })),
    runs: (await all('SELECT * FROM analysis_runs WHERE project_id=? ORDER BY id DESC', id)).map((r) => ({ ...r, coverage: JSON.parse(r.coverage_json || 'null'), robots: JSON.parse(r.robots_json || 'null'), templates: JSON.parse(r.templates_json || '[]'), coverage_json: undefined, robots_json: undefined, templates_json: undefined })),
    evidence: await all('SELECT * FROM evidence WHERE project_id=? ORDER BY id', id),
    requirements: (await all('SELECT * FROM requirements WHERE project_id=? ORDER BY id', id)).map((r) => ({ ...r, evidence_codes: JSON.parse(r.evidence_codes) })),
    questions: await all('SELECT * FROM questions WHERE project_id=? ORDER BY id', id),
    lines: await all('SELECT * FROM estimate_lines WHERE project_id=? ORDER BY sort, id', id),
    risks: await all('SELECT * FROM risks WHERE project_id=? ORDER BY id', id),
    external: await all('SELECT * FROM external_costs WHERE project_id=? ORDER BY id', id),
    versions: (await all('SELECT v.id, v.version, v.status, v.quote_code, v.valid_until, v.created_at, v.approved_at, v.review_note, v.input_hash, v.result_json, c.name created_by_name, a.name approved_by_name FROM quote_versions v LEFT JOIN users c ON c.id=v.created_by LEFT JOIN users a ON a.id=v.approved_by WHERE v.project_id=? ORDER BY v.version DESC', id))
      .map(({ result_json, ...v }) => ({ ...v, price_net: JSON.parse(result_json || '{}').price_net ?? null })),
    preview: st.preview, applied: st.applied, release_checks: st.release, input_hash: st.hash, meta: st.meta,
    actuals: await all('SELECT * FROM actuals WHERE project_id=? ORDER BY id', id),
  });
}));

app.put('/api/projects/:id', h(async (req, res) => {
  const id = Number(req.params.id);
  const p = await one('SELECT * FROM projects WHERE id=?', id);
  if (!p) throw new HttpError(404, 'Không có hồ sơ');
  if (req.body.rev != null && Number(req.body.rev) !== p.rev) throw new HttpError(409, 'Hồ sơ vừa được người khác sửa — tải lại để xem thay đổi.');
  const fields = ['name', 'customer_name', 'customer_contact', 'project_type', 'site_kind', 'brief', 'budget'];
  const sets = []; const vals = [];
  if (fields.some((f) => f in req.body)) {
    need(req, 'project.edit');
    for (const f of fields) if (f in req.body) { sets.push(`${f}=?`); vals.push(req.body[f] === '' ? null : req.body[f]); }
  }
  if (req.body.pricing) {
    need(req, 'pricing.edit');
    const cur = JSON.parse(p.pricing_json);
    const next = { ...cur, ...req.body.pricing };
    const d = Number(next.discount_pct || 0);
    if (!(d >= 0 && d < 100)) throw new HttpError(400, 'Giảm giá không hợp lệ');
    sets.push('pricing_json=?'); vals.push(JSON.stringify(next));
  }
  if (!sets.length) return res.json({ ok: true });
  await run(`UPDATE projects SET ${sets.join(', ')}, rev=rev+1, updated_at=datetime('now') WHERE id=?`, ...vals, id);
  await audit({ project_id: id, entity: 'project', entity_id: id, user_id: req.user.id, action: 'update', before: pick(p, Object.keys(req.body)), after: req.body, reason: req.body.reason });
  res.json({ ok: true });
}));
const pick = (o, keys) => Object.fromEntries(keys.filter((k) => k in o).map((k) => [k, o[k]]));

app.post('/api/projects/:id/archive', h(async (req, res) => {
  need(req, 'project.archive');
  const pid = Number(req.params.id);
  const archived = req.body?.archived !== false;
  let updated;
  await tx(async () => {
    const p = await one('SELECT id, code, name, archived_at FROM projects WHERE id=?', pid);
    if (!p) throw new HttpError(404, 'Không tìm thấy báo giá');
    if (archived) {
      await run("UPDATE projects SET archived_at=COALESCE(archived_at, datetime('now')), updated_at=datetime('now') WHERE id=?", pid);
    } else {
      await run("UPDATE projects SET archived_at=NULL, updated_at=datetime('now') WHERE id=?", pid);
    }
    updated = await one('SELECT id, code, name, archived_at FROM projects WHERE id=?', pid);
    await audit({
      project_id: pid,
      entity: 'project',
      entity_id: pid,
      user_id: req.user.id,
      action: archived ? 'archive' : 'unarchive',
      before: { archived_at: p.archived_at },
      after: { archived_at: updated.archived_at },
    });
  });
  res.json({ ok: true, id: pid, archived: !!updated.archived_at, archived_at: updated.archived_at });
}));

app.delete('/api/projects/:id', h(async (req, res) => {
  need(req, 'project.delete');
  const pid = Number(req.params.id);
  const p = await deleteProjectCompletely(pid, req.user);
  res.json({ ok: true, deleted: pid, code: p.code, name: p.name });
}));

app.post('/api/projects/bulk-action', h(async (req, res) => {
  const action = String(req.body?.action || '');
  if (!['archive', 'unarchive', 'delete'].includes(action)) throw new HttpError(400, 'Hành động không hợp lệ');
  need(req, action === 'delete' ? 'project.delete' : 'project.archive');
  const ids = [...new Set((Array.isArray(req.body?.ids) ? req.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) throw new HttpError(400, 'Chưa chọn báo giá nào');
  let count = 0;
  if (action === 'delete') {
    for (const pid of ids) {
      const exists = await one('SELECT id FROM projects WHERE id=?', pid);
      if (!exists) continue;
      await deleteProjectCompletely(pid, req.user);
      count++;
    }
  } else {
    const toArchive = action === 'archive';
    await tx(async () => {
      for (const pid of ids) {
        const p = await one('SELECT id, archived_at FROM projects WHERE id=?', pid);
        if (!p) continue;
        if (toArchive) await run("UPDATE projects SET archived_at=COALESCE(archived_at, datetime('now')), updated_at=datetime('now') WHERE id=?", pid);
        else await run("UPDATE projects SET archived_at=NULL, updated_at=datetime('now') WHERE id=?", pid);
        await audit({ project_id: pid, entity: 'project', entity_id: pid, user_id: req.user.id, action, before: { archived_at: p.archived_at } });
        count++;
      }
    });
  }
  res.json({ ok: true, action, count });
}));

// ---------- Web tham khảo & khảo sát ----------
app.post('/api/projects/:id/refs', h(async (req, res) => {
  need(req, 'project.edit');
  const url = normalizeDomain(req.body.url);
  if (!url) throw new HttpError(400, `"${String(req.body.url || '').trim()}" không phải tên miền hợp lệ — ví dụ: bachhoaxanh.com`);
  const pid = Number(req.params.id);
  if ((await all('SELECT url FROM refs WHERE project_id=?', pid)).some((r) => { try { return domainOf(r.url) === domainOf(url); } catch { return false; } })) throw new HttpError(409, `Tên miền ${domainOf(url)} đã có trong báo giá này.`);
  const r = await run('INSERT INTO refs (project_id, url, learn_notes) VALUES (?,?,?)', pid, url, req.body.learn_notes || null);
  const refId = Number(r.lastInsertRowid);
  const queued = PERMS['survey.run'].includes(req.user.role) ? await queueSurvey(pid, refId, url, 20, req.user.id) : null;
  kickQueue();
  res.json({ id: refId, survey_run_id: queued });
}));
app.put('/api/refs/:id', h(async (req, res) => { need(req, 'project.edit'); await run('UPDATE refs SET learn_notes=? WHERE id=?', req.body.learn_notes || null, Number(req.params.id)); res.json({ ok: true }); }));
app.delete('/api/refs/:id', h(async (req, res) => { need(req, 'project.edit'); await run('DELETE FROM refs WHERE id=?', Number(req.params.id)); res.json({ ok: true }); }));

app.post('/api/projects/:id/survey', h(async (req, res) => {
  need(req, 'survey.run');
  const pid = Number(req.params.id);
  const ref = await one('SELECT * FROM refs WHERE id=? AND project_id=?', Number(req.body.ref_id), pid);
  if (!ref) throw new HttpError(400, 'Chọn web tham khảo');
  const active = await one("SELECT id FROM analysis_runs WHERE ref_id=? AND status IN ('queued','running')", ref.id);
  if (active) throw new HttpError(409, 'Web này đang được khảo sát');
  const id = await queueSurvey(pid, ref.id, ref.url, req.body.max_urls, req.user.id);
  kickQueue();
  res.json({ id });
}));

async function queueSurvey(pid, refId, url, maxUrlsRaw, userId) {
  const maxUrls = Math.min(Math.max(Number(maxUrlsRaw) || 20, 1), 40);
  const r = await run("INSERT INTO analysis_runs (project_id, ref_id, url, status, max_urls, created_by, input_hash) VALUES (?,?,?,'running',?,?,?)", pid, refId, url, maxUrls, userId, sha({ url, maxUrls }));
  const runId = Number(r.lastInsertRowid);
  await enqueueRun(runId);
  await audit({ project_id: pid, entity: 'analysis_run', entity_id: runId, user_id: userId, action: 'queue', after: { url, maxUrls } });
  return runId;
}

// Khảo sát mọi web tham khảo chưa từng quét (mỗi URL một lần)
app.post('/api/projects/:id/survey-all', h(async (req, res) => {
  need(req, 'survey.run');
  const pid = Number(req.params.id);
  const refs = await all(`SELECT r.* FROM refs r WHERE r.project_id=? AND NOT EXISTS (SELECT 1 FROM analysis_runs a WHERE a.project_id=r.project_id AND a.url=r.url) ORDER BY r.id`, pid);
  const seen = new Set(); const ids = [];
  for (const r of refs) { if (seen.has(r.url)) continue; seen.add(r.url); ids.push(await queueSurvey(pid, r.id, r.url, req.body.max_urls, req.user.id)); }
  kickQueue();
  res.json({ ok: true, queued: ids.length });
}));

// "Đếm chính xác": đi hết web mẫu để đếm thật số sản phẩm / bài viết / dung lượng ảnh (chạy riêng, 1–30 phút)
app.post('/api/projects/:id/deep-scan', h(async (req, res) => {
  need(req, 'survey.run');
  const pid = Number(req.params.id);
  await projectOr404(pid);
  const refs = await all('SELECT url FROM refs WHERE project_id=? ORDER BY id', pid);
  const url = req.body.url ? String(req.body.url) : refs[0]?.url;
  if (!url || !refs.some((r) => r.url === url)) throw new HttpError(400, 'Chọn web mẫu đã thêm vào hồ sơ');
  const r = await queueDeepScan(pid, url, req.user.id);
  kickDeep();
  res.json(r);
}));
app.post('/api/deep-scans/:id/apply', h(async (req, res) => {
  need(req, 'requirement.edit');
  const r = await applyDeepResult(Number(req.params.id), { force: true, userId: req.user.id });
  if (!r.applied) throw new HttpError(400, r.reason);
  res.json(r);
}));
app.post('/api/deep-scans/:id/stop', h(async (req, res) => {
  need(req, 'survey.run');
  await stopDeep(Number(req.params.id));
  res.json({ ok: true });
}));

// Chốt nhanh: mọi yêu cầu đang chờ / hỏi lại → Làm (hoặc Bỏ)
app.post('/api/projects/:id/requirements/bulk-decision', h(async (req, res) => {
  need(req, 'requirement.decide');
  const pid = Number(req.params.id);
  const decision = req.body.decision === 'exclude' ? 'exclude' : 'include';
  const rows = await all("SELECT id, code FROM requirements WHERE project_id=? AND decision IN ('pending','ask')", pid);
  await tx(async () => {
    for (const r of rows) await run("UPDATE requirements SET decision=?, updated_at=datetime('now') WHERE id=?", decision, r.id);
    if (decision === 'exclude') await run("UPDATE questions SET status='dropped' WHERE status='open' AND requirement_id IN (SELECT id FROM requirements WHERE project_id=? AND decision='exclude')", pid);
    await audit({ project_id: pid, entity: 'requirement', user_id: req.user.id, action: 'bulk_decision', after: { decision, codes: rows.map((r) => r.code) } });
  });
  res.json({ ok: true, n: rows.length });
}));

// ---------- Yêu cầu & câu hỏi ----------
async function nextCode(table, pid, prefix) {
  const max = (await all(`SELECT code FROM ${table} WHERE project_id=? AND code LIKE ?`, pid, prefix + '%')).reduce((m, r) => Math.max(m, Number(r.code.slice(prefix.length)) || 0), 0);
  return prefix + String(max + 1).padStart(3, '0');
}

async function addRequirement(pid, user, { feature, title, quantity, acceptance, notes, source_kind = 'client', decision = 'pending' }) {
  const f = feature ? featureByCode(catalog(), feature) : null;
  if (feature && !f) throw new HttpError(400, `Mã tính năng không có trong danh mục: ${feature}`);
  const existing = feature && await one('SELECT * FROM requirements WHERE project_id=? AND feature=?', pid, feature);
  if (existing) {
    // khách xác nhận yêu cầu đã quan sát được → nâng nguồn lên "client", giữ dẫn chứng
    await run("UPDATE requirements SET source_kind='client', quantity=COALESCE(?, quantity), acceptance=COALESCE(?, acceptance), notes=COALESCE(?, notes), updated_at=datetime('now') WHERE id=?", quantity ?? null, acceptance || null, notes || null, existing.id);
    return existing.id;
  }
  const code = await nextCode('requirements', pid, 'R');
  const r = await run('INSERT INTO requirements (project_id, code, feature, title, source_kind, decision, quantity, unit, acceptance, notes) VALUES (?,?,?,?,?,?,?,?,?,?)',
    pid, code, feature || null, title || f?.title || 'Yêu cầu', source_kind, decision, quantity ?? f?.default_qty ?? null, f?.unit || null, acceptance || null, notes || null);
  const rid = Number(r.lastInsertRowid);
  for (const q of f?.questions || []) await run('INSERT INTO questions (project_id, code, requirement_id, text, blocking) VALUES (?,?,?,?,?)', pid, await nextCode('questions', pid, 'Q'), rid, q.text, q.blocking ? 1 : 0);
  await audit({ project_id: pid, entity: 'requirement', entity_id: rid, user_id: user.id, action: 'create', after: { code, feature, title, quantity } });
  return rid;
}

app.post('/api/projects/:id/requirements', h(async (req, res) => {
  need(req, 'requirement.edit');
  const pid = Number(req.params.id);
  const id = await tx(async () => await addRequirement(pid, req.user, req.body));
  res.json({ id });
}));

app.post('/api/projects/:id/brief-suggest', h(async (req, res) => {
  need(req, 'requirement.edit');
  const p = await projectOr404(Number(req.params.id));
  const out = await suggestFromBrief(catalog(), req.body.brief ?? p.brief ?? '');
  res.json(out);
}));

app.put('/api/requirements/:id', h(async (req, res) => {
  const r = await one('SELECT * FROM requirements WHERE id=?', Number(req.params.id));
  if (!r) throw new HttpError(404, 'Không có yêu cầu');
  const b = req.body;
  if ('decision' in b) {
    need(req, 'requirement.decide');
    if (!['pending', 'include', 'exclude', 'ask'].includes(b.decision)) throw new HttpError(400, 'Quyết định không hợp lệ');
  }
  if (['quantity', 'acceptance', 'notes', 'title', 'priority'].some((k) => k in b)) need(req, 'requirement.edit');
  const keys = ['decision', 'quantity', 'acceptance', 'notes', 'title', 'priority'].filter((k) => k in b);
  if (!keys.length) return res.json({ ok: true });
  await tx(async () => {
    await run(`UPDATE requirements SET ${keys.map((k) => `${k}=?`).join(', ')}, updated_at=datetime('now') WHERE id=?`, ...keys.map((k) => (b[k] === '' ? null : b[k])), r.id);
    // bỏ yêu cầu → các câu hỏi của nó không còn chặn
    if (b.decision === 'exclude') await run("UPDATE questions SET status='dropped' WHERE requirement_id=? AND status='open'", r.id);
    if (b.decision && b.decision !== 'exclude') await run("UPDATE questions SET status='open' WHERE requirement_id=? AND status='dropped'", r.id);
    await audit({ project_id: r.project_id, entity: 'requirement', entity_id: r.id, user_id: req.user.id, action: 'update', before: pick(r, keys), after: pick(b, keys), reason: b.reason });
  });
  res.json({ ok: true });
}));
app.delete('/api/requirements/:id', h(async (req, res) => { need(req, 'requirement.edit'); const r = await one('SELECT * FROM requirements WHERE id=?', Number(req.params.id)); await run('DELETE FROM requirements WHERE id=?', r.id); await audit({ project_id: r.project_id, entity: 'requirement', entity_id: r.id, user_id: req.user.id, action: 'delete', before: r }); res.json({ ok: true }); }));

app.post('/api/projects/:id/questions', h(async (req, res) => {
  need(req, 'requirement.edit');
  const pid = Number(req.params.id);
  if (!req.body.text) throw new HttpError(400, 'Nhập câu hỏi');
  await run('INSERT INTO questions (project_id, code, requirement_id, text, blocking) VALUES (?,?,?,?,?)', pid, await nextCode('questions', pid, 'Q'), req.body.requirement_id || null, req.body.text, req.body.blocking ? 1 : 0);
  res.json({ ok: true });
}));
app.put('/api/questions/:id', h(async (req, res) => {
  need(req, 'requirement.edit');
  const q = await one('SELECT * FROM questions WHERE id=?', Number(req.params.id));
  const answer = 'answer' in req.body ? req.body.answer : q.answer;
  const status = req.body.status || (answer ? 'answered' : q.status);
  const blocking = 'blocking' in req.body ? (req.body.blocking ? 1 : 0) : q.blocking;
  await run('UPDATE questions SET answer=?, status=?, blocking=? WHERE id=?', answer || null, status, blocking, q.id);
  await audit({ project_id: q.project_id, entity: 'question', entity_id: q.id, user_id: req.user.id, action: 'update', before: pick(q, ['answer', 'status', 'blocking']), after: { answer, status, blocking } });
  res.json({ ok: true });
}));

// ---------- Bóc tách công việc ----------
app.post('/api/projects/:id/estimate/generate', h(async (req, res) => {
  need(req, 'estimate.edit');
  const pid = Number(req.params.id);
  const reqs = await all('SELECT * FROM requirements WHERE project_id=?', pid);
  const lines = buildAutoLines(catalog(), reqs);
  await tx(async () => {
    await run("DELETE FROM estimate_lines WHERE project_id=? AND source='auto'", pid);
    for (const [i, l] of lines.entries()) await run('INSERT INTO estimate_lines (project_id, code, title, grp, role, unit, qty, o, m, p, feature, requirement_id, source, sort) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      pid, l.code, l.title, l.group, l.role, l.unit, l.qty, l.o, l.m, l.p, l.feature, l.requirement_id, 'auto', i);
    await audit({ project_id: pid, entity: 'estimate', entity_id: pid, user_id: req.user.id, action: 'generate', after: { lines: lines.length } });
  });
  res.json({ ok: true, lines: lines.length });
}));

const LINE_FIELDS = ['title', 'grp', 'role', 'unit', 'qty', 'o', 'm', 'p', 'billing_override', 'manual_reason', 'include', 'code'];
app.post('/api/projects/:id/lines', h(async (req, res) => {
  need(req, 'estimate.edit');
  const b = req.body; const pid = Number(req.params.id);
  if (!b.title || !b.role || !b.grp) throw new HttpError(400, 'Cần tên, nhóm, vai trò');
  if (!b.manual_reason) throw new HttpError(400, 'Dòng thêm tay cần lý do');
  const r = await run("INSERT INTO estimate_lines (project_id, code, title, grp, role, unit, qty, o, m, p, source, manual_reason, billing_override, sort) VALUES (?,?,?,?,?,?,?,?,?,?,'manual',?,?,999)",
    pid, b.code || null, b.title, b.grp, b.role, b.unit || null, Number(b.qty || 1), Number(b.o || 0), Number(b.m || 0), Number(b.p || 0), b.manual_reason, b.billing_override || null);
  await audit({ project_id: pid, entity: 'estimate_line', entity_id: Number(r.lastInsertRowid), user_id: req.user.id, action: 'create', after: b, reason: b.manual_reason });
  res.json({ ok: true });
}));
app.put('/api/lines/:id', h(async (req, res) => {
  need(req, 'estimate.edit');
  const l = await one('SELECT * FROM estimate_lines WHERE id=?', Number(req.params.id));
  const keys = LINE_FIELDS.filter((k) => k in req.body);
  if (!keys.length) return res.json({ ok: true });
  if (!req.body.reason && keys.some((k) => ['qty', 'o', 'm', 'p', 'billing_override', 'include'].includes(k))) throw new HttpError(400, 'Sửa định mức/khối lượng cần ghi lý do');
  await run(`UPDATE estimate_lines SET ${keys.map((k) => `${k}=?`).join(', ')}${req.body.reason ? ', manual_reason=?' : ''} WHERE id=?`, ...keys.map((k) => (req.body[k] === '' ? null : req.body[k])), ...(req.body.reason ? [req.body.reason] : []), l.id);
  await audit({ project_id: l.project_id, entity: 'estimate_line', entity_id: l.id, user_id: req.user.id, action: 'update', before: pick(l, keys), after: pick(req.body, keys), reason: req.body.reason });
  res.json({ ok: true });
}));
app.delete('/api/lines/:id', h(async (req, res) => { need(req, 'estimate.edit'); const l = await one('SELECT * FROM estimate_lines WHERE id=?', Number(req.params.id)); await run('DELETE FROM estimate_lines WHERE id=?', l.id); await audit({ project_id: l.project_id, entity: 'estimate_line', entity_id: l.id, user_id: req.user.id, action: 'delete', before: l }); res.json({ ok: true }); }));

for (const [route, table, fields] of [['risks', 'risks', ['title', 'prob_pct', 'impact', 'include']], ['external', 'external_costs', ['title', 'amount', 'include']]]) {
  app.post(`/api/projects/:id/${route}`, h(async (req, res) => {
    need(req, 'estimate.edit');
    const f = fields.filter((k) => k in req.body);
    await run(`INSERT INTO ${table} (project_id, ${f.join(', ')}) VALUES (?, ${f.map(() => '?').join(', ')})`, Number(req.params.id), ...f.map((k) => req.body[k]));
    res.json({ ok: true });
  }));
  app.put(`/api/${route}/:id`, h(async (req, res) => {
    need(req, 'estimate.edit');
    const row = await one(`SELECT * FROM ${table} WHERE id=?`, Number(req.params.id));
    const f = fields.filter((k) => k in req.body);
    if (f.length) await run(`UPDATE ${table} SET ${f.map((k) => `${k}=?`).join(', ')} WHERE id=?`, ...f.map((k) => req.body[k]), row.id);
    await audit({ project_id: row.project_id, entity: table, entity_id: row.id, user_id: req.user.id, action: 'update', before: pick(row, f), after: pick(req.body, f) });
    res.json({ ok: true });
  }));
  app.delete(`/api/${route}/:id`, h(async (req, res) => { need(req, 'estimate.edit'); await run(`DELETE FROM ${table} WHERE id=?`, Number(req.params.id)); res.json({ ok: true }); }));
}

// ---------- Tính giá ----------
// Gợi ý đặt giá trong khoảng của gói (HERO 6/7/8) theo độ phức tạp web mẫu đã đánh giá.
function complexityHint(pricing, reqs) {
  const c = refreshAssessment(pricing?.complexity);
  const dl = reqs.find((r) => r.feature === 'DESIGN_LEVEL' && r.decision === 'include');
  if (!c || !dl) return null;
  const level = Number(dl.quantity || c.level);
  return level === c.level ? { level, fraction: c.fraction, enterprise: c.enterprise } : { level, fraction: 0, enterprise: false };
}
// Hồ sơ không tồn tại → 404 rõ ràng (trước đây đọc p.pricing_json của undefined → 500)
async function projectOr404(pid, cols = '*') {
  const p = await one(`SELECT ${cols} FROM projects WHERE id=?`, pid);
  if (!p) throw new HttpError(404, PERSISTENT ? 'Không có hồ sơ' : 'Không có hồ sơ — máy chủ chưa nối CSDL bền vững nên dữ liệu đã mất khi đổi phiên chạy.');
  return p;
}
async function buildInput(pid) {
  const p = await projectOr404(pid);
  const pricing = JSON.parse(p.pricing_json);
  const rc = parseSetting(await activeSetting('rate_card'));
  const pol = parseSetting(await activeSetting('policy'));
  const reqs = await all('SELECT * FROM requirements WHERE project_id=?', pid);
  const dbLines = await all('SELECT * FROM estimate_lines WHERE project_id=? ORDER BY sort, id', pid);
  let lines = dbLines.map((l) => ({ id: l.id, code: l.code, title: l.title, group: l.grp, role: l.role, unit: l.unit, qty: l.qty, o: l.o, m: l.m, p: l.p, feature: l.feature, requirement_id: l.requirement_id, source: l.source, billing_override: l.billing_override, include: !!l.include }));
  // Chưa bấm "Sinh dự toán" → dùng định mức chuẩn tạm thời để luôn có giá xem trước (giữ kèm dòng thêm tay nếu có).
  const hasAuto = dbLines.some((l) => l.source === 'auto');
  const provisionalLines = !hasAuto && reqs.some((r) => r.decision === 'include');
  if (provisionalLines) lines = [...buildAutoLines(catalog(), reqs).map((l) => ({ ...l, provisional: true })), ...lines];
  const pkgData = pkgDataWith(pol?.data);
  let pkg = null; let addons = []; let applied = null;
  const mode = pricing.mode === 'cost' ? 'cost' : 'package';
  const rates = rc?.data || {}; const policy = pol?.data || {};
  const external = (await all('SELECT title, amount, include FROM external_costs WHERE project_id=?', pid)).map((e) => ({ ...e, include: !!e.include }));
  const risks = (await all('SELECT title, prob_pct, impact, include FROM risks WHERE project_id=?', pid)).map((r) => ({ ...r, include: !!r.include }));
  // Chưa chọn gói → tạm dùng gói đề xuất phù hợp nhất (vẫn phải bấm "Chọn" để chốt trước khi phát hành).
  const hint = complexityHint(pricing, reqs);
  const valuation = mode === 'package'
    ? customProjectValuation(catalog(), pkgData, { requirements: reqs, lines, rates, policy, external, risks, priceHint: hint })
    : null;
  let packageCode = pricing.package_code; let autoPackage = false;
  if (mode === 'package' && !packageCode && (reqs.some((r) => r.decision === 'include') || valuation)) {
    const rec = recommendPackages(catalog(), pkgData, { requirements: reqs, lines, rates, policy, external, risks, priceHint: hint });
    if (rec.best) { packageCode = rec.best.code; autoPackage = true; }
  }
  if (mode === 'package' && packageCode) {
    const ctx = findPackage(pkgData, packageCode);
    if (ctx) {
      const fit = resolvePackageFit(catalog(), pkgData, ctx, { requirements: reqs, lines, priceHint: hint, valuation });
      applied = fit.applied;
      lines = applied.lines;
      addons = applied.addons;
      const manualPrice = !autoPackage && pricing.package_price != null && pricing.package_price !== '';
      const price = manualPrice ? Number(pricing.package_price) : fit.price;
      pkg = {
        code: ctx.pkg.code, name: ctx.pkg.name, line: ctx.line.id,
        price, price_min: ctx.pkg.price.min, price_max: ctx.pkg.price.max,
        renewal_per_year: ctx.pkg.renewal_per_year, highlights: ctx.pkg.highlights,
        source_url: ctx.line.source_url, auto: autoPackage,
        project_custom: !manualPrice && fit.project_custom,
      };
    }
  }
  for (const a of pricing.extra_addons || []) addons.push(a);
  const input = {
    mode, rates, policy, lines, external, risks,
    risk_override: pricing.risk_override || {}, package: pkg, addons, recurring: pricing.recurring || [], discount_pct: Number(pricing.discount_pct || 0),
  };
  const meta = { rate_card: rc && { id: rc.id, version: rc.version, effective_to: rc.effective_to }, policy: pol && { id: pol.id, version: pol.version }, catalog_version: catalog().version, packages_captured_at: pkgData.captured_at, provisional_lines: provisionalLines, auto_package: autoPackage ? packageCode : null };
  return { p, pricing, input, meta, reqs, applied };
}

async function releaseChecks(pid, b, result) {
  const out = [];
  const add = (level, code, message) => out.push({ level, code, message });
  for (const c of result.checks || []) if (!out.some((x) => x.code === c.code)) out.push(c);
  if (!b.meta.rate_card) add('error', 'NO_RATE_CARD', 'Không có bảng đơn giá còn hiệu lực.');
  if (!b.meta.policy) add('error', 'NO_POLICY', 'Không có chính sách giá còn hiệu lực.');
  const undecided = b.reqs.filter((r) => r.decision === 'pending' || r.decision === 'ask');
  if (!b.reqs.some((r) => r.decision === 'include')) add('error', 'NO_SCOPE', 'Chưa có yêu cầu nào được chọn làm.');
  if (undecided.length) add('error', 'UNDECIDED', `${undecided.length} yêu cầu chưa có quyết định rõ (làm/bỏ): ${undecided.map((r) => r.code).join(', ')}`);
  const blocking = await all(`SELECT q.code FROM questions q LEFT JOIN requirements r ON r.id=q.requirement_id WHERE q.project_id=? AND q.blocking=1 AND q.status='open' AND (r.id IS NULL OR r.decision!='exclude')`, pid);
  if (blocking.length) add('error', 'BLOCKING_QUESTIONS', `Còn câu hỏi chặn chưa trả lời: ${blocking.map((q) => q.code).join(', ')}`);
  const noQty = b.reqs.filter((r) => r.decision === 'include' && (r.quantity == null || r.quantity === ''));
  if (noQty.length) add('error', 'NO_QUANTITY', `Yêu cầu chưa có khối lượng: ${noQty.map((r) => r.code).join(', ')}`);
  const noAcc = b.reqs.filter((r) => r.decision === 'include' && !r.acceptance && featureByCode(catalog(), r.feature)?.questions?.some((q) => q.blocking));
  if (noAcc.length) add('warn', 'NO_ACCEPTANCE', `Yêu cầu nghiệp vụ nên có tiêu chí nghiệm thu: ${noAcc.map((r) => r.code).join(', ')}`);
  const includedNoLines = b.reqs.filter((r) => r.decision === 'include' && r.feature && featureByCode(catalog(), r.feature)?.items.length && !b.input.lines.some((l) => l.requirement_id === r.id));
  if (includedNoLines.length && !b.meta.provisional_lines) add('error', 'REQ_NOT_ESTIMATED', `Yêu cầu đã chọn nhưng chưa có dòng dự toán (bấm "Sinh dự toán"): ${includedNoLines.map((r) => r.code).join(', ')}`);
  const orphan = b.input.lines.filter((l) => l.requirement_id && b.reqs.find((r) => r.id === l.requirement_id)?.decision === 'exclude');
  if (orphan.length) add('error', 'EXCLUDED_IN_ESTIMATE', 'Có dòng dự toán thuộc yêu cầu đã bỏ — sinh lại dự toán.');
  if (b.input.mode === 'package' && !b.input.package && !out.some((c) => c.code === 'PACKAGE_MISSING')) add('error', 'PACKAGE_MISSING', 'Chưa chọn gói matbao.ws.');
  if (b.meta.auto_package) add('error', 'PACKAGE_NOT_CONFIRMED', `Đang tạm dùng gói đề xuất ${b.meta.auto_package} — bấm "Chọn" ở bảng đề xuất (tab Tính giá) để chốt gói.`);
  if (b.meta.provisional_lines) add('error', 'ESTIMATE_NOT_SAVED', 'Giá đang tính theo định mức chuẩn tạm thời — bấm "Sinh dự toán" ở tab Bóc tách công việc để kỹ thuật rà soát và lưu.');
  const maxSales = Number(b.input.policy.sales_max_discount_pct ?? 0);
  if (b.input.discount_pct > maxSales) add('warn', 'DISCOUNT_NEEDS_MANAGER', `Giảm ${b.input.discount_pct}% vượt hạn mức sales (${maxSales}%) — cần quản lý giá duyệt ngoại lệ.`);
  if (!b.pricing.payment_terms) add('error', 'NO_PAYMENT_TERMS', 'Thiếu điều kiện thanh toán.');
  if (!(Number(b.pricing.valid_days) > 0)) add('error', 'NO_VALIDITY', 'Thiếu thời hạn hiệu lực báo giá.');
  return out;
}

async function projectState(pid) {
  const b = await buildInput(pid);
  const result = toJSONSafe(computeQuote(b.input));
  const release = await releaseChecks(pid, b, result);
  const decisions = b.reqs.map((r) => [r.code, r.decision, r.quantity, r.acceptance]);
  const questions = await all('SELECT code, status, blocking, answer FROM questions WHERE project_id=? ORDER BY id', pid);
  const hash = sha({ input: b.input, decisions, questions, pricing: b.pricing });
  const latest = await one('SELECT status, input_hash FROM quote_versions WHERE project_id=? ORDER BY version DESC LIMIT 1', pid);
  let status;
  if (latest && latest.input_hash === hash && latest.status === 'approved') status = 'approved';
  else if (latest && latest.input_hash === hash && latest.status === 'pending') status = 'pending';
  else if (release.some((c) => c.code === 'BLOCKING_QUESTIONS' || c.code === 'UNDECIDED') && b.reqs.length) status = 'clarify';
  else if (b.reqs.length || b.input.lines.length) status = 'estimating';
  else status = 'draft';
  return { status, preview: result, release, hash, meta: b.meta, applied: b.applied && { coverage: b.applied.coverage, addons: b.applied.addons }, build: b };
}

// ---------- Giá sơ bộ theo web mẫu + phát sinh ----------
// Tính giá cho một tập yêu cầu giả định (không ghi CSDL). autoPackage=true: luôn chọn gói rẻ nhất phù hợp.
async function simulatePrice(pid, b, reqs, { autoPackage = false } = {}) {
  const cat = catalog(); const pkgData = pkgDataWith(b.input.policy);
  const manual = (await all("SELECT * FROM estimate_lines WHERE project_id=? AND source='manual'", pid))
    .map((l) => ({ id: l.id, code: l.code, title: l.title, group: l.grp, role: l.role, unit: l.unit, qty: l.qty, o: l.o, m: l.m, p: l.p, source: 'manual', billing_override: l.billing_override, include: !!l.include }));
  // Chưa chọn tính năng nào → không tính đầu việc nền (giống giá chính thức = 0), tránh giá gốc ảo và "−12 tr" ở mọi mục
  let lines = [...(reqs.some((r) => r.decision === 'include') ? buildAutoLines(cat, reqs) : []), ...manual];
  const common = { rates: b.input.rates, policy: b.input.policy, external: b.input.external, risks: b.input.risks };
  const mode = b.input.mode;
  let code = mode === 'package' && !autoPackage ? b.pricing.package_code : null;
  const hint = complexityHint(b.pricing, reqs);
  const valuation = mode === 'package'
    ? customProjectValuation(cat, pkgData, { requirements: reqs, lines, ...common, priceHint: hint })
    : null;
  if (mode === 'package' && !code && (reqs.some((r) => r.decision === 'include') || valuation)) code = recommendPackages(cat, pkgData, { requirements: reqs, lines, ...common, priceHint: hint }).best?.code;
  let pkg = null; let addons = [];
  if (mode === 'package' && code) {
    const ctx = findPackage(pkgData, code);
    const fit = resolvePackageFit(cat, pkgData, ctx, { requirements: reqs, lines, priceHint: hint, valuation });
    lines = fit.applied.lines; addons = fit.applied.addons;
    const chosen = !autoPackage && b.pricing.package_code === code && b.pricing.package_price != null && b.pricing.package_price !== '';
    pkg = {
      code, name: ctx.pkg.name, price: chosen ? Number(b.pricing.package_price) : fit.price,
      price_min: ctx.pkg.price.min, price_max: ctx.pkg.price.max,
      renewal_per_year: ctx.pkg.renewal_per_year, project_custom: !chosen && fit.project_custom,
    };
  }
  const r = computeQuote({ mode, ...common, lines, package: pkg, addons: [...addons, ...(b.pricing.extra_addons || [])], recurring: [], discount_pct: b.input.discount_pct, risk_override: b.input.risk_override });
  return { price: Number(r.price_net ?? 0), package: code, package_name: pkg?.name || null, extras_sell: Number(r.extras_sell ?? 0), ok: r.ok !== false };
}

const ZERO_MAX_PROJECT_PRICE = 25000000; // Dự án >= 25 triệu hoặc có phân hệ lập trình riêng / Enterprise → không áp dụng dòng ZERO

async function zeroDisallowedReason(pid, priceNet, cx) {
  const manual = await all("SELECT id FROM estimate_lines WHERE project_id=? AND source='manual' AND include=1", pid);
  if (manual.length > 0) {
    return `Dự án có ${manual.length} phân hệ lập trình riêng theo yêu cầu — chỉ áp dụng dòng HERO, không dùng gói ZERO dựng sẵn.`;
  }
  if (cx?.enterprise) {
    return 'Dự án quy mô Enterprise — chỉ áp dụng dòng HERO / may đo riêng, không dùng gói ZERO.';
  }
  if (Number(priceNet || 0) >= ZERO_MAX_PROJECT_PRICE) {
    return `Dự án quy mô từ ${(ZERO_MAX_PROJECT_PRICE / 1e6).toLocaleString('vi-VN')} triệu trở lên — chỉ áp dụng dòng HERO (may đo), không dùng gói ZERO.`;
  }
  return null;
}

// Hai phương án để sale đưa khách chọn (tránh bị cho là ép giá):
//  - "Giống web mẫu": giữ mức may đo theo bảng đo lường;  - "Tiết kiệm": đủ tính năng, giao diện mẫu dựng sẵn (bỏ mức may đo).
//  - Dự án có phân hệ lập trình riêng / Enterprise / >= 25 tr → ẩn hoàn toàn phương án ZERO.
async function designOptions(pid, b, current) {
  const cx = refreshAssessment(b.pricing.complexity);
  const dl = current.find((r) => r.feature === 'DESIGN_LEVEL');
  if (!dl) return null;
  const level = Number(dl.quantity || cx?.level || 3);
  const set = (decision) => current.map((r) => (r.feature === 'DESIGN_LEVEL' ? { ...r, decision, quantity: level } : r));
  const m = await simulatePrice(pid, b, set('include'), { autoPackage: true });
  const noZero = await zeroDisallowedReason(pid, m.price, cx);
  if (noZero) return null;
  const e = await simulatePrice(pid, b, set('exclude'), { autoPackage: true });
  // Chỉ hiện phương án Tiết kiệm khi thực sự là gói ZERO, rẻ hơn May đo, và không phải ghép quá nhiều công lập trình ngoài gói lên gói ZERO
  if (!/^ZERO\b/i.test(e.package || '') || e.price >= m.price || (e.extras_sell > 0 && e.price > 10000000)) return null;
  return { mode: dl.decision === 'include' ? 'match' : 'economy', level, match: { price: m.price, package: m.package, package_name: m.package_name }, economy: { price: e.price, package: e.package, package_name: e.package_name } };
}

// Đề xuất vừa ngân sách khách (giá trước VAT ≤ target). Thứ tự ưu tiên giữ quyền lợi cho khách:
//  A. giữ đủ tính năng — hạ mức thiết kế / "Tiết kiệm" / giảm giá trong hạn mức sale;
//  B. theo bậc gói: với mỗi gói, bỏ CẢ NHÓM tính năng gói đó không có (bỏ lẻ từng mục thường không giảm giá vì
//     nhiều mục cùng cần một gói), giảm số sản phẩm / bài viết về sức chứa gói, rồi thêm lại mục nào còn vừa;
//     chọn phương án bỏ ít nhất;
//  C. không cách nào vừa → phương án thấp nhất và số tiền còn vượt.
const KEEP_FEATURES = new Set(['PAGES', 'DATA_PRODUCTS', 'DATA_POSTS', 'HOSTING_STORAGE', 'DESIGN_LEVEL']);
const CAP_QTY = ['DATA_PRODUCTS', 'DATA_POSTS']; // vượt sức chứa gói thì đề xuất giảm về đúng sức chứa
async function planForBudget(pid, b, current, target) {
  const cat = catalog(); const pk = pkgDataWith(b.input.policy);
  const title = (code) => cat.features.find((f) => f.code === code)?.title || code;
  const maxDisc = Number(b.input.policy?.sales_max_discount_pct ?? 0);
  const discountFor = (price) => { if (price <= target) return 0; const d = Math.ceil((1 - target / price) * 100); return d <= maxDisc ? d : null; };
  const dl = current.find((r) => r.feature === 'DESIGN_LEVEL');
  const curLevel = dl?.decision === 'include' ? Number(dl.quantity || 1) : 0;
  const withDesign = (reqs, lv) => reqs.map((r) => (r.feature === 'DESIGN_LEVEL' ? { ...r, decision: lv ? 'include' : 'exclude', quantity: lv || r.quantity } : r));
  const sim = async (reqs) => simulatePrice(pid, b, reqs, { autoPackage: true });
  const designLabel = (lv) => (!dl ? '' : lv ? `giao diện M${lv}` : 'giao diện mẫu dựng sẵn'); // hồ sơ không có phần làm giống web mẫu thì không ghi
  const plans = [];

  const cxNow = refreshAssessment(b.pricing.complexity);
  const curSim = await sim(current);
  const noZero = !!(await zeroDisallowedReason(pid, curSim.price, cxNow));
  const minLv = noZero && dl ? 1 : 0;

  // A: giữ đủ tính năng
  if (dl) {
    for (let lv = curLevel; lv >= minLv; lv--) {
      const s = await sim(withDesign(current, lv));
      const d = discountFor(s.price);
      if (d === null || (lv === curLevel && d === 0)) continue;
      plans.push({ kind: 'design', label: `Giữ đủ tính năng, ${designLabel(lv)}${lv ? '' : ' (Tiết kiệm)'}${d ? ` + giảm ${d}%` : ''}`, price: Math.round(s.price * (1 - d / 100)), package: s.package, removed: [], reduced: [], fits: true, apply: { level: lv, exclude: [], set_qty: {}, discount_pct: d } });
      break;
    }
  } else {
    const s = curSim; const d = discountFor(s.price);
    if (d) plans.push({ kind: 'discount', label: `Giữ nguyên phạm vi + giảm ${d}%`, price: Math.round(s.price * (1 - d / 100)), package: s.package, removed: [], reduced: [], fits: true, apply: { level: 0, exclude: [], set_qty: {}, discount_pct: d } });
  }
  if (plans.length) return { target, plans }; // giữ được đủ tính năng thì không cần bỏ gì

  // B: theo bậc gói
  const removable = current.filter((r) => r.decision === 'include' && r.feature && !KEEP_FEATURES.has(r.feature));
  const cands = []; const seen = new Set(); let cheapest = null;
  const lvChoices = noZero ? (curLevel ? [curLevel, 1] : [1]) : (curLevel ? [curLevel, 0] : [0]);
  for (const lv of [...new Set(lvChoices)]) {
    for (const ctx of packageList(pk)) {
      if (noZero && ctx.line.id === 'WEB_ZERO') continue;
      const cov = (r) => { const f = featureByCode(cat, r.feature); return f ? coverage(cat, pk, ctx, f, Number(r.quantity ?? f.default_qty ?? 1)) : null; };
      const removed = removable.filter((r) => cov(r)?.status === 'not_included').map((r) => r.feature);
      const reduced = [];
      for (const code of CAP_QTY) {
        const r = current.find((x) => x.feature === code && x.decision === 'include');
        const c = r && cov(r);
        if (c?.status === 'paid_addon' && Number.isFinite(c.capacity) && c.capacity < Number(r.quantity)) reduced.push({ code, title: title(code), from: Number(r.quantity), to: c.capacity });
      }
      const key = `${lv}|${removed.slice().sort().join(',')}|${reduced.map((x) => x.code + x.to).join(',')}`;
      if (seen.has(key)) continue; seen.add(key);
      const build = (rem, red) => withDesign(current, lv).map((r) => (rem.includes(r.feature) ? { ...r, decision: 'exclude' } : red.find((x) => x.code === r.feature) ? { ...r, quantity: red.find((x) => x.code === r.feature).to } : r));
      let rem = [...removed]; const red = [...reduced];
      let s = await sim(build(rem, red));
      if (!cheapest || s.price < cheapest.price) cheapest = { lv, removed: [...rem], reduced: [...red], price: s.price, package: s.package };
      if (s.package !== ctx.pkg.code) continue; // sức chứa đã giảm theo gói này nhưng hệ thống chọn gói khác → phương án của gói kia sẽ được xét riêng
      let d = discountFor(s.price);
      if (d === null) continue;
      // thêm lại mục đã bỏ nếu vẫn vừa (giá ngoài gói / nâng gói vẫn trong ngân sách)
      for (const code of [...rem]) {
        const t = await sim(build(rem.filter((x) => x !== code), red));
        const d2 = discountFor(t.price);
        if (d2 !== null) { rem = rem.filter((x) => x !== code); s = t; d = d2; }
      }
      // mức mất mát cho khách: mỗi tính năng bỏ = 1; giảm số lượng tính theo phần bị cắt (cắt hết ≈ 1,5 tính năng); hạ mức thiết kế = 0,5
      const loss = rem.length + red.reduce((n, x) => n + 1.5 * (1 - x.to / x.from), 0) + (lv < curLevel ? 0.5 : 0);
      cands.push({ lv, removed: rem, reduced: red, price: s.price, d, package: s.package, loss });
    }
  }
  const describe = async (c, fits) => {
    // tiết kiệm của từng mục bỏ (so với thêm riêng mục đó lại)
    const base = withDesign(current, c.lv).map((r) => (c.removed.includes(r.feature) ? { ...r, decision: 'exclude' } : c.reduced.find((x) => x.code === r.feature) ? { ...r, quantity: c.reduced.find((x) => x.code === r.feature).to } : r));
    const removed = [];
    for (const code of c.removed) { const t = await sim(base.map((r) => (r.feature === code ? { ...r, decision: 'include' } : r))); removed.push({ code, title: title(code), saving: Math.max(0, t.price - c.price) }); }
    const parts = [];
    if (c.removed.length) parts.push(`bỏ ${c.removed.length} tính năng`);
    if (c.reduced.length) parts.push(c.reduced.map((x) => `${x.title.toLowerCase()} ${x.from.toLocaleString('vi-VN')} → ${x.to.toLocaleString('vi-VN')}`).join(', '));
    const label = `${fits ? '' : 'Thấp nhất có thể: '}Gói ${c.package}${[designLabel(c.lv), parts.join('; ')].filter(Boolean).map((x) => ', ' + x).join('')}${c.d ? ` + giảm ${c.d}%` : ''}`;
    return { kind: 'package', label, price: Math.round(c.price * (1 - (c.d || 0) / 100)), package: c.package, removed, reduced: c.reduced, fits,
      apply: { level: c.lv, exclude: c.removed, set_qty: Object.fromEntries(c.reduced.map((x) => [x.code, x.to])), discount_pct: c.d || 0 } };
  };
  // mất mát ít nhất (tính năng + số lượng + mức thiết kế) → giá gần ngân sách nhất (giữ nhiều giá trị nhất)
  cands.sort((a, b2) => a.loss - b2.loss || b2.price - a.price);
  const best = cands[0];
  if (best) {
    plans.push(await describe(best, true));
    const isZero = (c) => /^ZERO/.test(c.package || '');
    const alt = cands.find((c) => c !== best && c.package !== best.package && c.loss <= best.loss + 1.5);
    if (alt) plans.push(await describe(alt, true));
    // luôn có một phương án gói ZERO (rẻ nhất, giao diện dựng sẵn) nếu vừa ngân sách
    const zero = !isZero(best) && !(alt && isZero(alt)) ? cands.find((c) => isZero(c)) : null;
    if (zero) plans.push(await describe(zero, true));
    return { target, plans };
  }
  if (cheapest) plans.push(await describe(cheapest, false));
  return { target, plans };
}

// Áp dụng phương án vừa ngân sách: đặt mức thiết kế (0 = Tiết kiệm), bỏ các tính năng đã chọn, bỏ gói chọn tay
app.post('/api/projects/:id/apply-plan', h(async (req, res) => {
  need(req, 'requirement.decide');
  const pid = Number(req.params.id);
  const level = Number(req.body.level || 0);
  const exclude = Array.isArray(req.body.exclude) ? req.body.exclude.filter((x) => typeof x === 'string' && !KEEP_FEATURES.has(x)) : [];
  if (!(level >= 0 && level <= 8)) throw new HttpError(400, 'Mức thiết kế không hợp lệ');
  await tx(async () => {
    const p = await projectOr404(pid, 'pricing_json');
    const pricing = JSON.parse(p.pricing_json || '{}');
    const dl = await one("SELECT * FROM requirements WHERE project_id=? AND feature='DESIGN_LEVEL'", pid);
    if (dl) await run("UPDATE requirements SET decision=?, quantity=?, updated_at=datetime('now') WHERE id=?", level ? 'include' : 'exclude', level || dl.quantity, dl.id);
    const setQty = req.body.set_qty && typeof req.body.set_qty === 'object' ? req.body.set_qty : {};
    for (const [f, q] of Object.entries(setQty)) {
      if (!CAP_QTY.includes(f) || !(Number(q) >= 0)) continue;
      await run("UPDATE requirements SET quantity=?, source_kind='client', updated_at=datetime('now') WHERE project_id=? AND feature=?", Number(q), pid, f);
    }
    for (const f of exclude) {
      const r = await one("SELECT id FROM requirements WHERE project_id=? AND feature=? AND decision='include'", pid, f);
      if (r) { await run("UPDATE requirements SET decision='exclude', updated_at=datetime('now') WHERE id=?", r.id); await run("UPDATE questions SET status='dropped' WHERE requirement_id=? AND status='open'", r.id); }
    }
    pricing.package_code = null; pricing.package_price = null;
    const disc = Number(req.body.discount_pct || 0);
    if (disc > 0) pricing.discount_pct = disc;
    await run("UPDATE projects SET pricing_json=?, rev=rev+1, updated_at=datetime('now') WHERE id=?", JSON.stringify(pricing), pid);
    await audit({ project_id: pid, entity: 'project', entity_id: pid, user_id: req.user.id, action: 'apply_budget_plan', after: { level, exclude, set_qty: req.body.set_qty || null, discount_pct: disc || null } });
    await syncAutoLines(pid);
  });
  res.json({ ok: true });
}));

// Sale chỉnh một tiêu chí đo lường (vd. sitemap không đọc được hoặc chỉnh tiêu chí độ phức tạp tài liệu). band=null → quay về số đo tự động.
app.post('/api/projects/:id/measure', h(async (req, res) => {
  need(req, 'requirement.decide');
  const pid = Number(req.params.id);
  const band = req.body.band === null || req.body.band === '' || req.body.band === undefined ? null : Number(req.body.band);
  let out;
  await tx(async () => {
    const p = await projectOr404(pid, 'pricing_json');
    const pricing = JSON.parse(p.pricing_json || '{}');
    const c = pricing.complexity;
    if (!c?.measured) throw new HttpError(409, 'Hồ sơ đo theo cách cũ — bấm "Quét lại" để đo theo bảng tiêu chí mới.');
    const isFile = c.source === 'file';
    const activeRubric = isFile ? FILE_RUBRIC : RUBRIC;
    const assessFn = isFile ? assessFileComplexity : assessComplexity;
    const rub = activeRubric.find((r) => r.key === req.body.key);
    if (!rub) throw new HttpError(400, 'Tiêu chí không hợp lệ');
    if (band !== null && !(Number.isInteger(band) && band >= 0 && band < rub.bands.length)) throw new HttpError(400, 'Mức không hợp lệ');

    const overrides = { ...(c.overrides || {}) };
    const before = overrides[rub.key] ?? null;
    if (band === null || band === assessFn(c.measured, {}).rows.find((r) => r.key === rub.key).auto_band) delete overrides[rub.key];
    else overrides[rub.key] = band;
    const a = assessFn(c.measured, overrides);
    pricing.complexity = { ...c, ...a, overrides };
    if (isFile) {
      pricing.file_complexity = pricing.complexity;
      if (c.file_id) {
        const fRow = await one('SELECT analysis_json FROM project_files WHERE id=? AND project_id=?', Number(c.file_id), pid);
        if (fRow?.analysis_json) {
          const fa = JSON.parse(fRow.analysis_json);
          fa.complexity = pricing.complexity;
          await run('UPDATE project_files SET analysis_json=? WHERE id=?', JSON.stringify(fa), Number(c.file_id));
        }
      }
    }
    // chỉnh số đo là sửa ĐÁNH GIÁ web mẫu / tài liệu, không phải phát sinh → giá gốc theo mức mới
    if (pricing.baseline?.features && 'DESIGN_LEVEL' in pricing.baseline.features && !pricing.baseline.manual) pricing.baseline.features.DESIGN_LEVEL = a.level;
    await run("UPDATE projects SET pricing_json=?, rev=rev+1, updated_at=datetime('now') WHERE id=?", JSON.stringify(pricing), pid);
    const dl = await one("SELECT * FROM requirements WHERE project_id=? AND feature='DESIGN_LEVEL'", pid);
    if (dl) await run("UPDATE requirements SET quantity=?, source_kind='inferred', updated_at=datetime('now') WHERE id=?", a.level, dl.id);
    await audit({ project_id: pid, entity: 'project', entity_id: pid, user_id: req.user.id, action: 'measure_override', before: { [rub.key]: before }, after: { [rub.key]: overrides[rub.key] ?? null, level: a.level, score: a.score } });
    out = { level: a.level, score: a.score };
  });
  res.json({ ok: true, ...out });
}));

const QTY_FEATURES = new Set(['PAGES', 'DATA_PRODUCTS', 'DATA_POSTS', 'HOSTING_STORAGE', 'DESIGN_LEVEL']);
app.get('/api/projects/:id/quick', h(async (req, res) => {
  const pid = Number(req.params.id);
  const b = await buildInput(pid);
  const cat = catalog();
  const title = (code) => cat.features.find((f) => f.code === code)?.title || code;
  let baseline = b.pricing.baseline || null;
  if (!baseline) { // hồ sơ tạo trước khi có tính năng này: dựng lại từ dẫn chứng quét
    const run1 = await one("SELECT url FROM analysis_runs WHERE project_id=? AND status='done' ORDER BY id LIMIT 1", pid);
    if (run1) baseline = await captureBaseline(pid, run1.url);
  }
  const current = b.reqs.map((r) => ({ ...r }));
  const cur = await simulatePrice(pid, b, current);
  let base = null; const changes = [];
  if (baseline) {
    const bf = baseline.features || {};
    // giữ nguồn của từng mục (thấy trên web mẫu / sale thêm) để giá gốc và giá hiện tại tính cùng một cách
    const srcOf = Object.fromEntries(b.reqs.filter((r) => r.feature).map((r) => [r.feature, r.source_kind]));
    const baseReqs = Object.entries(bf).map(([feature, quantity], i) => ({ id: -1 - i, feature, decision: 'include', quantity, source_kind: srcOf[feature] }));
    base = await simulatePrice(pid, b, baseReqs, { autoPackage: true });
    const now = Object.fromEntries(current.filter((r) => r.decision === 'include' && r.feature).map((r) => [r.feature, r.quantity]));
    for (const [f, q] of Object.entries(now)) {
      if (!(f in bf)) changes.push({ code: f, title: title(f), kind: 'added', to: q });
      else if (QTY_FEATURES.has(f) && Number(q) !== Number(bf[f])) changes.push({ code: f, title: title(f), kind: 'qty', from: bf[f], to: q });
    }
    for (const f of Object.keys(bf)) if (!(f in now)) changes.push({ code: f, title: title(f), kind: 'removed', from: bf[f] });
  }
  // Giá thay đổi nếu bật/tắt riêng từng tính năng (so với lựa chọn hiện tại)
  const marginal = {};
  for (const f of cat.features) {
    if (QTY_FEATURES.has(f.code) || ['DESIGN_LEVEL', 'REVIEW_ROUNDS'].includes(f.code)) continue;
    const ex = current.find((r) => r.feature === f.code);
    const on = ex?.decision === 'include';
    const alt = on ? current.map((r) => (r.feature === f.code ? { ...r, decision: 'exclude' } : r))
      : ex ? current.map((r) => (r.feature === f.code ? { ...r, decision: 'include', quantity: r.quantity ?? f.default_qty ?? 1 } : r))
        : [...current, { id: -999, feature: f.code, decision: 'include', quantity: f.default_qty ?? 1 }];
    const sim = await simulatePrice(pid, b, alt);
    marginal[f.code] = { delta: sim.price - cur.price, package: sim.package };
  }
  const options = await designOptions(pid, b, current);
  const officialNow = Number((await projectState(pid)).preview.price_net ?? 0);
  const cxRefreshed = refreshAssessment(b.pricing.complexity);
  const zeroDisallowed = await zeroDisallowedReason(pid, officialNow, cxRefreshed);
  // Gói chọn tay khác gói đề xuất → tách riêng khỏi "phát sinh theo tính năng"
  let packageChoice = null;
  if (b.pricing.package_code) {
    const auto = await simulatePrice(pid, b, current, { autoPackage: true });
    if (auto.package && auto.package !== b.pricing.package_code) packageChoice = { manual: b.pricing.package_code, auto: auto.package, auto_price: auto.price, diff: officialNow - auto.price };
  }
  const vatPct = Number(b.input.policy?.vat_pct ?? 8);
  const budgetPlan = b.p.budget && officialNow * (1 + vatPct / 100) > Number(b.p.budget) ? await planForBudget(pid, b, current, Math.floor(Number(b.p.budget) / (1 + vatPct / 100))) : null;
  res.json({
    options, zero_disallowed: zeroDisallowed, volumes: b.pricing.volumes || null, mbws: b.pricing.mbws || null, budget: b.p.budget ?? null, package_choice: packageChoice, budget_plan: budgetPlan,
    baseline: baseline ? { ...baseline, price: base.price, package: base.package, package_name: base.package_name, count: Object.keys(baseline.features || {}).filter((f) => !QTY_FEATURES.has(f)).length } : null,
    complexity: cxRefreshed,
    design_level: Number(b.reqs.find((r) => r.feature === 'DESIGN_LEVEL' && r.decision === 'include')?.quantity || 0) || null,
    current: { price: officialNow, package: cur.package },
    extra: base ? officialNow - base.price : null,
    changes, marginal,
  });
}));

app.post('/api/projects/:id/baseline', h(async (req, res) => {
  need(req, 'pricing.edit');
  const pid = Number(req.params.id);
  const p = await projectOr404(pid, 'pricing_json');
  const pricing = JSON.parse(p.pricing_json || '{}');
  const features = Object.fromEntries((await all("SELECT feature, quantity FROM requirements WHERE project_id=? AND decision='include' AND feature IS NOT NULL", pid)).map((r) => [r.feature, r.quantity ?? 1]));
  pricing.baseline = { features, domain: pricing.baseline?.domain || null, captured_at: new Date().toISOString(), manual: true };
  await run("UPDATE projects SET pricing_json=?, rev=rev+1, updated_at=datetime('now') WHERE id=?", JSON.stringify(pricing), pid);
  await audit({ project_id: pid, entity: 'project', entity_id: pid, user_id: req.user.id, action: 'set_baseline', after: features });
  res.json({ ok: true });
}));

app.get('/api/projects/:id/recommend', h(async (req, res) => {
  const pid = Number(req.params.id);
  const b = await buildInput(pid);
  const reqs = b.reqs;
  let lines = (await all('SELECT * FROM estimate_lines WHERE project_id=?', pid)).map((l) => ({ ...l, group: l.grp, include: !!l.include }));
  if (!lines.some((l) => l.source === 'auto') && reqs.some((r) => r.decision === 'include')) {
    lines = [...buildAutoLines(catalog(), reqs), ...lines]; // chưa sinh dự toán thì dùng định mức chuẩn để so sánh
  }
  const pk = pkgDataWith(b.input.policy);
  const common = { lines, rates: b.input.rates, policy: b.input.policy, external: b.input.external, risks: b.input.risks };
  const rec = recommendPackages(catalog(), pk, { requirements: reqs, ...common, priceHint: complexityHint(b.pricing, reqs) });
  const cx = refreshAssessment(b.pricing.complexity);
  const noZero = await zeroDisallowedReason(pid, rec.best?.price_list, cx);
  if (noZero) {
    rec.zero_hidden_reason = noZero;
    rec.economy = [];
    const zeros = rec.ranked.filter((x) => x.line === 'WEB_ZERO');
    if (zeros.length) {
      rec.ranked = rec.ranked.filter((x) => x.line !== 'WEB_ZERO');
      rec.ineligible = [...rec.ineligible, ...zeros.map((x) => ({ ...x, eligible: false, blocker: noZero }))];
      rec.best = rec.ranked[0] || null;
    }
  } else {
    // Có phần "giống web mẫu" (chỉ dòng HERO) → kèm các gói ZERO cho phương án Tiết kiệm (giao diện dựng sẵn) để sale đưa khách so sánh
    const dl = reqs.find((r) => r.feature === 'DESIGN_LEVEL' && r.decision === 'include');
    if (dl) {
      const eco = reqs.map((r) => (r === dl ? { ...r, decision: 'exclude' } : r));
      const ecoLines = buildAutoLines(catalog(), eco);
      rec.economy = recommendPackages(catalog(), pk, { requirements: eco, ...common, lines: ecoLines, priceHint: null }).ranked.filter((x) => x.line === 'WEB_ZERO');
    }
  }
  res.json(rec);
}));

// ---------- Phiên bản, duyệt, xuất ----------
const sha = (o) => crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex');

app.post('/api/projects/:id/versions', h(async (req, res) => {
  need(req, 'version.create');
  const pid = Number(req.params.id);
  const st = await projectState(pid);
  const b = st.build;
  const latest = await one('SELECT * FROM quote_versions WHERE project_id=? ORDER BY version DESC LIMIT 1', pid);
  if (latest && latest.input_hash === st.hash && latest.status !== 'rejected') return res.json({ id: latest.id, reused: true }); // chống tạo trùng khi bấm/gửi lại
  const id = await tx(async () => {
    const version = (latest?.version || 0) + 1;
    const validUntil = new Date(Date.now() + Number(b.pricing.valid_days || 30) * 86400000).toISOString().slice(0, 10);
    const snapshot = {
      project: pick(b.p, ['id', 'code', 'name', 'customer_name', 'customer_contact', 'project_type', 'site_kind', 'brief']),
      pricing: b.pricing, input: b.input, meta: b.meta,
      requirements: b.reqs.map((r) => pick(r, ['id', 'code', 'feature', 'title', 'source_kind', 'decision', 'quantity', 'unit', 'acceptance', 'evidence_codes'])),
      questions: await all('SELECT code, text, blocking, status, answer, requirement_id FROM questions WHERE project_id=?', pid),
      exclusions_standard: catalog().standard_exclusions,
      release_checks: st.release,
    };
    const r = await run(`INSERT INTO quote_versions (project_id, version, status, quote_code, valid_until, payment_terms, snapshot_json, result_json, input_hash, created_by) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      pid, version, 'draft', `BG-${b.p.code}-V${version}`, validUntil, b.pricing.payment_terms || '', JSON.stringify(snapshot), JSON.stringify(st.preview), st.hash, req.user.id);
    await audit({ project_id: pid, entity: 'quote_version', entity_id: Number(r.lastInsertRowid), user_id: req.user.id, action: 'create', after: { version, price_net: st.preview.price_net } });
    return Number(r.lastInsertRowid);
  });
  res.json({ id });
}));

async function getVersion(id) {
  const v = await one('SELECT v.*, c.name created_by_name, a.name approved_by_name, s.name submitted_by_name FROM quote_versions v LEFT JOIN users c ON c.id=v.created_by LEFT JOIN users a ON a.id=v.approved_by LEFT JOIN users s ON s.id=v.submitted_by WHERE v.id=?', id);
  if (!v) throw new HttpError(404, 'Không có phiên bản');
  return { ...v, snapshot: JSON.parse(v.snapshot_json), result: JSON.parse(v.result_json), snapshot_json: undefined, result_json: undefined };
}
app.get('/api/versions/:id', h(async (req, res) => res.json(await getVersion(Number(req.params.id)))));

app.delete('/api/versions/:id', h(async (req, res) => {
  need(req, 'version.create');
  const vid = Number(req.params.id);
  const v = await one('SELECT id, project_id, version, quote_code, status FROM quote_versions WHERE id=?', vid);
  if (!v) throw new HttpError(404, 'Không tìm thấy phiên bản báo giá');
  if (!['draft', 'rejected'].includes(v.status)) throw new HttpError(409, 'Chỉ được xóa phiên bản Nháp hoặc đã Từ chối (bản Chờ duyệt / Đã duyệt cần giữ lịch sử)');
  await tx(async () => {
    await run('UPDATE actuals SET quote_version_id=NULL WHERE quote_version_id=?', vid);
    await run('DELETE FROM quote_versions WHERE id=?', vid);
    await audit({ project_id: v.project_id, entity: 'quote_version', entity_id: vid, user_id: req.user.id, action: 'delete', before: v });
  });
  res.json({ ok: true, deleted: vid });
}));

app.post('/api/versions/:id/:action(submit|approve|reject)', h(async (req, res) => {
  const v = await getVersion(Number(req.params.id));
  const action = req.params.action;
  const st = await projectState(v.project_id);
  if (action === 'submit') {
    need(req, 'version.create');
    if (v.status !== 'draft') throw new HttpError(409, 'Chỉ gửi duyệt bản nháp');
    if (st.hash !== v.input_hash) throw new HttpError(409, 'Dữ liệu hồ sơ đã đổi sau khi tạo phiên bản — tạo phiên bản mới.');
    const errors = v.snapshot.release_checks.filter((c) => c.level === 'error');
    if (errors.length) throw new HttpError(422, 'Chưa đạt điều kiện phát hành', { checks: errors });
    await run("UPDATE quote_versions SET status='pending', submitted_by=?, submitted_at=datetime('now') WHERE id=? AND status='draft'", req.user.id, v.id);
  } else {
    need(req, 'version.approve');
    if (v.status !== 'pending') throw new HttpError(409, 'Chỉ duyệt/từ chối bản đang chờ duyệt');
    if (action === 'approve') {
      if (st.hash !== v.input_hash) throw new HttpError(409, 'Dữ liệu hồ sơ đã đổi sau khi gửi duyệt — cần tạo phiên bản mới.');
      if (v.snapshot.release_checks.some((c) => c.level === 'error')) throw new HttpError(422, 'Phiên bản còn lỗi chặn');
      if (v.submitted_by === req.user.id && req.user.role !== 'admin') throw new HttpError(403, 'Người gửi duyệt không tự duyệt bản của mình');
      await run("UPDATE quote_versions SET status='approved', approved_by=?, approved_at=datetime('now'), review_note=? WHERE id=? AND status='pending'", req.user.id, req.body.note || null, v.id);
    } else {
      if (!req.body.note) throw new HttpError(400, 'Từ chối cần ghi lý do');
      await run("UPDATE quote_versions SET status='rejected', approved_by=?, approved_at=datetime('now'), review_note=? WHERE id=? AND status='pending'", req.user.id, req.body.note, v.id);
    }
  }
  await audit({ project_id: v.project_id, entity: 'quote_version', entity_id: v.id, user_id: req.user.id, action, reason: req.body.note });
  res.json({ ok: true });
}));

// Bản gửi khách: chỉ bản đã duyệt; không chứa chi phí nội bộ, biên lợi nhuận hay đơn giá nhân sự.
app.get('/quote/project/:pid', h(async (req, res) => {
  const pid = Number(req.params.pid);
  const st = await projectState(pid);
  const b = st.build;
  const r = st.preview;
  const fatal = (r.checks || []).filter((c) => c.level === 'error');
  if (!b.reqs.some((x) => x.decision === 'include')) throw new HttpError(400, 'Chưa chọn tính năng nào để báo giá.');
  if (fatal.length) throw new HttpError(422, 'Không in được báo giá: ' + fatal.map((c) => c.message).join(' | '));
  const validDays = Number(b.pricing.valid_days || 30);
  const v = {
    quote_code: `BG-${b.p.code}`, version: 'sơ bộ', created_at: new Date().toISOString().slice(0, 10),
    valid_until: new Date(Date.now() + validDays * 86400000).toISOString().slice(0, 10), payment_terms: b.pricing.payment_terms || '',
    snapshot: { project: b.p, pricing: b.pricing, input: b.input, requirements: b.reqs, exclusions_standard: catalog().standard_exclusions }, result: r,
  };
  const opt = await designOptions(pid, b, b.reqs.map((x) => ({ ...x })));
  await audit({ project_id: pid, entity: 'quick_quote', entity_id: pid, action: 'print', after: { price_net: r.price_net, package: b.input.package?.code } });
  res.type('html').send(renderCustomerQuote(v, { preliminary: true, economy: opt && opt.mode === 'match' && opt.economy.price < opt.match.price ? opt.economy : null }));
}));

app.get('/quote/:id', h(async (req, res) => {
  const v = await getVersion(Number(req.params.id));
  if (v.status !== 'approved' && req.query.preview !== '1') throw new HttpError(403, 'Chỉ xuất bản cho khách từ phiên bản đã duyệt.');
  res.type('html').send(renderCustomerQuote(v, { draft: v.status !== 'approved' }));
}));
app.get('/quote/:id/pdf', h(async (req, res) => {
  const v = await getVersion(Number(req.params.id));
  if (v.status !== 'approved') throw new HttpError(403, 'Chỉ xuất PDF từ phiên bản đã duyệt.');
  const { launchChromium } = await import('./crawler/browser.js');
  const browser = await launchChromium();
  try {
    const page = await browser.newPage();
    await page.route('**/*', (r) => (r.request().url().startsWith('data:') ? r.continue() : r.abort())); // không tải tài nguyên ngoài
    await page.setContent(renderCustomerQuote(v, { draft: false }), { waitUntil: 'load' });
    const pdf = await page.pdf({ format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '12mm', right: '12mm' } });
    res.type('pdf').set('Content-Disposition', `attachment; filename="${v.quote_code}.pdf"`).send(pdf);
  } finally { await browser.close(); }
}));

// ---------- Sau bàn giao & hiệu chỉnh ----------
app.post('/api/projects/:id/actuals', h(async (req, res) => {
  need(req, 'actuals.edit');
  const pid = Number(req.params.id);
  const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
  await tx(async () => {
    await run('DELETE FROM actuals WHERE project_id=?', pid);
    for (const r of rows) {
      if (!r.title) continue;
      await run('INSERT INTO actuals (project_id, quote_version_id, code, title, grp, hours_estimated, hours_actual, scope, cause, note) VALUES (?,?,?,?,?,?,?,?,?,?)',
        pid, req.body.quote_version_id || null, r.code || null, r.title, r.grp || null, Number(r.hours_estimated || 0), Number(r.hours_actual || 0), ['original', 'change', 'bugfix', 'rework'].includes(r.scope) ? r.scope : 'original', r.cause || null, r.note || null);
    }
    await audit({ project_id: pid, entity: 'actuals', entity_id: pid, user_id: req.user.id, action: 'save', after: { rows: rows.length } });
  });
  res.json({ ok: true });
}));

app.get('/api/metrics', h(async (req, res) => {
  const projects = await all(`SELECT p.id, p.code, p.name, SUM(CASE WHEN a.scope='original' THEN a.hours_estimated ELSE 0 END) est,
      SUM(CASE WHEN a.scope IN ('original','bugfix','rework') THEN a.hours_actual ELSE 0 END) act,
      SUM(CASE WHEN a.scope='change' THEN a.hours_actual ELSE 0 END) change_hours
    FROM actuals a JOIN projects p ON p.id=a.project_id WHERE p.archived_at IS NULL GROUP BY p.id, p.code, p.name HAVING SUM(CASE WHEN a.scope IN ('original','bugfix','rework') THEN a.hours_actual ELSE 0 END) > 0`);
  const sumAct = projects.reduce((s, p) => s + p.act, 0);
  const sumAbs = projects.reduce((s, p) => s + Math.abs(p.est - p.act), 0);
  const sumEst = projects.reduce((s, p) => s + p.est, 0);
  const byGroup = await all(`SELECT grp, SUM(hours_estimated) est, SUM(hours_actual) act FROM actuals WHERE scope IN ('original','bugfix','rework') GROUP BY grp`);
  res.json({
    n: projects.length,
    wape_pct: sumAct ? Math.round((sumAbs / sumAct) * 10000) / 100 : null,
    bias_pct: sumAct ? Math.round(((sumEst - sumAct) / sumAct) * 10000) / 100 : null,
    under20_pct: projects.length ? Math.round((projects.filter((p) => p.est < 0.8 * p.act).length / projects.length) * 10000) / 100 : null,
    projects, by_group: byGroup,
    note: 'Sai lệch tính trên giờ phạm vi gốc (đã tách thay đổi phạm vi). Mục tiêu thí điểm: WAPE ≤ 20% trên ≥ 30 hồ sơ đủ dữ liệu.',
  });
}));

app.get('/api/projects/:id/audit', h(async (req, res) => res.json(await all('SELECT a.*, u.name user_name FROM audit_log a LEFT JOIN users u ON u.id=a.user_id WHERE a.project_id=? ORDER BY a.id DESC LIMIT 300', Number(req.params.id)))));

app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({ error: err.message, ...(err.extra || {}) });
});
