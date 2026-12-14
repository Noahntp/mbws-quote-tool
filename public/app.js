// Giao diện công cụ báo giá Website Mắt Bão WS — Enterprise SaaS Workspace (ES Modules thuần, không cần build).
import {
  esc, ICONS, StatusBadge, Breadcrumb, SectionHeader, SummaryCard,
  EmptyState, ErrorState, LoadingSkeleton, DropdownMenu, Accordion,
  openDrawer, closeDrawer, openConfirmModal, openPromptModal, initUiInteractions,
} from './ui.js?v=20261213f';

const $app = document.getElementById('app');

const S = {
  users: [], me: null, meta: null, project: null, rec: null, quick: null,
  tab: 'overview', sub: { discovery: 'docs', pricing: 'quote', versions: 'approval' },
  briefSug: null, versionView: null, auditLog: null, auditPid: null,
  poll: null, polling: false, lastSig: null, lastRenderKey: null,
  featView: 'cat', featQuery: '', featFilter: 'all', openFeatCats: null,
  openFileScans: new Set(),
  uploadingFile: false, pickerOpenUntil: 0, fileTarget: null, uploadStatus: null,
  projFilter: 'active', projQuery: '', projCache: [], projSelected: new Set(),
  drafts: {}, // { [pid]: { name, customer_name, customer_contact, budget, brief } }
  scrollToList: false, pkgLine: null,
};

// ---------- Định dạng & tiện ích ----------
const vnd = (n) => (n == null || n === '' ? '—' : Math.round(Number(n)).toLocaleString('vi-VN') + ' ₫');
const num = (n, d = 2) => (n == null ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: d }));
const trieu = (n) => (n == null ? '—' : (Number(n) / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tr');
const money = (n) => {
  const a = Math.abs(Number(n) || 0);
  const s = a >= 1e6 ? (a / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tr' : a ? Math.round(a / 1000).toLocaleString('vi-VN') + 'k' : '0 ₫';
  return (n < 0 ? '−' : '') + s;
};
const domainLabel = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u || 'web mẫu'; } };
const normStr = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const fmtUtc = (s) => { const t = Date.parse(String(s || '').replace(' ', 'T') + 'Z'); return Number.isFinite(t) ? new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : (s || ''); };

function toast(msg, err) {
  const d = document.createElement('div');
  d.textContent = msg;
  if (err) d.className = 'err';
  document.getElementById('toast').append(d);
  setTimeout(() => d.remove(), err ? 7000 : 3200);
}

async function api(url, method = 'GET', body) {
  const r = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', 'x-user-id': String(S.me?.id || '') },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.code === 'LOGIN_REQUIRED') { boot(); throw new Error('Phiên đăng nhập đã hết, vui lòng đăng nhập lại.'); }
  if (!r.ok) {
    const extra = j.checks ? ': ' + j.checks.map((c) => c.message).join(' | ') : '';
    throw Object.assign(new Error((j.error || r.statusText || 'Lỗi máy chủ ' + r.status) + extra), { status: r.status });
  }
  return j;
}

async function apiUpload(url, formData) {
  const r = await fetch(url, { method: 'POST', headers: { 'x-user-id': String(S.me?.id || '') }, body: formData });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.code === 'LOGIN_REQUIRED') { boot(); throw new Error('Phiên đăng nhập đã hết, vui lòng đăng nhập lại.'); }
  if (!r.ok) {
    const extra = j.checks ? ': ' + j.checks.map((c) => c.message).join(' | ') : '';
    throw Object.assign(new Error((j.error || r.statusText || 'Lỗi máy chủ ' + r.status) + extra), { status: r.status });
  }
  return j;
}

const FILE_ACCEPT = '.docx,.doc,.xlsx,.xls,.csv,.tsv,.pdf,.pptx,.rtf,.txt,.md,.json,.html,.htm,.odt,.ods,.png,.jpg,.jpeg,.webp';
const can = (p) => !!S.meta?.perms?.[p];
const ROLE = { sales: 'Sales', tech: 'Kỹ thuật', pricing_manager: 'Quản lý giá', admin: 'Quản trị' };
const SRC = { observed: ['Quan sát được', 'ok'], client: ['Khách yêu cầu', 'accent'], inferred: ['Suy luận', 'warn'], unverified: ['Chưa kiểm tra được', 'err'] };
const DEC = { pending: 'Chờ quyết định', include: 'Làm', exclude: 'Bỏ', ask: 'Hỏi lại' };
const STATUS_CHIP = { draft: '', clarify: 'warn', estimating: 'info', pending: 'warn', approved: 'ok', rejected: 'err' };
const VSTATUS = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối' };
const LEVEL_NAME = { 1: 'Tối giản', 2: 'Cơ bản', 3: 'Tiêu chuẩn', 4: 'Mở rộng', 5: 'Nâng cao', 6: 'Phức tạp', 7: 'Chuyên sâu', 8: 'Cao cấp' };
const DEEP_VIA = { wp: 'lớp trang WordPress', schema: 'dữ liệu cấu trúc (schema / Open Graph)', layout: 'khối chi tiết sản phẩm', date: 'ngày đăng bài', url: 'đường dẫn', cart: 'nút mua + giá' };
const TIER_BADGE = { low: ['Cơ bản', 'ok'], medium: ['Tùy chỉnh vừa', ''], high: ['Nghiệp vụ / Tích hợp sâu', 'accent'], very_high: ['Đặc thù hệ thống', 'err'] };

const chip = (text, cls = '') => StatusBadge(text, cls, { dot: false });
const statusChip = (text, cls = '') => StatusBadge(text, cls, { dot: true });

// ---------- Khởi động & đăng nhập ----------
async function ensureLogin() {
  const st = await fetch('/auth/status').then((r) => r.json()).catch(() => ({ required: false, ok: true }));
  if (!st.required || st.ok) return true;
  $app.innerHTML = `<div class="panel" style="max-width:400px;margin:72px auto">
    <img src="/logo-matbao-ws.png" alt="Mắt Bão WS" style="height:36px;width:auto;display:block;margin-bottom:14px">
    <h1>Báo giá Website Mắt Bão WS</h1>
    <p class="muted">Nhập mật khẩu của nhóm để truy cập hệ thống báo giá.</p>
    <form id="loginForm" style="display:flex;flex-direction:column;gap:12px;margin-top:16px">
      <label class="f">Mật khẩu<input id="loginPw" type="password" placeholder="Nhập mật khẩu" autocomplete="current-password" autofocus></label>
      <button class="primary" type="submit">Đăng nhập</button>
      <p id="loginErr" class="checks" style="margin:0"></p>
    </form>
  </div>`;
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const r = await fetch('/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('loginPw').value }) });
    if (r.ok) { boot(); return; }
    document.getElementById('loginErr').innerHTML = `<span class="error">${esc((await r.json().catch(() => ({}))).error || 'Không đăng nhập được')}</span>`;
  };
  return false;
}

function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch { } }

async function loadMeta() { S.meta = await api('/api/meta'); storageBanner(); }

function storageBanner() {
  document.getElementById('storageWarn')?.remove();
  if (S.meta?.storage?.persistent !== false) return;
  const d = document.createElement('div');
  d.id = 'storageWarn'; d.className = 'storage-warn';
  d.textContent = 'Máy chủ chưa nối cơ sở dữ liệu bền vững (Postgres): hồ sơ và kết quả quét có thể bị xóa sau vài phút. Chưa dùng bản này cho báo giá thật.';
  document.querySelector('header.top')?.after(d);
}

async function boot() {
  if (!(await ensureLogin())) return;
  S.users = await fetch('/api/users').then((r) => r.json());
  const saved = Number(localStorageGet('uid')) || S.users[0]?.id;
  S.me = S.users.find((u) => u.id === saved) || S.users[0];
  const sel = document.getElementById('user');
  sel.innerHTML = S.users.map((u) => `<option value="${u.id}" ${u.id === S.me.id ? 'selected' : ''}>${esc(u.name)} — ${ROLE[u.role]}</option>`).join('');
  sel.onchange = async () => {
    S.me = S.users.find((u) => u.id === Number(sel.value));
    localStorageSet('uid', S.me.id);
    await loadMeta();
    route();
  };
  await loadMeta();
  window.addEventListener('hashchange', route);
  route();
}

// Ánh xạ route (hỗ trợ cả URL cũ như /quick, /profile, /survey, /reqs, /wbs, /price, /actuals, /log)
function resolveTabRoute(seg) {
  switch (seg) {
    case 'profile': return { tab: 'discovery', sub: ['discovery', 'docs'] };
    case 'survey': return { tab: 'discovery', sub: ['discovery', 'survey'] };
    case 'reqs': return { tab: 'discovery', sub: ['discovery', 'reqs'] };
    case 'discovery': return { tab: 'discovery' };
    case 'packages': return { tab: 'packages' };
    case 'features': return { tab: 'features' };
    case 'wbs': return { tab: 'pricing', sub: ['pricing', 'wbs'] };
    case 'price': return { tab: 'pricing', sub: ['pricing', 'config'] };
    case 'pricing': return { tab: 'pricing' };
    case 'versions': return { tab: 'versions', sub: ['versions', 'approval'] };
    case 'actuals': return { tab: 'versions', sub: ['versions', 'actuals'] };
    case 'history':
    case 'log': return { tab: 'history' };
    case 'quick':
    case 'overview':
    default: return { tab: 'overview' };
  }
}

function route() {
  clearInterval(S.poll);
  closeDrawer();
  S.lastRenderKey = null;
  const h = location.hash.slice(1) || '/';
  const navKey = h === '/packages' ? 'packages' : h === '/settings' ? 'settings' : h === '/metrics' ? 'metrics' : 'quote';
  document.querySelectorAll('.top nav a').forEach((a) => {
    a.classList.toggle('on', a.dataset.nav === navKey);
  });
  const m = h.match(/^\/p\/(\d+)(?:\/(\w+))?/);
  if (m) {
    const id = Number(m[1]);
    const resolved = resolveTabRoute(m[2]);
    const changed = S.project?.project?.id !== id || S.tab !== resolved.tab;
    S.tab = resolved.tab;
    if (resolved.sub) S.sub[resolved.sub[0]] = resolved.sub[1];
    if (changed) window.scrollTo(0, 0);
    // Nếu đang ở đúng hồ sơ đó rồi thì đổi tab tức thì không cần reload toàn bộ mạng
    if (S.project?.project?.id === id && S.quick) {
      if (S.tab === 'history') loadAuditLog(id).then(() => renderWorkspace());
      else renderWorkspace();
      return;
    }
    return openProject(id);
  }
  window.scrollTo(0, 0);
  if (h === '/packages') return viewPackages();
  if (h === '/settings') return viewSettings();
  if (h === '/metrics') return viewMetrics();
  return viewProjects();
}

// ---------- TRANG CHỦ: DANH SÁCH HỒ SƠ ----------
async function viewProjects(reuseCache = false) {
  S.project = null;
  if (!reuseCache || !Array.isArray(S.projCache)) {
    S.projCache = await api('/api/projects?include_archived=1');
  }
  const allRows = S.projCache || [];
  const activeRows = allRows.filter((p) => !p.is_archived && !p.archived_at);
  const archivedRows = allRows.filter((p) => p.is_archived || p.archived_at);
  if (S.projFilter === 'archived' && !archivedRows.length && activeRows.length) S.projFilter = 'active';
  const pool = S.projFilter === 'archived' ? archivedRows : activeRows;
  const q = normStr(S.projQuery).trim();
  const rows = q
    ? pool.filter((p) => normStr(`${p.code} ${p.name} ${p.customer_name || ''} ${p.owner_name || ''} ${p.status_label || ''}`).includes(q))
    : pool;
  const visibleIds = new Set(rows.map((p) => Number(p.id)));
  for (const id of [...S.projSelected]) { if (!visibleIds.has(id)) S.projSelected.delete(id); }
  const canManage = can('project.archive') || can('project.delete');
  const allChecked = rows.length > 0 && rows.every((p) => S.projSelected.has(Number(p.id)));
  const selCount = S.projSelected.size;
  const colSpan = canManage ? 9 : 7;

  $app.innerHTML = `
  <section class="home-hero">
    <div class="hero-badge" aria-hidden="true">${ICONS.tag}</div>
    <div>
      <h1>Báo giá Website Mắt Bão WS</h1>
      <p>Khảo sát web mẫu &amp; tính giá tự động các gói ZERO (tiết kiệm) và HERO (may đo theo yêu cầu).</p>
    </div>
  </section>
  ${can('project.edit') ? `<section class="create-card">
    <div class="create-head">
      <span class="create-head-ico" aria-hidden="true">${ICONS.bolt}</span>
      <span class="create-head-title">Tạo báo giá nhanh</span>
      <span class="create-head-sub">Báo giá theo web mẫu hoặc theo file tính năng khách gửi</span>
    </div>
    <div class="create-grid">
      <div class="step-card step-domain">
        <div class="step-head">
          <span class="step-num">1</span>
          <div>
            <div class="step-title">Nhập tên miền web mẫu (hoặc web của khách)</div>
            <div class="step-sub">Ví dụ: tuongnguyenwater.com</div>
          </div>
        </div>
        <div class="domain-bar">
          <div class="input-icon-wrap">
            ${ICONS.link}
            <input id="np_domain" placeholder="Nhập tên miền web mẫu hoặc web của khách (vd: tuongnguyenwater.com)" autocomplete="off">
          </div>
          <button class="primary btn-scan" data-act="createProject">${ICONS.search}<span>Quét &amp; báo giá</span></button>
        </div>
      </div>
      <div class="step-card step-upload ${S.uploadingFile ? 'uploading' : ''}" data-dropzone="home">
        <div class="step-head">
          <span class="step-num">2</span>
          <div>
            <div class="step-title">Upload file tính năng theo yêu cầu</div>
            <div class="step-sub">Kéo thả hoặc bấm chọn file Word, Excel, CSV, PDF, PowerPoint, TXT…</div>
          </div>
        </div>
        <div>
          <button type="button" class="upload-drop-btn" data-act="pickHomeFile" id="np_file_btn">${ICONS.upload}<span>Chọn file tính năng &amp; Báo giá</span></button>
          ${S.uploadStatus?.zone === 'home' ? `<div class="upload-feedback ${S.uploadStatus.err ? 'err' : 'info'}">${esc(S.uploadStatus.msg)}</div>` : ''}
        </div>
      </div>
    </div>
    <details class="quick-extra-bar">
      <summary>${ICONS.chevDown}<span><b>Thêm mô tả nhu cầu của khách (không bắt buộc)</b> — Có thể điền trước khi quét hoặc tải file.</span></summary>
      <div class="grid2 extra-fields">
        <label class="f">Khách hàng<input id="np_customer" placeholder="Tên khách hàng / công ty"></label>
        <label class="f">Khách cần gì?<input id="np_brief" placeholder="Ví dụ: bán nước uống, đặt hàng online, 2 ngôn ngữ"></label>
      </div>
    </details>
  </section>` : ''}
  <section class="projects-card" id="projectsCard">
    <div class="proj-card-head">
      <div class="proj-title-group">
        <h2 class="proj-heading">${ICONS.layers}<span>Danh sách báo giá đã tạo</span></h2>
        <div class="proj-filter-pills">
          <button type="button" class="pill-btn ${S.projFilter === 'active' ? 'on' : ''}" data-act="setProjFilter" data-filter="active">${ICONS.doc}<span>Đang hiển thị (${activeRows.length})</span></button>
          <button type="button" class="pill-btn ${S.projFilter === 'archived' ? 'on' : ''}" data-act="setProjFilter" data-filter="archived">${ICONS.eyeOff}<span>Đã ẩn (${archivedRows.length})</span></button>
        </div>
      </div>
      <div class="search-wrap">
        ${ICONS.searchField}
        <input id="projSearch" type="search" placeholder="Tìm mã hồ sơ, tên web, khách hàng…" value="${esc(S.projQuery || '')}">
      </div>
    </div>
    ${selCount > 0 && canManage ? `<div class="proj-bulk-bar">
      <span>Đã chọn <b>${selCount}</b> báo giá:</span>
      ${can('project.archive') ? (S.projFilter === 'archived'
        ? `<button type="button" class="btn-mini restore" data-act="bulkProj" data-op="unarchive">${ICONS.eye}<span>Hiện lại đã chọn</span></button>`
        : `<button type="button" class="btn-mini" data-act="bulkProj" data-op="archive">${ICONS.eyeOff}<span>Ẩn đã chọn</span></button>`) : ''}
      ${can('project.delete') ? `<button type="button" class="btn-mini danger" data-act="bulkProj" data-op="delete">${ICONS.trash}<span>Xóa vĩnh viễn (${selCount})</span></button>` : ''}
      <button type="button" class="link small" data-act="clearProjSel">Bỏ chọn</button>
    </div>` : ''}
    <div class="tablewrap"><table><thead><tr>
      ${canManage ? `<th style="width:42px"><input type="checkbox" id="projSelectAll" ${allChecked ? 'checked' : ''} ${rows.length ? '' : 'disabled'} aria-label="Chọn tất cả báo giá"></th>` : ''}
      <th>Mã hồ sơ</th><th>Dự án / Web mẫu</th><th>Khách hàng</th><th>Phụ trách</th><th>Trạng thái</th><th class="n">Giá dự kiến</th><th>Cập nhật</th>
      ${canManage ? '<th style="text-align:right">Thao tác</th>' : ''}
    </tr></thead><tbody>
    ${rows.map((p) => {
      const isArch = !!(p.is_archived || p.archived_at);
      const checked = S.projSelected.has(Number(p.id));
      return `<tr class="${isArch ? 'proj-archived-row' : ''} ${checked ? 'proj-selected-row' : ''}">
        ${canManage ? `<td><input type="checkbox" data-projsel="${p.id}" ${checked ? 'checked' : ''} aria-label="Chọn ${esc(p.code)}"></td>` : ''}
        <td><a class="proj-code-link" href="#/p/${p.id}">${esc(p.code)}</a>${isArch ? ' ' + chip('Đã ẩn', 'warn') : ''}</td>
        <td><a class="proj-name-link" href="#/p/${p.id}">${esc(p.name)}</a></td>
        <td class="${p.customer_name ? '' : 'muted'}">${esc(p.customer_name || '—')}</td>
        <td>${esc(p.owner_name || '')}</td>
        <td>${statusChip(p.status_label, STATUS_CHIP[p.status])}</td>
        <td class="n proj-price">${vnd(p.price_net)}</td>
        <td class="proj-date">${esc(p.updated_at)}</td>
        ${canManage ? `<td class="proj-actions"><span class="proj-actions-group">
          ${can('project.archive') ? (isArch
            ? `<button type="button" class="btn-mini restore" data-act="toggleArchiveProj" data-id="${p.id}" data-code="${esc(p.code)}" data-arch="0" title="Đưa báo giá trở lại danh sách chính">${ICONS.eye}<span>Hiện lại</span></button>`
            : `<button type="button" class="btn-mini" data-act="toggleArchiveProj" data-id="${p.id}" data-code="${esc(p.code)}" data-arch="1" title="Ẩn khỏi danh sách chính">${ICONS.eyeOff}<span>Ẩn</span></button>`) : ''}
          ${can('project.delete') ? `<button type="button" class="btn-mini danger" data-act="deleteProj" data-id="${p.id}" data-code="${esc(p.code)}" data-name="${esc(p.name)}" title="Xóa vĩnh viễn báo giá">${ICONS.trash}<span>Xóa</span></button>` : ''}
        </span></td>` : ''}
      </tr>`;
    }).join('') || `<tr><td colspan="${colSpan}">${EmptyState({
      icon: ICONS.doc,
      title: q ? 'Không tìm thấy báo giá phù hợp' : S.projFilter === 'archived' ? 'Không có báo giá nào đang ẩn' : 'Chưa có báo giá nào',
      desc: q ? 'Thử thay đổi từ khóa tìm kiếm hoặc chuyển sang mục Đã ẩn.' : 'Nhập tên miền web mẫu hoặc upload file tính năng của khách ở khung phía trên để bắt đầu.',
    })}</td></tr>`}
    </tbody></table></div>
  </section>`;

  if (S.scrollToList) {
    S.scrollToList = false;
    document.getElementById('projectsCard')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// ---------- BẢO TOÀN TRẠNG THÁI CUỘN & FORM ----------
function isEditing() {
  const a = document.activeElement;
  return !!a && $app.contains(a) && (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(a.type)));
}
function keyOf(el) {
  if (el.id) return `#${CSS.escape(el.id)}`;
  const d = [...el.attributes].find((x) => x.name.startsWith('data-') && x.name !== 'data-k');
  if (!d) return null;
  const k = el.getAttribute('data-k');
  return `[${d.name}="${CSS.escape(d.value)}"]${k ? `[data-k="${CSS.escape(k)}"]` : ''}`;
}
function scrollBoxes() {
  const seen = {};
  return [...$app.querySelectorAll('[data-scrollkey], .tablewrap, .ds-drawer-body')].map((el) => {
    let k = el.dataset.scrollkey;
    if (!k) { const base = (el.className || '').split(' ')[0] || el.tagName; seen[base] = (seen[base] || 0) + 1; k = `${base}#${seen[base]}`; }
    return [k, el];
  });
}
function captureUi() {
  const a = document.activeElement;
  const focus = a && $app.contains(a) ? { sel: keyOf(a), start: a.selectionStart, end: a.selectionEnd } : null;
  const dirty = [...$app.querySelectorAll('input, textarea')].filter((el) => !['checkbox', 'radio', 'button', 'file'].includes(el.type) && el.value !== el.defaultValue)
    .map((el) => [keyOf(el), el.value]).filter(([k]) => k);
  const openDetails = [...$app.querySelectorAll('details')].map((d) => [d.querySelector('summary')?.textContent.trim().slice(0, 60) || '', d.open]);
  const scrolls = scrollBoxes().filter(([, el]) => el.scrollTop > 0 || el.scrollLeft > 0).map(([k, el]) => [k, el.scrollTop, el.scrollLeft]);
  return { focus, dirty, openDetails, scrolls };
}
function restoreUi({ focus, dirty, openDetails = [], scrolls = [] }) {
  for (const [sel, v] of dirty) { const el = $app.querySelector(sel); if (el) el.value = v; }
  const wasOpen = new Map(openDetails);
  for (const d of $app.querySelectorAll('details')) {
    const k = d.querySelector('summary')?.textContent.trim().slice(0, 60) || '';
    if (wasOpen.has(k)) d.open = wasOpen.get(k);
  }
  if (scrolls.length) {
    const now = new Map(scrollBoxes());
    for (const [k, top, left] of scrolls) { const el = now.get(k); if (el) { el.scrollTop = top; el.scrollLeft = left; } }
  }
  if (focus?.sel) {
    const el = $app.querySelector(focus.sel);
    if (el) { el.focus({ preventScroll: true }); try { if (focus.start != null) el.setSelectionRange(focus.start, focus.end); } catch { } }
  }
}

const dataSig = (project, quick) => JSON.stringify([{ ...project, deep: project.deep ? { ...project.deep, progress: null } : null }, quick]);

async function loadAuditLog(id) {
  if (S.auditPid === id && Array.isArray(S.auditLog)) return S.auditLog;
  S.auditLog = await api(`/api/projects/${id}/audit`).catch(() => []);
  S.auditPid = id;
  return S.auditLog;
}

async function openProject(id, keepScroll, fromPoll) {
  if (fromPoll && (isEditing() || S.uploadingFile || Date.now() < S.pickerOpenUntil)) return;
  if (fromPoll && S.polling) return;
  if (fromPoll) S.polling = true;
  if (!fromPoll && S.project?.project?.id !== id) {
    S.openFeatCats = null;
    S.auditLog = null; S.auditPid = null;
    S.versionView = null; S.briefSug = null;
    $app.innerHTML = LoadingSkeleton();
  }
  let project; let rec; let quick;
  try {
    [project, quick, rec] = await Promise.all([
      api(`/api/projects/${id}`),
      api(`/api/projects/${id}/quick`),
      fromPoll && S.rec && S.project?.project?.id === id ? Promise.resolve(S.rec) : api(`/api/projects/${id}/recommend`).catch(() => null),
    ]);
  } catch (e) {
    if (fromPoll) S.polling = false;
    clearInterval(S.poll);
    if (fromPoll && e.status !== 404 && S.project?.project?.id === id) { toast('Mất kết nối khi cập nhật tiến độ quét: ' + e.message, true); return; }
    $app.innerHTML = ErrorState({
      title: `Không mở được hồ sơ #${id}`,
      message: e.message,
      actions: `<a href="#/" class="secondary" style="display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border:1px solid var(--border);border-radius:8px;color:var(--text)">${ICONS.arrowLeft}Về danh sách hồ sơ</a>
        <button class="primary" onclick="location.reload()">Thử lại</button>`,
    });
    return;
  }
  if (fromPoll) S.polling = false;
  if (fromPoll && (isEditing() || S.uploadingFile || Date.now() < S.pickerOpenUntil)) return;
  if (fromPoll && location.hash.match(/^#\/p\/(\d+)/)?.[1] !== String(id)) return;

  const sig = dataSig(project, quick);
  const same = fromPoll && sig === S.lastSig && S.project?.project?.id === id;
  S.project = project; S.quick = quick; S.lastSig = sig;
  if (rec) S.rec = rec;
  if (fromPoll && !same) {
    S.rec = await api(`/api/projects/${id}/recommend`).catch(() => S.rec);
  }
  if (S.tab === 'history') await loadAuditLog(id);

  if (same) {
    const box = document.getElementById('deepBox');
    if (box) box.outerHTML = deepHtml(project);
  } else {
    const ui = captureUi();
    const y = window.scrollY;
    $app.style.minHeight = `${$app.offsetHeight}px`;
    renderWorkspace();
    restoreUi({ ...ui, openDetails: [], scrolls: [] });
    if (keepScroll) window.scrollTo(0, y);
    $app.style.minHeight = '';
  }

  const active = S.project.runs.filter((r) => r.status === 'queued' || r.status === 'running');
  const dp = S.project.deep; const deepActive = dp && (dp.status === 'queued' || dp.status === 'running');
  const waitingVn = [...active, ...(deepActive ? [dp] : [])].every((r) => /^Chờ bộ quét Việt Nam/.test(r.error || ''));
  clearInterval(S.poll);
  if (active.length || deepActive) {
    S.poll = setInterval(() => openProject(id, true, true), waitingVn ? 30000 : active.length ? 4000 : 6000);
  }
}

const reload = () => openProject(S.project.project.id, true);

function preserveView(fn) {
  const key = `${S.project?.project?.id}:${S.tab}:${S.sub[S.tab] || ''}`;
  const keep = key === S.lastRenderKey ? captureUi() : null;
  const y = window.scrollY;
  if (keep) $app.style.minHeight = `${$app.offsetHeight}px`;
  fn();
  S.lastRenderKey = key;
  if (keep) {
    restoreUi({ ...keep, focus: null, dirty: [] });
    window.scrollTo(0, y);
    $app.style.minHeight = '';
  }
}
const renderWorkspace = () => preserveView(renderWorkspaceInner);

// ---------- DANH MỤC TÍNH NĂNG & NHÓM NGHIỆP VỤ ----------
const QUICK_FEATURES = [
  'PRODUCT_CATALOG', 'FILTER', 'CART', 'PAYMENT_COD', 'PAYMENT_ONLINE', 'PAYMENT_INTL', 'SHIPPING', 'ORDER_NOTIFY_ZALO', 'EMAIL_MONTHLY', 'BOOKING',
  'RESPONSIVE', 'BANNER_DESIGN', 'LOGO_DESIGN', 'SECTION_CUSTOM', 'DXL_QUOTA', 'BRAND_STORY', 'LANDING', 'PAGE_SPEED', 'CACHE_CDN',
  'PHONE_CALL', 'CHAT_ZALO', 'MESSENGER', 'CONTACT_FORM', 'LEAD_CHATBOT', 'MAP', 'SEARCH', 'BLOG', 'SOCIAL', 'SEO', 'GSC_INDEX', 'SEO_ASSISTANT', 'ANALYTICS', 'QR_GAME',
  'FILE_DATA_IMPORT', 'MARKETPLACE_IMPORT', 'DATA_MIGRATION', 'OMNI_SYNC', 'OMNI_CONTENT', 'MULTILANG', 'MEMBER_LOGIN', 'LOYALTY', 'TRACKING', 'AI_ASSISTANT', 'INTERNATIONAL', 'ERP_INTEGRATION',
  'SSL_BACKUP', 'FREE_DOMAIN', 'BCT_NOTIFY', 'LIVE_TRAINING', 'SOURCE_HANDOVER',
];
const QTY_CODES = ['PAGES', 'DATA_PRODUCTS', 'DATA_POSTS', 'HOSTING_STORAGE', 'DESIGN_LEVEL', 'REVIEW_ROUNDS'];
const INLINE_QTY_FEATURES = new Set(['MULTILANG', 'BANNER_DESIGN', 'LOGO_DESIGN', 'EMAIL_MONTHLY', 'DXL_QUOTA', 'SECTION_CUSTOM', 'LANDING', 'PAYMENT_ONLINE', 'PAYMENT_INTL', 'DATA_MIGRATION']);
const FEATURE_NOTE = {
  PAYMENT_COD: 'Gói nào cũng có sẵn COD & chuyển khoản ngân hàng',
  PAYMENT_ONLINE: 'Gói có sẵn Smart QR BIDV miễn phí; cổng VNPay/MoMo tính thêm',
  PAYMENT_INTL: 'Stripe, PayPal, Visa/Mastercard đa tiền tệ (có từ HERO 6 hoặc tính riêng)',
  ORDER_NOTIFY_ZALO: 'Tự động báo đơn mới vào nhóm Zalo / Telegram (có sẵn từ ZERO 5 & HERO)',
  EMAIL_MONTHLY: 'Gói gồm sẵn 50 – 2.500 email/tháng; vượt hạn mức mua thêm gói Mail 1–9',
  BANNER_DESIGN: 'Gói gồm sẵn 1 – 10 banner theo cấp gói; vượt định mức mới tính thêm',
  LOGO_DESIGN: 'Gói gồm sẵn 1 – 10 mẫu logo theo cấp gói; vượt định mức mới tính thêm',
  SECTION_CUSTOM: 'Website Factory: đổi biến thể, thứ tự & thêm/bớt Section sẵn (từ ZERO 5 & HERO)',
  DXL_QUOTA: 'ZERO 4–8 tặng 3–7 ĐXL; HERO 1–8 tặng 10–50 ĐXL hỗ trợ tinh chỉnh',
  MARKETPLACE_IMPORT: 'Miễn phí lấy thông tin & ảnh sản phẩm từ Shopee, TikTok Shop, Lazada lên web',
  FILE_DATA_IMPORT: 'Miễn phí hỗ trợ nhập liệu theo hạn mức gói từ Excel, Doc, PDF, Drive, Zalo',
  OMNI_SYNC: (t) => (t?.paid_until ? `+500.000 ₫ ở gói dưới ${t.paid_until}, miễn phí từ ${t.paid_until}` : 'Đồng bộ đơn & tồn kho sàn TMĐT'),
  SEO_ASSISTANT: 'Có từ ZERO 5 (Cơ bản), HERO 1–2 (Tiêu chuẩn), HERO 3–5 (Nâng cao), HERO 6–8 (Chuyên sâu)',
  LEAD_CHATBOT: 'Tích hợp sẵn từ ZERO 8 & dòng HERO; gói thấp hơn tính phí cấu hình riêng',
  QR_GAME: 'Khách chơi Mini Game nhận mã ưu đãi mua lại trên Web (có sẵn dòng HERO)',
  BRAND_STORY: 'Dẫn dắt cảm xúc & tối ưu tỷ lệ chuyển đổi (có sẵn từ HERO 2)',
  FREE_DOMAIN: 'ZERO 1–8 & HERO 1–5 tặng .biz.vn | .id.vn; gói HERO 6–8 tặng .com',
  LIVE_TRAINING: 'Mọi gói có Video/Bài viết hướng dẫn; đào tạo trực tiếp 1-1 có sẵn từ HERO 3',
  BCT_NOTIFY: 'Ưu đãi khách MBWS: +1.000.000 ₫/website (tặng kèm miễn phí cho gói từ 30 triệu)',
  SOURCE_HANDOVER: 'Phí bàn giao source = phí gia hạn/năm × hệ số gói (#48 matbao.ws), miễn phí 1 lần cài hosting khác',
};
const FEATURE_CATS = [
  { id: 'commerce', icon: ICONS.cart, title: 'Bán hàng, Thanh toán & Đơn hàng', desc: 'Sản phẩm, bộ lọc, giỏ hàng, COD/QR/VNPay/Stripe, vận chuyển, thông báo đơn, đặt lịch', codes: ['PRODUCT_CATALOG', 'FILTER', 'CART', 'PAYMENT_COD', 'PAYMENT_ONLINE', 'PAYMENT_INTL', 'SHIPPING', 'ORDER_NOTIFY_ZALO', 'EMAIL_MONTHLY', 'BOOKING'] },
  { id: 'design_factory', icon: ICONS.palette, title: 'Giao diện, Thiết kế & Website Factory', desc: 'Responsive, Banner & Logo, lắp ghép Section thư viện, ĐXL, StoryBrand/AIDA, tốc độ & CDN', codes: ['RESPONSIVE', 'BANNER_DESIGN', 'LOGO_DESIGN', 'SECTION_CUSTOM', 'DXL_QUOTA', 'BRAND_STORY', 'LANDING', 'PAGE_SPEED', 'CACHE_CDN'] },
  { id: 'contact_seo', icon: ICONS.message, title: 'Tương tác, Chat, SEO & Tăng trưởng', desc: 'Hotline, Zalo, Messenger, Chatbot, Form Google Sheet, Tin tức, Chuẩn SEO, Trợ lý SEO, Mini Game', codes: ['PHONE_CALL', 'CHAT_ZALO', 'MESSENGER', 'CONTACT_FORM', 'LEAD_CHATBOT', 'MAP', 'SEARCH', 'BLOG', 'SOCIAL', 'SEO', 'GSC_INDEX', 'SEO_ASSISTANT', 'ANALYTICS', 'QR_GAME'] },
  { id: 'data_omni_ai', icon: ICONS.cpu, title: 'Nhập liệu, Đa kênh Omni, Thành viên & AI', desc: 'Nhập từ sàn TMĐT/Excel/Web cũ, Omni, đa ngôn ngữ, Loyalty, Tracking, Trợ lý AI, ERP/CRM', codes: ['FILE_DATA_IMPORT', 'MARKETPLACE_IMPORT', 'DATA_MIGRATION', 'OMNI_SYNC', 'OMNI_CONTENT', 'MULTILANG', 'MEMBER_LOGIN', 'LOYALTY', 'TRACKING', 'AI_ASSISTANT', 'INTERNATIONAL', 'ERP_INTEGRATION'] },
  { id: 'infra_legal', icon: ICONS.shield, title: 'Hạ tầng, Bảo mật, Pháp lý BCT & Bàn giao', desc: 'SSL HTTPS & Backup 7 ngày/lần, tên miền tặng kèm, khai báo Bộ Công Thương, đào tạo 1-1, bàn giao source', codes: ['SSL_BACKUP', 'FREE_DOMAIN', 'BCT_NOTIFY', 'LIVE_TRAINING', 'SOURCE_HANDOVER'] },
];

function packageOrder() {
  return S.meta.packages.lines.filter((l) => ['WEB_ZERO', 'WEB_HERO'].includes(l.id))
    .flatMap((l) => l.packages.map((p) => ({ p, l })))
    .map((x, i) => ({ ...x, i }))
    .sort((a, b) => a.p.price.min - b.p.price.min || a.i - b.i);
}
function featureGroups() {
  const tiers = S.meta.feature_tiers || {};
  const order = packageOrder().map((x) => x.p.code);
  const groups = new Map();
  for (const code of QUICK_FEATURES) {
    const t = tiers[code];
    const key = !t ? 'NONE' : t.all ? 'ALL' : t.code;
    if (!groups.has(key)) groups.set(key, { key, tier: t, codes: [] });
    groups.get(key).codes.push(code);
  }
  const rank = (g) => (g.key === 'ALL' ? -1 : g.key === 'NONE' ? 999 : order.indexOf(g.key));
  return [...groups.values()].sort((a, b) => rank(a) - rank(b)).map((g) => ({ ...g, rank: rank(g) }));
}

function activePackage(P) {
  const pkgCode = P.project.pricing.package_code || P.meta.auto_package;
  const pkgAll = S.meta.packages.lines.flatMap((l) => l.packages);
  return { pkgCode, pkg: pkgAll.find((x) => x.code === pkgCode) || null };
}

function getDraft(p) {
  return {
    name: p.name || '',
    customer_name: p.customer_name || '',
    customer_contact: p.customer_contact || '',
    budget: p.budget ?? '',
    brief: p.brief || '',
    ...(S.drafts[p.id] || {}),
  };
}
function hasUnsavedDraft(p) {
  const d = S.drafts[p.id];
  if (!d) return false;
  return ['name', 'customer_name', 'customer_contact', 'budget', 'brief'].some((k) => k in d && String(d[k] ?? '') !== String(p[k] ?? ''));
}

// ---------- Helpers cho quy trình & avatar ----------
function workflowStageIndex(P) {
  if (P.status === 'approved') return 3;
  if (P.status === 'pending') return 2;
  if (P.status === 'clarify' || P.status === 'estimating') return 1;
  return 0;
}
function ownerInitials(name) {
  const parts = String(name || 'MB').trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  return (parts[0] || 'MB').slice(0, 2).toUpperCase();
}
function firstDesktopShot(P) {
  return (P.evidence || []).find((e) => e.kind === 'page' && e.asset_path)?.asset_path || null;
}

// ==========================================================================
// UNIFIED WORKSPACE SHELL (#/p/:id) — MẮT BÃO WS QUOTE DETAIL
// ==========================================================================
function renderWorkspaceInner() {
  const P = S.project; const p = P.project; const r = P.preview;
  const { pkgCode, pkg } = activePackage(P);
  const includedFeats = P.requirements.filter((x) => x.decision === 'include' && x.feature && !QTY_CODES.includes(x.feature));
  const pendingReqs = P.requirements.filter((x) => x.decision === 'pending' || x.decision === 'ask');
  const blockingQs = P.questions.filter((q) => q.blocking && q.status === 'open');
  const fatal = (r.checks || []).filter((c) => c.level === 'error');
  const running = P.runs.filter((x) => x.status === 'queued' || x.status === 'running');
  const ownerUser = S.users.find((u) => u.name === p.owner_name);
  const ownerRoleLabel = ownerUser ? ROLE[ownerUser.role] : 'Kinh doanh';
  const refUrl = P.refs[0]?.url || '';
  const rn = pkg?.renewal;
  const renewSub = rn ? `Gia hạn ${money(rn.amount)}/${rn.period === 'month' ? 'th' : 'năm'}` : pkg?.renewal_per_year ? `Gia hạn ${money(pkg.renewal_per_year)}/năm` : '';
  const pkgDisplayTitle = pkgCode
    ? `${pkgCode}${pkg?.name ? ' – ' + pkg.name : ''}`
    : 'Chưa chọn gói';
  const pkgDisplaySub = refUrl ? domainLabel(refUrl) : (renewSub || `${includedFeats.length} tính năng đang chọn`);

  const tabs = [
    { id: 'overview', label: 'Tổng quan', icon: ICONS.layout },
    { id: 'discovery', label: 'Khảo sát & Phạm vi', icon: ICONS.compass, badge: blockingQs.length + pendingReqs.length || '', tone: blockingQs.length ? 'err' : pendingReqs.length ? 'warn' : '' },
    { id: 'packages', label: 'Gói dịch vụ', icon: ICONS.cube, badge: pkgCode || '' },
    { id: 'features', label: 'Tính năng', icon: ICONS.sliders, badge: `${includedFeats.length}` },
    { id: 'pricing', label: 'Hạng mục & Chi phí', icon: ICONS.receipt },
    { id: 'versions', label: 'Duyệt & Xuất', icon: ICONS.fileCheck, badge: P.versions.length ? `${P.versions.length}` : '' },
    { id: 'history', label: 'Lịch sử', icon: ICONS.clock },
  ];

  const moreItems = [
    can('version.create') ? { label: 'Tạo phiên bản chốt', icon: ICONS.fileCheck, attrs: 'data-act="newVersion"' } : null,
    S.quick?.baseline && can('requirement.decide') ? { label: 'Đặt làm mốc giá gốc mới', icon: ICONS.refresh, attrs: 'data-act="setBaseline"' } : null,
    P.refs.length && can('survey.run') ? { label: 'Quét lại tất cả web mẫu', icon: ICONS.globe, attrs: 'data-act="surveyAll"' } : null,
    (can('project.archive') || can('project.delete')) ? { divider: true } : null,
    can('project.archive') ? (p.archived_at
      ? { label: 'Hiện lại báo giá', icon: ICONS.eye, attrs: 'data-act="archiveCurrentProj" data-arch="0"' }
      : { label: 'Ẩn báo giá khỏi danh sách', icon: ICONS.eyeOff, attrs: 'data-act="archiveCurrentProj" data-arch="1"' }) : null,
    can('project.delete') ? { label: 'Xóa vĩnh viễn báo giá', icon: ICONS.trash, danger: true, attrs: 'data-act="deleteCurrentProj"' } : null,
  ];

  let tabContent = '';
  if (S.tab === 'overview') tabContent = renderTabOverview(P, pkg, pkgCode);
  else if (S.tab === 'discovery') tabContent = renderTabDiscovery(P, pkg);
  else if (S.tab === 'packages') tabContent = renderTabPackages(P, pkg, pkgCode);
  else if (S.tab === 'features') tabContent = renderTabFeatures(P, pkgCode);
  else if (S.tab === 'pricing') tabContent = renderTabPricing(P, pkg, pkgCode);
  else if (S.tab === 'versions') tabContent = renderTabVersions(P);
  else if (S.tab === 'history') tabContent = renderTabHistory(P);

  $app.innerHTML = `
  <div class="ws-shell">
    <header class="ws-header">
      ${Breadcrumb([{ label: 'Báo giá', href: '#/' }, { label: 'Chi tiết báo giá' }])}
      <div class="ws-header-main">
        <div class="ws-header-lead">
          <div class="ws-lead-ico" aria-hidden="true">${ICONS.doc}</div>
          <div>
            <h1 class="ws-title">Chi tiết báo giá</h1>
            <p class="ws-subtitle">Quản lý thông tin, yêu cầu, phạm vi, chi phí và lịch sử xử lý của báo giá.</p>
          </div>
        </div>
        <div class="ws-header-actions">
          ${DropdownMenu({ id: 'wsMore', text: 'Thao tác khác', items: moreItems })}
          <button type="button" class="btn-outline-orange" data-act="copyQuote" title="Sao chép tóm tắt gửi Zalo cho khách">${ICONS.copy}<span>Sao chép Zalo</span></button>
          <button type="button" class="primary" data-act="printQuick" ${fatal.length ? 'disabled' : ''} title="Xem bản in hoặc xuất PDF gửi khách">${ICONS.send}<span>In &amp; Gửi báo giá</span></button>
        </div>
      </div>
    </header>

    <section class="qh-card" aria-label="Thông tin tóm tắt hồ sơ báo giá">
      <div class="qh-top">
        <div class="qh-ident">
          <div class="qh-doc-badge" aria-hidden="true">${ICONS.doc}</div>
          <div style="min-width:0">
            <div class="qh-code-row">
              <span class="qh-code">${esc(p.code)}</span>
              ${statusChip(P.status_label, STATUS_CHIP[P.status])}
              ${p.archived_at ? chip('Đang ẩn', 'warn') : ''}
              ${running.length ? statusChip('Đang quét web…', 'warn') : ''}
            </div>
            <div class="qh-proj-name">${esc(p.name)}</div>
          </div>
        </div>
        <div class="qh-updated">
          <div class="qh-updated-lbl">Cập nhật lần cuối</div>
          <div class="qh-updated-val">${ICONS.clock}<span>${esc(p.updated_at)}</span></div>
        </div>
      </div>
      <div class="qh-stats">
        <div class="qh-stat is-clickable" onclick="location.hash='#/p/${p.id}/packages'">
          <span class="qh-stat-ico blue">${ICONS.cube}</span>
          <div class="qh-stat-body">
            <div class="qh-stat-lbl">Gói dịch vụ / Web mẫu</div>
            <div class="qh-stat-val">${esc(pkgDisplayTitle)}</div>
            <div class="qh-stat-sub">${esc(pkgDisplaySub)}</div>
          </div>
        </div>
        <div class="qh-stat is-clickable" onclick="location.hash='#/p/${p.id}/discovery'">
          <span class="qh-stat-ico purple">${ICONS.building}</span>
          <div class="qh-stat-body">
            <div class="qh-stat-lbl">Khách hàng</div>
            <div class="qh-stat-val">${esc(p.customer_name || 'Chưa cập nhật')}</div>
            <div class="qh-stat-sub">${esc(p.customer_contact || (p.budget ? `Ngân sách ${money(p.budget)}` : 'Bấm để bổ sung liên hệ'))}</div>
          </div>
        </div>
        <div class="qh-stat">
          <span class="qh-stat-ico teal">${ICONS.user}</span>
          <div class="qh-stat-body">
            <div class="qh-stat-lbl">Người phụ trách</div>
            <div class="qh-stat-val">${esc(p.owner_name || '—')}</div>
            <div class="qh-stat-sub">${esc(ownerRoleLabel)}</div>
          </div>
        </div>
        <div class="qh-stat highlight is-clickable" onclick="location.hash='#/p/${p.id}/pricing'">
          <span class="qh-stat-ico orange">${ICONS.tag}</span>
          <div class="qh-stat-body">
            <div class="qh-stat-lbl">Giá trị ước tính</div>
            <div class="qh-stat-val">${vnd(r.price_net)}</div>
            <div class="qh-stat-sub">Chưa VAT · Gồm VAT ${r.vat_pct ?? 8}%: ${money(r.total_incl_vat)}</div>
          </div>
        </div>
      </div>
    </section>

    <div class="ws-tabs-wrap">
      <nav class="ws-tabs" role="tablist" aria-label="Phân khu chi tiết báo giá">
        ${tabs.map((t) => `<a href="#/p/${p.id}/${t.id}" class="ws-tab ${S.tab === t.id ? 'on' : ''}" role="tab" aria-selected="${S.tab === t.id ? 'true' : 'false'}">
          ${t.icon}<span>${esc(t.label)}</span>
          ${t.badge ? `<span class="ws-tab-badge ${t.tone || ''}">${esc(t.badge)}</span>` : ''}
        </a>`).join('')}
      </nav>
    </div>

    <div class="ws-body">
      <div class="ws-main" id="wsMain">${tabContent}</div>
      <aside class="ws-side" aria-label="Tóm tắt báo giá & thao tác nhanh">
        ${renderPricingSidebar(P, pkg, pkgCode, running, fatal, blockingQs, ownerRoleLabel)}
      </aside>
    </div>
  </div>

  <div class="ws-mobile-dock" aria-label="Thanh giá nhanh trên di động">
    <div class="ws-dock-price">
      <span class="ws-dock-lbl">${pkgCode ? `Gói ${esc(pkgCode)} · gồm VAT ${r.vat_pct ?? 8}%` : `Tổng gồm VAT ${r.vat_pct ?? 8}%`}</span>
      <span class="ws-dock-val">${vnd(r.total_incl_vat)}</span>
    </div>
    <div class="ws-dock-acts">
      <button type="button" class="secondary btn-sm" data-act="openPricingDrawer">Chi tiết giá</button>
      <button type="button" class="primary btn-sm" data-act="printQuick" ${fatal.length ? 'disabled' : ''}>${ICONS.printer}<span>In</span></button>
    </div>
  </div>`;
}

// ==========================================================================
// RIGHT SIDEBAR (Tóm tắt báo giá + Khách hàng + Phụ trách + Quy trình + Thao tác nhanh)
// ==========================================================================
function renderPricingSidebar(P, pkg, pkgCode, running, fatal, blockingQs, ownerRoleLabel = 'Kinh doanh') {
  const p = P.project; const r = P.preview; const Q = S.quick; const O = Q?.options;
  const vatAmount = Math.max(0, Number(r.total_incl_vat || 0) - Number(r.price_net || 0));
  const editDecide = can('requirement.decide');
  const hasIncluded = P.requirements.some((x) => x.decision === 'include');
  const budget = Number(p.budget || 0);
  const totalVat = Number(r.total_incl_vat || 0);
  const overBudget = budget > 0 && totalVat > budget;
  const extraTitles = (r.lines || []).filter((l) => l.billing === 'extra').map((l) => l.title.replace(/^\[[^\]]+\]\s*/, ''));
  const approvedVer = (P.versions || []).find((v) => v.status === 'approved');
  const stage = workflowStageIndex(P);

  const wfSteps = [
    { title: 'Soạn thảo & Khảo sát', sub: (P.files?.length || P.refs?.length) ? `${P.files?.length || 0} file · ${P.refs?.length || 0} web mẫu` : 'Thu thập yêu cầu ban đầu' },
    { title: 'Làm rõ & Chốt phạm vi', sub: blockingQs.length ? `Còn ${blockingQs.length} câu hỏi chặn mở` : 'Đã rõ phạm vi cơ bản' },
    { title: 'Gửi duyệt báo giá', sub: P.versions.length ? `${P.versions.length} phiên bản đã tạo` : 'Tạo phiên bản để trình duyệt' },
    { title: 'Đã duyệt & Xuất gửi khách', sub: approvedVer ? `Bản duyệt ${approvedVer.quote_code}` : 'Sẵn sàng xuất PDF chốt' },
  ];

  return `
  <div class="ps-card">
    <div class="ps-head">
      <span class="side-card-title">${ICONS.receipt}<span>Tóm tắt báo giá</span></span>
      ${statusChip(P.status_label, STATUS_CHIP[P.status])}
    </div>
    <div class="ps-body">
      ${O ? `<div class="ps-mode-seg" role="group" aria-label="Chọn dòng gói dịch vụ">
        <button type="button" class="ps-mode-btn ${O.mode === 'economy' ? 'on' : ''}" data-act="designMode" data-mode="economy" ${editDecide ? '' : 'disabled'}>
          <span class="ps-mode-lbl">Tiết kiệm (${esc(O.economy.package || 'ZERO')})</span>
          <span class="ps-mode-price">${money(O.economy.price)}</span>
        </button>
        <button type="button" class="ps-mode-btn ${O.mode !== 'economy' ? 'on' : ''}" data-act="designMode" data-mode="match" ${editDecide ? '' : 'disabled'}>
          <span class="ps-mode-lbl">May đo (M${O.level})</span>
          <span class="ps-mode-price">${money(O.match.price)}</span>
        </button>
      </div>` : Q?.zero_disallowed ? `<div class="ps-pkg-row" style="background:var(--primary-soft);border-color:var(--primary-border)">
        <div>
          <div class="ps-pkg-code" style="color:var(--primary)">Dòng HERO · Thiết kế &amp; dự án may đo</div>
          <div class="ps-pkg-name">${pkg ? `Gói ${esc(pkg.code)}${pkg.name ? ` – ${esc(pkg.name)}` : ''}` : 'Chỉ áp dụng dòng HERO'} · Không dùng gói ZERO</div>
        </div>
      </div>` : ''}

      <div class="ps-ledger">
        <div class="ps-line">
          <span class="ps-line-lbl">Mã báo giá</span>
          <span class="ps-line-val">${esc(p.code)}</span>
        </div>
        ${pkg ? `<div class="ps-line">
          <span class="ps-line-lbl">Gói áp dụng</span>
          <span class="ps-line-val">${esc(pkg.code)} ${p.pricing.package_code ? `<button type="button" class="link small" style="padding:0 2px" data-act="useAutoPkg">(tự chọn)</button>` : ''}</span>
        </div>` : ''}
      </div>

      ${running.length && !hasIncluded ? `
        <div class="ps-alert-list">
          <div><b>Đang khảo sát ${esc(domainLabel(running[0].url))}…</b></div>
          <div>Kết quả và giá tạm tính sẽ tự cập nhật sau 1–4 phút.</div>
        </div>
      ` : !hasIncluded ? `
        <div class="small muted">Chưa có hạng mục nào được chọn — tải file yêu cầu hoặc chọn tính năng để hệ thống tính giá.</div>
      ` : `
        <div class="ps-ledger">
          <hr class="ps-divider">
          ${r.mode === 'package' && pkg ? `
            <div class="ps-line">
              <div class="ps-line-lbl">Giá gói <b>${esc(pkg.code)}</b></div>
              <div class="ps-line-val">${vnd(r.package_price)}</div>
            </div>
          ` : `
            <div class="ps-line">
              <div class="ps-line-lbl">Dự toán theo chi phí nhân sự</div>
              <div class="ps-line-val">${vnd(r.price_list)}</div>
            </div>
          `}
          ${(r.addons || []).map((a) => `
            <div class="ps-line">
              <div class="ps-line-lbl">${esc(a.name.replace(/\s*\(.*\)$/, ''))} ×${a.qty}</div>
              <div class="ps-line-val">+ ${vnd(a.amount)}</div>
            </div>
          `).join('')}
          ${Number(r.extras_sell) > 0 ? `
            <div class="ps-line">
              <div class="ps-line-lbl">
                Ngoài gói / Phân hệ riêng
                ${extraTitles.length ? `<div class="ps-line-sub">${esc(extraTitles.slice(0, 2).join(', '))}${extraTitles.length > 2 ? ` (+${extraTitles.length - 2})` : ''}</div>` : ''}
              </div>
              <div class="ps-line-val">+ ${vnd(r.extras_sell)}</div>
            </div>
          ` : ''}
          ${Number(r.discount_amount) > 0 ? `
            <div class="ps-line discount">
              <div class="ps-line-lbl">Chiết khấu (${r.discount_pct}%)</div>
              <div class="ps-line-val">− ${vnd(r.discount_amount)}</div>
            </div>
          ` : ''}
          <hr class="ps-divider">
          <div class="ps-line">
            <span class="ps-line-lbl">Giá trị (chưa VAT)</span>
            <span class="ps-line-val">${vnd(r.price_net)}</span>
          </div>
          <div class="ps-line">
            <span class="ps-line-lbl">VAT (${r.vat_pct ?? 8}%)</span>
            <span class="ps-line-val">${vnd(vatAmount)}</span>
          </div>
          <div class="peach-total-box">
            <span class="peach-total-lbl">Tổng giá trị</span>
            <span class="peach-total-val">${vnd(r.total_incl_vat)}</span>
          </div>
        </div>
      `}

      ${(r.recurring || []).length ? `<div class="ps-recurring">
        ${r.recurring.map((x) => `<div>Duy trì: <b>${vnd(x.amount)}</b>/${esc(x.period)} — ${esc(x.title)}</div>`).join('')}
      </div>` : ''}

      ${budget > 0 && hasIncluded ? (overBudget ? `
        <div class="ps-budget over">
          <div><b>Vượt ngân sách ${money(totalVat - budget)}</b><div class="small">Ngân sách: ${vnd(budget)}</div></div>
          ${(Q?.budget_plan?.plans || []).length ? `<button type="button" class="btn-sm secondary" data-act="openBudgetDrawer">Phương án</button>` : ''}
        </div>
      ` : `
        <div class="ps-budget ok">
          <div><b>Trong ngân sách</b><div class="small">Dư ${money(budget - totalVat)} so với ${vnd(budget)}</div></div>
          ${ICONS.checkCircle}
        </div>
      `) : ''}

      ${fatal.length ? `<div class="ps-alert-list fatal">
        <b>Cần xử lý trước khi xuất bản chốt:</b>
        ${fatal.map((c) => `<div>• ${esc(c.message)}</div>`).join('')}
      </div>` : blockingQs.length ? `<div class="ps-alert-list">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
          <span>Còn <b>${blockingQs.length} câu hỏi chặn</b></span>
          <a href="#/p/${p.id}/reqs" style="font-weight:700;white-space:nowrap">Trả lời →</a>
        </div>
      </div>` : ''}
    </div>

    ${can('pricing.edit') ? `<details class="ps-foot-details">
      <summary><span>Điều chỉnh chiết khấu &amp; đổi gói</span>${ICONS.chevDown}</summary>
      <div style="margin-top:12px;display:flex;flex-direction:column;gap:10px">
        <label class="f">Chiết khấu / Giảm giá (%)
          <input class="num" type="number" step="0.5" min="0" data-pr="discount_pct" value="${esc(p.pricing.discount_pct || 0)}" style="width:110px;text-align:left">
        </label>
        ${S.rec?.ranked?.length ? `<div>
          <div class="small muted" style="margin-bottom:6px;font-weight:600">Chọn nhanh gói đề xuất:</div>
          <div style="display:flex;flex-direction:column;gap:4px">
            ${S.rec.ranked.slice(0, 4).map((x) => `<div style="display:flex;justify-content:space-between;align-items:center;font-size:12.5px;padding:4px 0;border-bottom:1px solid var(--border-subtle)">
              <span><b>${esc(x.code)}</b> <span class="muted">${trieu(x.price_list)}</span></span>
              ${x.code === pkgCode ? chip('Đang chọn', 'ok') : `<button type="button" class="link small" data-act="pickPkg" data-code="${esc(x.code)}">Chọn</button>`}
            </div>`).join('')}
          </div>
          <div style="margin-top:8px"><a href="#/p/${p.id}/packages" class="small" style="font-weight:600">Xem so sánh tất cả gói →</a></div>
        </div>` : ''}
      </div>
    </details>` : ''}
  </div>

  <div class="side-card">
    <div class="side-card-hd">
      <span class="side-card-title">${ICONS.building}<span>Thông tin khách hàng</span></span>
    </div>
    <div style="font-weight:700;font-size:14px;color:var(--text);margin-bottom:8px">${esc(p.customer_name || 'Chưa cập nhật khách hàng')}</div>
    <div class="side-info-list">
      <div class="side-info-item">${ICONS.phone}<span>${esc(p.customer_contact || 'Chưa có SĐT / Email / Zalo')}</span></div>
      <div class="side-info-item">${ICONS.tag}<span>Ngân sách: <b>${p.budget ? vnd(p.budget) : 'Chưa khai báo'}</b></span></div>
    </div>
    <div style="margin-top:12px">
      <a href="#/p/${p.id}/discovery" class="secondary btn-sm" style="width:100%;display:inline-flex;align-items:center;justify-content:center;gap:6px;border:1px solid var(--border);border-radius:8px;padding:6px 10px;font-size:12.5px;font-weight:600;color:var(--text-2)">Chỉnh sửa thông tin khách hàng ${ICONS.arrowRight}</a>
    </div>
  </div>

  <div class="side-card">
    <div class="side-card-hd">
      <span class="side-card-title">${ICONS.user}<span>Người phụ trách</span></span>
    </div>
    <div class="owner-row">
      <span class="owner-avatar" aria-hidden="true">${esc(ownerInitials(p.owner_name))}</span>
      <div>
        <div style="font-weight:700;font-size:13.5px;color:var(--text)">${esc(p.owner_name || 'Chưa phân công')}</div>
        <div class="small muted">${esc(ownerRoleLabel)} · Mắt Bão WS</div>
      </div>
    </div>
  </div>

  <div class="side-card">
    <div class="side-card-hd">
      <span class="side-card-title">${ICONS.listCheck}<span>Trạng thái &amp; Quy trình</span></span>
    </div>
    <ol class="v-stepper">
      ${wfSteps.map((st, idx) => {
        const cls = idx < stage ? 'done' : idx === stage ? 'active' : '';
        return `<li class="v-step ${cls}">
          <span class="v-step-dot" aria-hidden="true"></span>
          <div>
            <div class="v-step-title">${esc(st.title)}</div>
            <div class="v-step-sub">${esc(st.sub)}</div>
          </div>
        </li>`;
      }).join('')}
    </ol>
  </div>

  <div class="side-card">
    <div class="side-card-hd">
      <span class="side-card-title">${ICONS.bolt}<span>Thao tác nhanh</span></span>
    </div>
    <div class="quick-act-stack">
      <button type="button" class="primary" data-act="printQuick" ${fatal.length ? 'disabled' : ''}>${ICONS.send}<span>In &amp; Gửi báo giá</span></button>
      <button type="button" data-act="copyQuote">${ICONS.copy}<span>Sao chép tóm tắt Zalo</span></button>
      ${can('version.create') ? `<button type="button" data-act="newVersion">${ICONS.fileCheck}<span>Tạo phiên bản chốt</span></button>` : ''}
      ${approvedVer ? `<a href="/quote/${approvedVer.id}/pdf" class="qa-btn">${ICONS.download}<span>Tải PDF (${esc(approvedVer.quote_code)})</span></a>` : ''}
      ${can('project.archive') ? (p.archived_at
        ? `<button type="button" data-act="archiveCurrentProj" data-arch="0">${ICONS.eye}<span>Hiện lại báo giá</span></button>`
        : `<button type="button" data-act="archiveCurrentProj" data-arch="1">${ICONS.eyeOff}<span>Ẩn báo giá</span></button>`) : ''}
      ${can('project.delete') ? `<button type="button" class="qa-danger" data-act="deleteCurrentProj">${ICONS.trash}<span>Xóa báo giá</span></button>` : ''}
    </div>
  </div>`;
}

// ==========================================================================
// TAB 01 — TỔNG QUAN (Structured Executive Overview matching Reference Mockup)
// ==========================================================================
// Ô nhập thông số quy mô (giao diện M, bố cục S, hosting, sản phẩm, bài viết) — dùng ở Tổng quan, Gói dịch vụ, Khảo sát & Phạm vi.
// Sửa ô nào thì gói & giá tính lại ngay (quick-feature); mỗi lúc chỉ vẽ một tab nên không trùng ô.
function scopeGridHtml(P, pkg) {
  const p = P.project; const cat = S.meta.catalog;
  const reqBy = Object.fromEntries(P.requirements.map((x) => [x.feature, x]));
  const cov = P.applied?.coverage || {};
  const covOf = (rq) => (rq ? cov[`${rq.feature}:${rq.id}`] : null);
  const edit = can('requirement.decide');
  const on = (f) => reqBy[f]?.decision === 'include';
  const qtyOf = (f) => (on(f) ? Number(reqBy[f].quantity || 0) : 0);
  const capS = cat.sitemap_capacity || {};
  const sLevels = Object.keys(capS).map(Number).sort((a, b) => a - b);
  const pages = qtyOf('PAGES');
  const sLevel = pages ? sLevels.find((s) => capS[s] >= pages) || sLevels[sLevels.length - 1] : null;
  const mLevel = on('DESIGN_LEVEL') ? Number(reqBy.DESIGN_LEVEL.quantity) || null : null;
  const nFeat = P.requirements.filter((x) => x.decision === 'include' && x.feature && !QTY_CODES.includes(x.feature)).length;
  const overTag = (f) => {
    const c = on(f) ? covOf(reqBy[f]) : null;
    return c && c.status !== 'included' ? `<span class="chip accent" style="font-size:11px;padding:0 6px" title="${esc(c.note || '')}">Vượt gói</span>` : '';
  };
  // matbao.ws tính chung sản phẩm + bài viết theo "đơn vị tin" của gói → ghi hạn mức chung thay vì từng loại
  const units = qtyOf('DATA_PRODUCTS') + qtyOf('DATA_POSTS');
  // "Đếm chính xác toàn bộ web" đặt ngay dưới các ô số lượng nó đếm (mỗi trang chỉ 1 khung #deepBox để cập nhật tiến độ)
  const deep = deepHtml(P);
  // web bán hàng mà bộ quét / matbao.ws không đếm được sản phẩm (sàn TMĐT lớn chặn máy quét) → nhắc sale nhập tay
  const V = S.quick?.volumes || P.project?.pricing?.volumes;
  const prodUnknown = V?.products_unknown && !on('DATA_PRODUCTS') ? V.products_unknown : null;
  const unitsCap = String(pkg?.news_units || '').replace(/\s*đơn vị tin\s*$/i, '');
  const unitsText = /\+$/.test(unitsCap) ? `${units ? `${num(units, 0)} ` : ''}đơn vị tin (không giới hạn)` : `${units ? `${num(units, 0)} / ` : '≤ '}${esc(unitsCap)} đơn vị tin`;
  const unitsHint = unitsCap ? `<div class="scope-meta" title="Sản phẩm + bài viết dùng chung hạn mức ${esc(pkg.news_units)} của gói ${esc(pkg.code)} (như matbao.ws)">Gói ${esc(pkg.code)}: ${unitsText}</div>` : '';
  return `
    <div class="scope-grid">
      <div class="scope-field">
        <div class="scope-field-lbl"><span>1. Giao diện UX-UI</span></div>
        <select data-qlevel ${edit ? '' : 'disabled'}>
          ${S.quick?.zero_disallowed ? '' : `<option value="0" ${!mLevel ? 'selected' : ''}>Dựng sẵn (Dòng ZERO)</option>`}
          ${[1, 2, 3, 4, 5, 6, 7, 8].map((m) => `<option value="${m}" ${m === mLevel ? 'selected' : ''}>M${m} – ${LEVEL_NAME[m]}</option>`).join('')}
        </select>
      </div>
      <div class="scope-field">
        <div class="scope-field-lbl"><span>2. Bố cục (Sitemap)</span>${overTag('PAGES')}</div>
        <select data-qsitemap ${edit ? '' : 'disabled'}>
          ${sLevel ? '' : '<option selected disabled>— chọn —</option>'}
          ${sLevels.map((s) => `<option value="${s}" ${s === sLevel ? 'selected' : ''}>S${s} – ${LEVEL_NAME[s]} (≤${capS[s]} mẫu)</option>`).join('')}
        </select>
      </div>
      <div class="scope-field">
        <div class="scope-field-lbl"><span>3. Hosting lưu trữ</span>${overTag('HOSTING_STORAGE')}</div>
        <div class="scope-input-row">
          <input type="number" min="0" step="0.5" data-qqty="HOSTING_STORAGE" value="${on('HOSTING_STORAGE') ? esc(reqBy.HOSTING_STORAGE.quantity ?? '') : ''}" placeholder="0" ${edit ? '' : 'disabled'}>
          <span class="scope-unit">GB</span>
        </div>
        ${pkg?.hosting ? `<div class="scope-meta" title="Định mức của gói ${esc(pkg.code)}">Gói ${esc(pkg.code)}: ${esc(pkg.hosting)}${pkg.hosting === 'Theo dự án' && pkg.hosting_gb ? ` (${pkg.hosting_gb} GB)` : ''}</div>` : ''}
      </div>
      <div class="scope-field">
        <div class="scope-field-lbl"><span>4. Quy mô sản phẩm</span>${overTag('DATA_PRODUCTS')}</div>
        <div class="scope-input-row">
          <input type="number" min="0" data-qqty="DATA_PRODUCTS" value="${on('DATA_PRODUCTS') ? esc(reqBy.DATA_PRODUCTS.quantity ?? '') : ''}" placeholder="${prodUnknown ? 'Nhập số SP' : '0'}" ${prodUnknown ? 'style="border-color:var(--warning)"' : ''} ${edit ? '' : 'disabled'}>
          <span class="scope-unit">SP</span>
        </div>
        ${prodUnknown ? `<div class="scope-meta" style="color:var(--warning);font-weight:600" title="${esc(prodUnknown)}">⚠ Không đếm được — nhập số SP của khách</div>`
          : unitsHint || (pkg?.products ? `<div class="scope-meta" title="Định mức của gói ${esc(pkg.code)}">Gói ${esc(pkg.code)}: ${esc(pkg.products)}</div>` : '')}
      </div>
      <div class="scope-field">
        <div class="scope-field-lbl"><span>5. Số bài viết SEO</span>${overTag('DATA_POSTS')}</div>
        <div class="scope-input-row">
          <input type="number" min="0" data-qqty="DATA_POSTS" value="${on('DATA_POSTS') ? esc(reqBy.DATA_POSTS.quantity ?? '') : ''}" placeholder="0" ${edit ? '' : 'disabled'}>
          <span class="scope-unit">bài</span>
        </div>
        ${unitsHint || (pkg?.posts ? `<div class="scope-meta" title="Định mức của gói ${esc(pkg.code)}">Gói ${esc(pkg.code)}: ${esc(pkg.posts)}</div>` : '')}
      </div>
      <div class="scope-field">
        <div class="scope-field-lbl"><span>6. Tính năng nghiệp vụ</span></div>
        <button type="button" class="scope-feat-btn" onclick="location.hash='#/p/${p.id}/features'">
          <span>${nFeat} tính năng đã chọn</span>${ICONS.arrowRight}
        </button>
      </div>
    </div>
    ${deep ? `<div class="scope-deep" style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">${deep}</div>` : ''}`;
}

function renderTabOverview(P, pkg, pkgCode) {
  const p = P.project; const r = P.preview; const cat = S.meta.catalog;
  const reqBy = Object.fromEntries(P.requirements.map((x) => [x.feature, x]));
  const cov = P.applied?.coverage || {};
  const covOf = (rq) => (rq ? cov[`${rq.feature}:${rq.id}`] : null);
  const edit = can('requirement.decide');
  const on = (f) => reqBy[f]?.decision === 'include';
  const qtyOf = (f) => (on(f) ? Number(reqBy[f].quantity || 0) : 0);

  const capS = cat.sitemap_capacity || {};
  const sLevels = Object.keys(capS).map(Number).sort((a, b) => a - b);
  const pages = qtyOf('PAGES');
  const sLevel = pages ? sLevels.find((s) => capS[s] >= pages) || sLevels[sLevels.length - 1] : null;
  const mLevel = on('DESIGN_LEVEL') ? Number(reqBy.DESIGN_LEVEL.quantity) || null : null;
  const nFeat = P.requirements.filter((x) => x.decision === 'include' && x.feature && !QTY_CODES.includes(x.feature)).length;
  const filesCount = (P.files || []).length;
  const refsCount = [...new Map(P.refs.map((x) => [x.url, x])).values()].length;
  const openBlocking = P.questions.filter((q) => q.blocking && q.status === 'open');
  const shot = firstDesktopShot(P);
  const refUrl = P.refs[0]?.url || '';
  const vatAmount = Math.max(0, Number(r.total_incl_vat || 0) - Number(r.price_net || 0));
  const extraLines = (r.lines || []).filter((l) => l.billing === 'extra');
  const pkgLines = (r.lines || []).filter((l) => l.billing === 'package');
  const stage = workflowStageIndex(P);

  const overTag = (f) => {
    const c = on(f) ? covOf(reqBy[f]) : null;
    return c && c.status !== 'included' ? `<span class="chip accent" style="font-size:11px;padding:0 6px" title="${esc(c.note || '')}">Vượt gói</span>` : '';
  };

  const langs = on('MULTILANG') ? 1 + (Number(reqBy.MULTILANG.quantity) || 1) : 1;
  const dom = S.quick?.baseline?.domain;
  const why = [
    qtyOf('DATA_PRODUCTS') && `~${num(qtyOf('DATA_PRODUCTS'), 0)} sản phẩm`,
    qtyOf('DATA_POSTS') && `~${num(qtyOf('DATA_POSTS'), 0)} bài viết`,
    sLevel && `bố cục S${sLevel} – ${LEVEL_NAME[sLevel]} (~${S.quick?.mbws?.s === sLevel && S.quick.mbws.pages ? `${num(S.quick.mbws.pages, 0)} trang` : `${num(pages, 0)} mẫu trang`})`,
    mLevel && `giao diện M${mLevel} – ${LEVEL_NAME[mLevel]}`,
    qtyOf('HOSTING_STORAGE') && `~${num(qtyOf('HOSTING_STORAGE'), 1)} GB dữ liệu`,
    langs > 1 && `${langs} ngôn ngữ`,
  ].filter(Boolean);

  // Gom tính năng đang chọn thành các nhóm pastel 2x2 như mẫu thiết kế
  const selectedGroups = FEATURE_CATS.map((c, idx) => {
    const items = c.codes
      .filter((cd) => reqBy[cd]?.decision === 'include')
      .map((cd) => cat.features.find((f) => f.code === cd))
      .filter(Boolean);
    return { ...c, idx, items };
  }).filter((g) => g.items.length > 0);

  let rowNo = 0;

  return `
  ${nextStepCalloutHtml(P)}

  <section class="ds-card">
    <div class="card-hd">
      <div class="card-hd-left">
        <span class="card-hd-ico">${ICONS.info}</span>
        <h2 class="card-hd-title">Thông tin chung</h2>
      </div>
      ${can('project.edit') ? `<a href="#/p/${p.id}/discovery" class="link small">${ICONS.edit} Chỉnh sửa đầy đủ</a>` : ''}
    </div>
    <div class="info-kv-grid">
      <div class="info-kv"><span class="info-kv-k">Mã báo giá</span><span class="info-kv-v">${esc(p.code)}</span></div>
      <div class="info-kv"><span class="info-kv-k">Trạng thái</span><span class="info-kv-v">${statusChip(P.status_label, STATUS_CHIP[P.status])}</span></div>
      <div class="info-kv"><span class="info-kv-k">Tên dự án</span><span class="info-kv-v">${esc(p.name)}</span></div>
      <div class="info-kv"><span class="info-kv-k">Gói / Web mẫu</span><span class="info-kv-v"><a href="#/p/${p.id}/packages">${esc(pkgCode || 'Chưa chọn')}</a>${refUrl ? ` · ${esc(domainLabel(refUrl))}` : ''}</span></div>
      <div class="info-kv"><span class="info-kv-k">Khách hàng</span><span class="info-kv-v">${esc(p.customer_name || 'Chưa cập nhật')}</span></div>
      <div class="info-kv"><span class="info-kv-k">Người phụ trách</span><span class="info-kv-v">${esc(p.owner_name || '—')}</span></div>
      <div class="info-kv"><span class="info-kv-k">Ngày tạo</span><span class="info-kv-v num-val">${esc(p.created_at || p.updated_at)}</span></div>
      <div class="info-kv"><span class="info-kv-k">Cập nhật cuối</span><span class="info-kv-v num-val">${esc(p.updated_at)}</span></div>
    </div>
    ${can('project.edit') ? `<details style="margin-top:12px;padding-top:10px;border-top:1px dashed var(--border)">
      <summary class="small" style="font-weight:600;color:var(--text-2)">Sửa nhanh tên khách hàng, SĐT &amp; ngân sách</summary>
      <div class="grid3" style="margin-top:10px">
        <label class="f">Khách hàng<input data-qinfo="customer_name" value="${esc(p.customer_name || '')}" placeholder="Tên khách hàng / công ty"></label>
        <label class="f">SĐT / Zalo / Email<input data-qinfo="customer_contact" value="${esc(p.customer_contact || '')}" placeholder="Thông tin liên hệ"></label>
        <label class="f">Ngân sách (VND)<input data-qinfo="budget" inputmode="decimal" value="${p.budget ? esc(Number(p.budget).toLocaleString('vi-VN')) : ''}" placeholder="vd: 15tr"></label>
      </div>
    </details>` : ''}
  </section>

  <section class="ds-card">
    <div class="card-hd">
      <div class="card-hd-left">
        <span class="card-hd-ico">${ICONS.cube}</span>
        <h2 class="card-hd-title">Gói dịch vụ / Web mẫu &amp; Thông số quy mô</h2>
      </div>
      <a href="#/p/${p.id}/packages" class="btn-outline-orange btn-sm" style="display:inline-flex;align-items:center;gap:6px;padding:5px 12px;border-radius:8px;font-size:12.5px;border:1px solid var(--primary-border);background:var(--primary-soft);color:var(--primary);font-weight:600">${ICONS.refresh}<span>Đổi gói / So sánh</span></a>
    </div>

    ${pkg ? `<div class="pkg-spotlight">
      <div class="pkg-thumb ${shot ? 'has-img' : ''}">
        ${shot ? `<img src="/storage/${esc(shot)}" alt="Ảnh chụp web mẫu">` : `
          <span class="pkg-thumb-tag">MẮT BÃO WS</span>
          <span class="pkg-thumb-code">${esc(pkg.code)}</span>
          <span class="pkg-thumb-sub">${esc(pkg.name || 'Gói website')}</span>
        `}
      </div>
      <div class="pkg-spot-body">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <b style="font-size:15.5px;color:var(--text)">${esc(pkg.code)}${pkg.name ? ` – ${esc(pkg.name)}` : ''}</b>
          ${chip(p.pricing.package_code ? 'Chọn thủ công' : 'Đề xuất tối ưu', 'info')}
          <span style="font-weight:700;color:var(--primary);font-variant-numeric:tabular-nums">${vnd(r.package_price)}</span>
        </div>
        ${why.length ? `<div class="small muted" style="margin-top:4px">${dom ? `Phân tích ${esc(domainLabel(dom))}` : P.files?.length ? `Theo file "${esc(P.files[0].filename)}"` : 'Theo phạm vi đã chọn'}: ${why.join(', ')}.</div>` : ''}
        <div class="pkg-spot-checks">
          <span>${ICONS.checkCircle}${mLevel ? `Giao diện M${mLevel} – ${LEVEL_NAME[mLevel]}` : 'Giao diện dựng sẵn ZERO'}</span>
          ${sLevel ? `<span>${ICONS.checkCircle}Bố cục S${sLevel} – ${LEVEL_NAME[sLevel]}</span>` : ''}
          <span>${ICONS.checkCircle}${nFeat} tính năng đang chọn</span>
          ${refUrl ? `<a href="${esc(refUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-flex;align-items:center;gap:4px;font-weight:600">Xem web mẫu ${ICONS.externalLink}</a>` : ''}
        </div>
      </div>
    </div>` : ''}

    ${scopeGridHtml(P, pkg)}

    ${objectiveVolumesPanelHtml(P, pkg, reqBy)}
  </section>

  <section class="ds-card">
    <div class="card-hd">
      <div class="card-hd-left">
        <span class="card-hd-ico">${ICONS.receipt}</span>
        <h2 class="card-hd-title">Bảng giá chi tiết</h2>
      </div>
      <a href="#/p/${p.id}/pricing" class="link small" style="font-weight:600">Điều chỉnh hạng mục ${ICONS.arrowRight}</a>
    </div>
    <div class="tablewrap">
      <table class="quote-table">
        <thead>
          <tr>
            <th style="width:38px">#</th>
            <th>Hạng mục</th>
            <th>Mô tả phạm vi</th>
            <th class="n">Định mức</th>
            <th class="n">Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          ${r.mode === 'package' && pkg ? `
            <tr>
              <td class="muted">${++rowNo}</td>
              <td style="white-space:nowrap"><b>Gói ${esc(pkg.code)}</b></td>
              <td class="small muted">${esc(pkg.name || 'Gói website Mắt Bão WS')}${(() => { const mc = pkgLines.filter((l) => l.source === 'manual').length; return mc ? ` · Trọn gói bao gồm ${mc} phân hệ theo yêu cầu` : (pkgLines.length ? ` · Gồm ${pkgLines.length} đầu việc tiêu chuẩn` : ''); })()}</td>
              <td class="n small">1 gói</td>
              <td class="n"><b>${vnd(r.package_price)}</b></td>
            </tr>
          ` : `
            <tr>
              <td class="muted">${++rowNo}</td>
              <td><b>Thiết kế &amp; Lập trình website</b></td>
              <td class="small muted">Dự toán theo chi phí (${(r.lines || []).length} đầu việc WBS)</td>
              <td class="n small">${num(r.hours?.m)}h</td>
              <td class="n"><b>${vnd(r.price_list)}</b></td>
            </tr>
          `}
          ${(r.addons || []).map((a) => `<tr>
            <td class="muted">${++rowNo}</td>
            <td><b>${esc(a.name.replace(/\s*\(.*\)$/, ''))}</b></td>
            <td class="small muted">${esc(a.reason || 'Dịch vụ cộng thêm vượt hạn mức gói')}</td>
            <td class="n small">${a.qty} × ${money(a.unit_price)}</td>
            <td class="n"><b>${vnd(a.amount)}</b></td>
          </tr>`).join('')}
          ${extraLines.length ? `<tr class="extra">
            <td class="muted">${++rowNo}</td>
            <td><b>Phân hệ / Tính năng ngoài gói</b></td>
            <td class="small muted">${esc(extraLines.slice(0, 4).map((l) => l.title.replace(/^\[[^\]]+\]\s*/, '')).join(' · '))}${extraLines.length > 4 ? ` (+${extraLines.length - 4} mục)` : ''}</td>
            <td class="n small">${num(extraLines.reduce((s, l) => s + Number(l.hours_m || 0), 0), 1)}h</td>
            <td class="n"><b>${vnd(r.extras_sell)}</b></td>
          </tr>` : ''}
          ${Number(r.discount_amount) > 0 ? `<tr style="color:var(--success)">
            <td class="muted">—</td>
            <td><b>Chiết khấu ưu đãi</b></td>
            <td class="small">Giảm ${r.discount_pct}% trên giá niêm yết</td>
            <td class="n small">−${r.discount_pct}%</td>
            <td class="n"><b>− ${vnd(r.discount_amount)}</b></td>
          </tr>` : ''}
        </tbody>
      </table>
    </div>
    <div style="display:flex;flex-direction:column;gap:6px;margin-top:12px;padding-top:10px;border-top:1px solid var(--border-subtle);max-width:380px;margin-left:auto">
      <div class="ps-line"><span class="ps-line-lbl">Tạm tính (chưa VAT)</span><span class="ps-line-val">${vnd(r.price_net)}</span></div>
      <div class="ps-line"><span class="ps-line-lbl">Thuế VAT (${r.vat_pct ?? 8}%)</span><span class="ps-line-val">${vnd(vatAmount)}</span></div>
      <div class="peach-total-box">
        <span class="peach-total-lbl">Tổng giá trị báo giá</span>
        <span class="peach-total-val">${vnd(r.total_incl_vat)}</span>
      </div>
    </div>
  </section>

  <section class="ds-card">
    <div class="card-hd">
      <div class="card-hd-left">
        <span class="card-hd-ico">${ICONS.sliders}</span>
        <h2 class="card-hd-title">Danh sách tính năng đang chọn theo nhóm</h2>
      </div>
      <a href="#/p/${p.id}/features" class="link small" style="font-weight:600">Quản lý 50 tính năng ${ICONS.arrowRight}</a>
    </div>
    ${selectedGroups.length ? `<div class="feat-summary-grid">
      ${selectedGroups.map((g) => `<div class="feat-sum-card">
        <div class="feat-sum-head">
          <div class="feat-sum-left">
            <span class="feat-sum-ico c${g.idx % 5}">${g.icon}</span>
            <span class="feat-sum-title">${esc(g.title)}</span>
          </div>
          ${chip(`${g.items.length} tính năng`, '')}
        </div>
        <ul class="feat-sum-list">
          ${g.items.map((it) => `<li>${ICONS.checkCircle}<span>${esc(it.title)}</span></li>`).join('')}
        </ul>
      </div>`).join('')}
    </div>` : EmptyState({
      icon: ICONS.sliders,
      title: 'Chưa chọn tính năng nào',
      desc: 'Mở tab Tính năng để tick chọn từ 50 tiêu chí chuẩn matbao.ws hoặc tải file yêu cầu của khách.',
      action: `<a href="#/p/${p.id}/features" class="primary btn-sm" style="display:inline-flex;align-items:center;gap:6px;padding:7px 14px;border-radius:8px;color:#fff;background:var(--primary);font-weight:600">Chọn tính năng ngay</a>`,
    })}
  </section>

  <section class="ds-card">
    <div class="card-hd">
      <div class="card-hd-left">
        <span class="card-hd-ico">${ICONS.paperclip}</span>
        <h2 class="card-hd-title">Tài liệu đính kèm &amp; Điểm cần làm rõ</h2>
      </div>
      <a href="#/p/${p.id}/discovery" class="link small" style="font-weight:600">Mở Khảo sát &amp; Phạm vi ${ICONS.arrowRight}</a>
    </div>
    <div class="grid2">
      <div style="padding:12px 14px;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--surface-hover)">
        <div class="small muted" style="font-weight:700;margin-bottom:8px">Tài liệu yêu cầu (${filesCount}) · Web mẫu (${refsCount})</div>
        ${filesCount ? P.files.map((f) => {
          const cx = f.analysis?.complexity;
          const st = f.analysis?.deep_scan?.doc_stats;
          return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border-subtle)">
            <div style="min-width:0">
              <div style="font-weight:600;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.filename)}</div>
              <div class="small muted">${cx ? `M${cx.level} – ${esc(cx.name)} (${cx.score}/${cx.max}đ)` : 'Đã đọc tài liệu'}${st ? ` · ${st.item_count} dòng (${st.custom_item_count} đặc thù)` : ''}</div>
            </div>
            ${st ? `<button type="button" class="btn-sm secondary" data-act="inspectFileScan" data-id="${f.id}">Xem ${st.item_count} dòng</button>` : ''}
          </div>`;
        }).join('') : ''}
        ${refsCount ? [...new Map(P.refs.map((x) => [x.url, x])).values()].map((x) => {
          const ru = P.runs.find((rn0) => rn0.url === x.url);
          return `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid var(--border-subtle)">
            <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer" style="font-weight:600;font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(domainLabel(x.url))}</a>
            ${!ru ? chip('Chưa quét', '') : ru.status === 'done' ? chip('Đã quét', 'ok') : ru.status === 'failed' ? chip('Lỗi', 'err') : chip('Đang quét…', 'warn')}
          </div>`;
        }).join('') : ''}
        ${!filesCount && !refsCount ? `<div class="small muted">Chưa có tài liệu hoặc web mẫu. <a href="#/p/${p.id}/discovery">Tải lên ngay →</a></div>` : ''}
      </div>

      <div style="padding:12px 14px;border:1px solid var(--border);border-radius:var(--radius-md);background:var(--surface-hover)">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span class="small muted" style="font-weight:700">Câu hỏi chặn cần làm rõ (${openBlocking.length})</span>
          ${openBlocking.length ? `<a href="#/p/${p.id}/reqs" class="small" style="font-weight:600">Trả lời →</a>` : ''}
        </div>
        ${openBlocking.length ? `<ul class="small" style="margin:0;padding-left:16px;display:flex;flex-direction:column;gap:5px;color:var(--text-2)">
          ${openBlocking.slice(0, 4).map((q) => `<li>${esc(q.text)}</li>`).join('')}
          ${openBlocking.length > 4 ? `<li class="muted">+${openBlocking.length - 4} câu hỏi khác…</li>` : ''}
        </ul>` : `<div style="display:flex;align-items:center;gap:7px;color:var(--success);font-size:13px;font-weight:600">${ICONS.checkCircle}<span>Không còn câu hỏi chặn đang mở</span></div>`}
      </div>
    </div>
  </section>

  <section class="ds-card">
    <div class="card-hd">
      <div class="card-hd-left">
        <span class="card-hd-ico">${ICONS.checkCircle}</span>
        <h2 class="card-hd-title">Tiến độ xử lý báo giá</h2>
      </div>
      <a href="#/p/${p.id}/history" class="link small" style="font-weight:600">Xem lịch sử cập nhật ${ICONS.arrowRight}</a>
    </div>
    <div class="h-stepper">
      ${[
        ['1', 'Soạn thảo & Khảo sát', p.created_at ? String(p.created_at).slice(0, 10) : 'Hoàn tất'],
        ['2', 'Làm rõ & Chốt phạm vi', openBlocking.length ? `Còn ${openBlocking.length} câu chặn` : 'Đang rà soát'],
        ['3', 'Trình duyệt báo giá', P.versions.length ? `${P.versions.length} phiên bản` : 'Chờ tạo bản chốt'],
        ['4', 'Đã duyệt & Gửi khách', P.status === 'approved' ? 'Đã phát hành' : 'Chờ phê duyệt'],
      ].map(([no, t, sub], idx) => {
        const cls = idx < stage ? 'done' : idx === stage ? 'active' : '';
        return `<div class="h-step ${cls}">
          <span class="h-step-dot">${idx < stage ? ICONS.check : no}</span>
          <span class="h-step-title">${esc(t)}</span>
          <span class="h-step-sub">${esc(sub)}</span>
        </div>`;
      }).join('')}
    </div>
  </section>`;
}

function nextStepCalloutHtml(P) {
  const id = P.project.id;
  const running = P.runs.filter((r) => r.status === 'queued' || r.status === 'running');
  const failed = P.runs.filter((r) => r.status === 'failed');
  const pending = P.requirements.filter((r) => r.decision === 'pending' || r.decision === 'ask');
  const included = P.requirements.filter((r) => r.decision === 'include');
  const blockingQ = P.questions.filter((q) => q.blocking && q.status === 'open');
  const surveyed = new Set(P.runs.map((r) => r.url));
  const unsurveyed = [...new Set(P.refs.map((r) => r.url).filter((u) => !surveyed.has(u)))];
  const msgs = [];
  if (unsurveyed.length && can('survey.run')) msgs.push(`Có ${unsurveyed.length} web mẫu chưa khảo sát (${unsurveyed.map(esc).join(', ')}). <button type="button" class="link small" data-act="surveyAll">Khảo sát ngay →</button>`);
  if (running.length) msgs.push(`Đang khảo sát ${running.map((r) => esc(domainLabel(r.url))).join(', ')} (1–4 phút). Hệ thống sẽ tự động cập nhật khi hoàn tất.`);
  if (!P.refs.length && !P.requirements.length && !(P.files || []).length) msgs.push(`Chưa có dữ liệu phạm vi: tải file yêu cầu hoặc thêm web mẫu tại <a href="#/p/${id}/discovery"><b>Khảo sát &amp; Yêu cầu →</b></a>`);
  if (failed.length && !running.length && !P.requirements.length) msgs.push(`Lượt khảo sát web mẫu gặp lỗi: ${esc(failed[0].error || '')} <a href="#/p/${id}/survey">Xem chi tiết →</a>`);
  if (pending.length) msgs.push(`Còn <b>${pending.length} yêu cầu</b> chờ quyết định (Làm / Bỏ). <a href="#/p/${id}/reqs">Chốt yêu cầu →</a>`);
  if (blockingQ.length) msgs.push(`Còn <b>${blockingQ.length} câu hỏi chặn</b> chưa trả lời trước khi chốt giá cố định. <a href="#/p/${id}/reqs">Trả lời ngay →</a>`);
  if (included.length && P.meta.auto_package && !P.project.pricing.package_code) msgs.push(`Đang dùng gói đề xuất tự động <b>${esc(P.meta.auto_package)}</b>. <a href="#/p/${id}/packages">So sánh &amp; chốt gói →</a>`);
  if (!msgs.length) return '';
  return `<div class="ds-callout ${blockingQ.length ? 'warn' : 'info'}">
    <span class="ds-callout-ico">${blockingQ.length ? ICONS.alert : ICONS.info}</span>
    <div>
      <div class="ds-callout-title">Hành động tiếp theo cho nhân viên Sales</div>
      <ul class="ds-callout-list">${msgs.map((m) => `<li>${m}</li>`).join('')}</ul>
    </div>
  </div>`;
}

// ==========================================================================
// TAB 02 — KHẢO SÁT & YÊU CẦU (Discovery: Docs & Brief | Website Survey | Reqs & Questions)
// ==========================================================================
function renderTabDiscovery(P, pkg) {
  const sub = S.sub.discovery || 'docs';
  const blockingCount = P.questions.filter((q) => q.blocking && q.status === 'open').length;
  const pendingCount = P.requirements.filter((r) => r.decision === 'pending' || r.decision === 'ask').length;
  return `
  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
    <div class="ws-subnav" role="tablist" aria-label="Phân mục Khảo sát & Yêu cầu">
      <button type="button" class="ws-subnav-btn ${sub === 'docs' ? 'on' : ''}" data-act="setSub" data-tab="discovery" data-sub="docs">Tài liệu &amp; Brief (${(P.files || []).length})</button>
      <button type="button" class="ws-subnav-btn ${sub === 'survey' ? 'on' : ''}" data-act="setSub" data-tab="discovery" data-sub="survey">Khảo sát web mẫu (${P.refs.length})</button>
      <button type="button" class="ws-subnav-btn ${sub === 'reqs' ? 'on' : ''}" data-act="setSub" data-tab="discovery" data-sub="reqs">Chốt yêu cầu &amp; Làm rõ${blockingCount + pendingCount ? ` (${blockingCount + pendingCount})` : ''}</button>
    </div>
  </div>
  <section class="ds-card" style="margin-top:12px">
    ${SectionHeader({ title: 'Thông số quy mô', subtitle: 'Số sản phẩm, bài viết, dung lượng lưu trữ… tự điền từ web mẫu / tài liệu — sửa tay theo nhu cầu khách, gói và giá tính lại ngay.' })}
    ${scopeGridHtml(P, pkg)}
  </section>
  ${sub === 'docs' ? renderDiscoveryDocs(P) : sub === 'survey' ? renderDiscoverySurvey(P) : renderDiscoveryReqs(P)}`;
}

function renderDiscoveryDocs(P) {
  const p = P.project;
  const draft = getDraft(p);
  const dirty = hasUnsavedDraft(p);
  const sug = S.briefSug;
  return `
  <section class="ds-card">
    ${SectionHeader({
      title: 'Tài liệu tính năng khách hàng gửi',
      subtitle: 'Tải lên file Word, Excel, CSV, PDF, PowerPoint hoặc TXT — tự động bóc tách phân hệ, chấm điểm độ phức tạp và tính giá.',
    })}
    ${reqFilesBoxHtml(P, 'quick')}
  </section>

  ${measureTableHtml(S.quick)}

  <section class="ds-card">
    ${SectionHeader({
      title: 'Hồ sơ chi tiết & Mô tả nhu cầu (Brief)',
      subtitle: 'Chỉnh sửa thông tin đầy đủ và phân tích mô tả bằng văn bản để gợi ý danh mục tính năng.',
    })}
    <div id="draftBanner" class="draft-banner" style="margin-bottom:14px" ${dirty ? '' : 'hidden'}>
      <span>Bạn đang có thay đổi chưa lưu trong biểu mẫu này.</span>
      <div style="display:flex;gap:8px">
        <button type="button" class="secondary btn-sm" data-act="discardDraft">Hủy thay đổi</button>
        <button type="button" class="primary btn-sm" data-act="saveProfile">${ICONS.save}<span>Lưu ngay</span></button>
      </div>
    </div>
    <div class="grid2">
      <label class="f">Tên dự án<input data-pf="name" value="${esc(draft.name)}" ${can('project.edit') ? '' : 'disabled'}></label>
      <label class="f">Khách hàng<input data-pf="customer_name" value="${esc(draft.customer_name)}" ${can('project.edit') ? '' : 'disabled'}></label>
      <label class="f">Liên hệ<input data-pf="customer_contact" value="${esc(draft.customer_contact)}" ${can('project.edit') ? '' : 'disabled'}></label>
      <label class="f">Ngân sách khách (VND)<input data-pf="budget" type="number" value="${esc(draft.budget)}" ${can('project.edit') ? '' : 'disabled'}></label>
    </div>
    <label class="f" style="margin-top:12px">Brief / yêu cầu chi tiết từ khách hàng
      <textarea id="qBrief" data-pf="brief" style="min-height:110px" placeholder="Ví dụ: Cần 7 mẫu trang, khoảng 50 sản phẩm, giỏ hàng, chat Zalo, đa ngôn ngữ, đồng bộ MISA eShop…" ${can('project.edit') ? '' : 'disabled'}>${esc(draft.brief)}</textarea>
    </label>
    <div class="row" style="margin-top:12px">
      <button type="button" class="primary" data-act="saveProfile" ${can('project.edit') ? '' : 'disabled'}>${ICONS.save}<span>Lưu hồ sơ</span></button>
      <button type="button" class="secondary" data-act="applyBrief" ${can('requirement.edit') ? '' : 'disabled'}>${ICONS.sparkles}<span>Đọc mô tả → Tự chọn tính năng</span></button>
      <button type="button" class="secondary" data-act="suggestBrief" ${can('requirement.edit') ? '' : 'disabled'}>Phân tích → Xem bảng đề xuất</button>
    </div>
    ${sug ? `<div style="margin-top:16px;padding:14px;border-radius:10px;border:1px solid var(--border);background:var(--surface-hover)">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
        <div><b>Đề xuất${sug.filename ? ` từ file "${esc(sug.filename)}"` : ' từ brief'}</b> <span class="muted small">(${esc(sug.engine)})</span></div>
        ${sug.warning ? chip(sug.warning, 'warn') : ''}
      </div>
      <div class="tablewrap"><table><thead><tr><th style="width:36px"></th><th>Tính năng</th><th>Ý định</th><th class="n">SL</th><th>Căn cứ</th></tr></thead><tbody>
      ${sug.items.map((it, i) => `<tr><td><input type="checkbox" data-sug="${i}" ${it.wanted ? 'checked' : ''}></td><td><b>${esc(it.title)}</b></td><td>${it.wanted ? chip('Có', 'ok') : chip('Không làm', 'err')}</td><td class="n">${esc(it.quantity ?? '—')}</td><td class="small muted">${esc(it.evidence)}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Không nhận ra tính năng chuẩn nào từ mô tả.</td></tr>'}
      </tbody></table></div>
      ${sug.unmapped?.length ? `<div class="file-unmapped small" style="margin-top:10px"><b>Yêu cầu đặc thù ngoài danh mục chuẩn (${sug.unmapped.length}):</b><ul>${sug.unmapped.map((u) => `<li><b>${esc(u.title)}</b>${u.tier_label ? ` (${esc(u.tier_label)})` : ''}</li>`).join('')}</ul></div>` : ''}
      ${sug.open_questions?.length ? `<div class="small" style="margin-top:10px"><b>Câu hỏi cần làm rõ:</b><ul style="margin:4px 0 0 18px">${sug.open_questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ul></div>` : ''}
      ${sug.items.length ? `<div style="margin-top:12px"><button type="button" class="primary btn-sm" data-act="applySuggest">Thêm các mục đã chọn vào Yêu cầu</button></div>` : ''}
    </div>` : ''}
  </section>`;
}

function renderDiscoverySurvey(P) {
  const evByRun = {};
  for (const e of P.evidence) (evByRun[e.run_id] ||= []).push(e);
  const runOf = (url) => P.runs.find((x) => x.url === url);

  return `
  <section class="ds-card">
    ${SectionHeader({
      title: 'Website mẫu tham khảo & Bộ quét tự động',
      subtitle: 'Crawler chỉ đọc HTTP/HTTPS công khai, tôn trọng robots.txt, lấy mẫu đại diện theo nhóm mẫu trang (mặc định 20 URL).',
      actions: P.refs.length && can('survey.run') ? `<button type="button" class="secondary btn-sm" data-act="surveyAll">${ICONS.refresh}<span>Quét tất cả</span></button>` : '',
    })}
    ${P.refs.length ? `<div class="tablewrap"><table><thead><tr><th>Website &amp; Ghi chú học theo</th><th>Trạng thái quét</th><th class="n">Giới hạn URL</th><th style="text-align:right">Thao tác</th></tr></thead><tbody>
      ${P.refs.map((r) => {
        const ru = runOf(r.url);
        return `<tr>
          <td>
            <div style="display:flex;align-items:center;gap:6px"><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" style="font-weight:600">${esc(r.url)}</a>${ICONS.externalLink}</div>
            <input class="w" style="margin-top:6px;min-height:32px;font-size:12.5px" data-refnote="${r.id}" placeholder="Ghi chú phần cần học theo (giao diện, nội dung, luồng nghiệp vụ)…" value="${esc(r.learn_notes || '')}" ${can('project.edit') ? '' : 'disabled'}>
          </td>
          <td>${!ru ? chip('Chưa quét', '') : ru.status === 'done' ? statusChip('Đã quét xong', 'ok') : ru.status === 'failed' ? statusChip('Quét lỗi', 'err') : statusChip('Đang quét…', 'warn')}</td>
          <td class="n"><input class="num" type="number" min="1" max="40" value="20" id="mx${r.id}" style="min-height:32px;width:68px"></td>
          <td style="text-align:right;white-space:nowrap">
            <button type="button" class="secondary btn-sm" data-act="survey" data-id="${r.id}" ${can('survey.run') ? '' : 'disabled'}>Quét</button>
            ${can('project.edit') ? `<button type="button" class="link danger-link small" data-act="delRef" data-id="${r.id}">Xóa</button>` : ''}
          </td>
        </tr>`;
      }).join('')}
    </tbody></table></div>` : EmptyState({
      icon: ICONS.globe,
      title: 'Chưa có website mẫu tham khảo',
      desc: 'Nhập tên miền website mẫu bên dưới để quét tự động cấu trúc, giao diện và danh sách tính năng.',
    })}
    ${can('project.edit') ? `<div class="row" style="margin-top:12px">
      <div class="input-icon-wrap" style="flex:1">
        ${ICONS.link}
        <input id="newRef" placeholder="Thêm tên miền web mẫu mới, ví dụ: tuongnguyenwater.com">
      </div>
      <button type="button" class="primary" data-act="addRef">${ICONS.plus}<span>Thêm &amp; quét</span></button>
    </div>` : ''}
    ${scannerHtml()}${objectiveVolumesPanelHtml(P, activePackage(P).pkg, Object.fromEntries(P.requirements.map((x) => [x.feature, x])), { compact: true })}
  </section>

  ${measureTableHtml(S.quick)}

  ${P.runs.map((run) => {
    const c = run.coverage || {}; const ev = evByRun[run.id] || [];
    const pages = ev.filter((e) => e.kind === 'page');
    const mobiles = Object.fromEntries(ev.filter((e) => e.kind === 'page_mobile').map((e) => [e.url, e]));
    return `<section class="ds-card">
      ${SectionHeader({
        title: `Lần khảo sát #${run.id} — ${domainLabel(run.url)}`,
        subtitle: `${run.url} · ${run.finished_at || run.created_at}`,
        badge: statusChip({ queued: 'Đang chờ', running: 'Đang chạy…', done: 'Hoàn tất', failed: 'Lỗi' }[run.status], { done: 'ok', failed: 'err', running: 'warn', queued: 'warn' }[run.status]),
      })}
      ${run.error ? `<div class="ps-alert-list fatal" style="margin-bottom:12px">${esc(run.error)}</div>` : ''}
      ${run.status === 'done' || c.discovered != null ? `
        <div class="kpis" style="margin-bottom:12px">
          <div class="kpi"><div class="l">URL phát hiện</div><div class="v">${num(c.discovered)}</div></div>
          <div class="kpi"><div class="l">Trang đã đọc</div><div class="v">${num(c.read)}</div></div>
          <div class="kpi"><div class="l">Đọc lỗi / bị chặn</div><div class="v">${num(c.failed)}</div></div>
          <div class="kpi"><div class="l">Nhóm mẫu trang</div><div class="v">${num(c.template_groups)}</div></div>
          <div class="kpi"><div class="l">Nền tảng</div><div class="v small">${esc(c.generator || 'Không rõ')}</div></div>
        </div>
        <details style="margin-bottom:12px"><summary class="small" style="font-weight:600">Xem nhóm mẫu trang (${run.templates.length})</summary>
          <div class="tablewrap" style="margin-top:8px"><table><thead><tr><th>Mẫu</th><th class="n">Số URL</th><th class="n">Đã đọc</th><th>Ví dụ</th></tr></thead><tbody>
          ${run.templates.map((t) => `<tr><td><b>${esc(t.template)}</b></td><td class="n">${num(t.url_count)}</td><td class="n">${t.sampled ?? 0}</td><td class="small muted">${(t.examples || []).slice(0, 2).map(esc).join('<br>')}</td></tr>`).join('')}
          </tbody></table></div>
        </details>
        <div class="tablewrap"><table><thead><tr><th style="width:260px">Ảnh chụp (Desktop / Mobile)</th><th>Trang mẫu &amp; Tính năng nhận diện</th></tr></thead><tbody>
        ${pages.map((e) => {
          const feats = ev.filter((f) => f.kind === 'feature' && f.url === e.url);
          const m = mobiles[e.url];
          const shot = (x, cls, alt) => (x?.asset_path ? `<a href="/storage/${esc(x.asset_path)}" target="_blank"><img ${cls} src="/storage/${esc(x.asset_path)}" alt="${alt}"${cls ? '' : ' style="width:170px"'}></a>` : '');
          const shots = shot(e, '', 'desktop') + shot(m, 'class="m"', 'mobile');
          return `<tr>
            <td><div class="thumbs">${shots || '<span class="small muted">Ảnh chụp đã được dọn — bấm Quét lại để chụp mới.</span>'}</div></td>
            <td>
              <div><b>${esc(e.code)}</b> <a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${esc(e.url)}</a></div>
              <div class="small muted" style="margin-top:2px">${esc(e.detail)} · ${esc(e.captured_at)}</div>
              <div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:5px">${feats.map((f) => `<span title="${esc(f.code + ': ' + f.detail)}">${chip(f.feature + (f.verification !== 'observed' ? ' (suy luận)' : ''), f.verification === 'observed' ? 'ok' : 'warn')}</span>`).join('')}</div>
            </td>
          </tr>`;
        }).join('')}
        ${ev.filter((e) => e.kind === 'unreadable').map((e) => `<tr><td>${chip('Chưa kiểm tra được', 'err')}</td><td><b>${esc(e.code)}</b> ${esc(e.url)}<div class="small muted">${esc(e.detail)}</div></td></tr>`).join('')}
        </tbody></table></div>
      ` : ''}
    </section>`;
  }).join('')}`;
}

function renderDiscoveryReqs(P) {
  const cat = S.meta.catalog;
  const evMap = Object.fromEntries(P.evidence.map((e) => [e.code, e]));
  const hasPending = P.requirements.some((r) => r.decision === 'pending' || r.decision === 'ask');

  return `
  <section class="ds-card ds-card-flush">
    <div class="ds-card-pad">
      ${SectionHeader({
        title: `Danh sách yêu cầu (${P.requirements.length})`,
        subtitle: 'Phạm vi khách xác nhận ("Làm") quyết định việc tính giá. Các mục "Suy luận" nên xác nhận lại với khách.',
        actions: hasPending && can('requirement.decide') ? `
          <button type="button" class="primary btn-sm" data-act="bulkDecide" data-d="include">Làm tất cả mục chờ</button>
          <button type="button" class="secondary btn-sm" data-act="bulkDecide" data-d="exclude">Bỏ tất cả mục chờ</button>
        ` : '',
      })}
    </div>
    <div class="tablewrap"><table><thead><tr><th>Mã</th><th>Yêu cầu</th><th>Nguồn</th><th>Dẫn chứng</th><th class="n">Khối lượng</th><th>Quyết định</th><th>Tiêu chí nghiệm thu</th><th></th></tr></thead><tbody>
      ${P.requirements.map((r) => `<tr class="${r.decision === 'exclude' ? 'excluded' : ''}">
        <td class="small muted" style="white-space:nowrap">${esc(r.code)}</td>
        <td><b>${esc(r.title)}</b><div class="small muted">${esc(r.feature || '')}</div></td>
        <td>${chip(SRC[r.source_kind][0], SRC[r.source_kind][1])}</td>
        <td class="small muted">${r.evidence_codes.map((c) => `<span title="${esc(evMap[c] ? evMap[c].url + ' — ' + evMap[c].detail : '')}">${esc(c)}</span>`).join(', ') || '—'}</td>
        <td class="n" style="white-space:nowrap"><input class="num" style="min-height:32px;width:72px" type="number" step="any" data-rq="${r.id}" data-k="quantity" value="${esc(r.quantity ?? '')}" ${can('requirement.edit') ? '' : 'disabled'}> <span class="small muted">${esc(r.unit || '')}</span></td>
        <td><select style="min-height:32px" data-rq="${r.id}" data-k="decision" ${can('requirement.decide') ? '' : 'disabled'}>${Object.entries(DEC).map(([k, v]) => `<option value="${k}" ${r.decision === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td><input class="w" style="min-height:32px;min-width:160px" data-rq="${r.id}" data-k="acceptance" value="${esc(r.acceptance || '')}" placeholder="Đo được: số lượng, quy tắc…" ${can('requirement.edit') ? '' : 'disabled'}></td>
        <td>${can('requirement.edit') ? `<button type="button" class="link danger-link small" data-act="delReq" data-id="${r.id}">Xóa</button>` : ''}</td>
      </tr>`).join('') || `<tr><td colspan="8">${EmptyState({ title: 'Chưa có yêu cầu nào', desc: 'Tải file yêu cầu, khảo sát web mẫu hoặc thêm thủ công bên dưới.' })}</td></tr>`}
    </tbody></table></div>
    ${can('requirement.edit') ? `<div class="ds-card-pad" style="border-top:1px solid var(--border-subtle);background:var(--surface-hover)">
      <div class="row">
        <label class="f">Thêm yêu cầu mới<select id="nr_feature">${cat.features.map((f) => `<option value="${f.code}">${esc(f.title)}</option>`).join('')}</select></label>
        <label class="f" style="min-width:90px">Khối lượng<input id="nr_qty" type="number" class="num"></label>
        <label class="f" style="flex:1">Tiêu chí nghiệm thu<input id="nr_acc" placeholder="Điều kiện nghiệm thu cụ thể…"></label>
        <button type="button" class="secondary" data-act="addReq">${ICONS.plus}<span>Thêm</span></button>
      </div>
    </div>` : ''}
  </section>

  <section class="ds-card ds-card-flush">
    <div class="ds-card-pad">
      ${SectionHeader({
        title: `Câu hỏi làm rõ (${P.questions.length})`,
        subtitle: 'Câu hỏi "Chặn" cần được trả lời trước khi phát hành báo giá giá cố định.',
      })}
    </div>
    <div class="tablewrap"><table><thead><tr><th>Mã</th><th>Câu hỏi</th><th>Yêu cầu</th><th>Chặn</th><th>Câu trả lời của khách / Sales</th><th>Trạng thái</th></tr></thead><tbody>
      ${P.questions.map((q) => {
        const rq = P.requirements.find((x) => x.id === q.requirement_id);
        return `<tr class="${q.status === 'dropped' ? 'excluded' : ''}">
          <td class="small muted" style="white-space:nowrap">${esc(q.code)}</td>
          <td>${esc(q.text)}</td>
          <td class="small muted">${esc(rq?.code || 'Chung')}</td>
          <td><input type="checkbox" data-q="${q.id}" data-k="blocking" ${q.blocking ? 'checked' : ''} ${can('requirement.edit') ? '' : 'disabled'} aria-label="Câu hỏi chặn"></td>
          <td><input class="w" style="min-height:32px;min-width:180px" data-q="${q.id}" data-k="answer" value="${esc(q.answer || '')}" placeholder="Nhập câu trả lời xác nhận…" ${can('requirement.edit') ? '' : 'disabled'}></td>
          <td>${statusChip({ open: 'Đang mở', answered: 'Đã trả lời', dropped: 'Bỏ' }[q.status], { open: q.blocking ? 'err' : 'warn', answered: 'ok', dropped: '' }[q.status])}</td>
        </tr>`;
      }).join('') || `<tr><td colspan="6">${EmptyState({ title: 'Không có câu hỏi làm rõ', desc: 'Mọi phạm vi hiện chưa phát sinh câu hỏi mở.' })}</td></tr>`}
    </tbody></table></div>
    ${can('requirement.edit') ? `<div class="ds-card-pad" style="border-top:1px solid var(--border-subtle);background:var(--surface-hover)">
      <div class="row" style="align-items:center">
        <input id="nq_text" placeholder="Thêm câu hỏi cần làm rõ với khách…" style="flex:1">
        <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;cursor:pointer"><input type="checkbox" id="nq_block"> Câu hỏi chặn</label>
        <button type="button" class="secondary" data-act="addQ">${ICONS.plus}<span>Thêm câu hỏi</span></button>
      </div>
    </div>` : ''}
  </section>`;
}

// ==========================================================================
// TAB 03 — GÓI DỊCH VỤ (Packages Comparison: ZERO vs HERO & Ranked matbao.ws Packages)
// ==========================================================================
function renderTabPackages(P, pkg, pkgCode) {
  const O = S.quick?.options; const c = S.quick?.complexity;
  const editDecide = can('requirement.decide');
  const isFileSrc = c?.source === 'file' && !P.refs?.length;
  const rec = S.rec;

  return `
  <section class="ds-card">
    ${SectionHeader({ title: 'Thông số quy mô', subtitle: 'Nhập số sản phẩm, bài viết, dung lượng lưu trữ, giao diện & bố cục theo nhu cầu khách — gói và giá tính lại ngay.' })}
    ${scopeGridHtml(P, pkg)}
  </section>
  ${rec?.zero_hidden_reason ? `<div class="ds-callout accent">
    <span class="ds-callout-ico">${ICONS.info}</span>
    <div>
      <div class="ds-callout-title">Chỉ áp dụng dòng HERO (May đo) cho hồ sơ này</div>
      <div class="small" style="color:var(--text-2)">${esc(rec.zero_hidden_reason)} Hệ thống tự động xếp thẳng vào đúng bậc gói HERO tương ứng tổng quy mô dự án.</div>
    </div>
  </div>` : ''}
  ${O ? `<section class="ds-card">
    ${SectionHeader({
      title: 'Hai phương án triển khai cho khách hàng',
      subtitle: 'Chuyển đổi nhanh giữa phương án giao diện dựng sẵn (ZERO) và may đo thiết kế độc quyền (HERO).',
    })}
    <div class="opt-cards">
      <button type="button" class="opt-card ${O.mode === 'economy' ? 'active' : ''}" data-act="designMode" data-mode="economy" ${editDecide ? '' : 'disabled'}>
        <div class="opt-top">
          <span class="opt-badge eco">Tiết kiệm</span>
          ${O.mode === 'economy' ? chip('Đang áp dụng', 'ok') : ''}
        </div>
        <div class="opt-pkg">${esc(O.economy.package || 'Dòng ZERO')}${O.economy.package_name ? ' – ' + esc(O.economy.package_name) : ''}</div>
        <div class="opt-price">${vnd(O.economy.price)}</div>
        <div class="opt-desc">Giao diện dựng sẵn chuẩn SEO, tối ưu tốc độ tải trang, đáp ứng danh mục tính năng chuẩn với chi phí đầu tư tối ưu nhất.</div>
      </button>
      <button type="button" class="opt-card ${O.mode !== 'economy' ? 'active' : ''}" data-act="designMode" data-mode="match" ${editDecide ? '' : 'disabled'}>
        <div class="opt-top">
          <span class="opt-badge hero">${isFileSrc ? 'May đo theo tài liệu' : 'May đo giao diện riêng'}</span>
          ${O.mode !== 'economy' ? chip('Đang áp dụng', 'accent') : ''}
        </div>
        <div class="opt-pkg">${esc(O.match.package || 'Dòng HERO')}${O.match.package_name ? ' – ' + esc(O.match.package_name) : ''}</div>
        <div class="opt-price">${vnd(O.match.price)}</div>
        <div class="opt-desc">Thiết kế may đo độc quyền (mức M${O.level} – ${LEVEL_NAME[O.level] || ''}) theo ${isFileSrc ? 'cấu trúc và độ phức tạp trong tài liệu yêu cầu' : 'nhận diện và bố cục của web mẫu'}.</div>
      </button>
    </div>
  </section>` : ''}

  <section class="ds-card ds-card-flush">
    <div class="ds-card-pad">
      ${SectionHeader({
        title: 'So sánh & đề xuất tất cả gói matbao.ws',
        subtitle: 'Đối chiếu phạm vi đã chọn với bảng 71 tiêu chí matbao.ws: mục có trong gói không tính lại, vượt hạn mức cộng add-on, ngoài gói tính theo dự toán.',
        actions: `
          ${P.project.pricing.package_code && can('pricing.edit') ? `<button type="button" class="secondary btn-sm" data-act="autoPkg">${ICONS.refresh}<span>Tự chọn gói tối ưu</span></button>` : ''}
          <button type="button" class="secondary btn-sm" data-act="recommend">Tính lại đề xuất</button>
        `,
      })}
    </div>
    ${rec?.ranked?.length ? `<div class="tablewrap"><table><thead><tr><th>Gói dịch vụ</th><th class="n">Giá niêm yết</th><th class="n">Tổng giá (chưa VAT)</th><th>Add-on cộng thêm</th><th>Hạng mục ngoài gói</th><th style="text-align:right">Chọn</th></tr></thead><tbody>
      ${rec.ranked.map((x, i) => `<tr ${x.code === pkgCode ? 'style="background:var(--primary-soft)"' : ''}>
        <td>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
            <b>${esc(x.code)}</b> <span class="muted">${esc(x.name)}</span>
            ${i === 0 ? chip('Tối ưu nhất', 'ok') : ''}
            ${x.code === pkgCode ? chip('Đang dùng', 'accent') : ''}
            ${x.below_floor ? chip('Dưới giá sàn', 'err') : ''}
          </div>
          ${x.upgrade_reason ? `<div class="small muted" style="margin-top:2px">${esc(x.upgrade_reason)}</div>` : ''}
        </td>
        <td class="n">${x.package_price.min === x.package_price.max ? vnd(x.package_price.min) : trieu(x.package_price.min) + ' – ' + trieu(x.package_price.max)}</td>
        <td class="n"><b>${vnd(x.price_list)}</b></td>
        <td class="small">${x.addons.map((a) => `${esc(a.name.replace(/\s*\(.*\)$/, ''))} ×${a.qty}`).join('<br>') || '<span class="muted">—</span>'}</td>
        <td class="small">${x.extra_lines.slice(0, 4).map(esc).join('<br>') || '<span class="muted">Gồm trọn phạm vi</span>'}${x.extra_lines.length > 4 ? `<br><span class="muted">+${x.extra_lines.length - 4} mục khác</span>` : ''}</td>
        <td style="text-align:right">${x.code === pkgCode ? chip('Đang chọn', 'ok') : `<button type="button" class="secondary btn-sm" data-act="pickPkg" data-code="${esc(x.code)}" ${can('pricing.edit') ? '' : 'disabled'}>Chọn gói</button>`}</td>
      </tr>`).join('')}
      ${(S.quick?.options && !rec.zero_hidden_reason ? (rec.economy || []) : []).map((x) => `<tr ${x.code === pkgCode ? 'style="background:var(--primary-soft)"' : ''}>
        <td><div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><b>${esc(x.code)}</b> <span class="muted">${esc(x.name)}</span> ${chip('Dòng Tiết kiệm', '')}</div></td>
        <td class="n">${vnd(x.package_price.min)}</td>
        <td class="n"><b>${vnd(x.price_list)}</b></td>
        <td class="small">${x.addons.map((a) => `${esc(a.name.replace(/\s*\(.*\)$/, ''))} ×${a.qty}`).join('<br>') || '<span class="muted">—</span>'}</td>
        <td class="small">${x.extra_lines.slice(0, 3).map(esc).join('<br>') || '<span class="muted">Gồm trọn phạm vi</span>'}</td>
        <td style="text-align:right">${x.code === pkgCode ? chip('Đang chọn', 'ok') : `<button type="button" class="secondary btn-sm" data-act="pickPkg" data-code="${esc(x.code)}" data-eco="1" ${can('pricing.edit') ? '' : 'disabled'}>Chọn gói</button>`}</td>
      </tr>`).join('')}
      ${(rec.ineligible || []).filter((x) => !((rec.zero_hidden_reason || (!S.quick?.options && rec.ranked.every((y) => y.line === 'WEB_HERO'))) && (x.line === 'WEB_ZERO' || /^ZERO\b/i.test(x.code || '')))).map((x) => `<tr class="excluded">
        <td><b>${esc(x.code)}</b> ${esc(x.name)}</td>
        <td class="n">${trieu(x.package_price.min)}</td>
        <td colspan="4" class="small muted">Không phù hợp: ${esc(x.blocker)}</td>
      </tr>`).join('')}
    </tbody></table></div>` : EmptyState({
      icon: ICONS.cube,
      title: 'Chưa có bảng đề xuất gói',
      desc: 'Hãy chọn ít nhất một tính năng hoặc tải file yêu cầu để hệ thống đối chiếu và xếp hạng các gói matbao.ws.',
    })}
  </section>`;
}

// ==========================================================================
// TAB 04 — DANH SÁCH TÍNH NĂNG (Accordion + Search + Status Filter + Detail Drawer)
// ==========================================================================
function ensureOpenFeatCats(P) {
  if (S.openFeatCats instanceof Set) return;
  const reqBy = Object.fromEntries(P.requirements.map((x) => [x.feature, x]));
  S.openFeatCats = new Set();
  FEATURE_CATS.forEach((c, idx) => {
    const hasSelected = c.codes.some((cd) => reqBy[cd]?.decision === 'include');
    if (hasSelected || idx < 2) S.openFeatCats.add(c.id);
  });
}

function buildFeatureListHtml(P, pkgCode) {
  const cat = S.meta.catalog;
  const reqBy = Object.fromEntries(P.requirements.map((x) => [x.feature, x]));
  const cov = P.applied?.coverage || {};
  const covOf = (rq) => (rq ? cov[`${rq.feature}:${rq.id}`] : null);
  const Q = S.quick;
  const qNorm = normStr(S.featQuery).trim();
  const fMode = S.featFilter || 'all';
  const editDecide = can('requirement.decide');

  const isPaidFeat = (code) => {
    const rq = reqBy[code]; const on = rq?.decision === 'include'; const c = covOf(rq); const mg = Q?.marginal?.[code];
    if (on && c && c.status !== 'included') return true;
    if (!on && mg && mg.delta > 0) return true;
    return false;
  };
  const isObservedFeat = (code) => {
    const rq = reqBy[code];
    return !!(rq && rq.evidence_codes?.length);
  };

  const matchFeat = (code) => {
    const f = cat.features.find((x) => x.code === code);
    if (!f) return false;
    const on = reqBy[code]?.decision === 'include';
    if (fMode === 'selected' && !on) return false;
    if (fMode === 'unselected' && on) return false;
    if (fMode === 'paid' && !isPaidFeat(code)) return false;
    if (fMode === 'observed' && !isObservedFeat(code)) return false;
    if (!qNorm) return true;
    const n = FEATURE_NOTE[code];
    const note = typeof n === 'function' ? n(S.meta.feature_tiers?.[code]) : (n || '');
    return normStr(`${f.code} ${f.title} ${note}`).includes(qNorm);
  };

  const featRow = (code) => {
    const f = cat.features.find((x) => x.code === code); if (!f) return '';
    const rq = reqBy[code]; const on = rq?.decision === 'include'; const c = covOf(rq);
    const mg = Q?.marginal?.[code];
    const inBase = Q?.baseline && code in (Q.baseline.features || {});
    const n = FEATURE_NOTE[code];
    const note = typeof n === 'function' ? n(S.meta.feature_tiers?.[code]) : (n || '');

    let priceTag = '';
    if (on && c && c.status !== 'included') {
      priceTag = `<span class="feat-price-tag paid">${c.status === 'paid_addon' || c.status === 'capacity' ? '+ Mua thêm' : '+ Ngoài gói'}</span>`;
    } else if (mg) {
      if (!on) {
        priceTag = mg.delta > 0
          ? `<span class="feat-price-tag paid" title="${mg.package && mg.package !== Q.current.package ? 'Cần gói ' + esc(mg.package) + ' hoặc tính thêm' : 'Cộng thêm vào báo giá'}">+${money(mg.delta)}</span>`
          : '<span class="feat-price-tag free">0 ₫ (Trong gói)</span>';
      } else if (Q.baseline && !inBase) {
        const t = S.meta.feature_tiers?.[code];
        priceTag = `<span class="feat-price-tag paid">Phát sinh${t && !t.all ? ' · ' + esc(t.code) : ''}</span>`;
      } else {
        priceTag = '<span class="feat-price-tag included">Đã gồm gói</span>';
      }
    } else if (on) {
      priceTag = '<span class="feat-price-tag included">Đang chọn</span>';
    }

    const tags = [];
    if (rq && rq.evidence_codes?.length) {
      tags.push(rq.source_kind === 'observed' ? chip('Web mẫu có', 'ok') : chip('Cần xác nhận', 'warn'));
    }
    if (on && c?.note && c.note !== 'Có trong gói') {
      tags.push(chip(c.note, c.status === 'included' ? 'ok' : 'accent'));
    }

    const qtyBox = on && INLINE_QTY_FEATURES.has(code)
      ? `<span class="feat-qty-row" onclick="event.stopPropagation()"><span>SL:</span><input type="number" min="1" step="1" data-fqty="${code}" value="${esc(rq?.quantity ?? f.default_qty ?? 1)}" ${editDecide ? '' : 'disabled'} aria-label="Số lượng ${esc(f.title)}"><span>${esc(f.unit || '')}</span></span>`
      : '';

    return `<div class="feat-row ${on ? 'on' : ''}">
      <div class="feat-check-wrap">
        <input type="checkbox" id="fc_${code}" data-qfeat="${code}" ${on ? 'checked' : ''} ${editDecide ? '' : 'disabled'}>
      </div>
      <label class="feat-content" for="fc_${code}">
        <div class="feat-top-line">
          <span class="feat-name">${esc(f.title)}</span>
          ${priceTag}
        </div>
        ${note ? `<div class="feat-note">${esc(note)}</div>` : ''}
        ${tags.length || qtyBox ? `<div class="feat-meta-bar">${tags.join('')}${qtyBox}</div>` : ''}
      </label>
      <button type="button" class="feat-info-btn" data-act="inspectFeature" data-code="${code}" title="Xem chi tiết tiêu chí & định mức" aria-label="Xem chi tiết ${esc(f.title)}">${ICONS.info}</button>
    </div>`;
  };

  if (S.featView === 'tier') {
    const curRank = pkgCode ? packageOrder().findIndex((x) => x.p.code === pkgCode) : -1;
    const blocks = featureGroups().map((g) => {
      const visible = g.codes.filter(matchFeat);
      if (!visible.length) return '';
      const t = g.tier;
      const title = g.key === 'ALL' ? 'Có sẵn trong mọi gói' : g.key === 'NONE' ? 'Hạng mục ngoài gói (tính riêng)' : `${t.code} · ${t.name}`;
      const sub = g.key === 'ALL' ? 'Gói ZERO và HERO nào cũng bao gồm' : g.key === 'NONE' ? 'Tính thêm theo định mức giờ công' : `Tối thiểu từ gói ${t.code} (${trieu(t.price)})`;
      const nOn = g.codes.filter((cd) => reqBy[cd]?.decision === 'include').length;
      const tone = g.key === 'ALL' || (curRank >= 0 && g.rank <= curRank) ? 'ok' : nOn ? 'accent' : '';
      return Accordion({
        id: 'tier_' + g.key,
        title,
        subtitle: sub,
        icon: ICONS.cube,
        badge: chip(`${nOn}/${g.codes.length} chọn`, tone),
        open: !!qNorm || fMode !== 'all' || nOn > 0 || g.key === 'ALL',
        body: `<div class="feat-grid">${visible.map(featRow).join('')}</div>`,
      });
    }).filter(Boolean);
    return blocks.length ? `<div class="ds-acc-list">${blocks.join('')}</div>` : EmptyState({
      icon: ICONS.search,
      title: 'Không có tính năng khớp bộ lọc',
      desc: 'Thử xóa từ khóa tìm kiếm hoặc chuyển sang bộ lọc "Tất cả".',
      action: `<button type="button" class="secondary btn-sm" data-act="resetFeatFilter">Đặt lại bộ lọc</button>`,
    });
  }

  ensureOpenFeatCats(P);
  const blocks = FEATURE_CATS.map((c) => {
    const visible = c.codes.filter(matchFeat);
    if (!visible.length) return '';
    const onCount = c.codes.filter((cd) => reqBy[cd]?.decision === 'include').length;
    const isOpen = !!qNorm || fMode !== 'all' || S.openFeatCats.has(c.id);
    return Accordion({
      id: c.id,
      title: c.title,
      subtitle: c.desc,
      icon: c.icon,
      badge: chip(`${onCount}/${c.codes.length} đang chọn`, onCount > 0 ? 'accent' : ''),
      open: isOpen,
      body: `<div class="feat-grid">${visible.map(featRow).join('')}</div>`,
    });
  }).filter(Boolean);

  return blocks.length ? `<div class="ds-acc-list">${blocks.join('')}</div>` : EmptyState({
    icon: ICONS.search,
    title: 'Không có tính năng khớp bộ lọc',
    desc: 'Thử xóa từ khóa tìm kiếm hoặc chọn bộ lọc khác.',
    action: `<button type="button" class="secondary btn-sm" data-act="resetFeatFilter">Đặt lại bộ lọc</button>`,
  });
}

function renderTabFeatures(P, pkgCode) {
  const reqBy = Object.fromEntries(P.requirements.map((x) => [x.feature, x]));
  const totalSelected = QUICK_FEATURES.filter((cd) => reqBy[cd]?.decision === 'include').length;
  const totalObserved = QUICK_FEATURES.filter((cd) => reqBy[cd]?.evidence_codes?.length).length;
  const running = P.runs.filter((x) => x.status === 'queued' || x.status === 'running');
  const filters = [
    ['all', `Tất cả (${QUICK_FEATURES.length})`],
    ['selected', `Đang chọn (${totalSelected})`],
    ['paid', 'Tính phí thêm'],
    ...(totalObserved ? [['observed', `Web mẫu có (${totalObserved})`]] : []),
    ['unselected', 'Chưa chọn'],
  ];

  return `
  <section class="ds-card">
    <div class="feat-toolbar">
      <div class="feat-toolbar-top">
        <div>
          <h2 class="ds-sec-title">Danh mục 50 tiêu chí &amp; tính năng (matbao.ws)</h2>
          <p class="ds-sec-sub">Tick chọn để thêm/bớt ngay — bấm biểu tượng ⓘ ở mỗi mục để xem chi tiết tiêu chí và định mức.</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <div class="search-wrap">
            ${ICONS.searchField}
            <input id="featSearch" type="search" placeholder="Tìm tính năng (vd: lọc, Zalo, BCT, AI…)" value="${esc(S.featQuery || '')}">
          </div>
          <button type="button" class="secondary btn-sm" data-act="toggleFeatView">
            ${S.featView === 'tier' ? `${ICONS.layers}<span>Theo nhóm nghiệp vụ</span>` : `${ICONS.cube}<span>Theo cấp gói</span>`}
          </button>
        </div>
      </div>

      <div class="feat-filter-row">
        <div class="feat-filter-pills" role="group" aria-label="Lọc trạng thái tính năng">
          ${filters.map(([k, lbl]) => `<button type="button" class="pill-btn ${S.featFilter === k ? 'on' : ''}" data-act="setFeatFilter" data-f="${k}">${esc(lbl)}</button>`).join('')}
        </div>
        ${S.featView === 'cat' ? `<div style="display:flex;gap:6px">
          <button type="button" class="link small" data-act="expandAllCats">Mở tất cả</button>
          <button type="button" class="link small" data-act="collapseAllCats">Thu gọn</button>
        </div>` : ''}
      </div>

      ${S.quick?.baseline ? `<div class="small muted">Đã nhận diện sẵn <b>${S.quick.baseline.count} tính năng</b> trên <b>${esc(domainLabel(S.quick.baseline.domain))}</b>. ${volumesHtml(S.quick?.volumes)}</div>` : volumesHtml(S.quick?.volumes)}
      ${running.length ? `<div class="ps-alert-list">Đang quét web mẫu — danh sách tính năng sẽ tự động cập nhật sau khi quét xong.</div>` : ''}
    </div>

    <div id="featListContainer">${buildFeatureListHtml(P, pkgCode)}</div>
  </section>`;
}

// Cập nhật cục bộ danh sách tính năng khi tìm kiếm / đổi bộ lọc (không vẽ lại toàn trang!)
function renderFeaturesPanelOnly() {
  const el = document.getElementById('featListContainer');
  if (!el || !S.project) return renderWorkspace();
  const { pkgCode } = activePackage(S.project);
  el.innerHTML = buildFeatureListHtml(S.project, pkgCode);
  document.querySelectorAll('[data-act="setFeatFilter"]').forEach((b) => {
    b.classList.toggle('on', b.dataset.f === S.featFilter);
  });
}

// ==========================================================================
// TAB 05 — BÁO GIÁ & CHI PHÍ (Enterprise Quotation Table | WBS & Risks | Config & Scenarios)
// ==========================================================================
function renderTabPricing(P, pkg, pkgCode) {
  const sub = S.sub.pricing || 'quote';
  return `
  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
    <div class="ws-subnav" role="tablist" aria-label="Phân mục Báo giá & Chi phí">
      <button type="button" class="ws-subnav-btn ${sub === 'quote' ? 'on' : ''}" data-act="setSub" data-tab="pricing" data-sub="quote">Bảng chi tiết báo giá</button>
      <button type="button" class="ws-subnav-btn ${sub === 'wbs' ? 'on' : ''}" data-act="setSub" data-tab="pricing" data-sub="wbs">Bóc tách công việc (WBS &amp; Rủi ro)</button>
      <button type="button" class="ws-subnav-btn ${sub === 'config' ? 'on' : ''}" data-act="setSub" data-tab="pricing" data-sub="config">Cấu hình, Biên lợi nhuận &amp; Kịch bản</button>
    </div>
  </div>
  ${sub === 'quote' ? renderPricingQuoteTable(P, pkg, pkgCode) : sub === 'wbs' ? renderPricingWbs(P) : renderPricingConfig(P)}`;
}

function renderPricingQuoteTable(P, pkg, pkgCode) {
  const r = P.preview; const p = P.project;
  const vatAmount = Math.max(0, Number(r.total_incl_vat || 0) - Number(r.price_net || 0));
  const extraLines = (r.lines || []).filter((l) => l.billing === 'extra');
  const pkgLines = (r.lines || []).filter((l) => l.billing === 'package');
  let rowNo = 0;

  return `
  <section class="ds-card ds-card-flush">
    <div class="ds-card-pad">
      ${SectionHeader({
        title: 'Bảng chi tiết báo giá hạng mục',
        subtitle: 'Thể hiện đầy đủ gói cơ bản, dịch vụ cộng thêm (add-on), hạng mục ngoài gói, chiết khấu và thuế VAT.',
        actions: `
          <button type="button" class="secondary btn-sm" data-act="copyQuote">${ICONS.copy}<span>Sao chép Zalo</span></button>
          <button type="button" class="primary btn-sm" data-act="printQuick">${ICONS.printer}<span>In bản gửi khách</span></button>
        `,
      })}
    </div>
    <div class="tablewrap">
      <table class="quote-table">
        <thead>
          <tr>
            <th style="width:44px">#</th>
            <th>Mã</th>
            <th>Hạng mục / Phân hệ triển khai</th>
            <th>Phân loại</th>
            <th class="n">SL / Định mức</th>
            <th class="n">Thành tiền</th>
          </tr>
        </thead>
        <tbody>
          ${r.mode === 'package' && pkg ? `
            <tr>
              <td class="muted">${++rowNo}</td>
              <td style="white-space:nowrap"><b>${esc(pkg.code)}</b></td>
              <td><b>Gói website ${esc(pkg.code)} – ${esc(pkg.name)}</b><div class="small muted">${(() => { const mc = pkgLines.filter((l) => l.source === 'manual').length; return mc ? `Đã bao gồm ${mc} phân hệ theo yêu cầu & ${Math.max(0, pkgLines.length - mc)} đầu việc chuẩn trong phạm vi gói` : (pkgLines.length ? `Đã bao gồm ${pkgLines.length} đầu việc tiêu chuẩn trong phạm vi gói` : 'Gói dịch vụ Mắt Bão WS'); })()}</div></td>
              <td>${chip('Trọn gói', 'ok')}</td>
              <td class="n">1 gói</td>
              <td class="n"><b>${vnd(r.package_price)}</b></td>
            </tr>
          ` : `
            <tr>
              <td class="muted">${++rowNo}</td>
              <td><b>COST</b></td>
              <td><b>Thiết kế &amp; xây dựng website theo dự toán chi phí</b><div class="small muted">${(r.lines || []).length} đầu việc WBS · ${num(r.hours?.m)} giờ M</div></td>
              <td>${chip('Theo chi phí', 'info')}</td>
              <td class="n">1 dự án</td>
              <td class="n"><b>${vnd(r.price_list)}</b></td>
            </tr>
          `}

          ${(r.addons || []).map((a) => `<tr>
            <td class="muted">${++rowNo}</td>
            <td class="small muted">${esc(a.code || 'ADDON')}</td>
            <td><b>${esc(a.name)}</b>${a.reason ? `<div class="small muted">${esc(a.reason)}</div>` : ''}</td>
            <td>${chip('Add-on vượt mức', 'accent')}</td>
            <td class="n">${a.qty} × ${vnd(a.unit_price)}</td>
            <td class="n"><b>${vnd(a.amount)}</b></td>
          </tr>`).join('')}

          ${extraLines.length ? `
            <tr class="extra">
              <td class="muted">${++rowNo}</td>
              <td class="small muted">EXTRA</td>
              <td>
                <b>Phát triển tính năng &amp; phân hệ ngoài gói (${extraLines.length} đầu việc)</b>
                <div class="small muted">${esc(extraLines.map((l) => l.title.replace(/^\[[^\]]+\]\s*/, '')).join(' · '))}</div>
              </td>
              <td>${chip('Ngoài gói', 'accent')}</td>
              <td class="n">${num(extraLines.reduce((s, l) => s + Number(l.hours_m || 0), 0), 1)} giờ</td>
              <td class="n"><b>${vnd(r.extras_sell)}</b></td>
            </tr>
          ` : ''}

          ${Number(r.discount_amount) > 0 ? `
            <tr style="color:var(--success)">
              <td class="muted">—</td>
              <td class="small">DISC</td>
              <td><b>Chiết khấu ưu đãi (${r.discount_pct}%)</b></td>
              <td>${chip('Giảm giá', 'ok')}</td>
              <td class="n">${r.discount_pct}%</td>
              <td class="n"><b>− ${vnd(r.discount_amount)}</b></td>
            </tr>
          ` : ''}

          <tr class="row-total">
            <td colspan="5" style="text-align:right">Tạm tính giá dịch vụ (chưa VAT)</td>
            <td class="n">${vnd(r.price_net)}</td>
          </tr>
          <tr>
            <td colspan="5" style="text-align:right" class="muted">Thuế giá trị gia tăng (VAT ${r.vat_pct ?? 8}%)</td>
            <td class="n">${vnd(vatAmount)}</td>
          </tr>
          <tr class="row-grand">
            <td colspan="5" style="text-align:right">TỔNG THANH TOÁN (ĐÃ GỒM VAT)</td>
            <td class="n">${vnd(r.total_incl_vat)}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>

  ${(p.pricing.recurring || []).length || can('pricing.edit') ? `<section class="ds-card">
    ${SectionHeader({
      title: 'Chiết khấu, Điều kiện thanh toán & Dịch vụ định kỳ',
      subtitle: 'Điều chỉnh nhanh các điều khoản thương mại áp dụng lên bản in báo giá.',
    })}
    <div class="grid3">
      <label class="f">Chiết khấu (%)
        <input type="number" step="0.5" min="0" data-pr="discount_pct" value="${esc(p.pricing.discount_pct || 0)}" ${can('pricing.edit') ? '' : 'disabled'}>
      </label>
      <label class="f">Hiệu lực báo giá (ngày)
        <input type="number" min="1" data-pr="valid_days" value="${esc(p.pricing.valid_days || 30)}" ${can('pricing.edit') ? '' : 'disabled'}>
      </label>
      <label class="f">Điều kiện thanh toán
        <input data-pr="payment_terms" value="${esc(p.pricing.payment_terms || '')}" placeholder="vd: 50% ký hợp đồng, 50% nghiệm thu" ${can('pricing.edit') ? '' : 'disabled'}>
      </label>
    </div>
    ${(() => {
      const care = S.meta.packages.lines.find((l) => l.id === 'WEB_CARE')?.packages || [];
      return `<div class="row" style="margin-top:12px">
        <label class="f" style="flex:1">Thêm dịch vụ chăm sóc định kỳ (Web Care)
          <select id="careSel" ${can('pricing.edit') ? '' : 'disabled'}><option value="">— không thêm —</option>${care.map((c) => `<option value="${c.code}">${c.code} · ${esc(c.name)} · ${vnd(c.price.min)}/tháng</option>`).join('')}</select>
        </label>
        <button type="button" class="secondary" data-act="addCare" ${can('pricing.edit') ? '' : 'disabled'}>${ICONS.plus}<span>Thêm Web Care</span></button>
      </div>`;
    })()}
    ${(p.pricing.recurring || []).length ? `<div class="tablewrap" style="margin-top:12px"><table><thead><tr><th>Khoản duy trì định kỳ</th><th class="n">Đơn giá</th><th style="width:60px"></th></tr></thead><tbody>
      ${p.pricing.recurring.map((x, i) => `<tr><td>${esc(x.title)}</td><td class="n"><b>${vnd(x.amount)}</b>/${esc(x.period)}</td><td style="text-align:right">${can('pricing.edit') ? `<button type="button" class="link danger-link small" data-act="delRecurring" data-i="${i}">Xóa</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>` : ''}
  </section>` : ''}`;
}

function renderPricingWbs(P) {
  const cat = S.meta.catalog;
  const resLines = P.preview.lines || [];
  return `
  <section class="ds-card ds-card-flush">
    <div class="ds-card-pad">
      ${SectionHeader({
        title: `Danh mục công việc WBS (${P.lines.length} dòng)`,
        subtitle: `Định mức O/M/P (giờ/đơn vị) theo danh mục ${cat.version}. Sửa định mức yêu cầu ghi lý do để lưu lịch sử.`,
        actions: `<button type="button" class="primary btn-sm" data-act="genLines" ${can('estimate.edit') ? '' : 'disabled'}>${ICONS.refresh}<span>Sinh dự toán từ yêu cầu</span></button>`,
      })}
    </div>
    <div class="tablewrap"><table><thead><tr><th>Mã</th><th>Đầu việc</th><th>Nhóm / Vai trò</th><th class="n">SL</th><th class="n">O / M / P (giờ)</th><th>Tính tiền</th><th>Có</th><th></th></tr></thead><tbody>
      ${P.lines.map((l) => {
        const rl = resLines.filter((x) => x.id === l.id);
        const bill = rl.map((x) => `${x.billing === 'package' ? chip('Trong gói', 'ok') : chip('Ngoài gói', 'accent')}${rl.length > 1 ? ' ×' + x.qty : ''}`).join(' ');
        const note = rl.map((x) => x.coverage_note).filter(Boolean)[0] || '';
        return `<tr class="${l.include ? '' : 'excluded'} ${rl.some((x) => x.billing === 'extra') ? 'extra' : ''}">
          <td class="small muted">${esc(l.code || '—')}</td>
          <td><b>${esc(l.title)}</b>${l.source === 'manual' ? ' ' + chip('Thủ công', '') : ''}${l.manual_reason ? `<div class="small muted">${esc(l.manual_reason)}</div>` : ''}</td>
          <td class="small"><div>${esc(l.grp)}</div><div class="muted">${esc(l.role)}</div></td>
          <td class="n" style="white-space:nowrap"><input class="num" style="min-height:30px;width:62px" type="number" step="any" data-ln="${l.id}" data-k="qty" value="${esc(l.qty)}" ${can('estimate.edit') ? '' : 'disabled'}> <span class="small muted">${esc(l.unit || '')}</span></td>
          <td class="n" style="white-space:nowrap">
            <input class="num" style="min-height:30px;width:54px" type="number" step="any" data-ln="${l.id}" data-k="o" value="${esc(l.o)}" title="Thuận lợi (O)" ${can('estimate.edit') ? '' : 'disabled'}>
            <input class="num" style="min-height:30px;width:54px" type="number" step="any" data-ln="${l.id}" data-k="m" value="${esc(l.m)}" title="Cơ sở (M)" ${can('estimate.edit') ? '' : 'disabled'}>
            <input class="num" style="min-height:30px;width:54px" type="number" step="any" data-ln="${l.id}" data-k="p" value="${esc(l.p)}" title="Bất lợi (P)" ${can('estimate.edit') ? '' : 'disabled'}>
          </td>
          <td class="small">
            ${P.project.pricing.mode === 'package' ? bill + (note ? `<div class="muted">${esc(note)}</div>` : '') : '—'}
            <select style="min-height:28px;margin-top:4px;font-size:12px" data-ln="${l.id}" data-k="billing_override" ${can('estimate.edit') ? '' : 'disabled'}><option value="">Tự động</option><option value="package" ${l.billing_override === 'package' ? 'selected' : ''}>Ép trong gói</option><option value="extra" ${l.billing_override === 'extra' ? 'selected' : ''}>Ép ngoài gói</option></select>
          </td>
          <td><input type="checkbox" data-ln="${l.id}" data-k="include" ${l.include ? 'checked' : ''} ${can('estimate.edit') ? '' : 'disabled'}></td>
          <td>${can('estimate.edit') ? `<button type="button" class="link danger-link small" data-act="delLine" data-id="${l.id}">Xóa</button>` : ''}</td>
        </tr>`;
      }).join('') || `<tr><td colspan="8">${EmptyState({ title: 'Chưa có dòng WBS', desc: 'Chốt yêu cầu rồi bấm "Sinh dự toán từ yêu cầu" để tạo bảng bóc tách giờ công.' })}</td></tr>`}
    </tbody></table></div>
    ${can('estimate.edit') ? `<details class="ds-card-pad" style="border-top:1px solid var(--border-subtle);background:var(--surface-hover)"><summary class="small" style="font-weight:700">+ Thêm dòng công việc thủ công</summary>
      <div class="row" style="margin-top:10px">
        <label class="f">Từ danh mục<select id="nl_code"><option value="">— tự nhập —</option>${cat.items.map((i) => `<option value="${i.code}">${esc(i.code)} · ${esc(i.title)}</option>`).join('')}</select></label>
        <label class="f">Tên đầu việc<input id="nl_title"></label>
        <label class="f">Nhóm<select id="nl_grp">${Object.entries(cat.groups).map(([k, v]) => `<option value="${k}">${k} · ${esc(v)}</option>`).join('')}</select></label>
        <label class="f">Vai trò<select id="nl_role">${Object.entries(cat.roles).map(([k, v]) => `<option value="${k}">${k} · ${esc(v)}</option>`).join('')}</select></label>
        <label class="f" style="min-width:72px">SL<input id="nl_qty" class="num" type="number" value="1"></label>
        <label class="f" style="min-width:64px">O<input id="nl_o" class="num" type="number" step="any"></label>
        <label class="f" style="min-width:64px">M<input id="nl_m" class="num" type="number" step="any"></label>
        <label class="f" style="min-width:64px">P<input id="nl_p" class="num" type="number" step="any"></label>
        <label class="f" style="flex:1">Lý do *<input id="nl_reason"></label>
        <button type="button" class="primary btn-sm" data-act="addLine">Thêm dòng</button>
      </div>
    </details>` : ''}
  </section>

  <div class="grid2">
    <section class="ds-card">
      ${SectionHeader({
        title: 'Dự phòng rủi ro còn lại',
        subtitle: 'Dự phòng = xác suất × chi phí. Chế độ theo gói chỉ áp cho phần ngoài gói.',
        actions: can('estimate.edit') ? `<button type="button" class="secondary btn-sm" data-act="addRisk">${ICONS.plus}<span>Rủi ro</span></button>` : '',
      })}
      <div class="tablewrap"><table><thead><tr><th>Rủi ro</th><th class="n">XS %</th><th class="n">Tác động</th><th class="n">Kỳ vọng</th><th></th></tr></thead><tbody>
        ${P.risks.map((r) => `<tr>
          <td><input class="w" style="min-height:30px" data-rk="${r.id}" data-k="title" value="${esc(r.title)}" ${can('estimate.edit') ? '' : 'disabled'}></td>
          <td class="n"><input class="num" style="min-height:30px;width:58px" type="number" data-rk="${r.id}" data-k="prob_pct" value="${r.prob_pct}" ${can('estimate.edit') ? '' : 'disabled'}></td>
          <td class="n"><input type="number" style="min-height:30px;width:105px;text-align:right" data-rk="${r.id}" data-k="impact" value="${r.impact}" ${can('estimate.edit') ? '' : 'disabled'}></td>
          <td class="n small">${vnd(r.prob_pct * r.impact / 100)}</td>
          <td style="white-space:nowrap"><input type="checkbox" data-rk="${r.id}" data-k="include" ${r.include ? 'checked' : ''} ${can('estimate.edit') ? '' : 'disabled'}> ${can('estimate.edit') ? `<button type="button" class="link danger-link small" data-act="delRisk" data-id="${r.id}">Xóa</button>` : ''}</td>
        </tr>`).join('') || '<tr><td colspan="5" class="muted small">Chưa có khoản rủi ro.</td></tr>'}
      </tbody></table></div>
    </section>

    <section class="ds-card">
      ${SectionHeader({
        title: 'Chi phí ngoài nhân sự (một lần)',
        subtitle: 'Theme, plugin trả phí, API bên thứ ba…',
        actions: can('estimate.edit') ? `<button type="button" class="secondary btn-sm" data-act="addExt">${ICONS.plus}<span>Khoản chi</span></button>` : '',
      })}
      <div class="tablewrap"><table><thead><tr><th>Khoản chi</th><th class="n">Số tiền</th><th></th></tr></thead><tbody>
        ${P.external.map((x) => `<tr>
          <td><input class="w" style="min-height:30px" data-ex="${x.id}" data-k="title" value="${esc(x.title)}" ${can('estimate.edit') ? '' : 'disabled'}></td>
          <td class="n"><input type="number" style="min-height:30px;width:115px;text-align:right" data-ex="${x.id}" data-k="amount" value="${x.amount}" ${can('estimate.edit') ? '' : 'disabled'}></td>
          <td style="white-space:nowrap"><input type="checkbox" data-ex="${x.id}" data-k="include" ${x.include ? 'checked' : ''} ${can('estimate.edit') ? '' : 'disabled'}> ${can('estimate.edit') ? `<button type="button" class="link danger-link small" data-act="delExt" data-id="${x.id}">Xóa</button>` : ''}</td>
        </tr>`).join('') || '<tr><td colspan="3" class="muted small">Chưa có chi phí ngoài nhân sự.</td></tr>'}
      </tbody></table></div>
    </section>
  </div>`;
}

function renderPricingConfig(P) {
  const pr = P.project.pricing; const r = P.preview; const pol = S.meta.policy?.data || {};
  const allowLines = S.quick?.zero_disallowed && !/^ZERO/.test(pr.package_code || '') ? ['WEB_HERO'] : ['WEB_ZERO', 'WEB_HERO'];
  const pkgs = S.meta.packages.lines.filter((l) => allowLines.includes(l.id)).flatMap((l) => l.packages);
  const sel = pkgs.find((x) => x.code === pr.package_code);
  const sc = r.scenarios || {};

  return `
  <section class="ds-card">
    ${SectionHeader({
      title: 'Chế độ tính giá & Chỉ số tài chính nội bộ',
      subtitle: `Chính sách ${P.meta.policy?.version || ''}: biên mục tiêu ${pol.target_margin_pct}%, tối thiểu ${pol.min_margin_pct}%, VAT ${pol.vat_pct}%, sales giảm tối đa ${pol.sales_max_discount_pct}%.`,
    })}
    <div class="grid3" style="margin-bottom:16px">
      <label class="f">Chế độ tính giá
        <select data-pr="mode" ${can('pricing.edit') ? '' : 'disabled'}>
          <option value="package" ${pr.mode !== 'cost' ? 'selected' : ''}>Theo bảng giá gói matbao.ws</option>
          <option value="cost" ${pr.mode === 'cost' ? 'selected' : ''}>Theo chi phí (C ÷ (1 − g))</option>
        </select>
      </label>
      ${pr.mode !== 'cost' ? `<label class="f">Gói chọn thủ công
        <select data-pr="package_code" ${can('pricing.edit') ? '' : 'disabled'}>
          <option value="">— tự động chọn gói tối ưu —</option>
          ${pkgs.map((x) => `<option value="${x.code}" ${x.code === pr.package_code ? 'selected' : ''}>${x.code} · ${esc(x.name)} · ${x.price.min === x.price.max ? trieu(x.price.min) : trieu(x.price.min) + '–' + trieu(x.price.max)}</option>`).join('')}
        </select>
      </label>` : ''}
      ${pr.mode !== 'cost' && sel && sel.price.min !== sel.price.max ? `<label class="f">Giá gói chọn trong khoảng
        <input type="number" data-pr="package_price" value="${esc(pr.package_price ?? sel.price.min)}" min="${sel.price.min}" max="${sel.price.max}" step="500000" ${can('pricing.edit') ? '' : 'disabled'}>
      </label>` : ''}
    </div>

    <div class="kpis">
      <div class="kpi"><div class="l">Chi phí dự toán C</div><div class="v">${vnd(r.cost_total)}</div></div>
      <div class="kpi"><div class="l">Giá sàn (biên ${r.min_margin_pct}%)</div><div class="v">${vnd(r.floor)}</div></div>
      <div class="kpi"><div class="l">Biên thực tế</div><div class="v">${num(r.margin_realized_pct)}%</div></div>
      <div class="kpi"><div class="l">Giảm tối đa còn được</div><div class="v">${num(r.max_discount_pct)}%</div></div>
      <div class="kpi"><div class="l">Giờ công M / PERT</div><div class="v">${num(r.hours?.m)} / ${num(r.hours?.pert)}</div></div>
    </div>
    <p class="small muted" style="margin:10px 0 0">${num(r.hours?.m)} giờ là tổng công sức các vai trò (≈ ${num((r.hours?.m || 0) / 6, 1)} ngày công 6h nếu 1 người làm, chưa gồm thời gian phản hồi). Đơn giá áp dụng: ${esc(P.meta.rate_card?.version)}.</p>
  </section>

  <div class="grid2">
    <section class="ds-card">
      ${SectionHeader({ title: 'Kịch bản O / M / P', subtitle: 'Phân tích độ nhạy chi phí ở cùng mức biên mục tiêu.' })}
      <div class="tablewrap"><table><thead><tr><th>Kịch bản</th><th class="n">Nhân sự</th><th class="n">Dự phòng</th><th class="n">Chi phí C</th><th class="n">Giá bán</th></tr></thead><tbody>
        ${[['o', 'Thuận lợi (O)'], ['m', 'Cơ sở (M)'], ['p', 'Bất lợi (P)']].map(([k, l]) => sc[k] ? `<tr><td>${l}</td><td class="n">${trieu(sc[k].labor)}</td><td class="n">${trieu(sc[k].risk)}</td><td class="n">${trieu(sc[k].cost)}</td><td class="n"><b>${trieu(sc[k].price)}</b></td></tr>` : '').join('')}
      </tbody></table></div>
      <div class="grid2" style="margin-top:12px">
        <label class="f">Ghi đè dự phòng thuận lợi<input type="number" data-pr="risk_override.o" value="${esc(pr.risk_override?.o ?? '')}" ${can('pricing.edit') ? '' : 'disabled'}></label>
        <label class="f">Ghi đè dự phòng bất lợi<input type="number" data-pr="risk_override.p" value="${esc(pr.risk_override?.p ?? '')}" ${can('pricing.edit') ? '' : 'disabled'}></label>
      </div>
    </section>

    <section class="ds-card">
      ${SectionHeader({ title: 'Kiểm tra điều kiện phát hành', subtitle: 'Đảm bảo giá cố định không vi phạm giá sàn hay câu hỏi chặn.' })}
      ${checksHtml(P.release_checks)}
    </section>
  </div>`;
}

// ==========================================================================
// TAB 06 — DUYỆT & XUẤT (Quote Versions & Approval | Post-Delivery Actuals)
// ==========================================================================
function renderTabVersions(P) {
  const sub = S.sub.versions || 'approval';
  return `
  <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap">
    <div class="ws-subnav" role="tablist">
      <button type="button" class="ws-subnav-btn ${sub === 'approval' ? 'on' : ''}" data-act="setSub" data-tab="versions" data-sub="approval">Phiên bản &amp; Phê duyệt (${P.versions.length})</button>
      <button type="button" class="ws-subnav-btn ${sub === 'actuals' ? 'on' : ''}" data-act="setSub" data-tab="versions" data-sub="actuals">Giờ thực tế sau bàn giao (${P.actuals.length})</button>
    </div>
  </div>
  ${sub === 'approval' ? renderVersionsApproval(P) : renderVersionsActuals(P)}`;
}

function renderVersionsApproval(P) {
  const V = S.versionView;
  return `
  <section class="ds-card ds-card-flush">
    <div class="ds-card-pad">
      ${SectionHeader({
        title: 'Phiên bản báo giá & Quy trình duyệt',
        subtitle: 'Mỗi phiên bản lưu snapshot bất biến (yêu cầu, đơn giá, chính sách, kết quả tính).',
        actions: `<button type="button" class="primary btn-sm" data-act="newVersion" ${can('version.create') ? '' : 'disabled'}>${ICONS.plus}<span>Tạo phiên bản từ dữ liệu hiện tại</span></button>`,
      })}
      ${checksHtml(P.release_checks)}
    </div>
    <div class="tablewrap"><table><thead><tr><th>Bản</th><th>Mã báo giá</th><th>Trạng thái</th><th class="n">Giá trước thuế</th><th>Tạo / Duyệt</th><th>Hiệu lực</th><th style="text-align:right">Thao tác</th></tr></thead><tbody>
      ${P.versions.map((v) => `<tr>
        <td><b>V${v.version}</b>${v.input_hash === P.input_hash ? ' ' + chip('Khớp hiện tại', 'ok') : ''}</td>
        <td style="font-weight:600">${esc(v.quote_code)}</td>
        <td>${statusChip(VSTATUS[v.status], STATUS_CHIP[v.status])}${v.review_note ? `<div class="small muted">${esc(v.review_note)}</div>` : ''}</td>
        <td class="n"><b>${vnd(v.price_net)}</b></td>
        <td class="small"><div>${esc(v.created_by_name)} · ${esc(v.created_at)}</div>${v.approved_by_name ? `<div class="muted">Duyệt: ${esc(v.approved_by_name)}</div>` : ''}</td>
        <td class="small muted">${esc(v.valid_until)}</td>
        <td style="text-align:right;white-space:nowrap">
          <button type="button" class="link small" data-act="viewVersion" data-id="${v.id}">Chi tiết</button>
          ${v.status === 'draft' ? `<button type="button" class="link small" data-act="vAct" data-id="${v.id}" data-a="submit">Gửi duyệt</button>` : ''}
          ${v.status === 'pending' && can('version.approve') ? `<button type="button" class="link small" data-act="vAct" data-id="${v.id}" data-a="approve">Duyệt</button><button type="button" class="link danger-link small" data-act="vAct" data-id="${v.id}" data-a="reject">Từ chối</button>` : ''}
          <a href="/quote/${v.id}?preview=1" target="_blank" class="small" style="padding:0 5px;font-weight:600">Bản khách</a>
          ${v.status === 'approved' ? `<a href="/quote/${v.id}/pdf" class="small" style="padding:0 5px;font-weight:700">PDF</a>` : ''}
          ${['draft', 'rejected'].includes(v.status) && can('version.create') ? `<button type="button" class="link danger-link small" data-act="delVersion" data-id="${v.id}" data-code="${esc(v.quote_code)}">Xóa</button>` : ''}
        </td>
      </tr>`).join('') || `<tr><td colspan="7">${EmptyState({ icon: ICONS.fileCheck, title: 'Chưa có phiên bản chốt', desc: 'Tạo phiên bản báo giá khi đã sẵn sàng gửi duyệt hoặc gửi khách hàng.' })}</td></tr>`}
    </tbody></table></div>
  </section>
  ${V ? renderVersionDetailCard(V) : ''}`;
}

function renderVersionDetailCard(V) {
  const prev = V.prev; const r = V.result; const pr = prev?.result;
  const reqDiff = [];
  if (prev) {
    const old = Object.fromEntries(prev.snapshot.requirements.map((x) => [x.code, x]));
    for (const x of V.snapshot.requirements) {
      const o = old[x.code];
      if (!o) reqDiff.push(`+ ${x.code} ${x.title} (${DEC[x.decision]})`);
      else if (o.decision !== x.decision || o.quantity !== x.quantity) reqDiff.push(`~ ${x.code} ${x.title}: ${DEC[o.decision]} ${o.quantity ?? ''} → ${DEC[x.decision]} ${x.quantity ?? ''}`);
    }
    for (const o of prev.snapshot.requirements) if (!V.snapshot.requirements.find((x) => x.code === o.code)) reqDiff.push(`− ${o.code} ${o.title}`);
  }
  const d = (a, b) => (b == null ? '' : ` <span class="small muted">(${a - b >= 0 ? '+' : ''}${trieu(a - b)})</span>`);
  return `<section class="ds-card">
    ${SectionHeader({ title: `Chi tiết ${V.quote_code}${prev ? ` (so với V${prev.version})` : ''}`, subtitle: `Đơn giá ${V.snapshot.meta.rate_card?.version} · Chính sách ${V.snapshot.meta.policy?.version} · Danh mục ${V.snapshot.meta.catalog_version}` })}
    <div class="kpis">
      <div class="kpi"><div class="l">Giá trước thuế</div><div class="v">${vnd(r.price_net)}${d(r.price_net, pr?.price_net)}</div></div>
      <div class="kpi"><div class="l">Chi phí C</div><div class="v">${vnd(r.cost_total)}${d(r.cost_total, pr?.cost_total)}</div></div>
      <div class="kpi"><div class="l">Giờ M</div><div class="v">${num(r.hours?.m)}</div></div>
      <div class="kpi"><div class="l">Gói</div><div class="v small">${esc(V.snapshot.input.package?.code || 'Theo chi phí')}</div></div>
    </div>
    ${prev ? `<div style="margin-top:12px"><b class="small">Thay đổi yêu cầu so với V${prev.version}:</b>${reqDiff.length ? `<ul class="small" style="margin:6px 0 0 18px">${reqDiff.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="small muted">Không thay đổi.</p>'}</div>` : ''}
    <details style="margin-top:12px"><summary class="small" style="font-weight:600">Xem dòng tính tiền (${r.lines.length})</summary>
      <div class="tablewrap" style="margin-top:8px"><table><thead><tr><th>Đầu việc</th><th>Vai trò</th><th class="n">Giờ M</th><th class="n">Chi phí M</th><th>Tính</th></tr></thead><tbody>
        ${r.lines.map((l) => `<tr><td>${esc(l.title)}</td><td>${esc(l.role)}</td><td class="n">${num(l.hours_m)}</td><td class="n">${vnd(l.cost_m)}</td><td>${esc(l.billing)}</td></tr>`).join('')}
      </tbody></table></div>
    </details>
  </section>`;
}

function renderVersionsActuals(P) {
  const approved = P.versions.find((v) => v.status === 'approved');
  const rows = P.actuals.length ? P.actuals : [];
  return `<section class="ds-card">
    ${SectionHeader({
      title: 'Giờ thực tế sau bàn giao',
      subtitle: 'Ghi nhận giờ làm thực tế tách theo phạm vi gốc, thay đổi, sửa lỗi và làm lại để hiệu chỉnh độ chính xác định mức (WAPE).',
      actions: approved && can('actuals.edit') ? `<button type="button" class="secondary btn-sm" data-act="actPrefill" data-id="${approved.id}">Nạp từ bản duyệt V${approved.version}</button>` : '',
    })}
    <div class="tablewrap"><table id="actTbl"><thead><tr><th>Đầu việc</th><th>Nhóm</th><th class="n">Dự toán (h)</th><th class="n">Thực tế (h)</th><th>Phân loại</th><th>Nguyên nhân lệch</th></tr></thead><tbody>
      ${rows.map((r) => `<tr>
        <td><input data-a="title" class="w" style="min-height:30px" value="${esc(r.title)}"><input type="hidden" data-a="code" value="${esc(r.code || '')}"></td>
        <td><input data-a="grp" style="width:68px;min-height:30px" value="${esc(r.grp || '')}"></td>
        <td class="n"><input data-a="hours_estimated" class="num" style="min-height:30px" type="number" step="any" value="${esc(r.hours_estimated)}"></td>
        <td class="n"><input data-a="hours_actual" class="num" style="min-height:30px" type="number" step="any" value="${esc(r.hours_actual ?? '')}"></td>
        <td><select data-a="scope" style="min-height:30px">${['original', 'change', 'bugfix', 'rework'].map((s) => `<option value="${s}" ${r.scope === s ? 'selected' : ''}>${{ original: 'Phạm vi gốc', change: 'Thay đổi duyệt', bugfix: 'Sửa lỗi', rework: 'Làm lại' }[s]}</option>`).join('')}</select></td>
        <td><input data-a="cause" class="w" style="min-height:30px" value="${esc(r.cause || '')}"></td>
      </tr>`).join('')}
    </tbody></table></div>
    ${can('actuals.edit') ? `<div class="row" style="margin-top:12px">
      <button type="button" class="secondary btn-sm" data-act="actAdd">${ICONS.plus}<span>Thêm dòng</span></button>
      <button type="button" class="primary btn-sm" data-act="actSave" data-id="${approved?.id || ''}">${ICONS.save}<span>Lưu giờ thực tế</span></button>
    </div>` : ''}
  </section>`;
}

// ==========================================================================
// TAB 07 — LỊCH SỬ & HOẠT ĐỘNG (Audit Log)
// ==========================================================================
function renderTabHistory(P) {
  const rows = S.auditPid === P.project.id && Array.isArray(S.auditLog) ? S.auditLog : null;
  if (!rows) {
    loadAuditLog(P.project.id).then(() => { if (S.tab === 'history') renderWorkspace(); });
    return `<section class="ds-card"><div class="small muted">Đang tải nhật ký hoạt động…</div></section>`;
  }
  return `<section class="ds-card ds-card-flush">
    <div class="ds-card-pad">
      ${SectionHeader({
        title: `Lịch sử hoạt động (${rows.length})`,
        subtitle: 'Nhật ký thay đổi thông tin, yêu cầu, định mức và phê duyệt trên hồ sơ này.',
      })}
    </div>
    <div class="tablewrap"><table><thead><tr><th>Thời gian</th><th>Người thực hiện</th><th>Đối tượng</th><th>Hành động</th><th>Chi tiết thay đổi</th><th>Lý do</th></tr></thead><tbody>
      ${rows.map((a) => `<tr>
        <td class="small muted" style="white-space:nowrap;font-variant-numeric:tabular-nums">${esc(a.at)}</td>
        <td style="font-weight:600;white-space:nowrap">${esc(a.user_name || 'Hệ thống')}</td>
        <td class="small">${esc(a.entity)} #${esc(a.entity_id ?? '')}</td>
        <td>${chip(a.action, a.action === 'delete' ? 'err' : a.action === 'approve' ? 'ok' : '')}</td>
        <td class="small muted" style="max-width:300px;word-break:break-word">${a.after_json ? esc(a.after_json.slice(0, 140)) : a.before_json ? esc(a.before_json.slice(0, 140)) : '—'}</td>
        <td class="small">${esc(a.reason || '—')}</td>
      </tr>`).join('') || `<tr><td colspan="6">${EmptyState({ icon: ICONS.clock, title: 'Chưa có lịch sử hoạt động' })}</td></tr>`}
    </tbody></table></div>
  </section>`;
}

// ==========================================================================
// SHARED SUB-COMPONENTS (Files, Complexity, Deep Scan, Checks, Drawers)
// ==========================================================================
function checksHtml(list) {
  if (!list?.length) return `<div style="display:flex;align-items:center;gap:8px;color:var(--success);font-size:13px;font-weight:600">${ICONS.checkCircle}<span>Đạt tất cả điều kiện kiểm tra phát hành</span></div>`;
  return `<ul class="checks small">${list.map((c) => `<li class="${c.level}">${esc(c.message)}</li>`).join('')}</ul>`;
}

function scannerHtml() {
  const sc = S.meta?.scanner;
  if (!sc || sc.local) return '';
  const w = sc.worker;
  return w?.alive
    ? `<div class="small muted" style="margin-top:8px">${chip('Bộ quét: máy Việt Nam', 'ok')} ${esc(w.host || '')} — quét bằng IP Việt Nam</div>`
    : `<div class="small muted" style="margin-top:8px">${chip('Bộ quét: Vercel (Mỹ)', 'warn')} bộ quét Việt Nam đang tắt${w?.last_seen ? ` (lần cuối ${esc(w.last_seen)} UTC)` : ''}</div>`;
}

function parseCapLimit(str, fallbackNum = null) {
  if (!str) return fallbackNum;
  const s = String(str);
  if (/\+|không giới hạn/i.test(s)) return Infinity;
  const gbMatch = s.match(/(\d+(?:[.,]\d+)?)\s*GB/i);
  if (gbMatch) return Number(gbMatch[1].replace(',', '.'));
  const nums = s.match(/\d[\d.]*/g);
  if (!nums) return fallbackNum;
  return Math.max(...nums.map((x) => Number(x.replace(/\./g, ''))));
}

function objectiveVolumesPanelHtml(P, pkg, reqBy, { compact = false } = {}) {
  const V = S.quick?.volumes || P.project?.pricing?.volumes || null;
  const on = (f) => reqBy?.[f]?.decision === 'include';
  const qtyOf = (f) => (on(f) ? Number(reqBy[f].quantity || 0) : 0);
  const hasAnyMetric = !!(V || pkg || on('DATA_PRODUCTS') || on('DATA_POSTS') || on('HOSTING_STORAGE'));
  if (!hasAnyMetric) return ''; // nút "Đếm chính xác" nằm trong khối Thông số quy mô

  const prodApplied = on('DATA_PRODUCTS') ? qtyOf('DATA_PRODUCTS') : null;
  const postApplied = on('DATA_POSTS') ? qtyOf('DATA_POSTS') : null;
  const gbApplied = on('HOSTING_STORAGE') ? qtyOf('HOSTING_STORAGE') : null;

  const prodCap = pkg ? parseCapLimit(pkg.products) : null;
  const postCap = pkg ? parseCapLimit(pkg.posts) : null;
  const gbCap = pkg ? (parseCapLimit(pkg.hosting) ?? (Number(pkg.hosting_gb) > 0 ? Number(pkg.hosting_gb) : null)) : null;

  const prodVal = prodApplied ?? (V ? Number(V.products || 0) : 0);
  const postVal = postApplied ?? (V ? Number(V.posts || 0) : 0);
  const gbVal = gbApplied ?? (V?.storage ? Number(V.storage.gb || 0) : 0);

  const srcBadge = V?.exact
    ? chip('Đã đếm đủ toàn bộ web', 'ok')
    : V?.source === 'matbao.ws'
      ? chip('Đối chiếu khách quan theo matbao.ws', 'info')
      : V
        ? chip('Ước lượng từ lượt quét web mẫu', 'warn')
        : chip('Theo định mức gói & yêu cầu', '');

  const buildMetric = ({ label, mainVal, mainSub, capText, appliedVal, capNum, rows }) => {
    const isInf = capNum === Infinity;
    const isOver = !isInf && capNum > 0 && appliedVal > capNum;
    const pct = isInf ? 18 : capNum > 0 ? Math.min(100, Math.round((appliedVal / capNum) * 100)) : 0;
    const status = isOver
      ? chip('Vượt gói', 'accent')
      : capNum != null
        ? chip(isInf ? 'Mở rộng' : 'Trong gói', 'ok')
        : '';
    return `<div class="vol-metric ${isOver ? 'over' : ''}">
      <div class="vol-metric-top">
        <span class="vol-metric-lbl">${esc(label)}</span>
        ${status}
      </div>
      <div class="vol-metric-val">${mainVal}</div>
      <div class="vol-metric-src">${esc(mainSub)}</div>
      ${capNum != null ? `<div class="vol-bar" title="Tỷ lệ so với định mức gói (${esc(capText)})"><div class="vol-bar-fill ${isOver ? 'over' : ''}" style="width:${Math.max(pct, appliedVal > 0 ? 6 : 0)}%"></div></div>` : ''}
      <div class="vol-rows">
        ${rows.filter(Boolean).map(([k, v]) => `<div class="vol-row"><span class="vol-row-k">${esc(k)}</span><span class="vol-row-v">${v}</span></div>`).join('')}
      </div>
    </div>`;
  };

  const a = V?.exact ? '' : '~';
  const prodCard = buildMetric({
    label: 'Sản phẩm / Dịch vụ',
    mainVal: V?.products_unknown && prodApplied == null ? 'Không đếm được' : V ? `${a}${num(V.products, 0)} SP` : (prodApplied != null ? `${num(prodApplied, 0)} SP` : esc(pkg?.products || '—')),
    mainSub: V?.products_unknown && prodApplied == null ? `Web mẫu chặn máy quét — nhập số SP ở ô phía trên. ${esc(V.products_unknown)}`
      : V
      ? (V.exact ? 'Số đếm thực tế trên web mẫu' : V.source === 'matbao.ws' ? 'Số đo khách quan (theo matbao.ws)' : 'Ước lượng từ cấu trúc web mẫu')
      : (prodApplied != null ? 'Theo số lượng khách khai báo' : `Định mức sẵn trong gói ${pkg?.code || ''}`),
    capText: pkg?.products || '—',
    appliedVal: prodVal,
    capNum: V?.products_unknown && prodApplied == null ? null : prodCap, // chưa biết số SP → không gắn nhãn "Trong gói"
    rows: [
      ['Đang tính báo giá', prodApplied != null ? `<b>${num(prodApplied, 0)} SP</b>` : '<span class="muted">Theo mặc định gói</span>'],
      V?.source === 'matbao.ws' && V?.own?.products != null && !V.exact ? ['Công cụ tự đo', `~${num(V.own.products, 0)} SP`] : null,
      pkg?.products ? [`Định mức ${pkg.code}`, esc(pkg.products)] : null,
    ],
  });

  const postCard = buildMetric({
    label: 'Bài viết / Tin tức SEO',
    mainVal: V ? `${a}${num(V.posts, 0)} bài` : (postApplied != null ? `${num(postApplied, 0)} bài` : esc(pkg?.posts || '—')),
    mainSub: V
      ? (V.exact ? 'Số đếm thực tế trên web mẫu' : V.source === 'matbao.ws' ? 'Số đo khách quan (theo matbao.ws)' : 'Ước lượng từ cấu trúc web mẫu')
      : (postApplied != null ? 'Theo số lượng khách khai báo' : `Định mức sẵn trong gói ${pkg?.code || ''}`),
    capText: pkg?.posts || '—',
    appliedVal: postVal,
    capNum: postCap,
    rows: [
      ['Đang tính báo giá', postApplied != null ? `<b>${num(postApplied, 0)} bài</b>` : '<span class="muted">Theo mặc định gói</span>'],
      V?.source === 'matbao.ws' && V?.own?.posts != null && !V.exact ? ['Công cụ tự đo', `~${num(V.own.posts, 0)} bài`] : null,
      pkg?.posts ? [`Định mức ${pkg.code}`, esc(pkg.posts)] : null,
    ],
  });

  const hostCapLabel = pkg?.hosting
    ? `${pkg.hosting}${pkg.hosting === 'Theo dự án' && pkg.hosting_gb ? ` (mốc ${pkg.hosting_gb} GB)` : ''}`
    : null;
  const stCard = buildMetric({
    label: 'Dung lượng lưu trữ (Hosting)',
    mainVal: V?.storage ? `${V.storage.exact ? '' : '~'}${num(V.storage.gb, 1)} GB` : (gbApplied != null ? `${num(gbApplied, 1)} GB` : esc(pkg?.hosting || '—')),
    mainSub: V?.storage
      ? (V.storage.exact ? 'Đo thực tế từ mã nguồn + ảnh web mẫu' : V.source === 'matbao.ws' ? 'Dự đoán khách quan (theo matbao.ws)' : 'Dự đoán từ số trang & ảnh mẫu')
      : (gbApplied != null ? 'Theo dung lượng khách yêu cầu' : `Định mức sẵn trong gói ${pkg?.code || ''}`),
    capText: hostCapLabel || '—',
    appliedVal: gbVal,
    capNum: gbCap,
    rows: [
      ['Đang tính báo giá', gbApplied != null ? `<b>${num(gbApplied, 1)} GB</b>` : '<span class="muted">Theo mặc định gói</span>'],
      V?.storage?.mb ? ['Tổng dung lượng đo', `~${num(V.storage.mb, 0)} MB`] : (V?.source === 'matbao.ws' && V?.own?.gb != null && !V?.storage?.exact ? ['Công cụ tự dự đoán', `~${num(V.own.gb, 1)} GB`] : null),
      hostCapLabel ? [`Định mức ${pkg.code}`, esc(hostCapLabel)] : null,
    ],
  });


  return `<div class="vol-obj-box" ${compact ? 'style="margin-top:12px"' : ''}>
    <div class="vol-obj-head">
      <div class="vol-obj-title">${ICONS.layers}<span>Đo lường khối lượng khách quan (Sản phẩm · Bài viết · Lưu trữ)</span></div>
      ${srcBadge}
    </div>
    <div class="vol-obj-grid">${prodCard}${postCard}${stCard}</div>
    ${V ? `<div class="vol-obj-foot">
      <div class="vol-obj-how"><b>Cơ sở đo lường${V.url ? ` (${esc(domainLabel(V.url))})` : ''}:</b> ${num(V.urls, 0)} trang (${num(V.templates || 0, 0)} mẫu trang)${V.storage?.how ? ` · <b>Dung lượng:</b> ${esc(V.storage.how)}` : ''}. <span class="muted">Số liệu sale chỉnh tay ở ô phía trên sẽ được giữ nguyên khi quét lại.</span></div>
    </div>` : ''}
  </div>`;
}

function volumesHtml(V) {
  if (!V) return '';
  const st = V.storage; const a = V.exact ? '' : '~';
  return `<div class="small muted" style="margin-top:6px">Tự điền từ web mẫu${V.exact ? ' (<b>đếm đủ toàn bộ web</b>)' : V.source === 'matbao.ws' ? ` (<b>theo matbao.ws</b>; công cụ tự đo ~${num(V.own?.products || 0, 0)} SP, ~${num(V.own?.posts || 0, 0)} bài)` : ''}: ${num(V.urls, 0)} trang (${num(V.templates || 0, 0)} mẫu) · ${a}${num(V.products, 0)} SP · ${a}${num(V.posts, 0)} bài${st ? ` · ${st.exact ? 'đo thật' : 'dự đoán'} <b>${num(st.gb, 1)} GB</b> <span title="${esc(st.how)}" style="cursor:help;text-decoration:underline dotted">(cách tính)</span>` : ''}.</div>`;
}

function deepHtml(P) {
  if (!P.refs.length) return '';
  const d = P.deep;
  const btn = (label) => (can('survey.run') ? `<button type="button" class="secondary btn-sm" data-act="deepScan" style="display:inline-flex;align-items:center;gap:6px;font-weight:600">${ICONS.search || ''}${label}</button>` : '');
  const mb = (b) => num(Number(b || 0) / 1048576, 0) + ' MB';
  let body;
  if (!d) body = `${btn('Đếm chính xác toàn bộ web')} <span class="muted">— đếm thật số sản phẩm, bài viết và dung lượng ảnh (1–30 phút)</span>`;
  else if (d.status === 'queued' || d.status === 'running') {
    const g = d.progress || {};
    const waitVn = /^Chờ bộ quét Việt Nam/.test(d.error || '');
    const step = g.phase === 'images' ? `đo dung lượng ảnh ${num(g.img_done || 0, 0)}/${num(g.images || 0, 0)}` : g.phase === 'crawl' ? `đã đọc ${num(g.pages || 0, 0)} trang, còn ${num(g.queued || 0, 0)} trang chờ` : 'đọc sitemap';
    body = `${chip(waitVn ? 'Chờ bộ quét Việt Nam' : 'Đang đếm toàn bộ web…', 'warn')} ${esc(step)} · ${num(g.products || 0, 0)} SP · ${num(g.posts || 0, 0)} bài${can('survey.run') ? ` <button type="button" class="link small" data-act="deepStop" data-id="${d.id}">Dừng</button>` : ''}`;
  } else if (d.status === 'failed') body = `${chip('Đếm lỗi: ' + (d.error || '').slice(0, 100), 'err')} ${btn('Đếm lại')}`;
  else {
    const r = d.result || {};
    const st = P.project.pricing?.volumes_exact?.storage;
    const reqQ = (f) => Number(P.requirements.find((x) => x.feature === f && x.decision === 'include')?.quantity ?? NaN);
    const differs = (r.products > 0 && reqQ('DATA_PRODUCTS') !== r.products) || (r.posts > 0 && reqQ('DATA_POSTS') !== r.posts) || (st && reqQ('HOSTING_STORAGE') !== st.gb);
    const via = Object.entries(r.via || {}).map(([k, n]) => `${DEEP_VIA[k] || k}: ${n}`).join(', ');
    body = `<span title="Nhận diện theo ${esc(via)}">${r.incomplete ? chip('Đếm chưa đủ', 'warn') : chip('Đã đếm đủ', 'ok')}</span> ${num(r.pages, 0)} trang · <b>${num(r.products, 0)}</b> SP · <b>${num(r.posts, 0)}</b> bài · ${num(r.images, 0)} ảnh (${mb(r.image_bytes)})${st ? ` → <b>${num(st.gb, 1)} GB</b>` : ''} <span class="muted">(${esc(fmtUtc(d.finished_at))}${r.truncated ? ' · web quá lớn, đã dừng ở giới hạn — số tối thiểu' : ''})</span> ${differs && !r.js_only && can('requirement.edit') ? `<button type="button" class="link small" data-act="deepApply" data-id="${d.id}">Áp dụng số này</button>` : ''} ${btn('Đếm lại')}
      ${r.js_only ? `<div class="small" style="color:var(--warning);margin-top:4px">Web dựng bằng JavaScript — đọc HTML không thấy nội dung, giữ số ước lượng của lượt quét.</div>` : ''}
      ${r.incomplete && !r.js_only ? `<div class="small" style="color:var(--warning);margin-top:4px">Web mẫu ${r.rate_limited ? `giới hạn tốc độ (từ chối ${num(r.rate_limited, 0)} lần, bỏ ${num(r.limited_failed || 0, 0)} trang)` : `lỗi ${num(r.errors, 0)} trang`} — số có thể thiếu nên chưa tự điền. Bấm "Đếm lại" sau ít phút.</div>` : ''}`;
  }
  return `<div class="small" id="deepBox">${body}</div>`;
}

function measureTableHtml(Q) {
  const c = Q?.complexity;
  if (!c) return '';
  if (!c.rows) return `<div class="ds-card small muted">Web mẫu đo theo cách cũ (M${esc(c.level)}). Bấm <b>Quét lại</b> để chấm theo bảng tiêu chí mới.</div>`;
  const isFile = c.source === 'file';
  const rubricSrc = isFile ? (S.meta.file_measure_rubric || []) : (S.meta.measure_rubric || []);
  const R = Object.fromEntries(rubricSrc.map((r) => [r.key, r]));
  const edit = can('requirement.decide');
  const autoSuffix = isFile ? ' · tự động' : ' · số đo';
  const head = isFile ? `Độ phức tạp theo tài liệu: M${c.level} – ${c.name}` : `Độ phức tạp giao diện web mẫu: M${c.level} – ${c.name}`;
  return `<section class="ds-card">
    <details class="measure" style="border:none;padding:0;background:transparent">
      <summary style="display:flex;align-items:center;justify-content:space-between;gap:10px">
        <span>${esc(head)} <span class="muted small">(${c.score}/${c.max} điểm · bấm xem &amp; hiệu chỉnh 6 tiêu chí)</span></span>
        ${c.enterprise ? chip('Enterprise', 'err') : chip(`M${c.level}`, 'accent')}
      </summary>
      <div class="tablewrap" style="margin-top:12px"><table>
        <thead><tr><th>Tiêu chí đánh giá</th><th>${isFile ? 'Phát hiện trong tài liệu' : 'Đo trên web mẫu'}</th><th>Mức độ</th><th class="n">Điểm</th></tr></thead>
        <tbody>${c.rows.map((x) => `<tr>
          <td><b>${esc(x.title)}</b><div class="small muted">${esc(x.how)}</div></td>
          <td class="small">${esc(x.value)}</td>
          <td><select style="min-height:32px;max-width:220px" data-measure="${x.key}" ${edit ? '' : 'disabled'}>${(R[x.key]?.bands || []).map((b, i) => `<option value="${i}" ${i === x.band ? 'selected' : ''}>${esc(b.label)}${i === x.auto_band ? autoSuffix : ''}</option>`).join('')}</select>${x.overridden ? ' ' + chip('Đã chỉnh', 'warn') : ''}</td>
          <td class="n"><b>${x.pts}</b></td>
        </tr>`).join('')}</tbody>
      </table></div>
      <div class="row" style="margin-top:12px;align-items:center">
        <label class="small" style="display:inline-flex;align-items:center;gap:8px;font-weight:600">Mức áp dụng:
          <select style="min-height:32px" data-qlevel ${edit ? '' : 'disabled'}>${[1, 2, 3, 4, 5, 6, 7, 8].map((m) => `<option value="${m}" ${m === (Q.design_level || c.level) ? 'selected' : ''}>M${m} – ${LEVEL_NAME[m]}${m === c.level ? ' (tự động)' : ''}</option>`).join('')}</select>
        </label>
        <span class="small muted">Thang quy đổi: ${esc(c.scale_text || '')}</span>
      </div>
    </details>
  </section>`;
}

function fileDeepScanSummaryHtml(P, f, a) {
  const cx = a?.complexity; const ds = a?.deep_scan;
  if (!cx || !ds) {
    return can('requirement.edit')
      ? `<div class="small muted">File này tải lên ở phiên bản trước — <button type="button" class="link small" data-act="rescanReqFile" data-id="${f.id}">Quét phân tích lại</button> để bóc tách độ phức tạp.</div>`
      : '';
  }
  const st = ds.doc_stats || {}; const rec = ds.recommendations || {}; const eff = ds.custom_effort || {};
  const lvChipCls = cx.enterprise ? 'err' : cx.level >= 6 ? 'warn' : cx.level >= 4 ? 'accent' : 'ok';
  const lineByTitle = new Map((P.lines || []).map((l) => [String(l.title || '').toLowerCase(), l]));
  const pendingManualConfirm = (ds.custom_items || []).filter((c) => {
    if (!c.wbs_hint) return false;
    const ln = lineByTitle.get(c.wbs_hint.title.toLowerCase());
    return !ln || /^F\d+_/.test(ln.code || '');
  });
  const rateMap = S.meta?.rate_card?.data || { BE: 200000, FE: 200000, DESIGN: 200000, PM: 200000, QA: 150000, DATA: 150000 };
  const marginPct = Number(S.meta?.policy?.data?.target_margin_pct ?? 30);
  const approxPrice = (h) => {
    if (!h) return 0;
    const cost = Number(h.qty || 1) * Number(h.m || 10) * Number(rateMap[h.role] || 200000);
    return Math.round(cost / Math.max(0.1, 1 - marginPct / 100) / 100000) * 100000;
  };

  return `
  <div class="file-cx-bar">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
      <div class="file-cx-badges">
        ${chip(`Độ phức tạp M${cx.level} – ${cx.name} (${cx.score}/${cx.max}đ)`, lvChipCls)}
        ${chip(`Bố cục S${rec.sitemap_level || 2} (~${num(rec.estimated_pages || 6, 0)} mẫu)`, '')}
        ${chip(`Lưu trữ ~${num(rec.estimated_storage_gb || 1, 1)} GB`, '')}
        <span class="small muted">${st.section_count || 1} phân hệ · <b>${st.item_count || 0}</b> dòng (${st.catalog_item_count || 0} chuẩn · <b>${st.custom_item_count || 0}</b> đặc thù${st.risk_count ? ` · <b style="color:var(--error)">${st.risk_count} rủi ro</b>` : ''})</span>
      </div>
      <button type="button" class="secondary btn-sm" data-act="inspectFileScan" data-id="${f.id}">${ICONS.search}<span>Xem bóc tách chi tiết (${st.item_count || 0} dòng)</span></button>
    </div>

    ${(ds.custom_items || []).length ? `<div class="file-cx-wbs">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <span class="small"><b>${ds.custom_items.length} phân hệ lập trình riêng ngoài gói</b> (~${num(eff.hours_pert, 1)}h PERT) — tick/bỏ tick để điều chỉnh phạm vi báo giá:</span>
        ${can('estimate.edit') && pendingManualConfirm.length ? `<button type="button" class="secondary btn-sm" data-act="addCustomWbs" data-id="${f.id}">Chốt sang WBS kỹ thuật</button>` : ''}
      </div>
      ${ds.custom_items.map((cm) => {
        const ln = cm.wbs_hint ? lineByTitle.get(cm.wbs_hint.title.toLowerCase()) : null;
        const checked = ln ? !!ln.include : true;
        const estVnd = approxPrice(cm.wbs_hint);
        const [tLbl, tCls] = TIER_BADGE[cm.tier] || ['Tùy chỉnh vừa', ''];
        return `<label class="file-module-row">
          <span style="display:flex;align-items:center;gap:8px;flex:1;min-width:0">
            ${ln ? `<input type="checkbox" data-fileline="${ln.id}" ${checked ? 'checked' : ''} ${can('requirement.edit') ? '' : 'disabled'}>` : ''}
            <span style="min-width:0"><b>${esc(cm.title)}</b> ${chip(cm.tier_label || tLbl, tCls)} ${cm.reason ? `<span class="small muted">— ${esc(cm.reason)}</span>` : ''}</span>
          </span>
          <span style="white-space:nowrap;font-variant-numeric:tabular-nums">
            <span class="small muted">${cm.wbs_hint ? `${cm.wbs_hint.m}h ${cm.wbs_hint.role}` : ''}</span>
            ${estVnd ? ` · <b style="color:${checked ? 'var(--primary)' : 'var(--text-muted)'}">${checked ? '+' : ''}${money(estVnd)}</b>` : ''}
          </span>
        </label>`;
      }).join('')}
    </div>` : ''}
  </div>`;
}

function reqFilesBoxHtml(P, mode = 'quick') {
  const files = P.files || [];
  const hasIncluded = P.requirements.some((x) => x.decision === 'include');
  const edit = can('requirement.edit');
  const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round((b || 0) / 1024)) + ' KB');
  const fb = S.uploadStatus && S.uploadStatus.pid === P.project.id ? S.uploadStatus : null;

  return `
  <div class="upload-box ${S.uploadingFile ? 'uploading' : ''}" data-dropzone="${mode}">
    <div class="upload-row">
      <div>
        <div class="upload-title">${ICONS.paperclip}<span>Kéo thả hoặc chọn file tính năng yêu cầu</span></div>
        <div class="small muted" style="margin-top:2px">Hỗ trợ .docx, .doc, .xlsx, .xls, .csv, .pdf, .pptx, .txt — tự động đọc, phân tích độ phức tạp và tính giá.</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button type="button" class="primary btn-sm" data-act="pickReqFile" data-mode="${mode}" ${edit && !S.uploadingFile ? '' : 'disabled'}>${ICONS.upload}<span>${S.uploadingFile ? 'Đang phân tích file…' : 'Tải file & Quét phân tích'}</span></button>
        <button type="button" class="secondary btn-sm" data-act="pickReqFile" data-mode="suggest" ${edit && !S.uploadingFile ? '' : 'disabled'}>Đọc → Xem đề xuất trước</button>
      </div>
    </div>
    ${fb ? `<div class="upload-feedback ${fb.err ? 'err' : 'info'}">${esc(fb.msg)}</div>` : ''}
    ${hasIncluded ? `<label class="small muted upload-opt"><input type="checkbox" id="reqFileReplace_${mode}"> Chỉ tính đúng các tính năng trong file mới (bỏ các tính năng đã chọn trước đó nếu file không nêu)</label>` : ''}
  </div>
  ${files.length ? `<div class="file-list">${files.map((f) => {
    const a = f.analysis || {};
    const wanted = (a.items || []).filter((x) => x.wanted);
    const refCandidates = (a.meta?.ref_urls || []).filter((u) => !P.refs.some((r) => r.url.toLowerCase().includes(u.toLowerCase())));
    return `<div class="file-card">
      <div class="file-head">
        <div class="file-name-wrap">
          ${ICONS.doc}
          <div>
            <a href="/storage/files/${P.project.id}/${f.id}" download style="font-weight:700">${esc(f.filename)}</a>
            <span class="small muted">(${fmtSize(f.size)}${a.pages ? ` · ${a.pages} trang` : ''})</span>
          </div>
        </div>
        <div style="display:flex;gap:8px;align-items:center">
          ${edit ? `<button type="button" class="link small" data-act="rescanReqFile" data-id="${f.id}">${ICONS.refresh} Quét lại</button>` : ''}
          ${edit ? `<button type="button" class="link danger-link small" data-act="delReqFile" data-id="${f.id}">Xóa</button>` : ''}
        </div>
      </div>
      ${a.warning ? `<div>${chip(a.warning, 'warn')}</div>` : ''}
      ${fileDeepScanSummaryHtml(P, f, a)}
      ${wanted.length ? `<div class="small" style="display:flex;flex-wrap:wrap;gap:5px;align-items:center"><span class="muted">Tính năng chuẩn khớp (${wanted.length}):</span> ${wanted.map((it) => chip(`${it.title}${it.quantity != null ? ' (' + num(it.quantity, 1) + ')' : ''}`, 'ok')).join('')}</div>` : ''}
      ${refCandidates.length && can('project.edit') ? `<div class="small">Web tham khảo nêu trong file: ${refCandidates.map((u) => `<button type="button" class="link small" data-act="addDetectedRef" data-url="${esc(u)}">+ Thêm &amp; quét ${esc(u)}</button>`).join(' · ')}</div>` : ''}
    </div>`;
  }).join('')}</div>` : ''}`;
}

// ---------- DRAWERS (Chi tiết tính năng, Bóc tách file 36 dòng, Phương án ngân sách, Chi tiết giá mobile) ----------
function openFeatureDetailDrawer(code) {
  const P = S.project; const cat = S.meta.catalog;
  const f = cat.features.find((x) => x.code === code);
  if (!f) return;
  const rq = P.requirements.find((x) => x.feature === code);
  const on = rq?.decision === 'include';
  const cov = P.applied?.coverage?.[`${code}:${rq?.id}`];
  const tier = S.meta.feature_tiers?.[code];
  const n = FEATURE_NOTE[code];
  const note = typeof n === 'function' ? n(tier) : (n || '');
  const items = (f.items || []).map((it) => cat.items.find((x) => x.code === it.code)).filter(Boolean);
  const qs = P.questions.filter((q) => q.requirement_id && q.requirement_id === rq?.id);

  openDrawer({
    title: f.title,
    subtitle: `Mã tiêu chí: ${f.code} · Đơn vị: ${f.unit || 'module'}`,
    bodyHtml: `
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
        ${on ? statusChip('Đang chọn trong báo giá', 'ok') : statusChip('Chưa chọn', '')}
        ${tier ? (tier.all ? chip('Có sẵn trong mọi gói', 'ok') : chip(`Tối thiểu gói ${tier.code}`, 'info')) : chip('Tính riêng ngoài gói', 'accent')}
      </div>
      ${note ? `<div style="padding:12px 14px;border-radius:8px;background:var(--surface-hover);border:1px solid var(--border);font-size:13.5px">${esc(note)}</div>` : ''}
      ${cov?.note ? `<div class="small"><b>Tình trạng bao phủ hiện tại:</b> ${esc(cov.note)}</div>` : ''}
      ${items.length ? `<div>
        <div class="small muted" style="font-weight:700;margin-bottom:6px;text-transform:uppercase">Đầu việc kỹ thuật &amp; Tiêu chí hoàn thành</div>
        <div class="tablewrap"><table><thead><tr><th>Đầu việc</th><th>Vai trò</th><th class="n">O / M / P (h)</th></tr></thead><tbody>
          ${items.map((it) => `<tr><td><b>${esc(it.title)}</b><div class="small muted">${esc(it.done || '')}</div></td><td class="small">${esc(it.role)}</td><td class="n small">${it.o}/${it.m}/${it.p}</td></tr>`).join('')}
        </tbody></table></div>
      </div>` : ''}
      ${qs.length ? `<div>
        <div class="small muted" style="font-weight:700;margin-bottom:6px;text-transform:uppercase">Câu hỏi cần làm rõ (${qs.length})</div>
        <ul class="small" style="margin:0;padding-left:18px">${qs.map((q) => `<li>${esc(q.text)} ${q.answer ? `— <b>${esc(q.answer)}</b>` : chip('Chưa trả lời', q.blocking ? 'err' : 'warn')}</li>`).join('')}</ul>
      </div>` : ''}
    `,
    footerHtml: `
      <button type="button" class="secondary" data-close-drawer>Đóng</button>
      ${can('requirement.decide') ? `<button type="button" class="${on ? 'secondary' : 'primary'}" data-act="toggleFeatureFromDrawer" data-code="${code}" data-next="${on ? '0' : '1'}">${on ? 'Bỏ khỏi báo giá' : 'Thêm vào báo giá'}</button>` : ''}
    `,
  });
}

function openFileScanDrawer(fid) {
  const P = S.project;
  const f = (P.files || []).find((x) => Number(x.id) === Number(fid));
  const a = f?.analysis; const cx = a?.complexity; const ds = a?.deep_scan;
  if (!f || !cx || !ds) return;
  const arch = ds.architecture || {}; const st = ds.doc_stats || {};
  const kindTag = (it) => {
    if (it.deferred_phase2) return chip('Giai đoạn 2', '');
    if (it.status === 'excluded') return chip('Khách bỏ', '');
    if (it.kind === 'catalog') return (it.matched_features || []).filter((m) => m.wanted).map((m) => chip(m.title, 'ok')).join(' ');
    if (it.kind === 'sitemap_page') return chip('Trang Sitemap', 'ok');
    if (it.kind === 'non_functional') return chip('Hạ tầng / Bảo mật', 'warn');
    if (it.grouped_module) return chip(`Gộp: ${it.grouped_module}`, 'accent');
    return chip('Đặc thù ngoài gói', 'accent');
  };

  openDrawer({
    title: `Bóc tách chi tiết: ${f.filename}`,
    subtitle: `Độ phức tạp M${cx.level} – ${cx.name} (${cx.score}/${cx.max}đ) · ${st.item_count || 0} dòng yêu cầu`,
    width: '780px',
    bodyHtml: `
      <div class="file-arch-grid small">
        <div><span class="muted">Mẫu trang (${(arch.detected_pages || []).length}):</span> ${(arch.detected_pages || []).map((pg) => `<span class="arch-pill">${esc(pg)}</span>`).join(' ') || '—'}</div>
        <div><span class="muted">Vai trò người dùng (${(arch.detected_roles || []).length}):</span> ${(arch.detected_roles || []).map((rl) => `<span class="arch-pill role">${esc(rl)}</span>`).join(' ') || '—'}</div>
        ${(arch.integrations_list || []).length ? `<div><span class="muted">Hệ thống kết nối:</span> ${arch.integrations_list.map((ig) => `<span class="arch-pill int">${esc(ig)}</span>`).join(' ')}</div>` : ''}
      </div>

      ${(ds.risks || []).length ? `<div class="file-risks">
        <div class="small" style="font-weight:700">Cảnh báo độ phức tạp &amp; Điểm cần chốt phạm vi (${ds.risks.length})</div>
        ${ds.risks.map((rk) => `<div class="file-risk-item ${rk.severity === 'high' ? 'high' : ''}">
          <div><b>${esc(rk.title)}</b></div>
          ${rk.evidence ? `<div class="small muted">Trích trong file: “${esc(rk.evidence)}”</div>` : ''}
          <div class="small"><b>Khuyến nghị:</b> ${esc(rk.mitigation)}</div>
        </div>`).join('')}
      </div>` : ''}

      <div>
        <div class="small" style="font-weight:700;margin-bottom:6px">Chấm điểm độ phức tạp 6 tiêu chí (${cx.score}/${cx.max}đ → M${cx.level})</div>
        <div class="tablewrap"><table><thead><tr><th>Tiêu chí</th><th>Phát hiện</th><th>Mức</th><th class="n">Điểm</th></tr></thead><tbody>
          ${(cx.rows || []).map((x) => `<tr><td><b>${esc(x.title)}</b></td><td class="small">${esc(x.value)}</td><td class="small">${esc(x.label)}</td><td class="n"><b>${x.pts}</b></td></tr>`).join('')}
        </tbody></table></div>
      </div>

      ${(ds.scanned_items || []).length ? `<div>
        <div class="small" style="font-weight:700;margin-bottom:6px">Bảng bóc tách từng dòng yêu cầu (${ds.scanned_items.length} mục)</div>
        <div class="tablewrap"><table class="small file-scan-table sticky-head">
          <thead><tr><th>#</th><th>Phân hệ</th><th>Nội dung trong file</th><th>Phân loại</th><th>Độ phức tạp</th></tr></thead>
          <tbody>${ds.scanned_items.map((it) => {
            const [tLbl, tCls] = TIER_BADGE[it.tier] || ['Cơ bản', ''];
            return `<tr class="${it.status === 'excluded' ? 'row-excluded' : it.kind === 'custom' ? 'row-custom' : ''}">
              <td class="muted">${it.index}</td>
              <td class="muted">${esc(it.section)}</td>
              <td><b>${esc(it.title)}</b>${it.detail ? `<div class="muted" style="font-size:11.5px">${esc(it.detail)}</div>` : ''}</td>
              <td>${kindTag(it)}</td>
              <td>${chip(it.tier_label || tLbl, tCls)}</td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>
      </div>` : ''}
    `,
    footerHtml: `<button type="button" class="primary" data-close-drawer>Đóng</button>`,
  });
}

function openBudgetPlansDrawer() {
  const P = S.project; const r = P.preview;
  const b = Number(P.project.budget || 0);
  const vat = (n) => Math.round(Number(n) * (1 + Number(r.vat_pct || 0) / 100));
  const plans = S.quick?.budget_plan?.plans || [];
  openDrawer({
    title: 'Đề xuất phương án vừa ngân sách',
    subtitle: `Ngân sách khách hàng: ${vnd(b)} (đã gồm VAT ${r.vat_pct ?? 8}%)`,
    bodyHtml: `<div class="plans">
      ${plans.map((pl, i) => `<div class="plan ${pl.fits ? '' : 'nofit'}">
        <div>
          <b>${pl.fits ? `Phương án ${i + 1}` : 'Chưa vừa'}: ${esc(pl.label)}</b> — <b>${vnd(vat(pl.price))}</b>${pl.package ? ` · gói ${esc(pl.package)}` : ''}
          ${pl.removed?.length ? `<div class="small muted">Bỏ: ${pl.removed.map((x) => `${esc(x.title)}${x.saving ? ` (−${money(vat(x.saving))})` : ''}`).join(', ')}</div>` : ''}
          ${pl.reduced?.length ? `<div class="small muted">Giảm về sức chứa gói: ${pl.reduced.map((x) => `${esc(x.title)} ${num(x.from, 0)} → ${num(x.to, 0)}`).join(', ')}</div>` : ''}
        </div>
        <button type="button" class="primary btn-sm" data-act="applyPlan" data-plan="${i}" ${can('requirement.decide') ? '' : 'disabled'}>Áp dụng</button>
      </div>`).join('') || EmptyState({ title: 'Không có phương án tự động', desc: 'Hãy trao đổi lại phạm vi hoặc ngân sách với khách hàng.' })}
    </div>`,
    footerHtml: `<button type="button" class="secondary" data-close-drawer>Đóng</button>`,
  });
}

// ---------- CÁC TRANG HỆ THỐNG KHÁC (#/packages, #/settings, #/metrics) ----------
async function viewPackages() {
  const d = S.meta.packages;
  const lineId = S.pkgLine || 'WEB_HERO';
  const line = d.lines.find((l) => l.id === lineId);
  $app.innerHTML = `<div class="row" style="justify-content:space-between;align-items:center">
    <div><h1>Gói dịch vụ matbao.ws</h1>
    <div class="muted small">Nguồn: <a href="${esc(d.source)}" target="_blank" rel="noopener">${esc(d.source)}</a> · đồng bộ lúc ${esc(d.captured_at)}</div></div>
    <button class="primary" data-act="syncPkgs" ${can('packages.sync') ? '' : 'disabled'}>${ICONS.refresh}<span>Đồng bộ lại từ website</span></button>
  </div>
  <nav class="tabs">${d.lines.map((l) => `<a href="javascript:void 0" data-act="pkgLine" data-id="${l.id}" class="${l.id === lineId ? 'on' : ''}">${esc(l.title)} (${l.packages.length})</a>`).join('')}</nav>
  <p class="small"><a href="${esc(line.source_url)}" target="_blank" rel="noopener">${esc(line.source_url)}</a></p>
  <div class="pkgs">${line.packages.map((p) => `<div class="pkg"><div class="row" style="justify-content:space-between"><b>${esc(p.code)}</b><span class="small muted">${esc(p.name)}</span></div>
    <div class="price">${p.price.min === p.price.max ? vnd(p.price.min) : trieu(p.price.min) + ' – ' + trieu(p.price.max)}${line.unit === 'monthly' ? '<span class="small">/tháng</span>' : line.unit === 'per_run' ? '<span class="small">/lần</span>' : ''}</div>
    ${p.renewal?.period === 'month' ? `<div class="small">Gia hạn${p.renewal.from ? ' từ' : ''}: ${vnd(p.renewal.amount)}/tháng <span class="muted">(≈ ${vnd(p.renewal_per_year)}/năm)</span></div>` : p.renewal_per_year ? `<div class="small">Gia hạn: ${vnd(p.renewal_per_year)}/năm</div>` : ''}
    ${p.hosting ? `<div class="small muted">${[p.hosting, p.products, p.posts, p.news_units].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
    ${p.need ? `<div class="small" style="margin-top:4px"><i>${esc(p.need)}</i></div>` : ''}
    <ul>${(p.highlights || []).map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>`).join('')}</div>
  ${line.criteria.length ? `<h2>Bảng tiêu chí (${line.criteria.length})</h2><div class="panel ds-card-flush tablewrap" style="max-height:70vh;overflow:auto"><table class="sticky-head"><thead><tr><th>#</th><th>Tiêu chí</th>${line.packages.map((p) => `<th>${esc(p.code)}</th>`).join('')}</tr></thead><tbody>
    ${line.criteria.map((c) => `<tr><td>${c.no}</td><td><b>${esc(c.title)}</b><div class="small muted">${esc(c.desc)}</div></td>${line.packages.map((p) => `<td class="small">${esc(p.features?.[c.no] ?? '')}</td>`).join('')}</tr>`).join('')}
  </tbody></table></div>` : ''}
  ${d.addons?.length ? `<h2>Add-on niêm yết</h2><div class="panel ds-card-flush tablewrap"><table><tbody>${d.addons.map((a) => `<tr><td><b>${esc(a.name)}</b></td><td class="n">${vnd(a.price)} / ${esc(a.unit)}</td><td class="small muted">${esc(a.source)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

async function loadAssetStats() {
  const el = document.getElementById('assetStats'); if (!el) return;
  try { const st = await api('/api/admin/storage'); el.innerHTML = `Đang dùng <b>${st.mb} MB</b> (${st.count} ảnh) — trong đó ảnh lượt quét cũ: <b>${st.old_mb} MB</b> (${st.old_count} ảnh)`; } catch (e) { el.textContent = e.message; }
}

function viewSettings() {
  const m = S.meta; const cat = m.catalog; const rc = m.rate_card; const pol = m.policy;
  const polFields = [['target_margin_pct', 'Biên mục tiêu %'], ['min_margin_pct', 'Biên tối thiểu %'], ['vat_pct', 'VAT %'], ['overhead_pct', 'Chi phí chung %'], ['package_cost_pct', 'Chi phí gói chuẩn % giá niêm yết'], ['sales_max_discount_pct', 'Sales giảm tối đa %'], ['hosting_gb_price_year', 'Giá thêm 1 GB hosting / năm (VND)'], ['bct_notify_price', 'Phí thông báo BCT ưu đãi MBWS (VND)'], ['extra_language_pct', 'Dựng nội dung ngôn ngữ thứ 2 (% giá gói)'], ['package_upgrade_tolerance_pct', 'Ngưỡng tự nâng gói trọn phạm vi (%)'], ['rounding_step', 'Bước làm tròn (VND)'], ['quote_valid_days', 'Hiệu lực báo giá (ngày)']];
  const today = new Date().toISOString().slice(0, 10);
  $app.innerHTML = `<h1>Đơn giá &amp; chính sách</h1>
  <p class="muted">Mỗi thay đổi tạo phiên bản mới có ngày hiệu lực. Báo giá đã duyệt giữ snapshot cũ. ${can('settings.edit') ? '' : 'Chỉ Quản lý giá / Quản trị được sửa.'}</p>
  <div class="grid2">
    <div class="panel"><h3 style="margin-top:0">Bảng đơn giá chi phí nội bộ — ${esc(rc?.version)}</h3><p class="small muted">${esc(rc?.note || '')}</p>
      <table><tbody>${Object.entries(cat.roles).map(([k, v]) => `<tr><td><b>${k}</b></td><td>${esc(v)}</td><td class="n"><input type="number" data-rc="${k}" value="${esc(rc?.data[k] ?? '')}" style="width:120px;text-align:right"> ₫/giờ</td></tr>`).join('')}</tbody></table>
      <div class="row" style="margin-top:12px"><label class="f">Phiên bản mới<input id="rc_ver" value="RC-${today}"></label><label class="f">Hiệu lực từ<input id="rc_from" type="date" value="${today}"></label><label class="f" style="flex:1">Ghi chú<input id="rc_note"></label><button class="primary" data-act="saveRc" ${can('settings.edit') ? '' : 'disabled'}>Lưu</button></div></div>
    <div class="panel"><h3 style="margin-top:0">Chính sách giá — ${esc(pol?.version)}</h3><p class="small muted">${esc(pol?.note || '')}</p>
      <div class="grid2">${polFields.map(([k, l]) => `<label class="f">${l}<input type="number" step="any" data-pol="${k}" value="${esc(pol?.data[k] ?? ({ hosting_gb_price_year: 500000, bct_notify_price: 1000000, extra_language_pct: 30, package_upgrade_tolerance_pct: 5 }[k] ?? ''))}"></label>`).join('')}
      <label class="f">Kiểu làm tròn<select data-pol="rounding_mode">${['up', 'nearest', 'down'].map((x) => `<option ${pol?.data.rounding_mode === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
      <label class="f" style="margin-top:10px">Điều kiện thanh toán mặc định<input data-pol="default_payment_terms" value="${esc(pol?.data.default_payment_terms || '')}"></label>
      <div class="row" style="margin-top:12px"><label class="f">Phiên bản mới<input id="pol_ver" value="POL-${today}"></label><label class="f">Hiệu lực từ<input id="pol_from" type="date" value="${today}"></label><button class="primary" data-act="savePol" ${can('settings.edit') ? '' : 'disabled'}>Lưu</button></div></div>
  </div>
  ${can('settings.edit') ? `<div class="panel" id="assetPanel"><h3 style="margin-top:0">Dung lượng ảnh chụp</h3><div class="row" style="align-items:center"><span id="assetStats" class="small">Đang tính…</span><button class="secondary btn-sm" data-act="cleanupAssets">Dọn ảnh lượt quét cũ</button><label class="small">và ảnh quá <input id="cleanupDays" type="number" min="0" value="0" style="width:64px"> ngày</label></div></div>` : ''}
  <div class="panel ds-card-flush tablewrap"><div class="ds-card-pad"><h3 style="margin:0">Lịch sử phiên bản cấu hình</h3></div><table><thead><tr><th>Loại</th><th>Phiên bản</th><th>Hiệu lực</th><th>Người duyệt</th><th>Giá trị</th></tr></thead><tbody>
    ${m.settings.map((s) => `<tr><td>${s.kind}</td><td><b>${esc(s.version)}</b></td><td class="small">${esc(s.effective_from)} → ${esc(s.effective_to || 'nay')}</td><td>${esc(s.approved_by_name || '')}</td><td class="small muted">${esc(JSON.stringify(s.data))}</td></tr>`).join('')}</tbody></table></div>
  <div class="panel ds-card-flush tablewrap"><div class="ds-card-pad"><h3 style="margin:0">Danh mục định mức ${esc(cat.version)}</h3></div><table><thead><tr><th>Mã</th><th>Đầu việc</th><th>Nhóm</th><th>Vai trò</th><th>Đơn vị</th><th class="n">O</th><th class="n">M</th><th class="n">P</th><th>Tiêu chí hoàn thành</th></tr></thead><tbody>
    ${cat.items.map((i) => `<tr><td class="small">${i.code}</td><td><b>${esc(i.title)}</b></td><td>${i.group}</td><td>${i.role}</td><td>${esc(i.unit)}</td><td class="n">${i.o}</td><td class="n">${i.m}</td><td class="n">${i.p}</td><td class="small muted">${esc(i.done)}</td></tr>`).join('')}</tbody></table></div>`;
  if (can('settings.edit')) loadAssetStats();
}

async function viewMetrics() {
  const m = await api('/api/metrics');
  $app.innerHTML = `<h1>Hiệu chỉnh độ chính xác</h1><p class="muted">${esc(m.note)}</p>
  <div class="ds-metrics-grid" style="margin-top:16px">
    ${SummaryCard({ label: 'Hồ sơ đủ dữ liệu', value: String(m.n) })}
    ${SummaryCard({ label: 'WAPE giờ công', value: m.wape_pct == null ? '—' : num(m.wape_pct) + '%' })}
    ${SummaryCard({ label: 'Sai lệch có hướng (âm = thiếu)', value: m.bias_pct == null ? '—' : num(m.bias_pct) + '%' })}
    ${SummaryCard({ label: 'Tỷ lệ ước lượng thiếu >20%', value: m.under20_pct == null ? '—' : num(m.under20_pct) + '%' })}
  </div>
  <div class="grid2" style="margin-top:16px">
    <div class="panel ds-card-flush tablewrap"><div class="ds-card-pad"><h3 style="margin:0">Theo hồ sơ</h3></div><table><thead><tr><th>Hồ sơ</th><th class="n">Dự toán</th><th class="n">Thực tế</th><th class="n">Thay đổi</th></tr></thead><tbody>
      ${m.projects.map((p) => `<tr><td><a href="#/p/${p.id}"><b>${esc(p.code)}</b></a> ${esc(p.name)}</td><td class="n">${num(p.est)}</td><td class="n">${num(p.act)}</td><td class="n">${num(p.change_hours)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Chưa có giờ thực tế.</td></tr>'}</tbody></table></div>
    <div class="panel ds-card-flush tablewrap"><div class="ds-card-pad"><h3 style="margin:0">Theo nhóm công việc</h3></div><table><thead><tr><th>Nhóm</th><th class="n">Dự toán</th><th class="n">Thực tế</th><th class="n">Lệch</th></tr></thead><tbody>
      ${m.by_group.map((g) => `<tr><td><b>${esc(g.grp || '—')}</b></td><td class="n">${num(g.est)}</td><td class="n">${num(g.act)}</td><td class="n">${g.act ? num(((g.est - g.act) / g.act) * 100) + '%' : '—'}</td></tr>`).join('')}</tbody></table></div>
  </div>`;
}

// ==========================================================================
// SỰ KIỆN, UPLOAD FILE BỀN VỮNG & ACTIONS
// ==========================================================================
const pid = () => S.project.project.id;
const val = (id) => document.getElementById(id)?.value?.trim();
const clearFields = (...ids) => ids.forEach((id) => { const el = document.getElementById(id); if (el) el.value = el.defaultValue = ''; });
const run = (fn) => async (el) => { try { el.disabled = true; await fn(el); } catch (e) { toast(e.message, true); } finally { el.disabled = false; } };

function parseMoney(v) {
  const t = String(v || '').toLowerCase().replace(/\s+/g, '');
  if (!t) return null;
  const unit = /tỷ|ty/.test(t) ? 1e9 : /tr|triệu|trieu/.test(t) ? 1e6 : /k|nghìn|ngàn|ngan/.test(t) ? 1e3 : 1;
  const n = unit > 1 ? parseFloat(t.replace(/[^\d.,]/g, '').replace(',', '.')) : Number(t.replace(/[^\d]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * unit) : null;
}

function getPersistentFileInput() {
  let inp = document.getElementById('__mbwsFilePicker');
  if (!inp) {
    inp = document.createElement('input');
    inp.type = 'file';
    inp.id = '__mbwsFilePicker';
    inp.accept = FILE_ACCEPT;
    inp.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;opacity:0;pointer-events:none';
    document.body.appendChild(inp);
    inp.addEventListener('change', async () => {
      S.pickerOpenUntil = 0;
      const f = inp.files?.[0];
      const target = S.fileTarget;
      inp.value = '';
      if (!f || !target) return;
      if (target.kind === 'home') await uploadHomeFile(f);
      else await uploadProjectFile(f, target.mode, target);
    });
    window.addEventListener('focus', () => {
      setTimeout(() => { if (!S.uploadingFile) S.pickerOpenUntil = 0; }, 1200);
    });
  }
  return inp;
}

function openFilePicker(target) {
  if (S.uploadingFile) return;
  S.fileTarget = target;
  S.pickerOpenUntil = Date.now() + 60000;
  const inp = getPersistentFileInput();
  inp.value = '';
  inp.click();
}

async function uploadHomeFile(file) {
  if (!file || S.uploadingFile) return;
  S.uploadingFile = true;
  S.uploadStatus = { zone: 'home', err: false, msg: `Đang tải & đọc file "${file.name}"…` };
  const btn = document.getElementById('np_file_btn');
  const zone = document.querySelector('[data-dropzone="home"]');
  const oldHtml = btn?.innerHTML;
  try {
    if (btn) { btn.disabled = true; btn.textContent = 'Đang đọc file & tính giá…'; }
    zone?.classList.add('uploading');
    const fd = new FormData();
    fd.append('file', file);
    if (val('np_domain')) fd.append('ref_urls', val('np_domain'));
    if (val('np_customer')) fd.append('customer_name', val('np_customer'));
    if (val('np_brief')) fd.append('brief', val('np_brief'));
    const r = await apiUpload('/api/projects/from-file', fd);
    S.uploadStatus = null;
    if (r.file?.id) S.openFileScans.add(Number(r.file.id));
    const n = (r.analysis?.items || []).filter((x) => x.wanted).length;
    const unm = (r.analysis?.unmapped || []).length;
    const cx = r.analysis?.complexity;
    const cxTag = cx ? `Độ phức tạp M${cx.level} – ${cx.name} (${cx.score}/${cx.max}đ) · ` : '';
    toast(
      n || unm ? `Đã quét "${file.name}": ${cxTag}${n} tính năng chuẩn${unm ? ` (+${unm} mục đặc thù)` : ''} → ${vnd(r.preview?.price_net)} (chưa VAT)`
        : `Đã tải "${file.name}" — chưa khớp tính năng chuẩn nào, hãy tick chọn thêm trong Danh sách tính năng`,
      !(n || unm),
    );
    location.hash = `#/p/${r.id}`;
  } catch (e) {
    S.uploadStatus = { zone: 'home', err: true, msg: `Không đọc/tải được file "${file.name}": ${e.message}` };
    toast(e.message, true);
    viewProjects().catch(() => { });
  } finally {
    S.uploadingFile = false;
    S.pickerOpenUntil = 0;
    if (btn) { btn.disabled = false; btn.innerHTML = oldHtml || `${ICONS.upload}<span>Chọn file tính năng &amp; Báo giá</span>`; }
    zone?.classList.remove('uploading');
  }
}

async function uploadProjectFile(file, mode = 'quick', snapshot = null) {
  if (!file || S.uploadingFile) return;
  const targetPid = snapshot?.pid || pid();
  const zoneKey = mode === 'suggest' ? 'quick' : mode;
  const replaceChecked = snapshot?.replace ?? !!document.getElementById(`reqFileReplace_${zoneKey}`)?.checked;
  const scopeMode = mode === 'suggest' ? 'suggest' : (replaceChecked ? 'replace' : 'merge');
  S.uploadingFile = true;
  S.uploadStatus = { pid: targetPid, zone: zoneKey, err: false, msg: `Đang tải & quét chuyên sâu file "${file.name}"…` };
  const zone = document.querySelector(`[data-dropzone="${zoneKey}"]`);
  try {
    zone?.classList.add('uploading');
    renderWorkspace();
    toast(`Đang đọc & phân tích file "${file.name}"…`);
    const fd = new FormData();
    fd.append('file', file);
    fd.append('scope_mode', scopeMode);
    const r = await apiUpload(`/api/projects/${targetPid}/requirement-file`, fd);
    if (r.file?.id) S.openFileScans.add(Number(r.file.id));
    if (scopeMode === 'suggest') {
      S.briefSug = { ...r.analysis, filename: r.file?.filename || file.name };
      S.uploadStatus = { pid: targetPid, zone: zoneKey, err: false, msg: `Đã quét xong "${file.name}" — xem bảng đề xuất bên dưới.` };
      toast(`Đã quét & phân tích "${file.name}".`);
    } else {
      const n = (r.analysis?.items || []).filter((x) => x.wanted).length;
      const unm = (r.analysis?.unmapped || []).length;
      const cx = r.analysis?.complexity;
      const cxTag = cx ? `M${cx.level} – ${cx.name} (${cx.score}/${cx.max}đ) · ` : '';
      const okMsg = n || unm
        ? `Đã quét "${file.name}": ${cxTag}${n} tính năng chuẩn${unm ? ` (+${unm} phân hệ riêng)` : ''} → ${vnd(r.preview?.price_net)} (chưa VAT)`
        : `Đã tải "${file.name}" nhưng chưa khớp tính năng chuẩn — hãy kiểm tra chi tiết hoặc chọn thêm tính năng.`;
      S.uploadStatus = { pid: targetPid, zone: zoneKey, err: !(n || unm), msg: okMsg };
      toast(okMsg, !(n || unm));
    }
    S.uploadingFile = false;
    await openProject(targetPid, true, false);
  } catch (e) {
    S.uploadingFile = false;
    S.uploadStatus = { pid: targetPid, zone: zoneKey, err: true, msg: `Không đọc/tải được file "${file.name}": ${e.message}` };
    toast(e.message, true);
    renderWorkspace();
  } finally {
    S.uploadingFile = false;
    S.pickerOpenUntil = 0;
    zone?.classList.remove('uploading');
  }
}

const ACT = {
  createProject: run(async () => {
    const { id } = await api('/api/projects', 'POST', { customer_name: val('np_customer'), brief: val('np_brief'), ref_urls: [val('np_domain')].filter(Boolean) });
    location.hash = `#/p/${id}`;
  }),
  setProjFilter: (el) => { S.projFilter = el.dataset.filter === 'archived' ? 'archived' : 'active'; S.projSelected.clear(); viewProjects(true); },
  clearProjSel: () => { S.projSelected.clear(); viewProjects(true); },
  setSub: (el) => { S.sub[el.dataset.tab] = el.dataset.sub; renderWorkspace(); },
  setFeatFilter: (el) => { S.featFilter = el.dataset.f || 'all'; renderFeaturesPanelOnly(); },
  resetFeatFilter: () => { S.featQuery = ''; S.featFilter = 'all'; const inp = document.getElementById('featSearch'); if (inp) inp.value = ''; renderFeaturesPanelOnly(); },
  expandAllCats: () => { S.openFeatCats = new Set(FEATURE_CATS.map((c) => c.id)); renderFeaturesPanelOnly(); },
  collapseAllCats: () => { S.openFeatCats = new Set(); renderFeaturesPanelOnly(); },
  toggleFeatView: () => { S.featView = S.featView === 'tier' ? 'cat' : 'tier'; renderWorkspace(); },
  inspectFeature: (el) => openFeatureDetailDrawer(el.dataset.code),
  inspectFileScan: (el) => openFileScanDrawer(el.dataset.id),
  openBudgetDrawer: () => openBudgetPlansDrawer(),
  openPricingDrawer: () => {
    const P = S.project; const { pkgCode, pkg } = activePackage(P);
    const running = P.runs.filter((x) => x.status === 'queued' || x.status === 'running');
    const fatal = (P.preview.checks || []).filter((c) => c.level === 'error');
    const blockingQs = P.questions.filter((q) => q.blocking && q.status === 'open');
    openDrawer({ title: 'Tóm tắt báo giá', subtitle: `${P.project.code} · ${P.project.name}`, bodyHtml: renderPricingSidebar(P, pkg, pkgCode, running, fatal, blockingQs) });
  },
  toggleFeatureFromDrawer: run(async (el) => {
    await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: el.dataset.code, include: el.dataset.next === '1' });
    closeDrawer();
    await reload();
  }),
  discardDraft: () => { delete S.drafts[pid()]; renderWorkspace(); },

  toggleArchiveProj: run(async (el) => {
    const id = Number(el.dataset.id); const arch = el.dataset.arch === '1'; const code = el.dataset.code || `#${id}`;
    await api(`/api/projects/${id}/archive`, 'POST', { archived: arch });
    S.projSelected.delete(id);
    toast(arch ? `Đã ẩn báo giá ${code}` : `Đã hiện lại báo giá ${code}`);
    await viewProjects(false);
  }),
  deleteProj: run(async (el) => {
    const id = Number(el.dataset.id); const code = el.dataset.code || `#${id}`; const name = el.dataset.name || '';
    const ok = await openConfirmModal({
      title: `Xóa vĩnh viễn báo giá ${code}?`,
      message: `Báo giá "${name || code}" cùng toàn bộ yêu cầu, file đính kèm và ảnh chụp sẽ bị xóa vĩnh viễn và không thể khôi phục.\n\nNếu chỉ muốn dọn gọn danh sách, bạn nên chọn "Ẩn".`,
      confirmText: 'Xóa vĩnh viễn',
      danger: true,
    });
    if (!ok) return;
    await api(`/api/projects/${id}`, 'DELETE');
    S.projSelected.delete(id);
    toast(`Đã xóa báo giá ${code}`);
    await viewProjects(false);
  }),
  bulkProj: run(async (el) => {
    const op = el.dataset.op; const ids = [...S.projSelected];
    if (!ids.length) return;
    if (op === 'delete') {
      const ok = await openConfirmModal({
        title: `Xóa vĩnh viễn ${ids.length} báo giá đã chọn?`,
        message: 'Toàn bộ dữ liệu, file và ảnh chụp của các báo giá này sẽ bị xóa vĩnh viễn và không thể hoàn tác.',
        confirmText: `Xóa ${ids.length} báo giá`,
        danger: true,
      });
      if (!ok) return;
    }
    const r = await api('/api/projects/bulk-action', 'POST', { action: op, ids });
    S.projSelected.clear();
    toast(op === 'delete' ? `Đã xóa ${r.count} báo giá` : op === 'archive' ? `Đã ẩn ${r.count} báo giá` : `Đã hiện lại ${r.count} báo giá`);
    await viewProjects(false);
  }),
  archiveCurrentProj: run(async (el) => {
    const id = pid(); const code = S.project?.project?.code || `#${id}`; const arch = el.dataset.arch === '1';
    await api(`/api/projects/${id}/archive`, 'POST', { archived: arch });
    if (arch) { toast(`Đã ẩn báo giá ${code}`); clearInterval(S.poll); location.hash = '#/'; }
    else { toast(`Đã hiện lại báo giá ${code}`); await reload(); }
  }),
  deleteCurrentProj: run(async () => {
    const p = S.project?.project; if (!p) return;
    const ok = await openConfirmModal({
      title: `Xóa vĩnh viễn báo giá ${p.code}?`,
      message: `Hồ sơ "${p.name}" sẽ bị xóa vĩnh viễn và không thể hoàn tác. Nếu muốn giữ dữ liệu để tra cứu sau, hãy dùng thao tác "Ẩn báo giá".`,
      confirmText: 'Xóa vĩnh viễn',
      danger: true,
    });
    if (!ok) return;
    clearInterval(S.poll);
    await api(`/api/projects/${p.id}`, 'DELETE');
    S.project = null;
    toast(`Đã xóa báo giá ${p.code}`);
    location.hash = '#/';
  }),
  delVersion: run(async (el) => {
    const vid = Number(el.dataset.id); const code = el.dataset.code || `#${vid}`;
    const ok = await openConfirmModal({ title: `Xóa phiên bản ${code}?`, message: 'Phiên bản nháp/từ chối này sẽ bị xóa khỏi danh sách.', confirmText: 'Xóa phiên bản', danger: true });
    if (!ok) return;
    await api(`/api/versions/${vid}`, 'DELETE');
    if (S.versionView?.id === vid) S.versionView = null;
    toast(`Đã xóa phiên bản ${code}`);
    await reload();
  }),
  pickHomeFile: () => openFilePicker({ kind: 'home' }),
  pickReqFile: (el) => {
    const mode = el.dataset.mode || 'quick';
    const zoneKey = mode === 'suggest' ? 'quick' : mode;
    openFilePicker({ kind: 'project', mode, pid: pid(), replace: !!document.getElementById(`reqFileReplace_${zoneKey}`)?.checked });
  },
  delReqFile: run(async (el) => {
    const ok = await openConfirmModal({ title: 'Xóa file đính kèm?', message: 'File đính kèm sẽ bị gỡ khỏi hồ sơ (các tính năng đã chọn trước đó vẫn được giữ nguyên).', confirmText: 'Xóa file', danger: true });
    if (!ok) return;
    await api(`/api/projects/${pid()}/files/${el.dataset.id}`, 'DELETE');
    S.openFileScans.delete(Number(el.dataset.id));
    toast('Đã xóa file đính kèm');
    await reload();
  }),
  rescanReqFile: run(async (el) => {
    const fid = Number(el.dataset.id);
    toast('Đang quét chi tiết lại nội dung & phân tích độ phức tạp…');
    const r = await api(`/api/projects/${pid()}/files/${fid}/rescan`, 'POST', {});
    const cx = r.analysis?.complexity; const st = r.analysis?.deep_scan?.doc_stats;
    toast(`Đã quét lại: ${cx ? `M${cx.level} – ${cx.name}` : ''}${st ? ` · ${st.item_count} dòng` : ''} → ${vnd(r.preview?.price_net)} (chưa VAT)`);
    await reload();
  }),
  addCustomWbs: run(async (el) => {
    const fid = Number(el.dataset.id);
    const r = await api(`/api/projects/${pid()}/files/${fid}/add-custom-lines`, 'POST', {});
    toast(`Đã chuyển ${r.added} phân hệ đặc thù sang WBS → Giá mới: ${vnd(r.preview?.price_net)} (chưa VAT)`);
    await reload();
  }),
  addDetectedRef: run(async (el) => {
    const r = await api(`/api/projects/${pid()}/refs`, 'POST', { url: el.dataset.url });
    toast(r.survey_run_id ? `Đã thêm & bắt đầu quét ${el.dataset.url}` : `Đã thêm ${el.dataset.url}`);
    await reload();
  }),
  applyBrief: run(async () => {
    const brief = document.getElementById('qBrief')?.value ?? S.project?.project?.brief ?? '';
    const r = await api(`/api/projects/${pid()}/brief-apply`, 'POST', { brief });
    delete S.drafts[pid()];
    toast(r.found ? `Đã nhận diện ${r.found} tính năng từ mô tả` : 'Chưa nhận diện được tính năng nào — hãy chọn trong Danh sách tính năng', !r.found);
    reload();
  }),
  printQuick: () => { window.open(`/quote/project/${pid()}`, '_blank'); },
  copyQuote: run(async () => {
    const P = S.project; const p = P.project; const r = P.preview;
    const { pkgCode } = activePackage(P);
    const Q = S.quick;
    const reqQty = (f) => { const rq = P.requirements.find((x) => x.feature === f && x.decision === 'include'); return rq?.quantity != null ? Number(rq.quantity) : null; };
    const dlQ = reqQty('DESIGN_LEVEL');
    const isEco = Q?.options ? Q.options.mode === 'economy' : !dlQ;
    const modeLabel = isEco ? 'Tiết kiệm (Giao diện dựng sẵn chuẩn SEO)' : `Thiết kế riêng may đo (mức M${dlQ || Q?.options?.level || 2})`;
    const refUrl = P.refs[0]?.url || '';
    const nPages = reqQty('PAGES') ?? p.pricing?.volumes?.templates ?? 6;
    const nProds = reqQty('DATA_PRODUCTS') ?? p.pricing?.volumes?.products ?? 0;
    const nPosts = reqQty('DATA_POSTS') ?? p.pricing?.volumes?.posts ?? 0;
    const nGb = reqQty('HOSTING_STORAGE') ?? p.pricing?.volumes?.storage?.gb ?? 1;
    const lines = [
      'BÁO GIÁ THIẾT KẾ WEBSITE - MATBAO WS',
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      `• Dự án: ${p.name || ''}`,
      p.customer_name ? `• Khách hàng: ${p.customer_name}` : null,
      refUrl ? `• Web mẫu tham khảo: ${refUrl}` : null,
      `• Phương án: ${modeLabel}`,
      `• Gói đề xuất: ${pkgCode}${r.package_name ? ' – ' + r.package_name : ''}`,
      `• Quy mô dự tính: ${nPages} mẫu trang · ${nProds} sản phẩm · ${nPosts} bài viết · hosting ${nGb} GB`,
      `• Giá dịch vụ (chưa VAT): ${vnd(r.price_net)}`,
      `• Tổng thanh toán (gồm VAT ${r.vat_pct ?? 8}%): ${vnd(r.total_incl_vat)}`,
      (r.recurring || []).length ? `• Duy trì hằng năm: ${r.recurring.map((x) => `${vnd(x.amount)}/${x.period} (${x.title})`).join(', ')}` : null,
      `• Thời hạn báo giá: ${p.pricing.valid_days || 30} ngày`,
      '━━━━━━━━━━━━━━━━━━━━━━━━━━━',
      'Liên hệ Mắt Bão WS để được tư vấn & triển khai chi tiết!',
    ].filter(Boolean).join('\n');
    try { await navigator.clipboard.writeText(lines); toast('Đã sao chép báo giá — dán (Ctrl+V) gửi ngay cho khách qua Zalo.'); }
    catch { const ta = document.createElement('textarea'); ta.value = lines; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); document.body.removeChild(ta); toast('Đã sao chép báo giá!'); }
  }),
  autoPkg: run(async () => { await savePricing({ package_code: null, package_price: null }); }),
  useAutoPkg: run(async () => { await savePricing({ package_code: null, package_price: null }); }),
  setBaseline: run(async () => {
    const ok = await openConfirmModal({ title: 'Đặt lại mốc giá gốc?', message: 'Hệ thống sẽ lấy danh sách tính năng đang chọn làm giá gốc mới; phần phát sinh tính lại từ 0.', confirmText: 'Đặt giá gốc mới' });
    if (!ok) return;
    await api(`/api/projects/${pid()}/baseline`, 'POST', {});
    toast('Đã đặt mốc giá gốc mới');
    reload();
  }),
  saveProfile: run(async () => {
    const p = S.project.project;
    const b = { rev: p.rev, ...(S.drafts[p.id] || {}) };
    document.querySelectorAll('[data-pf]').forEach((i) => { b[i.dataset.pf] = i.value; });
    await api(`/api/projects/${pid()}`, 'PUT', b);
    delete S.drafts[p.id];
    toast('Đã lưu thông tin hồ sơ');
    reload();
  }),
  suggestBrief: run(async () => {
    const brief = document.querySelector('[data-pf=brief]')?.value ?? '';
    if (!brief.trim()) { toast('Brief đang trống — hãy nhập yêu cầu của khách trước khi phân tích.', true); return; }
    S.briefSug = await api(`/api/projects/${pid()}/brief-suggest`, 'POST', { brief });
    renderWorkspace();
  }),
  applySuggest: run(async () => {
    const items = [...document.querySelectorAll('[data-sug]')].filter((c) => c.checked).map((c) => S.briefSug.items[Number(c.dataset.sug)]);
    for (const it of items) await api(`/api/projects/${pid()}/requirements`, 'POST', { feature: it.feature, quantity: it.quantity ?? undefined, acceptance: it.acceptance, notes: 'Từ brief: ' + it.evidence, decision: it.wanted ? 'pending' : 'exclude' });
    for (const q of S.briefSug.open_questions || []) await api(`/api/projects/${pid()}/questions`, 'POST', { text: q, blocking: false });
    for (const u of S.briefSug.unmapped || []) await api(`/api/projects/${pid()}/questions`, 'POST', { text: `Yêu cầu đặc thù cần làm rõ / bóc tách riêng: ${u.title}`, blocking: false });
    S.briefSug = null; toast(`Đã thêm ${items.length} yêu cầu`);
    S.sub.discovery = 'reqs';
    await reload();
  }),
  addRef: run(async () => { const r = await api(`/api/projects/${pid()}/refs`, 'POST', { url: val('newRef') }); toast(r.survey_run_id ? 'Đã thêm và bắt đầu khảo sát web này' : 'Đã thêm web tham khảo'); clearFields('newRef'); reload(); }),
  applyPlan: run(async (el) => {
    const pl = S.quick?.budget_plan?.plans?.[Number(el.dataset.plan)]; if (!pl) return;
    await api(`/api/projects/${pid()}/apply-plan`, 'POST', pl.apply);
    closeDrawer();
    toast('Đã áp dụng phương án vừa ngân sách');
    await reload();
  }),
  designMode: run(async (el) => { await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: 'DESIGN_LEVEL', include: el.dataset.mode === 'match' }); await reload(); }),
  rescan: run(async (el) => { await api(`/api/projects/${pid()}/survey`, 'POST', { ref_id: Number(el.dataset.id) }); toast('Đang quét lại web mẫu (1–4 phút)'); reload(); }),
  surveyAll: run(async () => { const r = await api(`/api/projects/${pid()}/survey-all`, 'POST', {}); toast(`Đã bắt đầu khảo sát ${r.queued} web`); reload(); }),
  deepScan: run(async () => {
    const P = S.project; const url = P.project.pricing?.volumes?.url && P.refs.some((x) => x.url === P.project.pricing.volumes.url) ? P.project.pricing.volumes.url : P.refs[0]?.url;
    await api(`/api/projects/${pid()}/deep-scan`, 'POST', { url }); toast('Đang đếm toàn bộ web mẫu…'); reload();
  }),
  deepStop: run(async (el) => { await api(`/api/deep-scans/${el.dataset.id}/stop`, 'POST', {}); reload(); }),
  deepApply: run(async (el) => { await api(`/api/deep-scans/${el.dataset.id}/apply`, 'POST', {}); toast('Đã áp dụng số đếm chính xác'); reload(); }),
  bulkDecide: run(async (el) => {
    const d = el.dataset.d;
    const ok = await openConfirmModal({ title: d === 'include' ? 'Chọn LÀM tất cả mục đang chờ?' : 'Chọn BỎ tất cả mục đang chờ?', message: 'Quyết định sẽ áp dụng cho tất cả yêu cầu ở trạng thái Chờ quyết định / Hỏi lại.', confirmText: d === 'include' ? 'Đánh dấu Làm' : 'Đánh dấu Bỏ' });
    if (!ok) return;
    const r = await api(`/api/projects/${pid()}/requirements/bulk-decision`, 'POST', { decision: d }); toast(`Đã cập nhật ${r.n} yêu cầu`); reload();
  }),
  delRef: run(async (el) => {
    const ok = await openConfirmModal({ title: 'Xóa web tham khảo?', message: 'Liên kết web mẫu này sẽ bị xóa khỏi hồ sơ.', confirmText: 'Xóa', danger: true });
    if (ok) { await api(`/api/refs/${el.dataset.id}`, 'DELETE'); reload(); }
  }),
  survey: run(async (el) => { await api(`/api/projects/${pid()}/survey`, 'POST', { ref_id: Number(el.dataset.id), max_urls: Number(val('mx' + el.dataset.id) || 20) }); toast('Đã đưa vào hàng đợi khảo sát'); reload(); }),
  addReq: run(async () => { await api(`/api/projects/${pid()}/requirements`, 'POST', { feature: val('nr_feature'), quantity: val('nr_qty') ? Number(val('nr_qty')) : undefined, acceptance: val('nr_acc') }); clearFields('nr_qty', 'nr_acc'); reload(); }),
  delReq: run(async (el) => {
    const ok = await openConfirmModal({ title: 'Xóa yêu cầu này?', message: 'Yêu cầu kèm câu hỏi và dòng dự toán liên quan sẽ bị xóa.', confirmText: 'Xóa yêu cầu', danger: true });
    if (ok) { await api(`/api/requirements/${el.dataset.id}`, 'DELETE'); reload(); }
  }),
  addQ: run(async () => { await api(`/api/projects/${pid()}/questions`, 'POST', { text: val('nq_text'), blocking: document.getElementById('nq_block').checked }); clearFields('nq_text'); reload(); }),
  genLines: run(async () => {
    if (S.project.lines.some((l) => l.source === 'auto')) {
      const ok = await openConfirmModal({ title: 'Sinh lại dự toán WBS?', message: 'Các dòng tự động sẽ được thay bằng danh sách mới theo yêu cầu đang chọn (dòng thêm thủ công được giữ lại).', confirmText: 'Sinh lại' });
      if (!ok) return;
    }
    const r = await api(`/api/projects/${pid()}/estimate/generate`, 'POST', {}); toast(`Đã sinh ${r.lines} dòng WBS`); reload();
  }),
  addLine: run(async () => {
    const code = val('nl_code'); const it = S.meta.catalog.items.find((i) => i.code === code);
    await api(`/api/projects/${pid()}/lines`, 'POST', { code: code || null, title: val('nl_title') || it?.title, grp: it?.group || val('nl_grp'), role: it?.role || val('nl_role'), unit: it?.unit, qty: val('nl_qty'), o: val('nl_o') || it?.o, m: val('nl_m') || it?.m, p: val('nl_p') || it?.p, manual_reason: val('nl_reason') });
    clearFields('nl_title', 'nl_o', 'nl_m', 'nl_p', 'nl_reason'); reload();
  }),
  delLine: run(async (el) => {
    const reason = await openPromptModal({ title: 'Xóa dòng công việc WBS', message: 'Nhập lý do xóa để lưu nhật ký kiểm toán:', placeholder: 'Ví dụ: Gộp vào phân hệ khác…', required: true, confirmText: 'Xóa dòng' });
    if (reason) { await api(`/api/lines/${el.dataset.id}`, 'DELETE'); reload(); }
  }),
  addRisk: run(async () => { await api(`/api/projects/${pid()}/risks`, 'POST', { title: 'Rủi ro mới', prob_pct: 20, impact: 1000000 }); reload(); }),
  delRisk: run(async (el) => { await api(`/api/risks/${el.dataset.id}`, 'DELETE'); reload(); }),
  addExt: run(async () => { await api(`/api/projects/${pid()}/external`, 'POST', { title: 'Chi phí mới', amount: 0 }); reload(); }),
  delExt: run(async (el) => { await api(`/api/external/${el.dataset.id}`, 'DELETE'); reload(); }),
  recommend: run(async () => { S.rec = await api(`/api/projects/${pid()}/recommend`); toast('Đã tính lại bảng so sánh gói'); renderWorkspace(); }),
  pickPkg: run(async (el) => {
    if (el.dataset.eco) await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: 'DESIGN_LEVEL', include: false });
    await savePricing({ mode: 'package', package_code: el.dataset.code, package_price: null });
    toast(`Đã chọn gói ${el.dataset.code}`);
  }),
  addCare: run(async () => {
    const c = S.meta.packages.lines.find((l) => l.id === 'WEB_CARE')?.packages.find((x) => x.code === val('careSel')); if (!c) return;
    await savePricing({ recurring: [...(S.project.project.pricing.recurring || []), { title: `${c.code} ${c.name} (Web Care)`, amount: c.price.min, period: 'tháng' }] });
  }),
  delRecurring: run(async (el) => { const r = [...(S.project.project.pricing.recurring || [])]; r.splice(Number(el.dataset.i), 1); await savePricing({ recurring: r }); }),
  newVersion: run(async () => {
    const r = await api(`/api/projects/${pid()}/versions`, 'POST', {});
    toast(r.reused ? 'Dữ liệu không đổi — dùng lại phiên bản hiện có' : 'Đã tạo phiên bản báo giá mới');
    S.tab = 'versions'; S.sub.versions = 'approval';
    await reload();
    await ACT_viewVersion(r.id);
  }),
  viewVersion: run(async (el) => ACT_viewVersion(Number(el.dataset.id))),
  vAct: run(async (el) => {
    const a = el.dataset.a; let note;
    if (a === 'reject') {
      note = await openPromptModal({ title: 'Từ chối phiên bản báo giá', message: 'Nhập lý do từ chối:', placeholder: 'Ví dụ: Cần bổ sung phạm vi tích hợp…', required: true, confirmText: 'Từ chối' });
      if (!note) return;
    } else if (a === 'approve') {
      note = await openPromptModal({ title: 'Duyệt phiên bản báo giá', message: 'Ghi chú duyệt (không bắt buộc):', placeholder: 'Đã kiểm tra biên lợi nhuận & phạm vi…', confirmText: 'Xác nhận duyệt' });
      if (note === null) return;
    }
    await api(`/api/versions/${el.dataset.id}/${a}`, 'POST', { note }); toast('Đã cập nhật trạng thái phiên bản'); reload();
  }),
  actPrefill: run(async (el) => {
    const v = await api(`/api/versions/${el.dataset.id}`);
    const agg = {};
    for (const l of v.result.lines) { const k = l.code || l.title; agg[k] ||= { code: l.code, title: l.title, grp: l.group, hours_estimated: 0, hours_actual: '', scope: 'original' }; agg[k].hours_estimated += l.hours_m; }
    fillActuals(Object.values(agg));
  }),
  actAdd: () => { const rows = readActuals(); rows.push({ title: 'Phát sinh', hours_estimated: 0, hours_actual: 0, scope: 'change' }); fillActuals(rows); },
  actSave: run(async (el) => { await api(`/api/projects/${pid()}/actuals`, 'POST', { quote_version_id: Number(el.dataset.id) || null, rows: readActuals() }); toast('Đã lưu giờ thực tế'); reload(); }),
  syncPkgs: run(async () => { toast('Đang đọc matbao.ws (~1 phút)…'); const r = await api('/api/packages/sync', 'POST', {}); await loadMeta(); toast(r.changes.length ? 'Thay đổi giá: ' + r.changes.join(', ') : 'Đồng bộ xong, không đổi giá'); viewPackages(); }),
  pkgLine: (el) => { S.pkgLine = el.dataset.id; viewPackages(); },
  cleanupAssets: run(async () => { const r = await api('/api/admin/cleanup', 'POST', { older_than_days: Number(val('cleanupDays') || 0) }); toast(`Đã xóa ${r.removed} ảnh, giải phóng ${r.freed_mb} MB`); loadAssetStats(); }),
  saveRc: run(async () => { const data = {}; document.querySelectorAll('[data-rc]').forEach((i) => { data[i.dataset.rc] = Number(i.value); }); await api('/api/settings', 'POST', { kind: 'rate_card', version: val('rc_ver'), effective_from: val('rc_from'), note: val('rc_note'), data }); await loadMeta(); toast('Đã lưu đơn giá'); viewSettings(); }),
  savePol: run(async () => { const data = { ...S.meta.policy.data }; document.querySelectorAll('[data-pol]').forEach((i) => { data[i.dataset.pol] = i.type === 'number' ? Number(i.value) : i.value; }); await api('/api/settings', 'POST', { kind: 'policy', version: val('pol_ver'), effective_from: val('pol_from'), data }); await loadMeta(); toast('Đã lưu chính sách'); viewSettings(); }),
};

function fillActuals(rows) {
  const tb = document.querySelector('#actTbl tbody'); if (!tb) return;
  tb.innerHTML = rows.map((r) => `<tr>
    <td><input data-a="title" class="w" style="min-height:30px" value="${esc(r.title)}"><input type="hidden" data-a="code" value="${esc(r.code || '')}"></td>
    <td><input data-a="grp" style="width:68px;min-height:30px" value="${esc(r.grp || '')}"></td>
    <td class="n"><input data-a="hours_estimated" class="num" style="min-height:30px" type="number" step="any" value="${esc(r.hours_estimated)}"></td>
    <td class="n"><input data-a="hours_actual" class="num" style="min-height:30px" type="number" step="any" value="${esc(r.hours_actual ?? '')}"></td>
    <td><select data-a="scope" style="min-height:30px">${['original', 'change', 'bugfix', 'rework'].map((s) => `<option value="${s}" ${r.scope === s ? 'selected' : ''}>${{ original: 'Phạm vi gốc', change: 'Thay đổi duyệt', bugfix: 'Sửa lỗi', rework: 'Làm lại' }[s]}</option>`).join('')}</select></td>
    <td><input data-a="cause" class="w" style="min-height:30px" value="${esc(r.cause || '')}"></td></tr>`).join('');
}
function readActuals() {
  return [...document.querySelectorAll('#actTbl tbody tr')].map((tr) => Object.fromEntries([...tr.querySelectorAll('[data-a]')].map((i) => [i.dataset.a, i.value])));
}
async function ACT_viewVersion(id) {
  const v = await api(`/api/versions/${id}`);
  const prevMeta = S.project.versions.find((x) => x.version === v.version - 1);
  v.prev = prevMeta ? await api(`/api/versions/${prevMeta.id}`) : null;
  S.versionView = v; S.tab = 'versions'; S.sub.versions = 'approval';
  renderWorkspace();
}
async function savePricing(patch) {
  await api(`/api/projects/${pid()}`, 'PUT', { pricing: patch, rev: S.project.project.rev });
  S.rec = null;
  await reload();
}

// ---------- GLOBAL EVENT DELEGATION ----------
initUiInteractions({
  onAccordionToggle: (id, open) => {
    if (!S.openFeatCats) S.openFeatCats = new Set();
    if (open) S.openFeatCats.add(id);
    else S.openFeatCats.delete(id);
  },
});

document.addEventListener('click', (e) => {
  const nav = e.target.closest?.('.top nav a[data-nav]');
  if (nav?.dataset.nav === 'list') {
    const card = document.getElementById('projectsCard');
    if (card) { e.preventDefault(); card.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
    else { S.scrollToList = true; }
    return;
  }
  const el = e.target.closest('[data-act]');
  if (el && ACT[el.dataset.act]) { e.preventDefault(); ACT[el.dataset.act](el); return; }
  const zone = e.target.closest?.('[data-dropzone]');
  if (zone && !e.target.closest('label, input, button, a')) {
    const dz = zone.dataset.dropzone;
    if (dz === 'home' && can('project.edit')) openFilePicker({ kind: 'home' });
    else if (dz && dz !== 'home' && can('requirement.edit')) {
      openFilePicker({ kind: 'project', mode: dz, pid: pid(), replace: !!document.getElementById(`reqFileReplace_${dz}`)?.checked });
    }
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  const map = { np_domain: 'createProject', newRef: 'addRef' };
  const act = map[e.target.id];
  if (act) { e.preventDefault(); const btn = document.querySelector(`[data-act="${act}"]`); if (btn && !btn.disabled) ACT[act](btn); }
});

document.addEventListener('dragover', (e) => { const z = e.target.closest?.('[data-dropzone]'); if (z) { e.preventDefault(); z.classList.add('dragover'); } });
document.addEventListener('dragleave', (e) => { const z = e.target.closest?.('[data-dropzone]'); if (z && !z.contains(e.relatedTarget)) z.classList.remove('dragover'); });
document.addEventListener('drop', (e) => {
  const z = e.target.closest?.('[data-dropzone]'); if (!z) return;
  e.preventDefault(); z.classList.remove('dragover');
  const f = e.dataTransfer?.files?.[0]; if (!f) return;
  if (z.dataset.dropzone === 'home') uploadHomeFile(f);
  else if (can('requirement.edit')) uploadProjectFile(f, z.dataset.dropzone);
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t?.id === 'featSearch') {
    S.featQuery = t.value;
    renderFeaturesPanelOnly();
    return;
  }
  if (t?.id === 'projSearch') {
    S.projQuery = t.value;
    const pos = t.selectionStart;
    viewProjects(true);
    const el = document.getElementById('projSearch');
    if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(pos, pos); } catch { } }
    return;
  }
  if (t?.dataset?.pf && S.project?.project?.id) {
    const id = S.project.project.id;
    S.drafts[id] ||= {};
    S.drafts[id][t.dataset.pf] = t.value;
    const banner = document.getElementById('draftBanner');
    if (banner) banner.hidden = !hasUnsavedDraft(S.project.project);
  }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'featSearch' || t.id === 'projSearch' || t.id === '__mbwsFilePicker') return;
  if (t.id === 'projSelectAll') {
    document.querySelectorAll('[data-projsel]').forEach((cb) => {
      const id = Number(cb.dataset.projsel);
      if (t.checked) S.projSelected.add(id); else S.projSelected.delete(id);
    });
    viewProjects(true); return;
  }
  if (t.dataset.projsel) {
    const id = Number(t.dataset.projsel);
    if (t.checked) S.projSelected.add(id); else S.projSelected.delete(id);
    viewProjects(true); return;
  }
  if ((t.tagName === 'INPUT' && !['checkbox', 'radio', 'file'].includes(t.type)) || t.tagName === 'TEXTAREA') t.defaultValue = t.value;
  try {
    if (t.dataset.fileline) {
      t.disabled = true;
      await api(`/api/projects/${pid()}/file-lines/${t.dataset.fileline}/toggle`, 'POST', { include: t.checked });
      await reload();
    } else if (t.dataset.measure) {
      t.disabled = true;
      await api(`/api/projects/${pid()}/measure`, 'POST', { key: t.dataset.measure, band: Number(t.value) });
      await reload();
    } else if ('qlevel' in t.dataset) {
      t.disabled = true;
      const lv = Number(t.value);
      await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: 'DESIGN_LEVEL', include: lv > 0, quantity: lv > 0 ? lv : null });
      await reload();
    } else if (t.dataset.qfeat) {
      t.disabled = true;
      await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: t.dataset.qfeat, include: t.checked });
      await reload();
    } else if (t.dataset.fqty) {
      const q = Math.max(1, Number(t.value || 1));
      await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: t.dataset.fqty, include: true, quantity: q });
      await reload();
    } else if ('qsitemap' in t.dataset) {
      const cap = S.meta.catalog.sitemap_capacity?.[t.value];
      if (cap) { await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: 'PAGES', include: true, quantity: cap }); await reload(); }
    } else if (t.dataset.qqty) {
      const q = t.value === '' ? 0 : Number(t.value);
      await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: t.dataset.qqty, include: q > 0, quantity: q > 0 ? q : null });
      await reload();
    } else if (t.dataset.qinfo) {
      const v = t.dataset.qinfo === 'budget' ? parseMoney(t.value) : t.value;
      if (t.dataset.qinfo === 'budget' && t.value.trim() && v == null) { toast('Ngân sách không hợp lệ — ví dụ: 10tr, 7,5 triệu, 10.000.000', true); return; }
      await api(`/api/projects/${pid()}`, 'PUT', { [t.dataset.qinfo]: v });
      toast('Đã tự động lưu');
      await reload();
    } else if (t.dataset.rq) {
      await api(`/api/requirements/${t.dataset.rq}`, 'PUT', { [t.dataset.k]: t.dataset.k === 'quantity' ? (t.value === '' ? null : Number(t.value)) : t.value });
      await reload();
    } else if (t.dataset.q) {
      await api(`/api/questions/${t.dataset.q}`, 'PUT', { [t.dataset.k]: t.type === 'checkbox' ? t.checked : t.value });
      await reload();
    } else if (t.dataset.ln) {
      const v = t.type === 'checkbox' ? (t.checked ? 1 : 0) : t.value;
      const reason = await openPromptModal({ title: 'Lý do điều chỉnh WBS', message: 'Ghi nhận lý do thay đổi định mức (bắt buộc lưu lịch sử):', placeholder: 'Ví dụ: Điều chỉnh theo độ phức tạp thực tế…', required: true, confirmText: 'Lưu thay đổi' });
      if (!reason) { await reload(); return; }
      await api(`/api/lines/${t.dataset.ln}`, 'PUT', { [t.dataset.k]: t.dataset.k === 'billing_override' ? v || null : v, reason });
      await reload();
    } else if (t.dataset.rk || t.dataset.ex) {
      const id = t.dataset.rk || t.dataset.ex; const rPath = t.dataset.rk ? 'risks' : 'external';
      await api(`/api/${rPath}/${id}`, 'PUT', { [t.dataset.k]: t.type === 'checkbox' ? (t.checked ? 1 : 0) : t.type === 'number' ? Number(t.value) : t.value });
      await reload();
    } else if (t.dataset.pr) {
      const k = t.dataset.pr; const v = t.type === 'number' ? (t.value === '' ? null : Number(t.value)) : t.value;
      if (k.startsWith('risk_override.')) { const ro = { ...(S.project.project.pricing.risk_override || {}) }; ro[k.split('.')[1]] = v; await savePricing({ risk_override: ro }); }
      else await savePricing({ [k]: v });
    } else if (t.dataset.refnote) {
      await api(`/api/refs/${t.dataset.refnote}`, 'PUT', { learn_notes: t.value }); toast('Đã lưu ghi chú web mẫu');
    }
  } catch (err) { toast(err.message, true); reload(); }
});

boot().catch((e) => {
  $app.innerHTML = ErrorState({ title: 'Không khởi động được ứng dụng', message: e.message });
});
