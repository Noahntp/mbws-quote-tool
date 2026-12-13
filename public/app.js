// Giao diện công cụ báo giá — SPA thuần JS, không cần build.
const $app = document.getElementById('app');
const S = {
  users: [], me: null, meta: null, project: null, tab: 'profile', rec: null, briefSug: null, versionView: null, poll: null,
  featView: 'cat', featQuery: '', openFileScans: new Set(),
  uploadingFile: false, pickerOpenUntil: 0, fileTarget: null, uploadStatus: null,
  projFilter: 'active', projQuery: '', projCache: [], projSelected: new Set(),
};

// ---------- tiện ích ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const vnd = (n) => (n == null || n === '' ? '—' : Math.round(Number(n)).toLocaleString('vi-VN') + ' ₫');
const num = (n, d = 2) => (n == null ? '—' : Number(n).toLocaleString('vi-VN', { maximumFractionDigits: d }));
const trieu = (n) => (n == null ? '—' : (Number(n) / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' tr');
function toast(msg, err) { const d = document.createElement('div'); d.textContent = msg; if (err) d.className = 'err'; document.getElementById('toast').append(d); setTimeout(() => d.remove(), err ? 7000 : 3000); }
async function api(url, method = 'GET', body) {
  const r = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-user-id': String(S.me?.id || '') }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.code === 'LOGIN_REQUIRED') { boot(); throw new Error('Phiên đăng nhập đã hết, vui lòng đăng nhập lại.'); }
  if (!r.ok) { const extra = j.checks ? ': ' + j.checks.map((c) => c.message).join(' | ') : ''; throw Object.assign(new Error((j.error || r.statusText || 'Lỗi máy chủ ' + r.status) + extra), { status: r.status }); }
  return j;
}
async function apiUpload(url, formData) {
  const r = await fetch(url, { method: 'POST', headers: { 'x-user-id': String(S.me?.id || '') }, body: formData });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.code === 'LOGIN_REQUIRED') { boot(); throw new Error('Phiên đăng nhập đã hết, vui lòng đăng nhập lại.'); }
  if (!r.ok) { const extra = j.checks ? ': ' + j.checks.map((c) => c.message).join(' | ') : ''; throw Object.assign(new Error((j.error || r.statusText || 'Lỗi máy chủ ' + r.status) + extra), { status: r.status }); }
  return j;
}
const FILE_ACCEPT = '.docx,.doc,.xlsx,.xls,.csv,.tsv,.pdf,.pptx,.rtf,.txt,.md,.json,.html,.htm,.odt,.ods,.png,.jpg,.jpeg,.webp';
const can = (p) => !!S.meta?.perms?.[p];
const ROLE = { sales: 'Sales', tech: 'Kỹ thuật', pricing_manager: 'Quản lý giá', admin: 'Quản trị' };
const SRC = { observed: ['Quan sát được', 'ok'], client: ['Khách yêu cầu', 'accent'], inferred: ['Suy luận', 'warn'], unverified: ['Chưa kiểm tra được', 'err'] };
const DEC = { pending: 'Chờ quyết định', include: 'Làm', exclude: 'Bỏ', ask: 'Hỏi lại' };
const STATUS_CHIP = { draft: '', clarify: 'warn', estimating: 'accent', pending: 'warn', approved: 'ok', rejected: 'err' };
const VSTATUS = { draft: 'Nháp', pending: 'Chờ duyệt', approved: 'Đã duyệt', rejected: 'Từ chối' };
const chip = (text, cls = '') => `<span class="chip ${cls}">${esc(text)}</span>`;

// ---------- khởi động ----------
// Đăng nhập (khi máy chủ đặt APP_PASSWORD)
async function ensureLogin() {
  const st = await fetch('/auth/status').then((r) => r.json()).catch(() => ({ required: false, ok: true }));
  if (!st.required || st.ok) return true;
  $app.innerHTML = `<div class="panel" style="max-width:380px;margin:60px auto">
    <h1>Báo giá website</h1><p class="muted">Nhập mật khẩu của nhóm để vào công cụ.</p>
    <form id="loginForm"><input id="loginPw" type="password" placeholder="Mật khẩu" autocomplete="current-password" style="width:100%;padding:10px;font-size:16px" autofocus>
    <p><button class="primary" style="width:100%;padding:10px">Đăng nhập</button></p><p id="loginErr" class="checks"></p></form></div>`;
  document.getElementById('loginForm').onsubmit = async (e) => {
    e.preventDefault();
    const r = await fetch('/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('loginPw').value }) });
    if (r.ok) { boot(); return; }
    document.getElementById('loginErr').innerHTML = `<span class="error">${esc((await r.json().catch(() => ({}))).error || 'Không đăng nhập được')}</span>`;
  };
  return false;
}

async function boot() {
  if (!(await ensureLogin())) return;
  S.users = await fetch('/api/users').then((r) => r.json());
  const saved = Number(localStorageGet('uid')) || S.users[0]?.id;
  S.me = S.users.find((u) => u.id === saved) || S.users[0];
  const sel = document.getElementById('user');
  sel.innerHTML = S.users.map((u) => `<option value="${u.id}" ${u.id === S.me.id ? 'selected' : ''}>${esc(u.name)} — ${ROLE[u.role]}</option>`).join('');
  sel.onchange = async () => { S.me = S.users.find((u) => u.id === Number(sel.value)); localStorageSet('uid', S.me.id); await loadMeta(); route(); };
  await loadMeta();
  window.addEventListener('hashchange', route);
  route();
}
function localStorageGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function localStorageSet(k, v) { try { localStorage.setItem(k, v); } catch { } }
async function loadMeta() { S.meta = await api('/api/meta'); storageBanner(); }
// Máy chủ chưa nối CSDL bền vững (Vercel chưa có Postgres) → dữ liệu có thể mất bất cứ lúc nào: báo rõ cho người dùng.
function storageBanner() {
  document.getElementById('storageWarn')?.remove();
  if (S.meta?.storage?.persistent !== false) return;
  const d = document.createElement('div');
  d.id = 'storageWarn'; d.className = 'storage-warn';
  d.textContent = '⚠ Máy chủ chưa nối cơ sở dữ liệu bền vững (Postgres): hồ sơ và kết quả quét có thể biến mất sau vài phút. Chưa dùng bản này cho báo giá thật.';
  document.querySelector('header.top')?.after(d);
}

function route() {
  clearInterval(S.poll);
  S.lastRenderKey = null; // đổi trang → không mang vị trí cuộn / mục đang mở của trang cũ sang
  const h = location.hash.slice(1) || '/';
  document.querySelectorAll('.top nav a').forEach((a) => a.classList.toggle('on', a.getAttribute('href') === '#' + h || (h.startsWith('/p/') && a.getAttribute('href') === '#/')));
  const m = h.match(/^\/p\/(\d+)(?:\/(\w+))?/);
  if (m) { S.tab = m[2] || 'quick'; return openProject(Number(m[1])); }
  if (h === '/packages') return viewPackages();
  if (h === '/settings') return viewSettings();
  if (h === '/metrics') return viewMetrics();
  return viewProjects();
}

// ---------- danh sách hồ sơ ----------
async function viewProjects(reuseCache = false) {
  S.project = null;
  if (!reuseCache || !Array.isArray(S.projCache)) {
    S.projCache = await api('/api/projects?include_archived=1');
  }
  const allRows = S.projCache || [];
  const activeRows = allRows.filter((p) => !p.is_archived && !p.archived_at);
  const archivedRows = allRows.filter((p) => p.is_archived || p.archived_at);
  if (S.projFilter === 'archived' && !archivedRows.length && activeRows.length) {
    S.projFilter = 'active';
  }
  const pool = S.projFilter === 'archived' ? archivedRows : activeRows;
  const normSearch = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const q = normSearch(S.projQuery).trim();
  const rows = q
    ? pool.filter((p) => normSearch(`${p.code} ${p.name} ${p.customer_name || ''} ${p.owner_name || ''} ${p.status_label || ''}`).includes(q))
    : pool;
  const visibleIds = new Set(rows.map((p) => Number(p.id)));
  for (const id of [...S.projSelected]) {
    if (!visibleIds.has(id)) S.projSelected.delete(id);
  }
  const canManage = can('project.archive') || can('project.delete');
  const allChecked = rows.length > 0 && rows.every((p) => S.projSelected.has(Number(p.id)));
  const selCount = S.projSelected.size;
  const colSpan = canManage ? 9 : 7;

  $app.innerHTML = `
  <div class="row" style="justify-content:space-between;align-items:baseline">
    <div>
      <h1 style="margin-bottom:2px">Báo giá Website Mắt Bão WS</h1>
      <p class="muted small" style="margin:0 0 12px">Khảo sát web mẫu & tính giá tự động các gói ZERO (tiết kiệm) và HERO (may đo theo yêu cầu).</p>
    </div>
  </div>
  ${can('project.edit') ? `<div class="panel" style="border-color:var(--accent);box-shadow:0 2px 8px rgba(0,0,0,.04)">
    <h3 style="margin-top:0">⚡ Báo giá nhanh theo Web mẫu hoặc File tính năng khách gửi</h3>
    <div class="row" style="gap:8px">
      <input id="np_domain" placeholder="Cách 1: Nhập tên miền web mẫu hoặc web của khách (vd: tuongnguyenwater.com)" autocomplete="off" style="flex:1;min-width:260px;font-size:15px;padding:10px 14px">
      <button class="primary" data-act="createProject" style="padding:10px 22px;font-size:15px;white-space:nowrap">🔍 Quét & báo giá</button>
    </div>
    <div class="upload-box home-upload" data-dropzone="home" style="margin-top:10px">
      <div class="upload-row">
        <div>
          <div class="upload-title">📄 Cách 2: Upload file tính năng theo yêu cầu của khách</div>
          <div class="small muted">Kéo thả hoặc bấm chọn file Word (.docx, .doc), Excel (.xlsx, .xls), CSV, PDF, PowerPoint (.pptx), TXT — tự đọc yêu cầu và tính giá ngay</div>
        </div>
        <button type="button" class="secondary" data-act="pickHomeFile" id="np_file_btn" style="padding:8px 16px;white-space:nowrap">📎 Chọn file tính năng & Báo giá</button>
      </div>
      ${S.uploadStatus?.zone === 'home' ? `<div class="upload-feedback ${S.uploadStatus.err ? 'err' : 'info'}">${esc(S.uploadStatus.msg)}</div>` : ''}
    </div>
    <details style="margin-top:8px"><summary class="small">Thêm tên khách / mô tả nhu cầu (không bắt buộc — có thể điền trước khi quét hoặc tải file)</summary>
      <div class="grid2" style="margin-top:8px">
        <label class="f">Khách hàng<input id="np_customer" placeholder="Tên khách hàng / công ty"></label>
        <label class="f">Khách cần gì?<input id="np_brief" placeholder="Ví dụ: bán nước uống, đặt hàng online, 2 ngôn ngữ"></label>
      </div></details></div>` : ''}
  <div class="proj-toolbar">
    <div class="row" style="gap:8px;align-items:center">
      <h2 style="margin:0">Danh sách báo giá đã tạo</h2>
      <div class="proj-filter-pills">
        <button type="button" class="pill-btn ${S.projFilter === 'active' ? 'on' : ''}" data-act="setProjFilter" data-filter="active">Đang hiển thị (${activeRows.length})</button>
        <button type="button" class="pill-btn ${S.projFilter === 'archived' ? 'on' : ''}" data-act="setProjFilter" data-filter="archived">🙈 Đã ẩn (${archivedRows.length})</button>
      </div>
    </div>
    <div class="row" style="gap:8px;align-items:center">
      <input id="projSearch" type="search" placeholder="🔍 Tìm mã hồ sơ, tên web, khách hàng…" value="${esc(S.projQuery || '')}" style="min-width:250px;padding:6px 10px;font-size:13px">
    </div>
  </div>
  ${selCount > 0 && canManage ? `<div class="proj-bulk-bar">
    <span>Đã chọn <b>${selCount}</b> báo giá:</span>
    ${can('project.archive') ? (S.projFilter === 'archived'
        ? `<button type="button" class="btn-mini restore" data-act="bulkProj" data-op="unarchive">👁 Hiện lại đã chọn</button>`
        : `<button type="button" class="btn-mini" data-act="bulkProj" data-op="archive">🙈 Ẩn đã chọn</button>`) : ''}
    ${can('project.delete') ? `<button type="button" class="btn-mini danger" data-act="bulkProj" data-op="delete">🗑 Xóa vĩnh viễn (${selCount})</button>` : ''}
    <button type="button" class="link small" data-act="clearProjSel">Bỏ chọn</button>
  </div>` : ''}
  <div class="panel tablewrap"><table><thead><tr>
    ${canManage ? `<th style="width:32px"><input type="checkbox" id="projSelectAll" ${allChecked ? 'checked' : ''} ${rows.length ? '' : 'disabled'} title="Chọn tất cả báo giá đang hiện"></th>` : ''}
    <th>Mã hồ sơ</th><th>Dự án / Web mẫu</th><th>Khách hàng</th><th>Phụ trách</th><th>Trạng thái</th><th class="n">Giá dự kiến</th><th>Cập nhật</th>
    ${canManage ? '<th style="text-align:right">Thao tác</th>' : ''}
  </tr></thead><tbody>
  ${rows.map((p) => {
          const isArch = !!(p.is_archived || p.archived_at);
          const checked = S.projSelected.has(Number(p.id));
          return `<tr class="${isArch ? 'proj-archived-row' : ''} ${checked ? 'proj-selected-row' : ''}">
      ${canManage ? `<td><input type="checkbox" data-projsel="${p.id}" ${checked ? 'checked' : ''}></td>` : ''}
      <td><a href="#/p/${p.id}"><b>${esc(p.code)}</b></a>${isArch ? ' ' + chip('Đã ẩn', 'warn') : ''}</td>
      <td><a href="#/p/${p.id}">${esc(p.name)}</a></td>
      <td>${esc(p.customer_name || '—')}</td>
      <td>${esc(p.owner_name || '')}</td>
      <td>${chip(p.status_label, STATUS_CHIP[p.status])}</td>
      <td class="n"><b>${vnd(p.price_net)}</b></td>
      <td class="small muted">${esc(p.updated_at)}</td>
      ${canManage ? `<td class="proj-actions">
        ${can('project.archive') ? (isArch
                ? `<button type="button" class="btn-mini restore" data-act="toggleArchiveProj" data-id="${p.id}" data-code="${esc(p.code)}" data-arch="0" title="Đưa báo giá trở lại danh sách chính">👁 Hiện lại</button>`
                : `<button type="button" class="btn-mini" data-act="toggleArchiveProj" data-id="${p.id}" data-code="${esc(p.code)}" data-arch="1" title="Ẩn khỏi danh sách chính (có thể mở lại bất cứ lúc nào)">🙈 Ẩn</button>`) : ''}
        ${can('project.delete') ? `<button type="button" class="btn-mini danger" data-act="deleteProj" data-id="${p.id}" data-code="${esc(p.code)}" data-name="${esc(p.name)}" title="Xóa vĩnh viễn báo giá và dữ liệu liên quan">🗑 Xóa</button>` : ''}
      </td>` : ''}
    </tr>`;
        }).join('') || `<tr><td colspan="${colSpan}" class="muted">${q ? 'Không tìm thấy báo giá nào khớp từ khóa.' : S.projFilter === 'archived' ? 'Không có báo giá nào đang ẩn.' : 'Chưa có báo giá nào đang hiển thị. Hãy nhập tên miền hoặc tải file yêu cầu ở trên để bắt đầu!'}</td></tr>`}
  </tbody></table></div>`;
}

// ---------- hồ sơ ----------
// Người dùng đang gõ trong một ô → không được vẽ lại màn hình (mất chữ, mất con trỏ)
function isEditing() {
  const a = document.activeElement;
  return !!a && $app.contains(a) && (a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(a.type)));
}
// Ghi nhớ ô đang focus + chữ chưa lưu để khôi phục sau khi vẽ lại
function keyOf(el) {
  if (el.id) return `#${CSS.escape(el.id)}`;
  const d = [...el.attributes].find((x) => x.name.startsWith('data-') && x.name !== 'data-k');
  if (!d) return null;
  const k = el.getAttribute('data-k');
  return `[${d.name}="${CSS.escape(d.value)}"]${k ? `[data-k="${CSS.escape(k)}"]` : ''}`;
}
function captureUi() {
  const a = document.activeElement;
  const focus = a && $app.contains(a) ? { sel: keyOf(a), start: a.selectionStart, end: a.selectionEnd } : null;
  const dirty = [...$app.querySelectorAll('input, textarea')].filter((el) => !['checkbox', 'radio', 'button', 'file'].includes(el.type) && el.value !== el.defaultValue)
    .map((el) => [keyOf(el), el.value]).filter(([k]) => k);
  // các khối <details> người dùng đang mở (theo chữ tiêu đề) → vẽ lại vẫn mở
  const openDetails = [...$app.querySelectorAll('details')].map((d) => [d.querySelector('summary')?.textContent.trim().slice(0, 60) || '', d.open]);
  // vị trí cuộn của các khung cuộn BÊN TRONG (bảng bóc tách file, bảng rộng...) → vẽ lại không bị đẩy về đầu
  const scrolls = scrollBoxes().filter(([, el]) => el.scrollTop > 0 || el.scrollLeft > 0).map(([k, el]) => [k, el.scrollTop, el.scrollLeft]);
  return { focus, dirty, openDetails, scrolls };
}
function scrollBoxes() {
  const seen = {};
  return [...$app.querySelectorAll('[data-scrollkey], .tablewrap, .feat-categories, .tiers')].map((el) => {
    let k = el.dataset.scrollkey;
    if (!k) { const base = el.className.split(' ')[0] || el.tagName; seen[base] = (seen[base] || 0) + 1; k = `${base}#${seen[base]}`; }
    return [k, el];
  });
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

// Chữ ký dữ liệu (bỏ phần tiến độ "đếm chính xác" thay đổi liên tục) → không đổi thì không vẽ lại cả trang
const dataSig = (project, quick) => JSON.stringify([{ ...project, deep: project.deep ? { ...project.deep, progress: null } : null }, quick]);

async function openProject(id, keepScroll, fromPoll) {
  if (fromPoll && (isEditing() || S.uploadingFile || Date.now() < S.pickerOpenUntil)) return; // không vẽ lại DOM khi đang mở hộp thoại chọn file / đang tải file
  if (fromPoll && S.polling) return; // lượt cập nhật trước chưa xong (API tính giá chậm) → không chồng lượt
  if (fromPoll) S.polling = true;
  let project; let rec; let quick;
  try {
    project = await api(`/api/projects/${id}`);
    rec = S.tab === 'quick' ? await api(`/api/projects/${id}/recommend`).catch(() => null) : S.rec;
    quick = S.tab === 'quick' ? await api(`/api/projects/${id}/quick`) : null;
  } catch (e) {
    if (fromPoll) S.polling = false;
    clearInterval(S.poll); // không gọi lại liên tục khi hồ sơ không còn / máy chủ lỗi
    if (fromPoll && e.status !== 404 && S.project?.project?.id === id) { toast('Mất kết nối khi cập nhật tiến độ quét: ' + e.message, true); return; }
    $app.innerHTML = `<div class="panel"><h2>Không mở được hồ sơ #${id}</h2><p class="checks"><span class="error">${esc(e.message)}</span></p>
      <p><a href="#/">← Về danh sách hồ sơ</a> · <a href="#/p/${id}" onclick="location.reload()">Thử lại</a></p></div>`;
    return;
  }
  if (fromPoll) S.polling = false;
  if (fromPoll && (isEditing() || S.uploadingFile || Date.now() < S.pickerOpenUntil)) return; // người dùng vừa bấm chọn file hoặc gõ chữ trong lúc chờ mạng
  if (fromPoll && location.hash.match(/^#\/p\/(\d+)/)?.[1] !== String(id)) return; // đã chuyển sang trang khác
  const sig = dataSig(project, quick);
  const same = fromPoll && sig === S.lastSig && S.project?.project?.id === id;
  S.project = project; S.rec = rec; S.quick = quick; S.lastSig = sig;
  if (same) {
    // chỉ tiến độ "đếm chính xác" đổi → cập nhật đúng ô đó, không đụng tới phần còn lại (không giật trang)
    const box = document.getElementById('deepBox');
    if (box) box.outerHTML = deepHtml(project);
  } else {
    const ui = captureUi();
    const y = window.scrollY; // lấy vị trí cuộn NGAY trước khi vẽ lại (không phải trước khi chờ mạng)
    $app.style.minHeight = `${$app.offsetHeight}px`; // giữ chiều cao để trình duyệt không tự kéo trang lên khi thay nội dung
    renderProject();
    restoreUi({ ...ui, openDetails: [], scrolls: [] }); // mục ▾ & khung cuộn đã được preserveView giữ (chỉ khi cùng hồ sơ & tab)
    if (keepScroll) window.scrollTo(0, y);
    $app.style.minHeight = '';
  }
  const active = S.project.runs.filter((r) => r.status === 'queued' || r.status === 'running');
  const dp = S.project.deep; const deepActive = dp && (dp.status === 'queued' || dp.status === 'running');
  const waitingVn = [...active, ...(deepActive ? [dp] : [])].every((r) => /^Chờ bộ quét Việt Nam/.test(r.error || '')); // có thể chờ lâu → kiểm tra thưa hơn
  clearInterval(S.poll);
  if (active.length || deepActive) S.poll = setInterval(() => openProject(id, true, true), waitingVn ? 30000 : active.length ? 4000 : 6000);
}
const reload = () => openProject(S.project.project.id, true);

// Mọi lần vẽ lại hồ sơ (cập nhật tiến độ, tick tính năng, đổi chế độ xem…) giữ nguyên: vị trí cuộn trang, vị trí cuộn
// của các khung cuộn bên trong và các mục ▾ đang mở — chỉ khi vẫn ở cùng hồ sơ & cùng tab.
function preserveView(fn) {
  const key = `${S.project?.project?.id}:${S.tab}`;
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
const renderProject = () => preserveView(() => (S.tab === 'quick' ? renderQuickInner() : renderProjectInner()));
const renderQuick = () => preserveView(renderQuickInner);

function renderProjectInner() {
  if (S.tab === 'quick') return renderQuickInner();
  const P = S.project; const p = P.project;
  const tabs = [['quick', '⚡ Báo giá nhanh'], ['profile', 'Hồ sơ & brief'], ['survey', 'Khảo sát web mẫu'], ['reqs', 'Chốt yêu cầu'], ['wbs', 'Bóc tách công việc'], ['price', 'Tính giá'], ['versions', 'Duyệt & xuất'], ['actuals', 'Sau bàn giao'], ['log', 'Lịch sử']];
  const blocking = P.questions.filter((q) => q.blocking && q.status === 'open').length;
  $app.innerHTML = `
  <div class="row" style="justify-content:space-between;align-items:flex-start;gap:12px">
    <div><h1>${esc(p.name)} ${chip(P.status_label, STATUS_CHIP[P.status])}${p.archived_at ? ' ' + chip('🙈 Đang ẩn', 'warn') : ''}</h1>
    <div class="muted">${esc(p.code)} · ${esc(p.customer_name || 'Chưa có khách hàng')} · phụ trách ${esc(p.owner_name || '')}</div>
    <div class="row" style="gap:6px;margin-top:6px">
      ${can('project.archive') ? (p.archived_at
      ? `<button type="button" class="btn-mini restore" data-act="archiveCurrentProj" data-arch="0">👁 Hiện lại báo giá</button>`
      : `<button type="button" class="btn-mini" data-act="archiveCurrentProj" data-arch="1">🙈 Ẩn báo giá</button>`) : ''}
      ${can('project.delete') ? `<button type="button" class="btn-mini danger" data-act="deleteCurrentProj">🗑 Xóa báo giá</button>` : ''}
    </div></div>
    <div class="kpis" style="min-width:420px;max-width:640px;flex:1">
      <div class="kpi"><div class="l">Giá dự kiến (trước thuế)</div><div class="v">${vnd(P.preview.price_net)}</div></div>
      <div class="kpi"><div class="l">Yêu cầu chờ quyết định</div><div class="v">${P.requirements.filter((r) => r.decision === 'pending' || r.decision === 'ask').length}</div></div>
      <div class="kpi"><div class="l">Câu hỏi chặn còn mở</div><div class="v">${blocking}</div></div>
    </div>
  </div>
  ${nextStepHtml(P)}
  <nav class="tabs">${tabs.map(([k, l]) => `<a href="#/p/${p.id}/${k}" class="${S.tab === k ? 'on' : ''}">${l}</a>`).join('')}</nav>
  <div id="tab"></div>`;
  const el = document.getElementById('tab');
  ({ profile: tabProfile, survey: tabSurvey, reqs: tabReqs, wbs: tabWbs, price: tabPrice, versions: tabVersions, actuals: tabActuals, log: tabLog })[S.tab]?.(el);
}

// ---------- BÁO GIÁ NHANH (1 màn hình) ----------
// Danh mục tính năng xếp theo CẤP GÓI matbao.ws: mỗi tính năng nằm ở nhóm của gói rẻ nhất có nó
// (máy chủ tính từ bảng tiêu chí — tự đổi khi đồng bộ lại giá). Thứ tự trong nhóm theo mục dưới đây.
// Danh mục tính năng & tiêu chí lấy từ https://www.matbao.ws/ (bảng 71 tiêu chí ZERO/HERO, Website Factory, Advisor & dịch vụ đi kèm).
// Xếp theo CẤP GÓI khi đổi sang chế độ xem theo bậc gói (máy chủ tự tính từ bảng tiêu chí matbao.ws).
const QUICK_FEATURES = [
  'PRODUCT_CATALOG', 'FILTER', 'CART', 'PAYMENT_COD', 'PAYMENT_ONLINE', 'PAYMENT_INTL', 'SHIPPING', 'ORDER_NOTIFY_ZALO', 'EMAIL_MONTHLY', 'BOOKING',
  'RESPONSIVE', 'BANNER_DESIGN', 'LOGO_DESIGN', 'SECTION_CUSTOM', 'DXL_QUOTA', 'BRAND_STORY', 'LANDING', 'PAGE_SPEED', 'CACHE_CDN',
  'PHONE_CALL', 'CHAT_ZALO', 'MESSENGER', 'CONTACT_FORM', 'LEAD_CHATBOT', 'MAP', 'SEARCH', 'BLOG', 'SOCIAL', 'SEO', 'GSC_INDEX', 'SEO_ASSISTANT', 'ANALYTICS', 'QR_GAME',
  'FILE_DATA_IMPORT', 'MARKETPLACE_IMPORT', 'DATA_MIGRATION', 'OMNI_SYNC', 'OMNI_CONTENT', 'MULTILANG', 'MEMBER_LOGIN', 'LOYALTY', 'TRACKING', 'AI_ASSISTANT', 'INTERNATIONAL', 'ERP_INTEGRATION',
  'SSL_BACKUP', 'FREE_DOMAIN', 'BCT_NOTIFY', 'LIVE_TRAINING', 'SOURCE_HANDOVER',
];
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
  {
    id: 'commerce',
    title: '🛒 Bán hàng, Thanh toán & Đơn hàng',
    desc: 'Sản phẩm, bộ lọc, giỏ hàng, COD/QR/VNPay/Stripe, vận chuyển, thông báo đơn, đặt lịch',
    codes: ['PRODUCT_CATALOG', 'FILTER', 'CART', 'PAYMENT_COD', 'PAYMENT_ONLINE', 'PAYMENT_INTL', 'SHIPPING', 'ORDER_NOTIFY_ZALO', 'EMAIL_MONTHLY', 'BOOKING'],
  },
  {
    id: 'design_factory',
    title: '🎨 Giao diện, Thiết kế & Lắp ghép (Website Factory)',
    desc: 'Responsive, sáng tạo Banner & Logo, lắp ghép Section thư viện, ĐXL, StoryBrand/AIDA, tốc độ & CDN',
    codes: ['RESPONSIVE', 'BANNER_DESIGN', 'LOGO_DESIGN', 'SECTION_CUSTOM', 'DXL_QUOTA', 'BRAND_STORY', 'LANDING', 'PAGE_SPEED', 'CACHE_CDN'],
  },
  {
    id: 'contact_seo',
    title: '📞 Tương tác, Chat, SEO & Tăng trưởng',
    desc: 'Hotline, Zalo, Messenger, Chatbot, Form Google Sheet, Tin tức, Chuẩn SEO, Trợ lý SEO, Mini Game',
    codes: ['PHONE_CALL', 'CHAT_ZALO', 'MESSENGER', 'CONTACT_FORM', 'LEAD_CHATBOT', 'MAP', 'SEARCH', 'BLOG', 'SOCIAL', 'SEO', 'GSC_INDEX', 'SEO_ASSISTANT', 'ANALYTICS', 'QR_GAME'],
  },
  {
    id: 'data_omni_ai',
    title: '🔄 Nhập liệu, Đa kênh Omni, Thành viên & AI',
    desc: 'Nhập từ Shopee/TikTok/Lazada/Excel/Web cũ, Omni, đa ngôn ngữ, Loyalty, Tracking, Trợ lý AI, ERP/CRM',
    codes: ['FILE_DATA_IMPORT', 'MARKETPLACE_IMPORT', 'DATA_MIGRATION', 'OMNI_SYNC', 'OMNI_CONTENT', 'MULTILANG', 'MEMBER_LOGIN', 'LOYALTY', 'TRACKING', 'AI_ASSISTANT', 'INTERNATIONAL', 'ERP_INTEGRATION'],
  },
  {
    id: 'infra_legal',
    title: '🛡️ Hạ tầng, Bảo mật, Pháp lý BCT & Bàn giao',
    desc: 'SSL HTTPS & Backup 7 ngày/lần, tên miền tặng kèm, khai báo Bộ Công Thương, đào tạo 1-1, bàn giao source',
    codes: ['SSL_BACKUP', 'FREE_DOMAIN', 'BCT_NOTIFY', 'LIVE_TRAINING', 'SOURCE_HANDOVER'],
  },
];
// Thứ tự gói theo giá (cùng giá thì ZERO trước HERO, giữ thứ tự trên matbao.ws)
function packageOrder() {
  return S.meta.packages.lines.filter((l) => ['WEB_ZERO', 'WEB_HERO'].includes(l.id)).flatMap((l) => l.packages.map((p) => ({ p, l })))
    .map((x, i) => ({ ...x, i })).sort((a, b) => a.p.price.min - b.p.price.min || a.i - b.i);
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
// Kết quả đánh giá gọn theo 6 tiêu chí (giống khung "Gói web phù hợp" của matbao.ws): gói + giá niêm yết,
// giao diện M, bố cục S, hosting, sản phẩm, bài viết, tính năng — sửa ô nào thì tính lại gói ngay.
const QTY_CODES = ['PAGES', 'DATA_PRODUCTS', 'DATA_POSTS', 'HOSTING_STORAGE', 'DESIGN_LEVEL', 'REVIEW_ROUNDS'];
function fitCardHtml(P, pkg, reqBy, covOf, blocked) {
  if (!pkg) return '';
  const edit = can('requirement.decide');
  const on = (f) => reqBy[f]?.decision === 'include';
  const qtyOf = (f) => (on(f) ? Number(reqBy[f].quantity || 0) : 0);
  // cấp bố cục S = cấp nhỏ nhất chứa đủ số mẫu trang (sức chứa theo phụ lục gói)
  const capS = S.meta.catalog.sitemap_capacity || {};
  const sLevels = Object.keys(capS).map(Number).sort((a, b) => a - b);
  const pages = qtyOf('PAGES');
  const sLevel = pages ? sLevels.find((s) => capS[s] >= pages) || sLevels[sLevels.length - 1] : null;
  const mLevel = on('DESIGN_LEVEL') ? Number(reqBy.DESIGN_LEVEL.quantity) || null : null;
  const price = pkg.price.min === pkg.price.max ? vnd(pkg.price.min) : `${num(pkg.price.min / 1e6)} – ${num(pkg.price.max / 1e6)} triệu`;
  const rn = pkg.renewal;
  const renew = rn ? `Gia hạn${rn.from ? ' từ' : ''}: ${vnd(rn.amount)}/${rn.period === 'month' ? 'tháng' : 'năm'}` : pkg.renewal_per_year ? `Gia hạn: ${vnd(pkg.renewal_per_year)}/năm` : '';
  const over = (f) => { const c = on(f) ? covOf(reqBy[f]) : null; return c && c.status !== 'included' ? `<div class="fit-over" title="${esc(c.note || '')}">vượt gói · mua thêm</div>` : ''; };
  const numBox = (n, label, f, unit, step) => `<div class="fit-box">
      <div class="fit-label">${n}. ${label}</div>
      <div class="fit-input"><input type="number" min="0" ${step ? `step="${step}"` : ''} data-qqty="${f}" value="${on(f) ? esc(reqBy[f].quantity ?? '') : ''}" placeholder="0" ${edit ? '' : 'disabled'}><span>${unit}</span></div>${over(f)}</div>`;
  const nFeat = P.requirements.filter((x) => x.decision === 'include' && x.feature && !QTY_CODES.includes(x.feature)).length;
  const langs = on('MULTILANG') ? 1 + (Number(reqBy.MULTILANG.quantity) || 1) : 1;
  const dom = S.quick?.baseline?.domain;
  const why = [
    qtyOf('DATA_PRODUCTS') && `~${num(qtyOf('DATA_PRODUCTS'), 0)} sản phẩm`,
    qtyOf('DATA_POSTS') && `~${num(qtyOf('DATA_POSTS'), 0)} bài viết`,
    // bố cục theo matbao.ws → ghi số trang matbao.ws đếm (giống câu giải thích trên matbao.ws)
    sLevel && `bố cục S${sLevel} – ${LEVEL_NAME[sLevel]} (~${S.quick?.mbws?.s === sLevel && S.quick.mbws.pages ? `${num(S.quick.mbws.pages, 0)} trang` : `${num(pages, 0)} mẫu trang`})`,
    mLevel && `giao diện M${mLevel} – ${LEVEL_NAME[mLevel]}`,
    qtyOf('HOSTING_STORAGE') && `~${num(qtyOf('HOSTING_STORAGE'), 1)} GB dữ liệu`,
    langs > 1 && `${langs} ngôn ngữ`,
  ].filter(Boolean);
  const total = Number(P.preview?.price_net || 0);
  return `
  <div class="fit-card">
    <div class="fit-head">
      <div>
        <div class="fit-title">${P.project.pricing.package_code ? 'Gói đang chọn' : 'Gói web phù hợp'}: <b>${esc(pkg.code)}</b></div>
        <div class="fit-price">Đăng ký mới: <b>${price}</b>${renew ? ` <span class="muted">(${renew})</span>` : ''}${total ? ` · Báo giá tạm tính <b class="fit-total">${money(total)}</b> <span class="muted">chưa VAT</span>` : ''}</div>
      </div>
      <div class="fit-actions">
        <button class="secondary" data-act="gotoFeats">Tùy chỉnh</button>
        <button class="primary" data-act="printQuick" ${blocked ? 'disabled' : ''}>🖨 In báo giá →</button>
      </div>
    </div>
    <div class="fit-grid">
      <div class="fit-box"><div class="fit-label">1. Giao diện UX-UI</div>
        <select data-qlevel ${edit ? '' : 'disabled'}><option value="0" ${!mLevel ? 'selected' : ''}>Dựng sẵn (ZERO)</option>${[1, 2, 3, 4, 5, 6, 7, 8].map((m) => `<option value="${m}" ${m === mLevel ? 'selected' : ''}>M${m} – ${LEVEL_NAME[m]}</option>`).join('')}</select></div>
      <div class="fit-box"><div class="fit-label">2. Bố cục (Sitemap)</div>
        <select data-qsitemap ${edit ? '' : 'disabled'} title="Số mẫu trang tối đa của mỗi cấp bố cục">${sLevel ? '' : '<option selected disabled>— chọn —</option>'}${sLevels.map((s) => `<option value="${s}" ${s === sLevel ? 'selected' : ''}>S${s} – ${LEVEL_NAME[s]}</option>`).join('')}</select>${over('PAGES')}</div>
      ${numBox(3, 'Hosting lưu trữ', 'HOSTING_STORAGE', 'GB', '0.5')}
      ${numBox(4, 'Quy mô sản phẩm', 'DATA_PRODUCTS', 'SP')}
      ${numBox(5, 'Số bài viết SEO', 'DATA_POSTS', 'bài')}
      <div class="fit-box"><div class="fit-label">6. Tính năng</div>
        <button class="fit-feat" data-act="gotoFeats">${nFeat} tính năng ▾</button></div>
    </div>
    ${why.length ? `<div class="fit-why"><b>💡 Vì sao đề xuất gói này</b>${dom ? `Qua phân tích ${esc(domainLabel(dom))}${S.quick?.mbws ? ' (theo matbao.ws)' : ''}` : P.files?.length ? `Theo file yêu cầu "${esc(P.files[0].filename)}"` : 'Theo yêu cầu đã chọn'}: ${why.join(', ')}. Đây là kết quả sơ bộ, trao đổi thêm với khách để chốt gói.</div>` : ''}
  </div>`;
}

const TIER_BADGE = {
  low: ['Cơ bản', 'ok'],
  medium: ['Tùy chỉnh vừa', ''],
  high: ['Nghiệp vụ / Tích hợp sâu', 'accent'],
  very_high: ['Đặc thù hệ thống', 'err'],
};

function fileDeepScanHtml(P, f, a) {
  const cx = a?.complexity;
  const ds = a?.deep_scan;
  if (!cx || !ds) {
    return can('requirement.edit')
      ? `<div class="small muted" style="margin-top:6px">File này tải lên ở phiên bản trước — bấm <button type="button" class="link small" data-act="rescanReqFile" data-id="${f.id}">🔄 Quét chi tiết & phân tích độ phức tạp</button> để xem bóc tách sâu từng dòng.</div>`
      : '';
  }
  const st = ds.doc_stats || {};
  const rec = ds.recommendations || {};
  const arch = ds.architecture || {};
  const eff = ds.custom_effort || {};
  const lvChipCls = cx.enterprise ? 'err' : cx.level >= 6 ? 'warn' : cx.level >= 4 ? 'accent' : 'ok';
  const lineByTitle = new Map((P.lines || []).map((l) => [String(l.title || '').toLowerCase(), l]));
  const pendingManualConfirm = (ds.custom_items || []).filter((c) => {
    if (!c.wbs_hint) return false;
    const ln = lineByTitle.get(c.wbs_hint.title.toLowerCase());
    return !ln || /^F\d+_/.test(ln.code || '');
  });
  const isActiveCxFile = P.project.pricing?.complexity?.source === 'file' && Number(P.project.pricing?.complexity?.file_id) === Number(f.id);
  const canOverride = isActiveCxFile && can('requirement.decide');
  const fileRubric = Object.fromEntries((S.meta?.file_measure_rubric || []).map((r) => [r.key, r]));
  const isOpen = S.openFileScans.has(Number(f.id));
  const rateMap = S.meta?.rate_card?.data || { BE: 200000, FE: 200000, DESIGN: 200000, PM: 200000, QA: 150000, DATA: 150000 };
  const marginPct = Number(S.meta?.policy?.data?.target_margin_pct ?? 30);
  const approxModulePrice = (h) => {
    if (!h) return 0;
    const rate = Number(rateMap[h.role] || 200000);
    const cost = Number(h.qty || 1) * Number(h.m || 10) * rate;
    return Math.round(cost / Math.max(0.1, 1 - marginPct / 100) / 100000) * 100000;
  };
  const deferredSecs = arch.deferred_sections || cx.deferred_sections || [];

  const kindTag = (it) => {
    if (it.deferred_phase2) return chip('⏸ Giai đoạn 2 (Đã tách riêng)', '');
    if (it.status === 'excluded') return chip('✕ Khách bỏ / Không gồm', '');
    if (it.kind === 'catalog') {
      return (it.matched_features || []).filter((m) => m.wanted).map((m) => chip(`✓ ${m.title}${m.quantity != null ? ' (' + num(m.quantity, 1) + ')' : ''}`, 'ok')).join(' ');
    }
    if (it.kind === 'sitemap_page') return chip('🗺️ Trang Sitemap', 'ok');
    if (it.kind === 'non_functional') return chip('🛡️ Hạ tầng / Bảo mật', 'warn');
    if (it.grouped_module) return chip(`⚙️ Gộp vào: ${it.grouped_module}`, 'accent');
    return chip('⚙️ Đặc thù ngoài gói', 'accent');
  };

  return `
    <div class="file-cx-bar">
      <div class="file-cx-badges">
        <span class="chip ${lvChipCls}"><b>📊 Độ phức tạp: M${cx.level} – ${esc(cx.name)}</b> (${cx.score}/${cx.max} điểm)${cx.enterprise ? ' · Enterprise' : ''}</span>
        ${rec.design_level && rec.design_level !== cx.level ? `<span class="chip ok" title="Đã chống tính trùng giữa giá gói nền và giờ lập trình phân hệ riêng">🎯 Mức giao diện nền áp dụng: <b>M${rec.design_level}</b></span>` : ''}
        <span class="chip">🗺️ Bố cục: <b>S${rec.sitemap_level || 2}</b> (~${num(rec.estimated_pages || 6, 0)} mẫu trang)</span>
        <span class="chip" title="${esc(rec.storage_how || '')}">💾 Lưu trữ: <b>~${num(rec.estimated_storage_gb || 1, 1)} GB</b></span>
        ${st.filtered_legal ? `<span class="chip ok">🛡️ Đã lọc điều khoản hợp đồng chung</span>` : ''}
        ${deferredSecs.length ? `<span class="chip warn">⏸ Đã tách Giai đoạn 2 (${esc(deferredSecs.join(', '))})</span>` : ''}
        <span class="small muted">${st.section_count || 1} phân hệ · <b>${st.item_count || 0}</b> dòng (${st.catalog_item_count || 0} thuộc gói chuẩn · <b>${st.custom_item_count || 0}</b> phân hệ viết riêng${st.risk_count ? ` · <b style="color:var(--err)">${st.risk_count} cảnh báo</b>` : ''})</span>
      </div>
      ${(ds.custom_items || []).length > 0 ? `<div class="file-cx-wbs small">
        <div style="width:100%;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
          <span>⚙️ <b>${ds.custom_items.length} phân hệ lập trình riêng ngoài gói</b> (~${num(eff.hours_pert, 1)} giờ PERT) — <i>đã tự động cộng vào giá báo, tick/bỏ tick để điều chỉnh phạm vi:</i></span>
          ${can('estimate.edit') && pendingManualConfirm.length
        ? `<button type="button" class="secondary small" data-act="addCustomWbs" data-id="${f.id}">✓ Chốt sang dự toán WBS kỹ thuật</button>`
        : ''}
        </div>
        <div style="width:100%;display:flex;flex-direction:column;gap:4px;margin-top:4px">
          ${ds.custom_items.map((cm) => {
          const ln = cm.wbs_hint ? lineByTitle.get(cm.wbs_hint.title.toLowerCase()) : null;
          const checked = ln ? !!ln.include : true;
          const estVnd = approxModulePrice(cm.wbs_hint);
          const [tLbl, tCls] = TIER_BADGE[cm.tier] || ['Tùy chỉnh vừa', ''];
          return `<label class="row" style="justify-content:space-between;gap:8px;padding:4px 8px;border-radius:6px;background:var(--panel);border:1px solid var(--line);cursor:pointer">
              <span style="display:flex;align-items:center;gap:6px;flex:1">
                ${ln ? `<input type="checkbox" data-fileline="${ln.id}" ${checked ? 'checked' : ''} ${can('requirement.edit') ? '' : 'disabled'}>` : ''}
                <b>${esc(cm.title)}</b> ${chip(cm.tier_label || tLbl, tCls)}
                ${cm.reason ? `<span class="muted">— ${esc(cm.reason)}</span>` : ''}
              </span>
              <span style="white-space:nowrap;font-variant-numeric:tabular-nums">
                <span class="muted">${cm.wbs_hint ? `${cm.wbs_hint.m}h ${cm.wbs_hint.role}` : ''}</span>
                ${estVnd ? ` · <b style="color:${checked ? 'var(--accent)' : 'var(--muted)'}">${checked ? '+' : ''}${money(estVnd)}</b>` : ''}
              </span>
            </label>`;
        }).join('')}
        </div>
      </div>` : ''}
    </div>

    <details class="file-deep-details" data-filescan="${f.id}" ${isOpen ? 'open' : ''}>
      <summary>🔎 Xem báo cáo quét chi tiết từng hạng mục &amp; bảng phân tích độ phức tạp (${st.item_count || 0} dòng${st.risk_count ? ` · ${st.risk_count} cảnh báo rủi ro` : ''})</summary>
      <div class="file-deep-body">
        <div class="file-arch-grid small">
          <div><span class="muted">Mẫu trang phát hiện (${(arch.detected_pages || []).length}):</span> ${(arch.detected_pages || []).map((pg) => `<span class="arch-pill">${esc(pg)}</span>`).join(' ')}</div>
          <div><span class="muted">Nhóm vai trò người dùng (${(arch.detected_roles || []).length}):</span> ${(arch.detected_roles || []).map((rl) => `<span class="arch-pill role">${esc(rl)}</span>`).join(' ')}</div>
          ${(arch.integrations_list || []).length ? `<div><span class="muted">Hệ thống / Cổng kết nối nêu tên:</span> ${arch.integrations_list.map((ig) => `<span class="arch-pill int">${esc(ig)}</span>`).join(' ')}</div>` : ''}
        </div>

        ${(ds.risks || []).length ? `<div class="file-risks">
          <div class="small" style="font-weight:700;margin-bottom:4px">⚠️ Cảnh báo độ phức tạp &amp; Điểm cần chốt phạm vi (${ds.risks.length})</div>
          ${ds.risks.map((rk) => `<div class="file-risk-item ${rk.severity === 'high' ? 'high' : 'med'}">
            <div><b>${rk.severity === 'high' ? '🔴' : '🟠'} ${esc(rk.title)}</b></div>
            ${rk.evidence ? `<div class="small muted">Trích trong file: “${esc(rk.evidence)}”</div>` : ''}
            <div class="small">👉 <b>Khuyến nghị:</b> ${esc(rk.mitigation)}</div>
          </div>`).join('')}
        </div>` : ''}

        <div class="small" style="font-weight:700;margin:8px 0 4px">📐 Chấm điểm độ phức tạp tài liệu theo 6 tiêu chí (${cx.score}/${cx.max} điểm → M${cx.level} – ${esc(cx.name)})</div>
        <div class="tablewrap">
          <table class="rubric small">
            <thead><tr><th>Tiêu chí đánh giá</th><th>Phát hiện trong file</th><th>Mức độ phức tạp</th><th class="n">Điểm</th></tr></thead>
            <tbody>
              ${(cx.rows || []).map((x) => `<tr>
                <td><b>${esc(x.title)}</b><div class="muted" style="font-size:11px">${esc(x.how)}</div></td>
                <td>${esc(x.value)}</td>
                <td>${canOverride && fileRubric[x.key]
            ? `<select data-measure="${x.key}">${fileRubric[x.key].bands.map((b, i) => `<option value="${i}" ${i === x.band ? 'selected' : ''}>${esc(b.label)}${i === x.auto_band ? ' · tự động' : ''}</option>`).join('')}</select>`
            : esc(x.label)}${x.overridden ? ` ${chip('✎ sale chỉnh', 'warn')}` : ''}</td>
                <td class="n"><b>${x.pts}</b></td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>

        ${(ds.scanned_items || []).length ? `
          <div class="small" style="font-weight:700;margin:10px 0 4px">📋 Bảng bóc tách chi tiết từng dòng yêu cầu trong tài liệu (${ds.scanned_items.length} mục)</div>
          <div class="tablewrap" data-scrollkey="filescan-${f.id}" style="max-height:340px;overflow:auto">
            <table class="small file-scan-table">
              <thead><tr><th>#</th><th>Phân hệ / Bảng</th><th>Nội dung hạng mục trong file</th><th>Phân loại &amp; Ánh xạ gói</th><th>Độ phức tạp</th></tr></thead>
              <tbody>
                ${ds.scanned_items.map((it) => {
              const [tLbl, tCls] = TIER_BADGE[it.tier] || ['Cơ bản', ''];
              const wbsNote = it.wbs_hint ? `<div class="muted" style="font-size:11px;margin-top:2px">Định mức gợi ý: ${it.wbs_hint.role} · O:${it.wbs_hint.o}/M:${it.wbs_hint.m}/P:${it.wbs_hint.p}h</div>` : '';
              return `<tr class="${it.status === 'excluded' ? 'row-excluded' : it.kind === 'custom' ? 'row-custom' : ''}">
                    <td class="muted">${it.index}</td>
                    <td class="muted">${esc(it.section)}</td>
                    <td><b>${esc(it.title)}</b>${it.detail ? `<div class="muted" style="font-size:11.5px">${esc(it.detail)}</div>` : ''}</td>
                    <td>${kindTag(it)}</td>
                    <td title="${esc(it.reason || '')}">${chip(it.tier_label || tLbl, tCls)}${wbsNote}</td>
                  </tr>`;
            }).join('')}
              </tbody>
            </table>
          </div>` : ''}
      </div>
    </details>`;
}

function reqFilesBoxHtml(P, mode = 'quick') {
  const files = P.files || [];
  const hasIncluded = P.requirements.some((x) => x.decision === 'include');
  const edit = can('requirement.edit');
  const fmtSize = (b) => (b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round((b || 0) / 1024)) + ' KB');
  const fb = S.uploadStatus && S.uploadStatus.pid === P.project.id ? S.uploadStatus : null;
  return `
  <div class="req-files-sec" style="margin-top:12px">
    <div class="upload-box ${S.uploadingFile ? 'uploading' : ''}" data-dropzone="${mode}">
      <div class="upload-row">
        <div>
          <div class="upload-title">📎 File tính năng theo yêu cầu của khách</div>
          <div class="small muted">Kéo thả hoặc bấm chọn file .docx, .doc, .xlsx, .xls, .csv, .pdf, .pptx, .txt — tự động quét chi tiết từng phân hệ, chấm điểm độ phức tạp &amp; tính ra giá</div>
        </div>
        <div class="row" style="gap:6px">
          <button type="button" class="primary small" data-act="pickReqFile" data-mode="${mode}" ${edit && !S.uploadingFile ? '' : 'disabled'}>${S.uploadingFile ? '⏳ Đang đọc & phân tích file…' : '📄 Tải file & Quét phân tích'}</button>
          ${mode === 'profile' ? `<button type="button" class="secondary small" data-act="pickReqFile" data-mode="suggest" ${edit && !S.uploadingFile ? '' : 'disabled'}>Đọc → Xem phân tích trước</button>` : ''}
        </div>
      </div>
      ${fb ? `<div class="upload-feedback ${fb.err ? 'err' : 'info'}">${esc(fb.msg)}</div>` : ''}
      ${hasIncluded ? `<label class="small muted upload-opt"><input type="checkbox" id="reqFileReplace_${mode}"> Chỉ tính đúng các tính năng trong file mới (bỏ tính năng đã chọn trước đó mà file không nêu)</label>` : ''}
    </div>
    ${files.length ? `<div class="file-list">${files.map((f) => {
    const a = f.analysis || {};
    const wanted = (a.items || []).filter((x) => x.wanted);
    const excluded = (a.items || []).filter((x) => !x.wanted);
    const unmapped = a.unmapped || [];
    const refCandidates = (a.meta?.ref_urls || []).filter((u) => !P.refs.some((r) => r.url.toLowerCase().includes(u.toLowerCase())));
    return `<div class="file-card">
        <div class="file-head">
          <div>
            📄 <a href="/storage/files/${P.project.id}/${f.id}" download><b>${esc(f.filename)}</b></a>
            <span class="small muted">(${fmtSize(f.size)}${a.pages ? ` · ${a.pages} trang PDF` : ''} · ${esc(a.engine || 'từ khóa & bảng')})</span>
          </div>
          <div class="row" style="gap:8px;align-items:center">
            ${edit ? `<button type="button" class="link small" data-act="rescanReqFile" data-id="${f.id}" title="Quét chi tiết lại nội dung & phân tích độ phức tạp file này">🔄 Quét phân tích lại</button>` : ''}
            ${edit ? `<button type="button" class="link small" data-act="delReqFile" data-id="${f.id}" title="Xóa file đính kèm này">✕ Xóa</button>` : ''}
          </div>
        </div>
        ${a.warning ? `<div class="small" style="margin-top:4px">${chip(a.warning, 'warn')}</div>` : ''}
        ${fileDeepScanHtml(P, f, a)}
        ${wanted.length ? `<div class="small" style="margin-top:6px"><span class="muted">Tính năng chuẩn đưa vào tính giá (${wanted.length}):</span> ${wanted.map((it) => chip(`✓ ${it.title}${it.quantity != null ? ' (' + num(it.quantity, 1) + ')' : ''}`, 'ok')).join(' ')}</div>`
        : `<div class="small" style="margin-top:6px">${chip('Chưa khớp tính năng chuẩn nào trong danh mục — kiểm tra bảng quét chi tiết hoặc tick chọn thêm bên dưới', 'warn')}</div>`}
        ${excluded.length ? `<div class="small" style="margin-top:4px"><span class="muted">Khách ghi không làm (${excluded.length}):</span> ${excluded.map((it) => chip(`✕ ${it.title}`, '')).join(' ')}</div>` : ''}
        ${unmapped.length ? `<div class="file-unmapped small">
          <b>⚠️ ${unmapped.length} hạng mục đặc thù ngoài danh mục gói chuẩn</b>
          <span class="muted">(đã đưa vào Câu hỏi làm rõ &amp; phân loại độ phức tạp; có thể chuyển sang <a href="#/p/${P.project.id}/wbs">Bóc tách công việc</a>):</span>
          <ul>${unmapped.map((u) => `<li><b>${esc(u.title)}</b>${u.tier_label ? ` ${chip(u.tier_label, TIER_BADGE[u.tier]?.[1] || '')}` : ''}</li>`).join('')}</ul>
        </div>` : ''}
        ${refCandidates.length && can('project.edit') ? `<div class="small" style="margin-top:4px">🌐 Web tham khảo nêu trong file: ${refCandidates.map((u) => `<button type="button" class="link small" data-act="addDetectedRef" data-url="${esc(u)}">+ Thêm &amp; quét ${esc(u)}</button>`).join(' · ')}</div>` : ''}
      </div>`;
  }).join('')}</div>` : ''}
  </div>`;
}

function renderQuickInner() {
  const P = S.project; const p = P.project; const r = P.preview; const cat = S.meta.catalog;
  const reqBy = Object.fromEntries(P.requirements.map((x) => [x.feature, x]));
  const cov = P.applied?.coverage || {};
  const covOf = (rq) => (rq ? cov[`${rq.feature}:${rq.id}`] : null);
  const running = P.runs.filter((x) => x.status === 'queued' || x.status === 'running');
  const runOf = (url) => P.runs.find((x) => x.url === url);
  const included = P.requirements.filter((x) => x.decision === 'include');
  const pkgCode = p.pricing.package_code || P.meta.auto_package;
  const pkgAll = S.meta.packages.lines.flatMap((l) => l.packages);
  const pkg = pkgAll.find((x) => x.code === pkgCode);
  const fatal = (r.checks || []).filter((c) => c.level === 'error');
  const questions = P.questions.filter((q) => q.status === 'open' && q.blocking && included.some((x) => x.id === q.requirement_id));
  const normQ = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  const qNorm = normQ(S.featQuery).trim();
  const matchFeat = (code) => {
    if (!qNorm) return true;
    const f = cat.features.find((x) => x.code === code);
    if (!f) return false;
    const n = FEATURE_NOTE[code];
    const note = typeof n === 'function' ? n(S.meta.feature_tiers?.[code]) : (n || '');
    return normQ(`${f.code} ${f.title} ${note}`).includes(qNorm);
  };
  const feat = (code) => {
    const f = cat.features.find((x) => x.code === code); if (!f) return '';
    const rq = reqBy[code]; const on = rq?.decision === 'include'; const c = covOf(rq);
    const seen = rq && rq.evidence_codes?.length ? (rq.source_kind === 'observed' ? chip('👁 Web mẫu có', 'ok') : chip('👁 Có thể có', 'warn')) : '';
    const Q = S.quick; const mg = Q?.marginal?.[code];
    const inBase = Q?.baseline && code in (Q.baseline.features || {});
    let bill = '';
    if (on && c && c.status !== 'included') {
      bill = chip(c.status === 'paid_addon' || c.status === 'capacity' ? '+ mua thêm' : '+ ngoài gói', 'accent');
    } else if (mg) {
      if (!on) {
        bill = mg.delta > 0
          ? `<span class="chip accent" title="${mg.package && mg.package !== Q.current.package ? 'Cần gói ' + esc(mg.package) + ' hoặc cộng thêm' : 'Cộng thêm vào báo giá'}">+${money(mg.delta)}</span>`
          : '<span class="chip" style="background:#f1f5f9;color:#475569">Gói có sẵn (0 ₫)</span>';
      } else if (Q.baseline && !inBase) {
        const t = S.meta.feature_tiers?.[code];
        bill = chip('Phát sinh' + (t && !t.all ? ' · ' + t.code : ''), 'accent');
      } else {
        bill = '<span class="chip ok small">✓ Đã gồm trong gói</span>';
      }
    } else if (on) {
      bill = '<span class="chip ok small">✓ Đang chọn</span>';
    }
    const n = FEATURE_NOTE[code]; const note = typeof n === 'function' ? n(S.meta.feature_tiers?.[code]) : n;
    const covHint = on && c?.note && c.note !== 'Có trong gói' ? `<div class="small feat-cov ${c.status === 'included' ? 'ok-txt' : 'warn-txt'}">${esc(c.note)}</div>` : '';
    const qtyBox = on && INLINE_QTY_FEATURES.has(code)
      ? `<div class="feat-qty-row" onclick="if(event.target.tagName!=='INPUT')event.preventDefault();event.stopPropagation()"><span>SL:</span><input type="number" min="1" step="1" data-fqty="${code}" value="${esc(rq?.quantity ?? f.default_qty ?? 1)}" ${can('requirement.decide') ? '' : 'disabled'}><span>${esc(f.unit || '')}</span></div>`
      : '';
    return `
      <label class="feat-item ${on ? 'on' : ''}">
        <input type="checkbox" data-qfeat="${code}" ${on ? 'checked' : ''} ${can('requirement.decide') ? '' : 'disabled'}>
        <div class="feat-info">
          <div class="feat-name">${esc(f.title)}</div>
          ${note ? `<div class="small muted feat-note">${esc(note)}</div>` : ''}
          ${covHint}
          ${qtyBox}
          <div class="feat-tags">${seen} ${bill}</div>
        </div>
      </label>`;
  };
  const renderCat = (c) => {
    const visible = c.codes.filter(matchFeat);
    if (!visible.length) return '';
    const onCount = c.codes.filter((cd) => reqBy[cd]?.decision === 'include').length;
    return `
      <div class="feat-cat">
        <div class="feat-cat-head">
          <div><span class="feat-cat-title">${c.title}</span> <span class="feat-cat-desc">${c.desc}</span></div>
          <div><span class="chip ${onCount > 0 ? 'ok' : ''}">${onCount}/${c.codes.length} đang chọn</span></div>
        </div>
        <div class="feat-grid">${visible.map(feat).join('')}</div>
      </div>`;
  };
  const curRank = pkgCode ? packageOrder().findIndex((x) => x.p.code === pkgCode) : -1;
  const tierCard = (g) => {
    const visible = g.codes.filter(matchFeat);
    if (!visible.length) return '';
    const t = g.tier;
    const title = g.key === 'ALL' ? 'Có sẵn trong mọi gói' : g.key === 'NONE' ? 'Không có trong gói nào' : `${esc(t.code)} · ${esc(t.name)}`;
    const sub = g.key === 'ALL' ? 'Gói ZERO / HERO nào cũng có' : g.key === 'NONE' ? 'Tính thêm theo giờ công' : `Cần tối thiểu gói ${esc(t.code)} — từ ${trieu(t.price)}`;
    const nOn = g.codes.filter((c) => reqBy[c]?.decision === 'include').length;
    let state = '';
    if (g.key === 'ALL') state = chip('đã gồm', 'ok');
    else if (g.key === 'NONE') state = nOn ? chip('+ tính thêm', 'accent') : '';
    else if (curRank >= 0 && g.rank <= curRank) state = chip(`đã gồm trong ${esc(pkgCode)}`, 'ok');
    else state = chip(nOn ? '+ tính thêm hoặc nâng gói' : 'chọn → cần nâng gói', nOn ? 'accent' : '');
    return `<div class="tier ${g.key !== 'ALL' && g.key !== 'NONE' && curRank >= 0 && g.rank > curRank ? 'above' : ''}">
      <div class="tier-head"><div><b>${title}</b><div class="small muted">${sub}</div></div><div>${state}</div></div>
      <div class="feat-grid" style="margin-top:6px">${visible.map(feat).join('')}</div></div>`;
  };
  $app.innerHTML = `
  <div class="row" style="justify-content:space-between;align-items:center;margin-bottom:8px">
    <div>
      <a href="#/" class="small">← Về danh sách hồ sơ</a>
      <h1 style="margin:4px 0 2px">${esc(p.name)} <span class="chip" style="font-size:13px;font-weight:normal">${esc(p.code)}</span>${p.archived_at ? ' ' + chip('🙈 Đang ẩn khỏi danh sách', 'warn') : ''}</h1>
      <div class="muted small">${esc(p.customer_name || 'Khách hàng')} · Phụ trách: ${esc(p.owner_name || '')}</div>
    </div>
    <div class="row" style="gap:6px;align-items:center">
      ${can('project.archive') ? (p.archived_at
      ? `<button type="button" class="btn-mini restore" data-act="archiveCurrentProj" data-arch="0" title="Đưa báo giá trở lại danh sách chính">👁 Hiện lại</button>`
      : `<button type="button" class="btn-mini" data-act="archiveCurrentProj" data-arch="1" title="Ẩn báo giá khỏi danh sách trang chủ">🙈 Ẩn báo giá</button>`) : ''}
      ${can('project.delete') ? `<button type="button" class="btn-mini danger" data-act="deleteCurrentProj" title="Xóa vĩnh viễn báo giá này">🗑 Xóa</button>` : ''}
      <a href="#/p/${p.id}/profile" class="chip" style="text-decoration:none;padding:6px 12px">⚙️ Bóc tách & Chi tiết kỹ thuật ▸</a>
    </div>
  </div>
  ${fitCardHtml(P, pkg, reqBy, covOf, fatal.length > 0)}
  <div style="display:grid;grid-template-columns:minmax(0,1.4fr) minmax(340px,1fr);gap:14px;margin-top:8px" class="quick">
  <div>
    <div class="panel">
      <h3 style="margin-top:0">1. Khách hàng & Web mẫu</h3>
      <div class="grid2">
        <label class="f">Khách hàng<input data-qinfo="customer_name" value="${esc(p.customer_name || '')}" placeholder="Tên khách hàng / doanh nghiệp"></label>
        <label class="f">Số điện thoại / Liên hệ<input data-qinfo="customer_contact" value="${esc(p.customer_contact || '')}" placeholder="SĐT, Zalo hoặc Email"></label>
        <label class="f">Ngân sách dự kiến của khách<input data-qinfo="budget" inputmode="decimal" value="${p.budget ? esc(Number(p.budget).toLocaleString('vi-VN')) : ''}" placeholder="vd: 10tr hoặc 10.000.000"></label>
      </div>
      <div style="margin-top:10px">
        <div class="small muted" style="font-weight:600;margin-bottom:4px">Website tham khảo:</div>
        ${[...new Map(P.refs.map((x) => [x.url, x])).values()].map((x) => {
        const ru = runOf(x.url); return `<div class="row" style="gap:8px;margin:4px 0;align-items:center"><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer"><b>${esc(x.url)}</b></a> ${!ru ? `<button class="link" data-act="surveyAll">Quét web này</button>` : ru.status === 'done' ? chip('✓ Đã quét xong', 'ok') + ` <button class="link small" data-act="rescan" data-id="${x.id}">Quét lại</button>` : /^Chờ bộ quét Việt Nam/.test(ru.error || '') && ru.status === 'queued' ? `<span title="${esc(ru.error)}">${chip('Chờ bộ quét Việt Nam (chống chặn IP)', 'warn')}</span>`
          : ru.status === 'failed' ? `<span title="${esc(ru.error || '')}">${chip('quét lỗi: ' + (ru.error || '').slice(0, 140), 'err')}</span> <button class="link small" data-act="rescan" data-id="${x.id}">Quét lại</button>` : chip('⏳ Đang quét… (1–4 phút)', 'warn')}</div>`;
      }).join('')}
        <div class="row" style="margin-top:6px"><input id="newRef" placeholder="Thêm tên miền web mẫu khác, ví dụ: abc.vn" style="flex:1"><button data-act="addRef">Thêm & quét</button></div>
        ${scannerHtml()}${deepHtml(P)}
      </div>
      ${measureTableHtml(S.quick)}
      ${reqFilesBoxHtml(P, 'quick')}
      <label class="f" style="margin-top:10px">Hoặc nhập nhanh mô tả yêu cầu thêm từ khách<textarea id="qBrief" placeholder="Ví dụ: Cần 7 trang, khoảng 50 sản phẩm, có giỏ hàng, chat Zalo, đa ngôn ngữ...">${esc(p.brief || '')}</textarea></label>
      <p style="margin:6px 0 0"><button data-act="applyBrief">🔍 Đọc mô tả → Tự chọn tính năng</button></p>
    </div>
    <div class="panel" id="qFeats">
      <div class="row" style="justify-content:space-between;align-items:center;gap:8px">
        <h3 style="margin:0">${S.quick?.baseline ? '2. Chọn tính năng & tiêu chí (matbao.ws)' : '2. Hạng mục tính năng & tiêu chí (matbao.ws)'}</h3>
        <div class="row" style="gap:8px;align-items:center">
          <input id="featSearch" type="search" placeholder="🔍 Lọc nhanh tiêu chí (vd: banner, BCT, source, AI, Zalo...)" value="${esc(S.featQuery || '')}" style="min-width:240px;padding:5px 10px;font-size:12.5px">
          <button class="link small" data-act="toggleFeatView">${S.featView === 'tier' ? '📁 Xem theo nhóm chức năng' : '📦 Xem theo cấp gói'}</button>
        </div>
      </div>
      ${S.quick?.baseline ? `<p class="small muted" style="margin:4px 0 8px">Hệ thống đã nhận diện sẵn <b>${S.quick.baseline.count} tính năng</b> trên ${esc(domainLabel(S.quick.baseline.domain))}. Bạn có thể tick chọn thêm hoặc bỏ bớt theo nhu cầu.</p>` : ''}
      ${running.length ? `<p class="checks"><span class="warn">⏳ Đang quét web mẫu — danh sách sẽ tự cập nhật.</span></p>` : ''}
      ${volumesHtml(S.quick?.volumes)}
      ${S.featView === 'tier' ? `<div class="tiers" style="margin-top:12px">${featureGroups().map(tierCard).join('')}</div>` : `<div class="feat-categories">${FEATURE_CATS.map(renderCat).join('')}</div>`}
    </div>
  </div>
  <div>
    <div class="panel" style="position:sticky;top:64px;border-color:var(--accent);box-shadow:0 4px 16px rgba(0,0,0,.06)">
      <h3 style="margin-top:0">3. Phương án & Báo giá</h3>
      ${priceStepsHtml(P, r, pkg, running)}
      ${budgetHtml(P, r)}
      <div class="row" style="margin-top:12px;gap:8px">
        <button class="primary" data-act="printQuick" ${fatal.length ? 'disabled' : ''} style="flex:1;padding:12px;font-size:15px;white-space:nowrap" title="In hoặc xuất PDF báo giá gửi khách">🖨 In báo giá gửi khách</button>
        <button class="secondary" data-act="copyQuote" style="padding:12px 16px;font-size:14px;white-space:nowrap" title="Sao chép tóm tắt gửi Zalo cho khách">📋 Gửi Zalo</button>
      </div>
      ${fatal.length ? `<ul class="checks small">${fatal.map((c) => `<li class="error">⛔ ${esc(c.message)}</li>`).join('')}</ul>` : ''}
      <details style="margin-top:12px"><summary class="small muted">Điều chỉnh chiết khấu & Đổi gói khác ▾</summary>
        <div style="margin-top:8px">
          <label class="f" style="margin-bottom:8px">Chiết khấu / Giảm giá (%)
            <input class="num" type="number" step="0.5" min="0" data-pr="discount_pct" value="${esc(p.pricing.discount_pct || 0)}" style="width:100px;text-align:left">
          </label>
          ${S.rec?.ranked?.length ? `<div class="small muted" style="margin-bottom:4px">Chọn gói khác thủ công:</div>
            <table class="small"><tbody>
            ${S.rec.economy?.length ? `<tr><td colspan="3" class="muted">Dòng HERO (Thiết kế may đo)</td></tr>` : ''}
            ${S.rec.ranked.slice(0, S.rec.economy?.length ? 4 : 6).map((x) => `<tr ${x.code === pkgCode ? 'style="font-weight:700"' : ''}><td>${esc(x.code)} <span class="muted">${esc(x.name)}</span></td><td class="n">${trieu(x.price_list)}</td><td>${x.code === pkgCode ? '✓' : `<button class="link" data-act="pickPkg" data-code="${esc(x.code)}">Chọn</button>`}</td></tr>`).join('')}
            ${S.rec.economy?.length ? `<tr><td colspan="3" class="muted" style="padding-top:8px">Dòng ZERO (Tiết kiệm dựng sẵn)</td></tr>` + S.rec.economy.slice(0, 4).map((x) => `<tr ${x.code === pkgCode ? 'style="font-weight:700"' : ''}><td>${esc(x.code)} <span class="muted">${esc(x.name)}</span></td><td class="n">${trieu(x.price_list)}</td><td>${x.code === pkgCode ? '✓' : `<button class="link" data-act="pickPkg" data-code="${esc(x.code)}" data-eco="1">Chọn</button>`}</td></tr>`).join('') : ''}
            </tbody></table>
            ${p.pricing.package_code ? `<p style="margin:6px 0 0"><button class="link small" data-act="autoPkg">↺ Tự chọn gói rẻ nhất theo tính năng</button></p>` : ''}` : ''}
        </div>
      </details>
      ${questions.length ? `<details style="margin-top:8px"><summary class="small muted">Câu hỏi nên trao đổi với khách (${questions.length}) ▾</summary><ul class="small" style="margin:6px 0 0 16px;padding:0">${questions.slice(0, 6).map((q) => `<li>${esc(q.text)}</li>`).join('')}</ul></details>` : ''}
    </div>
  </div></div>`;
}

const money = (n) => { const a = Math.abs(Number(n) || 0); const s = a >= 1e6 ? (a / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) + ' tr' : a ? Math.round(a / 1000).toLocaleString('vi-VN') + 'k' : '0 ₫'; return (n < 0 ? '−' : '') + s; };
const domainLabel = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u || 'web mẫu'; } };

const LEVEL_NAME = { 1: 'Tối giản', 2: 'Cơ bản', 3: 'Tiêu chuẩn', 4: 'Mở rộng', 5: 'Nâng cao', 6: 'Phức tạp', 7: 'Chuyên sâu', 8: 'Cao cấp' };
// Bộ quét đang dùng: máy tại Việt Nam (IP Việt Nam) hay máy chủ Vercel ở Mỹ (một số web lớn chặn)
function scannerHtml() {
  const sc = S.meta?.scanner;
  if (!sc || sc.local) return '';
  const w = sc.worker;
  return w?.alive ? `<div class="small muted" style="margin-top:6px">${chip('Bộ quét: máy tại Việt Nam', 'ok')} ${esc(w.host || '')} — quét bằng IP Việt Nam</div>`
    : `<div class="small muted" style="margin-top:6px">${chip('Bộ quét: máy chủ Vercel (Mỹ)', 'warn')} bộ quét Việt Nam đang tắt${w?.last_seen ? ` (lần cuối ${esc(w.last_seen)} UTC)` : ''} — vài web lớn chặn IP nước ngoài</div>`;
}
// Khối lượng web mẫu đã tự điền vào các ô số lượng (sale sửa được)
function volumesHtml(V) {
  if (!V) return '';
  const st = V.storage; const a = V.exact ? '' : '~';
  return `<p class="small muted" style="margin:6px 0 0">Tự điền từ web mẫu${V.exact ? ' (số sản phẩm, bài viết, dung lượng: <b>đếm đủ toàn bộ web</b>)' : V.source === 'matbao.ws' ? ` (sản phẩm, bài viết, dung lượng, bố cục: <b>theo matbao.ws</b>; công cụ tự đo ~${num(V.own?.products || 0, 0)} SP, ~${num(V.own?.posts || 0, 0)} bài)` : ''}: ${num(V.urls, 0)} trang (${num(V.templates || 0, 0)} mẫu trang) · ${a}${num(V.products, 0)} sản phẩm/dịch vụ · ${a}${num(V.posts, 0)} bài viết${st ? ` · ${st.exact ? 'đo thật' : 'dự đoán'} <b>${num(st.gb, 1)} GB</b> lưu trữ <span title="${esc(st.how)}" style="cursor:help;text-decoration:underline dotted">(cách tính)</span>` : ''}. Sửa ô nào thì giữ số đã sửa khi quét lại.</p>`;
}
const fmtUtc = (s) => { const t = Date.parse(String(s || '').replace(' ', 'T') + 'Z'); return Number.isFinite(t) ? new Date(t).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : ''; };
const DEEP_VIA = { wp: 'lớp trang WordPress', schema: 'dữ liệu cấu trúc (schema / Open Graph)', layout: 'khối chi tiết sản phẩm', date: 'ngày đăng bài', url: 'đường dẫn', cart: 'nút mua + giá' };
// "Đếm chính xác": đi hết web mẫu để đếm thật sản phẩm / bài viết / dung lượng ảnh (chạy riêng với lượt quét nhanh)
function deepHtml(P) {
  if (!P.refs.length) return '';
  const d = P.deep; const sc = S.meta?.scanner;
  const btn = (label) => (can('survey.run') ? `<button class="link small" data-act="deepScan">${label}</button>` : '');
  const mb = (b) => num(Number(b || 0) / 1048576, 0) + ' MB';
  let body;
  if (!d) body = `${btn('🔎 Đếm chính xác (đọc toàn bộ web)')} <span class="muted">— đếm thật số sản phẩm, bài viết, dung lượng ảnh; 1–30 phút tuỳ web</span>`;
  else if (d.status === 'queued' || d.status === 'running') {
    const g = d.progress || {};
    const waitVn = /^Chờ bộ quét Việt Nam/.test(d.error || '');
    const step = g.phase === 'images' ? `đo dung lượng ảnh ${num(g.img_done || 0, 0)}/${num(g.images || 0, 0)}` : g.phase === 'crawl' ? `đã đọc ${num(g.pages || 0, 0)} trang, còn ${num(g.queued || 0, 0)} trang chờ` : 'đọc sitemap';
    body = `<span title="${esc(d.error || '')}">${chip(waitVn ? 'chờ bộ quét Việt Nam' : 'đang đếm toàn bộ web…', 'warn')}</span> ${esc(step)} · ${num(g.products || 0, 0)} sản phẩm · ${num(g.posts || 0, 0)} bài viết${can('survey.run') ? ` <button class="link small" data-act="deepStop" data-id="${d.id}">Dừng</button>` : ''}
      ${sc && !sc.local && !(sc.worker?.alive && (sc.worker.caps || []).includes('deep')) && !waitVn ? `<div class="muted">Máy chủ Vercel đếm từng chặng ~3 phút: giữ trang này mở để đếm tiếp${sc.worker?.alive ? ' (bộ quét Việt Nam đang chạy bản cũ — khởi động lại để nó đếm thay)' : ' (hoặc bật bộ quét Việt Nam)'}.</div>` : ''}`;
  } else if (d.status === 'failed') body = `<span title="${esc(d.error || '')}">${chip('đếm toàn bộ lỗi: ' + (d.error || '').slice(0, 120), 'err')}</span> ${btn('Đếm lại')}`;
  else {
    const r = d.result || {};
    const st = P.project.pricing?.volumes_exact?.storage;
    const reqQ = (f) => Number(P.requirements.find((x) => x.feature === f && x.decision === 'include')?.quantity ?? NaN);
    const differs = (r.products > 0 && reqQ('DATA_PRODUCTS') !== r.products) || (r.posts > 0 && reqQ('DATA_POSTS') !== r.posts) || (st && reqQ('HOSTING_STORAGE') !== st.gb);
    const via = Object.entries(r.via || {}).map(([k, n]) => `${DEEP_VIA[k] || k}: ${n}`).join(', ');
    body = `<span title="Nhận trang sản phẩm / bài viết theo ${esc(via)}">${r.incomplete ? chip('đếm chưa đủ', 'warn') : chip('đã đếm đủ', 'ok')}</span> ${num(r.pages, 0)} trang · <b>${num(r.products, 0)}</b> sản phẩm/dịch vụ · <b>${num(r.posts, 0)}</b> bài viết · ${num(r.images, 0)} ảnh (${mb(r.image_bytes)})${st ? ` → hosting <b>${num(st.gb, 1)} GB</b>` : ''} <span class="muted">(${esc(fmtUtc(d.finished_at))}${r.truncated ? ' · web quá lớn, đã dừng ở giới hạn — số tối thiểu' : ''})</span>
      ${r.js_only ? `<div class="checks"><span class="warn">Web dựng bằng JavaScript — đọc HTML không thấy nội dung, giữ số ước lượng của lượt quét.</span></div>` : ''}
      ${r.incomplete && !r.js_only ? `<div class="checks"><span class="warn">Web mẫu ${r.rate_limited ? `giới hạn tốc độ (từ chối ${num(r.rate_limited, 0)} lần, bỏ ${num(r.limited_failed || 0, 0)} trang)` : `lỗi ${num(r.errors, 0)} trang`} — số có thể THIẾU nên chưa tự điền. Bấm "Đếm lại" sau ít phút.</span></div>` : ''}
      ${differs && !r.js_only && can('requirement.edit') ? `<button class="link small" data-act="deepApply" data-id="${d.id}">Dùng số này</button>` : ''} ${btn('Đếm lại')}`;
  }
  return `<div class="small" id="deepBox" style="margin-top:6px">${body}</div>`;
}
// So với ngân sách khách (giá đã gồm VAT): trong / vượt, gợi ý phương án vừa túi tiền
function budgetHtml(P, r) {
  const b = Number(P.project.budget || 0);
  if (!b || !r) return '';
  const price = Number(r.total_incl_vat || 0); const O = S.quick?.options;
  if (price <= b) return `<div class="small" style="margin-top:8px">${chip('Trong ngân sách', 'ok')} Ngân sách khách ${vnd(b)} · còn dư ${money(b - price)} <span class="muted">(so với giá đã gồm VAT)</span></div>`;
  const vat = (n) => Math.round(Number(n) * (1 + Number(r.vat_pct || 0) / 100));
  const plans = S.quick?.budget_plan?.plans || [];
  const card = (p, i) => `<div class="plan ${p.fits ? '' : 'nofit'}"><div><b>${p.fits ? `Phương án ${i + 1}` : 'Không vừa'}: ${esc(p.label)}</b> — <b>${money(vat(p.price))}</b> gồm VAT${p.package ? ` · gói ${esc(p.package)}` : ''}
    ${p.removed?.length ? `<div class="small muted">Bỏ: ${p.removed.map((x) => `${esc(x.title)}${x.saving ? ` (−${money(vat(x.saving))})` : ''}`).join(', ')}</div>` : ''}
    ${p.reduced?.length ? `<div class="small muted">Giảm về sức chứa gói: ${p.reduced.map((x) => `${esc(x.title)} ${num(x.from, 0)} → ${num(x.to, 0)}`).join(', ')}</div>` : ''}
    ${p.fits ? '' : `<div class="small">Vẫn vượt ${money(vat(p.price) - b)} — cần trao đổi lại phạm vi hoặc ngân sách với khách.</div>`}</div>
    <button class="primary small" data-act="applyPlan" data-plan="${i}" ${can('requirement.decide') ? '' : 'disabled'}>Áp dụng</button></div>`;
  return `<div class="small" style="margin-top:8px">${chip('Vượt ngân sách ' + money(price - b), 'err')} Ngân sách khách ${vnd(b)} <span class="muted">(so với giá đã gồm VAT)</span>.</div>
    ${plans.length ? `<div class="plans"><div class="small muted">Đề xuất vừa ngân sách:</div>${plans.map(card).join('')}</div>` : ''}`;
}
// "10tr", "7,5 triệu", "10.000.000", "500k" → số đồng
function parseMoney(v) {
  const t = String(v || '').toLowerCase().replace(/\s+/g, '');
  if (!t) return null;
  const unit = /tỷ|ty/.test(t) ? 1e9 : /tr|triệu|trieu/.test(t) ? 1e6 : /k|nghìn|ngàn|ngan/.test(t) ? 1e3 : 1;
  const n = unit > 1 ? parseFloat(t.replace(/[^\d.,]/g, '').replace(',', '.')) : Number(t.replace(/[^\d]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n * unit) : null;
}

// Bảng đo lường web mẫu hoặc phân tích độ phức tạp tài liệu yêu cầu (công khai): tiêu chí, số đo/phát hiện, mức (sale chỉnh được), điểm → mức may đo
function measureTableHtml(Q) {
  const c = Q?.complexity;
  if (!c) return '';
  if (!c.rows) return `<p class="small muted" style="margin:8px 0 0">Web mẫu được đo theo cách cũ (M${esc(c.level)}). Bấm <b>Quét lại</b> để đo theo bảng tiêu chí mới, minh bạch hơn.</p>`;
  const isFile = c.source === 'file';
  const rubricSrc = isFile ? (S.meta.file_measure_rubric || []) : (S.meta.measure_rubric || []);
  const R = Object.fromEntries(rubricSrc.map((r) => [r.key, r]));
  const edit = can('requirement.decide');
  const autoSuffix = isFile ? ' · tự động' : ' · số đo';
  const row = (x) => `<tr><td><b>${esc(x.title)}</b><div class="small muted">${esc(x.how)}</div></td><td>${esc(x.value)}</td>
    <td><select data-measure="${x.key}" ${edit ? '' : 'disabled'} title="Chỉnh mức độ phức tạp khi cần hiệu chỉnh sát thực tế">${(R[x.key]?.bands || []).map((b, i) => `<option value="${i}" ${i === x.band ? 'selected' : ''}>${esc(b.label)}${i === x.auto_band ? autoSuffix : ''}</option>`).join('')}</select>${x.overridden ? ` ${chip('✎ sale chỉnh', 'warn')}` : ''}</td>
    <td class="n">${x.pts}</td></tr>`;
  const mb = !isFile && Q.mbws?.m && Q.design_level === Q.mbws.m ? Q.mbws : null;
  const head = isFile
    ? `📐 Độ phức tạp theo file yêu cầu: M${c.level} · ${esc(c.name)}`
    : mb ? `📐 Giao diện: M${mb.m} · ${esc(LEVEL_NAME[mb.m])} <span class="chip ok small">theo matbao.ws</span>` : `📐 Độ phức tạp giao diện: M${c.level} · ${esc(c.name)}`;
  const colHeader = isFile ? 'Phát hiện trong tài liệu' : 'Đo được trên web mẫu';
  const levelHint = isFile ? ' (theo phân tích file)' : ' (theo đo lường)';
  return `<details class="measure"><summary style="padding:4px 0"><b>${head}</b> <span class="muted small">(${mb ? `bảng đo của công cụ: M${c.level}, ` : ''}${c.score}/${c.max} điểm · bấm xem & chỉnh tiêu chí)</span>${c.enterprise ? ' · Enterprise' : ''}</summary>
    <div class="tablewrap" style="margin-top:8px"><table class="rubric"><thead><tr><th>Tiêu chí</th><th>${colHeader}</th><th>Mức</th><th class="n">Điểm</th></tr></thead><tbody>${c.rows.map(row).join('')}</tbody></table></div>
    <div class="row" style="margin-top:8px;gap:8px;align-items:center"><label class="small">Mức áp dụng
      <select data-qlevel ${edit ? '' : 'disabled'} title="Chọn mức giao diện may đo áp dụng cho báo giá">${[1, 2, 3, 4, 5, 6, 7, 8].map((m) => `<option value="${m}" ${m === (Q.design_level || c.level) ? 'selected' : ''}>M${m} – ${LEVEL_NAME[m]}${m === c.level ? levelHint : ''}</option>`).join('')}</select></label>
      ${Q.design_level && Q.design_level !== c.level ? (mb ? chip(`matbao.ws: M${mb.m}, bảng đo: M${c.level}`, 'ok') : chip(`đang áp dụng M${Q.design_level}, phân tích tự động M${c.level}`, 'warn')) : ''}</div>
    <p class="small muted" style="margin:6px 0 0">Thang: ${esc(c.scale_text || '')}. ${isFile ? 'Các mục lập trình đặc thù ngoài gói có thể chuyển 1-click sang dự toán WBS bên dưới.' : 'Tính năng, số trang, số sản phẩm đã tính trong gói — không cộng lại vào điểm này.'}</p></details>`;
}

// Hai phương án cho khách chọn: Tiết kiệm (giao diện dựng sẵn ZERO) hoặc May đo riêng (HERO)
function pricingOptionsHtml(Q, P, r) {
  const O = Q?.options; const c = Q?.complexity;
  if (!O) return '';
  const edit = can('requirement.decide');
  const isEco = O.mode === 'economy';
  const isFileSrc = c?.source === 'file' && !P.refs?.length;
  return `
    <div class="opt-cards">
      <div class="opt-card ${isEco ? 'active' : ''}" data-act="designMode" data-mode="economy" ${edit ? '' : 'style="pointer-events:none"'}>
        <div class="opt-top">
          <span class="opt-badge eco">★ Tiết kiệm</span>
          <span class="opt-radio">${isEco ? '●' : '○'}</span>
        </div>
        <div class="opt-title">Phương án Tiết kiệm</div>
        <div class="opt-price">${vnd(O.economy.price)}</div>
        <div class="opt-pkg">${esc(O.economy.package || 'Gói ZERO')} ${O.economy.package_name ? '– ' + esc(O.economy.package_name) : ''}</div>
        <div class="opt-desc">Giao diện dựng sẵn chuẩn SEO, tối ưu tốc độ, đáp ứng danh mục tính năng chuẩn với chi phí thấp nhất.</div>
      </div>
      <div class="opt-card ${!isEco ? 'active' : ''}" data-act="designMode" data-mode="match" ${edit ? '' : 'style="pointer-events:none"'}>
        <div class="opt-top">
          <span class="opt-badge hero">${isFileSrc ? 'May đo theo tài liệu' : 'Thiết kế theo mẫu'}</span>
          <span class="opt-radio">${!isEco ? '●' : '○'}</span>
        </div>
        <div class="opt-title">May đo giao diện riêng</div>
        <div class="opt-price">${vnd(O.match.price)}</div>
        <div class="opt-pkg">${esc(O.match.package || 'Gói HERO')} ${O.match.package_name ? '– ' + esc(O.match.package_name) : ''}</div>
        <div class="opt-desc">May đo giao diện độc quyền (mức M${O.level}) theo ${isFileSrc ? 'cấu trúc và độ phức tạp của tài liệu yêu cầu' : 'nhận diện và bố cục của web mẫu'}.</div>
      </div>
    </div>
    ${c?.enterprise && !isEco ? `<p class="checks" style="margin:8px 0 0"><span class="warn">⚠️ Quy mô vượt gói HERO 8 — matbao.ws xếp loại <b>Enterprise, báo giá riêng</b>. Giá trên là mức tối thiểu.</span></p>` : ''}`;
}

// ① Giá sơ bộ gói cơ sở đã chọn → ② Phát sinh theo tính năng/khối lượng chọn thêm → Tổng
function receiptBoxHtml(Q, P, r, pkg) {
  const vatAmount = Math.max(0, Number(r.total_incl_vat) - Number(r.price_net));
  return `
    ${pricingOptionsHtml(Q, P, r)}
    <div class="receipt-box">
      <table class="receipt-table">
        <tbody>
          ${r.mode === 'package' && pkg ? `
          <tr>
            <td>Giá niêm yết gói <b>${esc(pkg.code)}</b>${pkg.name ? ` <span class="muted small">(${esc(pkg.name)})</span>` : ''}</td>
            <td class="n"><b>${vnd(r.package_price)}</b></td>
          </tr>` : `
          <tr>
            <td>Chi phí thiết kế & xây dựng theo dự toán</td>
            <td class="n"><b>${vnd(r.price_list)}</b></td>
          </tr>`}
          ${(r.addons || []).map((a) => `
            <tr>
              <td>${esc(a.name.replace(/\s*\(.*\)$/, ''))} ×${a.qty}</td>
              <td class="n">+ ${vnd(a.amount)}</td>
            </tr>
          `).join('')}
          ${Number(r.extras_sell) > 0 ? (() => {
      const extraTitles = (r.lines || []).filter((l) => l.billing === 'extra').map((l) => l.title.replace(/^\[[^\]]+\]\s*/, ''));
      return `
            <tr>
              <td>Phát triển tính năng / phân hệ ngoài gói${extraTitles.length ? `<div class="small muted">${esc(extraTitles.slice(0, 4).join(' · '))}${extraTitles.length > 4 ? ` (+${extraTitles.length - 4} mục)` : ''}</div>` : ''}</td>
              <td class="n">+ ${vnd(r.extras_sell)}</td>
            </tr>`;
    })() : ''}
          ${Number(r.discount_amount) > 0 ? `
            <tr style="color:var(--ok)">
              <td>Chiết khấu ưu đãi (${r.discount_pct}%)</td>
              <td class="n">− ${vnd(r.discount_amount)}</td>
            </tr>
          ` : ''}
        </tbody>
      </table>
      <div class="receipt-divider"></div>
      <div class="receipt-row total">
        <span class="muted small" style="font-weight:600">GIÁ DỊCH VỤ (CHƯA VAT)</span>
        <span class="n price-net">${vnd(r.price_net)}</span>
      </div>
      <div class="receipt-row vat">
        <span class="muted small">Thuế VAT (${r.vat_pct}%)</span>
        <span class="n">${vnd(vatAmount)}</span>
      </div>
      <div class="receipt-row grand">
        <span class="grand-title">TỔNG THANH TOÁN (GỒM VAT)</span>
        <span class="n grand-total">${vnd(r.total_incl_vat)}</span>
      </div>
      ${(r.recurring || []).length ? `
        <div class="receipt-rec">
          ${r.recurring.map((x) => `<div class="small muted" style="margin-top:2px">🔄 Duy trì: <b>${vnd(x.amount)}</b>/${esc(x.period)} (${esc(x.title)})</div>`).join('')}
        </div>
      ` : ''}
      ${Q?.package_choice ? `<div class="small" style="margin-top:8px">${chip('Gói chọn tay', 'warn')} <b>${esc(Q.package_choice.manual)}</b> thay cho gói đề xuất ${esc(Q.package_choice.auto)}: ${money(Q.package_choice.diff)} <button class="link small" data-act="useAutoPkg">Dùng gói đề xuất</button></div>` : ''}
    </div>`;
}

function priceStepsHtml(P, r, pkg, running) {
  const Q = S.quick;
  if (!Q?.baseline) {
    if (running.length) return `<div class="step"><div class="small muted">① Đánh giá sơ bộ web mẫu</div><div style="font-size:18px;margin:6px 0">⏳ Đang quét ${esc(domainLabel(running[0].url))}…</div><div class="small muted">Giá sơ bộ hiện sau 1–4 phút.</div></div>`;
    if (!P.requirements.some((x) => x.decision === 'include')) {
      return `<p class="small muted" style="margin:6px 0">Chưa có tính năng nào được chọn — hãy upload file tính năng của khách ở mục 1 hoặc tick chọn ở mục 2 để xem giá.</p>`;
    }
    return receiptBoxHtml(Q, P, r, pkg);
  }
  const b = Q.baseline;
  if (!b.count && !b.package) { // quét xong nhưng không nhận ra gì
    const warn = `<div class="step"><div class="small muted">① Đánh giá sơ bộ web mẫu</div><p class="checks" style="margin:6px 0"><span class="warn">Không nhận ra tính năng nào trên ${esc(domainLabel(b.domain))} — web có thể chặn máy quét. Bấm <b>Quét lại</b>, tải file tính năng hoặc tick ở mục 2.</span></p></div>`;
    if (!P.requirements.some((x) => x.decision === 'include')) return warn;
    return `${warn}${receiptBoxHtml(Q, P, r, pkg)}`;
  }
  return receiptBoxHtml(Q, P, r, pkg);
}

// Cấu thành giá: gói + dịch vụ cộng thêm + làm thêm ngoài gói (để thấy vì sao tổng khác giá niêm yết của gói)
function priceMakeupHtml(r, pkg) {
  if (!r || r.mode !== 'package' || !pkg) return '';
  const parts = [`Gói ${esc(pkg.code)} ${money(r.package_price)}`];
  for (const a of r.addons || []) parts.push(`${esc(a.name.replace(/\s*\(.*\)$/, ''))} ${money(a.amount)}`);
  if (Number(r.extras_sell) > 0) {
    const titles = [...new Set((r.lines || []).filter((l) => l.billing === 'extra').map((l) => l.title))];
    parts.push(`làm thêm ngoài gói ${money(r.extras_sell)} <span class="muted">(${esc(titles.slice(0, 3).join(', '))}${titles.length > 3 ? '…' : ''})</span>`);
  }
  if (Number(r.discount_amount) > 0) parts.push(`giảm ${money(r.discount_amount)}`);
  const why = S.rec?.best?.code === pkg.code && S.rec.best.upgrade_reason ? `<div class="small" style="margin-top:2px">${chip('Nâng gói', 'ok')} ${esc(S.rec.best.upgrade_reason)}</div>` : '';
  return parts.length > 1 || why ? `<div class="small muted" style="margin-top:4px">= ${parts.join(' + ')}</div>${why}` : '';
}

// Gợi ý bước kế tiếp để luôn biết vì sao chưa có giá
function nextStepHtml(P) {
  const id = P.project.id;
  const go = (tab, label) => `<a class="chip accent" href="#/p/${id}/${tab}">${label} →</a>`;
  const running = P.runs.filter((r) => r.status === 'queued' || r.status === 'running');
  const failed = P.runs.filter((r) => r.status === 'failed');
  const pending = P.requirements.filter((r) => r.decision === 'pending' || r.decision === 'ask');
  const included = P.requirements.filter((r) => r.decision === 'include');
  const blockingQ = P.questions.filter((q) => q.blocking && q.status === 'open');
  const msgs = [];
  const surveyed = new Set(P.runs.map((r) => r.url));
  const unsurveyed = [...new Set(P.refs.map((r) => r.url).filter((u) => !surveyed.has(u)))];
  if (unsurveyed.length && can('survey.run')) msgs.push(`Có ${unsurveyed.length} web tham khảo chưa khảo sát (${unsurveyed.map(esc).join(', ')}). <button class="primary" data-act="surveyAll">Khảo sát ngay</button>`);
  if (running.length) msgs.push(`⏳ Đang khảo sát ${running.map((r) => esc(r.url)).join(', ')} (1–4 phút). Kết quả sẽ tự tạo yêu cầu.`);
  if (!P.refs.length && !P.requirements.length) msgs.push(`Chưa có dữ liệu: thêm web tham khảo hoặc nhập brief rồi bấm "Phân tích brief". ${go('profile', 'Hồ sơ & brief')}`);
  if (failed.length && !running.length && !P.requirements.length) msgs.push(`⛔ Khảo sát lỗi: ${esc(failed[0].error || '')} ${go('survey', 'Xem chi tiết')}`);
  if (!included.length && pending.length) msgs.push(`Có ${pending.length} yêu cầu chờ quyết định — giá chỉ tính các mục chọn <b>Làm</b>. ${go('reqs', 'Chốt yêu cầu')}`);
  if (included.length) {
    if (P.meta.auto_package) msgs.push(`Giá đang tạm theo gói đề xuất <b>${esc(P.meta.auto_package)}</b>. ${go('price', 'Xem & chốt gói')}`);
    if (P.meta.provisional_lines) msgs.push(`Giờ công đang theo định mức chuẩn. ${go('wbs', 'Sinh dự toán để rà soát')}`);
    if (pending.length) msgs.push(`Còn ${pending.length} yêu cầu chờ quyết định. ${go('reqs', 'Chốt yêu cầu')}`);
    if (blockingQ.length) msgs.push(`Còn ${blockingQ.length} câu hỏi chặn chưa trả lời. ${go('reqs', 'Trả lời')}`);
  }
  if (!msgs.length) return '';
  return `<div class="panel" style="margin-top:10px;border-color:var(--accent)"><b>Bước tiếp theo</b><ul style="margin:6px 0 0 18px;padding:0">${msgs.map((m) => `<li style="margin:3px 0">${m}</li>`).join('')}</ul></div>`;
}

function tabProfile(el) {
  const P = S.project; const p = P.project;
  const sug = S.briefSug;
  el.innerHTML = `
  <div class="grid2">
  <div class="panel">
    <h3 style="margin-top:0">Thông tin hồ sơ</h3>
    <div class="grid2">
      <label class="f">Tên dự án<input data-pf="name" value="${esc(p.name)}"></label>
      <label class="f">Khách hàng<input data-pf="customer_name" value="${esc(p.customer_name || '')}"></label>
      <label class="f">Liên hệ<input data-pf="customer_contact" value="${esc(p.customer_contact || '')}"></label>
      <label class="f">Ngân sách khách (VND)<input data-pf="budget" type="number" value="${esc(p.budget ?? '')}"></label>
    </div>
    <label class="f" style="margin-top:8px">Brief / yêu cầu khách<textarea data-pf="brief" style="min-height:120px">${esc(p.brief || '')}</textarea></label>
    <p class="row"><button data-act="saveProfile" ${can('project.edit') ? '' : 'disabled'}>Lưu</button>
    <button class="primary" data-act="suggestBrief" ${can('requirement.edit') ? '' : 'disabled'}>Phân tích brief → đề xuất yêu cầu</button></p>
    ${reqFilesBoxHtml(P, 'profile')}
    ${sug ? `<div class="panel" style="background:var(--bg);margin-top:10px"><b>Đề xuất${sug.filename ? ` từ file "${esc(sug.filename)}"` : ' từ brief'}</b> <span class="muted small">(${esc(sug.engine)})</span>${sug.warning ? `<div class="chip warn">${esc(sug.warning)}</div>` : ''}
      ${sug.complexity ? `<div class="small" style="margin:6px 0">${chip(`📊 Độ phức tạp tài liệu: M${sug.complexity.level} – ${sug.complexity.name} (${sug.complexity.score}/${sug.complexity.max} điểm)`, sug.complexity.level >= 6 ? 'warn' : 'accent')} ${sug.deep_scan?.recommendations ? chip(`🗺️ Bố cục ~S${sug.deep_scan.recommendations.sitemap_level} (${sug.deep_scan.recommendations.estimated_pages} trang)`, '') : ''}</div>` : ''}
      <table><thead><tr><th></th><th>Tính năng</th><th>Khách muốn?</th><th class="n">SL</th><th>Căn cứ</th></tr></thead><tbody>
      ${sug.items.map((it, i) => `<tr><td><input type="checkbox" data-sug="${i}" ${it.wanted ? 'checked' : ''}></td><td>${esc(it.title)}</td><td>${it.wanted ? chip('Có', 'ok') : chip('Không làm', 'err')}</td><td class="n">${esc(it.quantity ?? '')}</td><td class="small muted">${esc(it.evidence)}</td></tr>`).join('') || `<tr><td colspan="5" class="muted">Không nhận ra tính năng chuẩn nào. Hãy mô tả cụ thể hơn (ví dụ: "7 mẫu trang, 50 sản phẩm, đặt bàn online, chat Zalo, 2 ngôn ngữ"), hoặc chạy khảo sát web tham khảo.</td></tr>`}
      </tbody></table>
      ${sug.unmapped?.length ? `<div class="file-unmapped small"><b>⚠️ Yêu cầu đặc thù ngoài danh mục chuẩn (${sug.unmapped.length}):</b><ul>${sug.unmapped.map((u) => `<li><b>${esc(u.title)}</b>${u.tier_label ? ` (${esc(u.tier_label)})` : ''}</li>`).join('')}</ul></div>` : ''}
      ${sug.deep_scan?.risks?.length ? `<div class="file-unmapped small"><b>🔴 Cảnh báo rủi ro độ phức tạp (${sug.deep_scan.risks.length}):</b><ul>${sug.deep_scan.risks.map((rk) => `<li><b>${esc(rk.title)}</b> — ${esc(rk.mitigation)}</li>`).join('')}</ul></div>` : ''}
      ${sug.open_questions?.length ? `<p class="small"><b>Câu hỏi cần làm rõ:</b></p><ul class="small">${sug.open_questions.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>` : ''}
      ${sug.items.length ? `<p><button class="primary" data-act="applySuggest">Thêm mục đã chọn vào yêu cầu</button> <span class="muted small">Mục "Không làm" được thêm với quyết định Bỏ.</span></p>` : (P.refs.length ? `<p><a class="chip accent" href="#/p/${p.id}/survey">→ Khảo sát web tham khảo</a></p>` : '')}</div>` : ''}
  </div>
  <div class="panel">
    <h3 style="margin-top:0">Web tham khảo</h3>
    <p class="muted small">Ghi rõ phần cần học theo (giao diện, nội dung hay luồng nghiệp vụ), phần giữ, phần sửa.</p>
    <table><tbody>${P.refs.map((r) => `<tr><td><a href="${esc(r.url)}" target="_blank" rel="noopener noreferrer">${esc(r.url)}</a>
      <input class="w" data-refnote="${r.id}" placeholder="Phần cần học theo…" value="${esc(r.learn_notes || '')}"></td>
      <td><button class="link" data-act="delRef" data-id="${r.id}">Xóa</button></td></tr>`).join('') || '<tr><td class="muted">Chưa có.</td></tr>'}</tbody></table>
    <div class="row" style="margin-top:8px"><input id="newRef" placeholder="https://web-mau.vn" style="flex:1"><button data-act="addRef">Thêm</button></div>
  </div></div>`;
}

function tabSurvey(el) {
  const P = S.project;
  const evByRun = {};
  for (const e of P.evidence) (evByRun[e.run_id] ||= []).push(e);
  el.innerHTML = `
  <div class="panel">
    <h3 style="margin-top:0">Chạy khảo sát</h3>
    <p class="muted small">Crawler chạy trong tiến trình riêng: chỉ HTTP/HTTPS tới IP công khai, đọc robots.txt, không gửi form, không đăng nhập, không vượt CAPTCHA. Lấy mẫu đại diện theo nhóm mẫu trang (mặc định 20 URL).</p>
    ${P.refs.length ? `<table><tbody>${P.refs.map((r) => `<tr><td>${esc(r.url)}</td><td class="n"><input class="num" type="number" min="1" max="40" value="20" id="mx${r.id}"> URL</td><td><button class="primary" data-act="survey" data-id="${r.id}" ${can('survey.run') ? '' : 'disabled'}>Khảo sát</button></td></tr>`).join('')}</tbody></table>` : '<p>Thêm web tham khảo ở tab Hồ sơ.</p>'}
  </div>
  ${P.runs.map((run) => {
    const c = run.coverage || {}; const ev = evByRun[run.id] || [];
    const pages = ev.filter((e) => e.kind === 'page');
    const mobiles = Object.fromEntries(ev.filter((e) => e.kind === 'page_mobile').map((e) => [e.url, e]));
    return `<div class="panel">
    <div class="row" style="justify-content:space-between"><h3 style="margin:0">Lần khảo sát #${run.id} — ${esc(run.url)}</h3>
      <div>${chip({ queued: 'Đang chờ', running: 'Đang chạy…', done: 'Hoàn tất', failed: 'Lỗi' }[run.status], { done: 'ok', failed: 'err', running: 'warn', queued: 'warn' }[run.status])} <span class="small muted">${esc(run.finished_at || run.created_at)}</span></div></div>
    ${run.error ? `<p class="checks"><span class="error">${esc(run.error)}</span></p>` : ''}
    ${run.status === 'done' || c.discovered != null ? `
    <div class="kpis" style="margin:10px 0">
      <div class="kpi"><div class="l">URL phát hiện</div><div class="v">${num(c.discovered)}</div></div>
      <div class="kpi"><div class="l">Trang đã đọc</div><div class="v">${num(c.read)}</div></div>
      <div class="kpi"><div class="l">Đọc lỗi / bị chặn</div><div class="v">${num(c.failed)}</div></div>
      <div class="kpi"><div class="l">Nhóm mẫu trang</div><div class="v">${num(c.template_groups)}</div></div>
      <div class="kpi"><div class="l">robots.txt</div><div class="v small">${esc(run.robots?.status || '')}${run.robots?.disallowed ? ` · bỏ ${run.robots.disallowed} URL cấm` : ''}</div></div>
      <div class="kpi"><div class="l">Nền tảng</div><div class="v small">${esc(c.generator || 'không rõ')}</div></div>
    </div>
    <p class="small muted">${esc(c.note || '')} ${c.unsampled_groups?.length ? `<b>Nhóm chưa khảo sát:</b> ${c.unsampled_groups.map(esc).join(', ')}.` : ''} Yêu cầu chặn ${num(c.blocked_requests)} request ngoài phạm vi/không phải GET.</p>
    <details><summary>Nhóm mẫu trang (${run.templates.length})</summary><table><thead><tr><th>Mẫu</th><th class="n">Số URL</th><th class="n">Đã đọc</th><th>Ví dụ</th></tr></thead><tbody>
    ${run.templates.map((t) => `<tr><td>${esc(t.template)}</td><td class="n">${num(t.url_count)}</td><td class="n">${t.sampled ?? 0}</td><td class="small">${(t.examples || []).slice(0, 2).map((u) => esc(u)).join('<br>')}</td></tr>`).join('')}</tbody></table></details>
    <h3>Trang mẫu & ảnh dẫn chứng</h3>
    <div class="tablewrap"><table><tbody>${pages.map((e) => {
      const feats = ev.filter((f) => f.kind === 'feature' && f.url === e.url);
      const m = mobiles[e.url];
      // ảnh chụp đã dọn (nút "Dọn ảnh" / quét lại) → asset_path rỗng: ghi chú thay vì hiện ảnh vỡ
      const shot = (x, cls, alt) => (x?.asset_path ? `<a href="/storage/${esc(x.asset_path)}" target="_blank"><img ${cls} src="/storage/${esc(x.asset_path)}" alt="${alt}"${cls ? '' : ' style="width:180px"'}></a>` : '');
      const shots = shot(e, '', 'desktop') + shot(m, 'class="m"', 'mobile');
      return `<tr><td style="width:260px"><div class="thumbs">${shots || '<span class="small muted">Ảnh chụp đã được dọn để tiết kiệm dung lượng — bấm "Quét lại" để chụp lại.</span>'}</div></td>
      <td><b>${esc(e.code)}</b> <a href="${esc(e.url)}" target="_blank" rel="noopener noreferrer">${esc(e.url)}</a><div class="small muted">${esc(e.detail)} · ${esc(e.captured_at)} · hash ${esc((e.asset_hash || '').slice(0, 12))}</div>
      <div style="margin-top:6px">${feats.map((f) => `<span title="${esc(f.code + ': ' + f.detail)}">${chip(f.feature + (f.verification !== 'observed' ? ' (suy luận)' : ''), f.verification === 'observed' ? 'ok' : 'warn')}</span>`).join(' ')}</div></td></tr>`;
    }).join('')}
    ${ev.filter((e) => e.kind === 'unreadable').map((e) => `<tr><td>${chip('Chưa kiểm tra được', 'err')}</td><td><b>${esc(e.code)}</b> ${esc(e.url)}<div class="small">${esc(e.detail)}</div></td></tr>`).join('')}
    </tbody></table></div>` : ''}
  </div>`;
  }).join('')}`;
}

function tabReqs(el) {
  const P = S.project; const cat = S.meta.catalog;
  const evMap = Object.fromEntries(P.evidence.map((e) => [e.code, e]));
  el.innerHTML = `
  <div class="panel tablewrap">
    <div class="row" style="justify-content:space-between"><h3 style="margin:0">Danh sách yêu cầu</h3>
      <div>${P.requirements.some((r) => r.decision === 'pending' || r.decision === 'ask') && can('requirement.decide') ? `<button class="primary" data-act="bulkDecide" data-d="include">Làm tất cả mục đang chờ</button> <button data-act="bulkDecide" data-d="exclude">Bỏ tất cả mục đang chờ</button>` : ''}</div></div>
    <p class="muted small">Web mẫu có tính năng không có nghĩa khách cần làm: phạm vi khách xác nhận quyết định việc đưa vào giá. Yêu cầu "Suy luận" cần câu hỏi xác nhận.</p>
    <table><thead><tr><th>Mã</th><th>Yêu cầu</th><th>Nguồn</th><th>Dẫn chứng</th><th class="n">Khối lượng</th><th>Quyết định</th><th>Tiêu chí nghiệm thu</th><th></th></tr></thead><tbody>
    ${P.requirements.map((r) => `<tr class="${r.decision === 'exclude' ? 'excluded' : ''}">
      <td>${esc(r.code)}</td><td>${esc(r.title)}<div class="small muted">${esc(r.feature || '')}</div></td>
      <td>${chip(SRC[r.source_kind][0], SRC[r.source_kind][1])}</td>
      <td class="small">${r.evidence_codes.map((c) => `<span title="${esc(evMap[c] ? evMap[c].url + ' — ' + evMap[c].detail : '')}">${esc(c)}</span>`).join(', ')}</td>
      <td class="n"><input class="num" type="number" step="any" data-rq="${r.id}" data-k="quantity" value="${esc(r.quantity ?? '')}"> <span class="small muted">${esc(r.unit || '')}</span></td>
      <td><select data-rq="${r.id}" data-k="decision" ${can('requirement.decide') ? '' : 'disabled'}>${Object.entries(DEC).map(([k, v]) => `<option value="${k}" ${r.decision === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
      <td><input class="w" data-rq="${r.id}" data-k="acceptance" value="${esc(r.acceptance || '')}" placeholder="Đo được: số lượng, thiết bị, quy tắc…"></td>
      <td><button class="link" data-act="delReq" data-id="${r.id}">Xóa</button></td></tr>`).join('') || '<tr><td colspan="8" class="muted">Chưa có yêu cầu. Khảo sát web mẫu, phân tích brief hoặc thêm thủ công.</td></tr>'}
    </tbody></table>
    <div class="row" style="margin-top:10px">
      <label class="f">Thêm yêu cầu khách<select id="nr_feature">${cat.features.map((f) => `<option value="${f.code}">${esc(f.title)}</option>`).join('')}</select></label>
      <label class="f">Khối lượng<input id="nr_qty" type="number" class="num"></label>
      <label class="f" style="flex:1">Tiêu chí nghiệm thu<input id="nr_acc"></label>
      <button data-act="addReq">Thêm</button>
    </div>
  </div>
  <div class="panel">
    <h3 style="margin-top:0">Câu hỏi làm rõ</h3>
    <p class="muted small">Câu hỏi <b>chặn</b> phải được trả lời trước khi phát hành giá cố định; không tự gán công sức bằng 0.</p>
    <table><thead><tr><th>Mã</th><th>Câu hỏi</th><th>Yêu cầu</th><th>Chặn</th><th>Trả lời</th><th>Trạng thái</th></tr></thead><tbody>
    ${P.questions.map((q) => {
    const r = P.requirements.find((x) => x.id === q.requirement_id); return `<tr class="${q.status === 'dropped' ? 'excluded' : ''}"><td>${esc(q.code)}</td><td>${esc(q.text)}</td><td class="small">${esc(r?.code || 'chung')}</td>
      <td><input type="checkbox" data-q="${q.id}" data-k="blocking" ${q.blocking ? 'checked' : ''}></td>
      <td><input class="w" data-q="${q.id}" data-k="answer" value="${esc(q.answer || '')}"></td>
      <td>${chip({ open: 'Mở', answered: 'Đã trả lời', dropped: 'Bỏ' }[q.status], { open: q.blocking ? 'err' : 'warn', answered: 'ok', dropped: '' }[q.status])}</td></tr>`;
  }).join('')}
    </tbody></table>
    <div class="row" style="margin-top:8px"><input id="nq_text" placeholder="Câu hỏi mới…" style="flex:1"><label><input type="checkbox" id="nq_block"> chặn</label><button data-act="addQ">Thêm</button></div>
  </div>`;
}

function tabWbs(el) {
  const P = S.project; const cat = S.meta.catalog;
  const resLines = P.preview.lines || [];
  el.innerHTML = `
  <div class="panel">
    <div class="row" style="justify-content:space-between"><h3 style="margin:0">Danh mục công việc (WBS)</h3>
    <div><button class="primary" data-act="genLines" ${can('estimate.edit') ? '' : 'disabled'}>Sinh dự toán từ yêu cầu đã chọn</button></div></div>
    <p class="muted small">Định mức O/M/P (giờ/đơn vị) lấy từ danh mục ${esc(cat.version)}. ${esc(cat.note)} Sửa định mức/khối lượng cần ghi lý do; sinh lại sẽ thay các dòng tự động (giữ dòng thêm tay).</p>
    <div class="tablewrap"><table><thead><tr><th>Mã</th><th>Đầu việc</th><th>Nhóm</th><th>Vai trò</th><th class="n">SL</th><th>Đơn vị</th><th class="n">O</th><th class="n">M</th><th class="n">P</th><th>Tính tiền</th><th>Có</th><th></th></tr></thead><tbody>
    ${P.lines.map((l) => {
    const rl = resLines.filter((x) => x.id === l.id);
    const bill = rl.map((x) => `${x.billing === 'package' ? chip('Trong gói', 'ok') : chip('Ngoài gói', 'accent')}${rl.length > 1 ? ' ×' + x.qty : ''}`).join(' ');
    const note = rl.map((x) => x.coverage_note).filter(Boolean)[0] || '';
    return `<tr class="${l.include ? '' : 'excluded'} ${rl.some((x) => x.billing === 'extra') ? 'extra' : ''}"><td class="small">${esc(l.code || '')}</td><td>${esc(l.title)}${l.source === 'manual' ? ' ' + chip('tay') : ''}<div class="small muted">${esc(l.manual_reason || '')}</div></td>
      <td>${esc(l.grp)}</td><td>${esc(l.role)}</td>
      ${['qty', 'o', 'm', 'p'].map((k) => `<td class="n"><input class="num" type="number" step="any" data-ln="${l.id}" data-k="${k}" value="${esc(l[k])}"></td>`).join('').replace('</td>', `</td><td class="small">${esc(l.unit || '')}</td>`)}
      <td class="small">${P.project.pricing.mode === 'package' ? bill + `<div class="muted">${esc(note)}</div>` : '—'}
        <select data-ln="${l.id}" data-k="billing_override" class="small"><option value="">tự động</option><option value="package" ${l.billing_override === 'package' ? 'selected' : ''}>ép trong gói</option><option value="extra" ${l.billing_override === 'extra' ? 'selected' : ''}>ép ngoài gói</option></select></td>
      <td><input type="checkbox" data-ln="${l.id}" data-k="include" ${l.include ? 'checked' : ''}></td>
      <td><button class="link" data-act="delLine" data-id="${l.id}">Xóa</button></td></tr>`;
  }).join('') || '<tr><td colspan="12" class="muted">Chưa có dòng. Chốt yêu cầu (quyết định "Làm") rồi bấm Sinh dự toán.</td></tr>'}
    </tbody></table></div>
    <details style="margin-top:10px"><summary>+ Thêm dòng thủ công</summary>
      <div class="row" style="margin-top:8px">
        <label class="f">Từ danh mục<select id="nl_code"><option value="">— tự nhập —</option>${cat.items.map((i) => `<option value="${i.code}">${esc(i.code)} · ${esc(i.title)}</option>`).join('')}</select></label>
        <label class="f">Tên<input id="nl_title"></label>
        <label class="f">Nhóm<select id="nl_grp">${Object.entries(cat.groups).map(([k, v]) => `<option value="${k}">${k} · ${esc(v)}</option>`).join('')}</select></label>
        <label class="f">Vai trò<select id="nl_role">${Object.entries(cat.roles).map(([k, v]) => `<option value="${k}">${k} · ${esc(v)}</option>`).join('')}</select></label>
        <label class="f">SL<input id="nl_qty" class="num" type="number" value="1"></label>
        <label class="f">O<input id="nl_o" class="num" type="number" step="any"></label><label class="f">M<input id="nl_m" class="num" type="number" step="any"></label><label class="f">P<input id="nl_p" class="num" type="number" step="any"></label>
        <label class="f" style="flex:1">Lý do *<input id="nl_reason"></label><button data-act="addLine">Thêm</button>
      </div></details>
  </div>
  <div class="grid2">
  <div class="panel"><h3 style="margin-top:0">Rủi ro còn lại (dự phòng = xác suất × chi phí)</h3>
    <p class="muted small">Xác minh rủi ro chưa nằm trong định mức QA/bất lợi để tránh cộng hai lần. Ở chế độ theo gói, dự phòng chỉ áp cho phần ngoài gói.</p>
    <table><thead><tr><th>Rủi ro</th><th class="n">XS %</th><th class="n">Chi phí nếu xảy ra</th><th class="n">Kỳ vọng</th><th>Có</th><th></th></tr></thead><tbody>
    ${P.risks.map((r) => `<tr><td><input class="w" data-rk="${r.id}" data-k="title" value="${esc(r.title)}"></td><td class="n"><input class="num" type="number" data-rk="${r.id}" data-k="prob_pct" value="${r.prob_pct}"></td><td class="n"><input type="number" style="width:120px" data-rk="${r.id}" data-k="impact" value="${r.impact}"></td><td class="n">${vnd(r.prob_pct * r.impact / 100)}</td><td><input type="checkbox" data-rk="${r.id}" data-k="include" ${r.include ? 'checked' : ''}></td><td><button class="link" data-act="delRisk" data-id="${r.id}">Xóa</button></td></tr>`).join('')}
    </tbody></table><p><button data-act="addRisk">+ Rủi ro</button></p></div>
  <div class="panel"><h3 style="margin-top:0">Chi phí ngoài nhân sự (một lần)</h3>
    <table><thead><tr><th>Khoản</th><th class="n">Số tiền</th><th>Có</th><th></th></tr></thead><tbody>
    ${P.external.map((x) => `<tr><td><input class="w" data-ex="${x.id}" data-k="title" value="${esc(x.title)}"></td><td class="n"><input type="number" style="width:130px" data-ex="${x.id}" data-k="amount" value="${x.amount}"></td><td><input type="checkbox" data-ex="${x.id}" data-k="include" ${x.include ? 'checked' : ''}></td><td><button class="link" data-act="delExt" data-id="${x.id}">Xóa</button></td></tr>`).join('') || '<tr><td colspan="4" class="muted">Không có (theme/plugin trả phí, API bên thứ ba…)</td></tr>'}
    </tbody></table><p><button data-act="addExt">+ Khoản chi</button></p></div>
  </div>`;
}

function checksHtml(list) {
  if (!list?.length) return `<p>${chip('Đạt các kiểm tra phát hành', 'ok')}</p>`;
  return `<ul class="checks">${list.map((c) => `<li class="${c.level}">${c.level === 'error' ? '⛔' : '⚠️'} ${esc(c.message)}</li>`).join('')}</ul>`;
}

function tabPrice(el) {
  const P = S.project; const pr = P.project.pricing; const r = P.preview; const pol = S.meta.policy?.data || {};
  const pkgs = S.meta.packages.lines.filter((l) => ['WEB_ZERO', 'WEB_HERO'].includes(l.id)).flatMap((l) => l.packages);
  const care = S.meta.packages.lines.find((l) => l.id === 'WEB_CARE')?.packages || [];
  const sel = pkgs.find((x) => x.code === pr.package_code);
  const rec = S.rec;
  const sc = r.scenarios || {};
  el.innerHTML = `
  <div class="grid2">
  <div class="panel">
    <h3 style="margin-top:0">Chế độ tính giá</h3>
    ${P.meta.auto_package ? `<p class="checks"><span class="warn">⚠️ Chưa chọn gói — đang tạm dùng gói rẻ nhất phù hợp: <b>${esc(P.meta.auto_package)}</b>. Bấm "Tính đề xuất" bên dưới rồi "Chọn" để chốt.</span></p>` : ''}
    ${!P.requirements.some((r) => r.decision === 'include') ? `<p class="checks"><span class="warn">⚠️ Chưa có yêu cầu nào chọn "Làm" nên chưa có giá. Sang tab Chốt yêu cầu.</span></p>` : ''}
    <div class="row">
      <label class="f">Chế độ<select data-pr="mode"><option value="package" ${pr.mode !== 'cost' ? 'selected' : ''}>Theo bảng giá gói matbao.ws</option><option value="cost" ${pr.mode === 'cost' ? 'selected' : ''}>Theo chi phí (C ÷ (1 − g))</option></select></label>
      ${pr.mode !== 'cost' ? `<label class="f">Gói<select data-pr="package_code"><option value="">— chọn gói —</option>${pkgs.map((x) => `<option value="${x.code}" ${x.code === pr.package_code ? 'selected' : ''}>${x.code} · ${esc(x.name)} · ${x.price.min === x.price.max ? trieu(x.price.min) : trieu(x.price.min) + '–' + trieu(x.price.max)}</option>`).join('')}</select></label>
      ${sel && sel.price.min !== sel.price.max ? `<label class="f">Giá gói chọn trong khoảng<input type="number" data-pr="package_price" value="${esc(pr.package_price ?? sel.price.min)}" min="${sel.price.min}" max="${sel.price.max}" step="500000"></label>` : ''}` : ''}
      <label class="f">Giảm giá %<input class="num" type="number" step="0.1" data-pr="discount_pct" value="${esc(pr.discount_pct || 0)}"></label>
      <label class="f">Hiệu lực (ngày)<input class="num" type="number" data-pr="valid_days" value="${esc(pr.valid_days || 30)}"></label>
    </div>
    <label class="f" style="margin-top:8px">Điều kiện thanh toán<input class="w" data-pr="payment_terms" value="${esc(pr.payment_terms || '')}"></label>
    <div class="row" style="margin-top:8px"><label class="f">Thêm dịch vụ định kỳ Web Care<select id="careSel"><option value="">— không —</option>${care.map((c) => `<option value="${c.code}">${c.code} · ${esc(c.name)} · ${vnd(c.price.min)}/tháng</option>`).join('')}</select></label><button data-act="addCare">Thêm</button></div>
    ${(pr.recurring || []).length ? `<table style="margin-top:6px"><tbody>${pr.recurring.map((x, i) => `<tr><td>${esc(x.title)}</td><td class="n">${vnd(x.amount)}/${esc(x.period)}</td><td><button class="link" data-act="delRecurring" data-i="${i}">Xóa</button></td></tr>`).join('')}</tbody></table>` : ''}
    <p class="small muted">Chính sách ${esc(P.meta.policy?.version)}: biên mục tiêu ${pol.target_margin_pct}%, tối thiểu ${pol.min_margin_pct}%, VAT ${pol.vat_pct}%, sales giảm tối đa ${pol.sales_max_discount_pct}%, chi phí gói chuẩn ≈ ${pol.package_cost_pct ?? 60}% giá niêm yết. Đơn giá ${esc(P.meta.rate_card?.version)}. Dữ liệu gói lấy lúc ${esc(P.meta.packages_captured_at)}.</p>
  </div>
  <div class="panel">
    <h3 style="margin-top:0">Kết quả nội bộ</h3>
    <div class="kpis">
      ${r.mode === 'package' ? `<div class="kpi"><div class="l">Giá gói</div><div class="v">${vnd(r.package_price)}</div></div><div class="kpi"><div class="l">Add-on</div><div class="v">${vnd(r.addons_total)}</div></div><div class="kpi"><div class="l">Phần ngoài gói</div><div class="v">${vnd(r.extras_sell)}</div></div>` : ''}
      <div class="kpi"><div class="l">Giá niêm yết</div><div class="v">${vnd(r.price_list)}</div></div>
      <div class="kpi hi"><div class="l">Giá sau giảm (trước thuế)</div><div class="v">${vnd(r.price_net)}</div></div>
      <div class="kpi"><div class="l">Tổng gồm VAT ${r.vat_pct ?? ''}%</div><div class="v">${vnd(r.total_incl_vat)}</div></div>
      <div class="kpi"><div class="l">Chi phí dự toán C</div><div class="v">${vnd(r.cost_total)}</div></div>
      <div class="kpi"><div class="l">Giá sàn (biên ${r.min_margin_pct}%)</div><div class="v">${vnd(r.floor)}</div></div>
      <div class="kpi"><div class="l">Biên thực tế</div><div class="v">${num(r.margin_realized_pct)}%</div></div>
      <div class="kpi"><div class="l">Giảm tối đa còn được</div><div class="v">${num(r.max_discount_pct)}%</div></div>
      <div class="kpi"><div class="l">Giờ công M / PERT</div><div class="v">${num(r.hours?.m)} / ${num(r.hours?.pert)}</div></div>
    </div>
    ${r.mode === 'package' ? `<p class="small muted">Giờ công trong gói quy tiền: ${vnd(r.package_effort_cost)} — chỉ tham khảo năng lực; chi phí gói tính theo ${r.package_cost_pct}% giá niêm yết.</p>` : ''}
    <p class="small muted">${num(r.hours?.m)} giờ là công sức nhiều vai trò, không tự quy đổi thành ngày lịch (≈ ${num((r.hours?.m || 0) / 6, 1)} ngày công 6 giờ nếu một người làm, chưa gồm thời gian chờ duyệt).</p>
  </div></div>

  <div class="grid2">
  <div class="panel"><h3 style="margin-top:0">Kịch bản giá</h3>
    <table><thead><tr><th>Kịch bản</th><th class="n">Nhân sự</th><th class="n">Ngoài nhân sự</th><th class="n">Dự phòng</th><th class="n">Chi phí C</th><th class="n">Giá bán</th></tr></thead><tbody>
    ${[['o', 'Thuận lợi'], ['m', 'Cơ sở'], ['p', 'Bất lợi']].map(([k, l]) => sc[k] ? `<tr><td>${l}</td><td class="n">${trieu(sc[k].labor)}</td><td class="n">${trieu(sc[k].external)}</td><td class="n">${trieu(sc[k].risk)}</td><td class="n">${trieu(sc[k].cost)}</td><td class="n"><b>${trieu(sc[k].price)}</b></td></tr>` : '').join('')}
    </tbody></table>
    <p class="small muted">Phân tích tình huống với cùng biên — không phải khoảng tin cậy thống kê.</p>
    <div class="row"><label class="f">Dự phòng kịch bản thuận lợi (ghi đè)<input type="number" data-pr="risk_override.o" value="${esc(pr.risk_override?.o ?? '')}"></label><label class="f">Dự phòng kịch bản bất lợi (ghi đè)<input type="number" data-pr="risk_override.p" value="${esc(pr.risk_override?.p ?? '')}"></label></div>
  </div>
  <div class="panel"><h3 style="margin-top:0">Kiểm tra phát hành giá cố định</h3>${checksHtml(P.release_checks)}
    ${(r.addons || []).length ? `<h3>Add-on tự động theo khối lượng</h3><table><tbody>${r.addons.map((a) => `<tr><td>${esc(a.name)}<div class="small muted">${esc(a.reason || '')}</div></td><td class="n">${a.qty} × ${vnd(a.unit_price)}</td><td class="n">${vnd(a.amount)}</td></tr>`).join('')}</tbody></table>` : ''}
  </div></div>

  <div class="panel">
    <div class="row" style="justify-content:space-between"><h3 style="margin:0">So sánh & đề xuất gói matbao.ws</h3><button class="primary" data-act="recommend">Tính đề xuất</button></div>
    <p class="muted small">Với mỗi gói ZERO/HERO: đối chiếu yêu cầu đã chọn với bảng tiêu chí trên matbao.ws → phần có trong gói không tính lại; vượt hạn mức SP/bài viết mua add-on; tính năng không có trong gói tính theo chi phí ÷ (1 − g). Xếp theo tổng giá.</p>
    ${rec ? `<div class="tablewrap"><table><thead><tr><th>Gói</th><th class="n">Giá gói</th><th class="n">Tổng giá</th><th>Add-on</th><th>Phần ngoài gói</th><th></th></tr></thead><tbody>
    ${rec.ranked.map((x, i) => `<tr><td><b>${esc(x.code)}</b> ${esc(x.name)} ${i === 0 ? chip('Rẻ nhất', 'ok') : ''}${x.below_floor ? chip('dưới giá sàn', 'err') : ''}</td><td class="n">${x.package_price.min === x.package_price.max ? trieu(x.package_price.min) : trieu(x.package_price.min) + '–' + trieu(x.package_price.max)}</td><td class="n"><b>${trieu(x.price_list)}</b></td>
      <td class="small">${x.addons.map((a) => `${esc(a.name)} ×${a.qty}`).join('<br>') || '—'}</td><td class="small">${x.extra_lines.slice(0, 6).map(esc).join('<br>') || '—'}${x.extra_lines.length > 6 ? `<br>… +${x.extra_lines.length - 6}` : ''}</td>
      <td><button data-act="pickPkg" data-code="${esc(x.code)}" ${can('pricing.edit') ? '' : 'disabled'}>Chọn</button></td></tr>`).join('')}
    ${rec.ineligible.map((x) => `<tr class="excluded"><td>${esc(x.code)} ${esc(x.name)}</td><td class="n">${trieu(x.package_price.min)}</td><td colspan="4" class="small">Không phù hợp: ${esc(x.blocker)}</td></tr>`).join('')}
    </tbody></table></div>` : ''}
  </div>`;
}

function tabVersions(el) {
  const P = S.project; const V = S.versionView;
  el.innerHTML = `
  <div class="panel">
    <div class="row" style="justify-content:space-between"><h3 style="margin:0">Phiên bản báo giá</h3>
      <button class="primary" data-act="newVersion" ${can('version.create') ? '' : 'disabled'}>Tạo phiên bản từ dữ liệu hiện tại</button></div>
    <p class="muted small">Mỗi phiên bản lưu snapshot bất biến: yêu cầu, câu trả lời, định mức, đơn giá, chính sách, gói và kết quả tính. Sửa sau khi duyệt phải tạo phiên bản mới; bản cũ giữ nguyên để đối chiếu.</p>
    ${checksHtml(P.release_checks)}
    <table><thead><tr><th>Bản</th><th>Mã báo giá</th><th>Trạng thái</th><th class="n">Giá trước thuế</th><th>Tạo bởi</th><th>Duyệt</th><th>Hiệu lực</th><th></th></tr></thead><tbody>
    ${P.versions.map((v) => `<tr><td>V${v.version}${v.input_hash === P.input_hash ? ' ' + chip('khớp dữ liệu hiện tại', 'ok') : ''}</td><td>${esc(v.quote_code)}</td><td>${chip(VSTATUS[v.status], STATUS_CHIP[v.status])}${v.review_note ? `<div class="small muted">${esc(v.review_note)}</div>` : ''}</td>
      <td class="n">${vnd(v.price_net)}</td><td class="small">${esc(v.created_by_name)}<br>${esc(v.created_at)}</td><td class="small">${esc(v.approved_by_name || '')}<br>${esc(v.approved_at || '')}</td><td>${esc(v.valid_until)}</td>
      <td class="small">
        <button class="link" data-act="viewVersion" data-id="${v.id}">Chi tiết</button>
        ${v.status === 'draft' ? `<button class="link" data-act="vAct" data-id="${v.id}" data-a="submit">Gửi duyệt</button>` : ''}
        ${v.status === 'pending' && can('version.approve') ? `<button class="link" data-act="vAct" data-id="${v.id}" data-a="approve">Duyệt</button><button class="link" data-act="vAct" data-id="${v.id}" data-a="reject">Từ chối</button>` : ''}
        <a href="/quote/${v.id}?preview=1" target="_blank">Xem bản khách</a>
        ${v.status === 'approved' ? ` · <a href="/quote/${v.id}/pdf">PDF</a>` : ''}
        ${['draft', 'rejected'].includes(v.status) && can('version.create') ? ` · <button class="link danger-link" data-act="delVersion" data-id="${v.id}" data-code="${esc(v.quote_code)}">Xóa</button>` : ''}
      </td></tr>`).join('') || '<tr><td colspan="8" class="muted">Chưa có phiên bản.</td></tr>'}
    </tbody></table>
  </div>
  ${V ? versionDetail(V) : ''}`;
}

function versionDetail(V) {
  const P = S.project;
  const prev = V.prev;
  const r = V.result; const pr = prev?.result;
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
  return `<div class="panel"><h3 style="margin-top:0">${esc(V.quote_code)} — chi tiết ${prev ? `so với V${prev.version}` : ''}</h3>
    <div class="kpis">
      <div class="kpi"><div class="l">Giá trước thuế</div><div class="v">${vnd(r.price_net)}${d(r.price_net, pr?.price_net)}</div></div>
      <div class="kpi"><div class="l">Chi phí C</div><div class="v">${vnd(r.cost_total)}${d(r.cost_total, pr?.cost_total)}</div></div>
      <div class="kpi"><div class="l">Giờ M</div><div class="v">${num(r.hours?.m)}</div></div>
      <div class="kpi"><div class="l">Gói</div><div class="v small">${esc(V.snapshot.input.package?.code || 'theo chi phí')}</div></div>
    </div>
    <p class="small muted">Đơn giá ${esc(V.snapshot.meta.rate_card?.version)} · chính sách ${esc(V.snapshot.meta.policy?.version)} · danh mục ${esc(V.snapshot.meta.catalog_version)} · dữ liệu gói ${esc(V.snapshot.meta.packages_captured_at)}</p>
    ${prev ? `<h3>Thay đổi yêu cầu</h3>${reqDiff.length ? `<ul class="small">${reqDiff.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '<p class="small muted">Không đổi.</p>'}` : ''}
    <h3>Kiểm tra lúc tạo</h3>${checksHtml(V.snapshot.release_checks)}
    <details><summary>Dòng tính tiền (${r.lines.length})</summary><table><thead><tr><th>Đầu việc</th><th>Vai trò</th><th class="n">Giờ M</th><th class="n">Chi phí M</th><th>Tính</th></tr></thead><tbody>
    ${r.lines.map((l) => `<tr><td>${esc(l.title)}</td><td>${esc(l.role)}</td><td class="n">${num(l.hours_m)}</td><td class="n">${vnd(l.cost_m)}</td><td>${esc(l.billing)}</td></tr>`).join('')}</tbody></table></details>
  </div>`;
}

function tabActuals(el) {
  const P = S.project;
  const approved = P.versions.find((v) => v.status === 'approved');
  el.innerHTML = `<div class="panel"><h3 style="margin-top:0">Giờ thực tế sau bàn giao</h3>
    <p class="muted small">Tách giờ phạm vi gốc, thay đổi được duyệt, sửa lỗi và làm lại do thiếu yêu cầu. Dữ liệu dùng để hiệu chỉnh định mức (WAPE, sai lệch có hướng).</p>
    ${!approved && !P.actuals.length ? '<p>Chưa có phiên bản đã duyệt.</p>' : `
    <table id="actTbl"><thead><tr><th>Mã</th><th>Đầu việc</th><th>Nhóm</th><th class="n">Giờ dự toán</th><th class="n">Giờ thực tế</th><th>Phạm vi</th><th>Nguyên nhân chênh lệch</th></tr></thead><tbody></tbody></table>
    <p><button data-act="actPrefill" data-id="${approved?.id || ''}" ${approved ? '' : 'disabled'}>Nạp đầu việc từ bản đã duyệt</button> <button data-act="actAdd">+ Dòng phát sinh</button> <button class="primary" data-act="actSave" data-id="${approved?.id || ''}">Lưu</button></p>`}
  </div>`;
  if (approved || P.actuals.length) fillActuals(P.actuals);
}
function fillActuals(rows) {
  const tb = document.querySelector('#actTbl tbody');
  tb.innerHTML = rows.map((r) => `<tr><td><input data-a="code" value="${esc(r.code || '')}" style="width:120px"></td><td><input data-a="title" class="w" value="${esc(r.title)}"></td><td><input data-a="grp" value="${esc(r.grp || '')}" style="width:60px"></td>
    <td class="n"><input data-a="hours_estimated" class="num" type="number" step="any" value="${esc(r.hours_estimated)}"></td><td class="n"><input data-a="hours_actual" class="num" type="number" step="any" value="${esc(r.hours_actual ?? '')}"></td>
    <td><select data-a="scope">${['original', 'change', 'bugfix', 'rework'].map((s) => `<option value="${s}" ${r.scope === s ? 'selected' : ''}>${{ original: 'Phạm vi gốc', change: 'Thay đổi đã duyệt', bugfix: 'Sửa lỗi', rework: 'Làm lại do thiếu yêu cầu' }[s]}</option>`).join('')}</select></td>
    <td><input data-a="cause" class="w" value="${esc(r.cause || '')}"></td></tr>`).join('');
}

async function tabLog(el) {
  const rows = await api(`/api/projects/${S.project.project.id}/audit`);
  el.innerHTML = `<div class="panel tablewrap"><table><thead><tr><th>Thời gian</th><th>Người</th><th>Đối tượng</th><th>Hành động</th><th>Trước</th><th>Sau</th><th>Lý do</th></tr></thead><tbody>
  ${rows.map((a) => `<tr><td class="small">${esc(a.at)}</td><td>${esc(a.user_name || 'hệ thống')}</td><td>${esc(a.entity)} #${esc(a.entity_id ?? '')}</td><td>${esc(a.action)}</td><td class="small muted">${esc((a.before_json || '').slice(0, 160))}</td><td class="small muted">${esc((a.after_json || '').slice(0, 160))}</td><td class="small">${esc(a.reason || '')}</td></tr>`).join('')}
  </tbody></table></div>`;
}

// ---------- gói matbao.ws ----------
async function viewPackages() {
  const d = S.meta.packages;
  const lineId = S.pkgLine || 'WEB_HERO';
  const line = d.lines.find((l) => l.id === lineId);
  $app.innerHTML = `<div class="row" style="justify-content:space-between"><div><h1>Gói dịch vụ matbao.ws</h1>
    <div class="muted">Nguồn: <a href="${esc(d.source)}" target="_blank" rel="noopener">${esc(d.source)}</a> · đồng bộ lúc ${esc(d.captured_at)} · ${esc(d.note)}</div></div>
    <button class="primary" data-act="syncPkgs" ${can('packages.sync') ? '' : 'disabled'}>Đồng bộ lại từ website</button></div>
  <nav class="tabs">${d.lines.map((l) => `<a href="javascript:void 0" data-act="pkgLine" data-id="${l.id}" class="${l.id === lineId ? 'on' : ''}">${esc(l.title)} (${l.packages.length})</a>`).join('')}</nav>
  <p class="small"><a href="${esc(line.source_url)}" target="_blank" rel="noopener">${esc(line.source_url)}</a></p>
  <div class="pkgs">${line.packages.map((p) => `<div class="pkg"><div class="row" style="justify-content:space-between"><b>${esc(p.code)}</b><span class="small muted">${esc(p.name)}</span></div>
    <div class="price">${p.price.min === p.price.max ? vnd(p.price.min) : trieu(p.price.min) + ' – ' + trieu(p.price.max)}${line.unit === 'monthly' ? '<span class="small">/tháng</span>' : line.unit === 'per_run' ? '<span class="small">/lần</span>' : ''}</div>
    ${p.renewal?.period === 'month' ? `<div class="small">Gia hạn${p.renewal.from ? ' từ' : ''}: ${vnd(p.renewal.amount)}/tháng <span class="muted">(≈ ${vnd(p.renewal_per_year)}/năm)</span></div>`
      : p.renewal_per_year ? `<div class="small">Gia hạn: ${vnd(p.renewal_per_year)}/năm</div>` : ''}
    ${p.hosting ? `<div class="small muted">${[p.hosting, p.products, p.posts, p.news_units].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
    ${p.need ? `<div class="small" style="margin-top:4px"><i>${esc(p.need)}</i></div>` : ''}
    <ul>${(p.highlights || []).map((h) => `<li>${esc(h)}</li>`).join('')}</ul></div>`).join('')}</div>
  ${line.criteria.length ? `<h2>Bảng tiêu chí (${line.criteria.length})</h2><div class="panel tablewrap" style="max-height:70vh;overflow:auto"><table class="sticky-head"><thead><tr><th>#</th><th>Tiêu chí</th>${line.packages.map((p) => `<th>${esc(p.code)}</th>`).join('')}</tr></thead><tbody>
    ${line.criteria.map((c) => `<tr><td>${c.no}</td><td>${esc(c.title)}<div class="small muted">${esc(c.desc)}</div></td>${line.packages.map((p) => `<td class="small">${esc(p.features?.[c.no] ?? '')}</td>`).join('')}</tr>`).join('')}
  </tbody></table></div>` : ''}
  ${d.addons?.length ? `<h2>Add-on niêm yết</h2><div class="panel"><table><tbody>${d.addons.map((a) => `<tr><td>${esc(a.name)}</td><td class="n">${vnd(a.price)} / ${esc(a.unit)}</td><td class="small muted">${esc(a.source)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}

// ---------- cấu hình ----------
async function loadAssetStats() {
  const el = document.getElementById('assetStats'); if (!el) return;
  try { const st = await api('/api/admin/storage'); el.innerHTML = `Đang dùng <b>${st.mb} MB</b> (${st.count} ảnh) — trong đó ảnh lượt quét cũ: <b>${st.old_mb} MB</b> (${st.old_count} ảnh)`; } catch (e) { el.textContent = e.message; }
}
function viewSettings() {
  const m = S.meta; const cat = m.catalog;
  const rc = m.rate_card; const pol = m.policy;
  const polFields = [['target_margin_pct', 'Biên mục tiêu %'], ['min_margin_pct', 'Biên tối thiểu %'], ['vat_pct', 'VAT %'], ['overhead_pct', 'Chi phí chung % (nếu đơn giá chưa gồm)'], ['package_cost_pct', 'Chi phí gói chuẩn % giá niêm yết'], ['sales_max_discount_pct', 'Sales giảm tối đa %'], ['hosting_gb_price_year', 'Giá thêm 1 GB hosting / năm (VND, giả định)'], ['bct_notify_price', 'Phí thông báo Bộ Công Thương ưu đãi khách MBWS (VND)'], ['extra_language_pct', 'Dựng nội dung ngôn ngữ thứ 2 (% giá gói, giả định)'], ['package_upgrade_tolerance_pct', 'Nâng gói gồm trọn phạm vi nếu chỉ đắt hơn (%)'], ['rounding_step', 'Bước làm tròn (VND)'], ['quote_valid_days', 'Hiệu lực báo giá (ngày)']];
  const today = new Date().toISOString().slice(0, 10);
  $app.innerHTML = `<h1>Đơn giá & chính sách</h1>
  <p class="muted">Mỗi thay đổi tạo phiên bản mới có ngày hiệu lực. Báo giá đã duyệt giữ snapshot giá trị cũ nên không bị ảnh hưởng. ${can('settings.edit') ? '' : 'Chỉ quản lý giá / quản trị được sửa.'}</p>
  <div class="grid2">
  <div class="panel"><h3 style="margin-top:0">Bảng đơn giá chi phí nội bộ — ${esc(rc?.version)} (từ ${esc(rc?.effective_from)})</h3><p class="small muted">${esc(rc?.note || '')}</p>
    <table><tbody>${Object.entries(cat.roles).map(([k, v]) => `<tr><td>${k}</td><td>${esc(v)}</td><td class="n"><input type="number" data-rc="${k}" value="${esc(rc?.data[k] ?? '')}" style="width:120px"> ₫/giờ</td></tr>`).join('')}</tbody></table>
    <div class="row" style="margin-top:8px"><label class="f">Mã phiên bản mới<input id="rc_ver" value="RC-${today}"></label><label class="f">Hiệu lực từ<input id="rc_from" type="date" value="${today}"></label><label class="f" style="flex:1">Ghi chú<input id="rc_note"></label><button class="primary" data-act="saveRc" ${can('settings.edit') ? '' : 'disabled'}>Lưu phiên bản</button></div></div>
  <div class="panel"><h3 style="margin-top:0">Chính sách giá — ${esc(pol?.version)} (từ ${esc(pol?.effective_from)})</h3><p class="small muted">${esc(pol?.note || '')}</p>
    <div class="grid2">${polFields.map(([k, l]) => `<label class="f">${l}<input type="number" step="any" data-pol="${k}" value="${esc(pol?.data[k] ?? ({ hosting_gb_price_year: 500000, bct_notify_price: 1000000, extra_language_pct: 30, package_upgrade_tolerance_pct: 5 }[k] ?? ''))}"></label>`).join('')}
    <label class="f">Kiểu làm tròn<select data-pol="rounding_mode">${['up', 'nearest', 'down'].map((x) => `<option ${pol?.data.rounding_mode === x ? 'selected' : ''}>${x}</option>`).join('')}</select></label></div>
    <label class="f">Điều kiện thanh toán mặc định<input data-pol="default_payment_terms" value="${esc(pol?.data.default_payment_terms || '')}"></label>
    <div class="row" style="margin-top:8px"><label class="f">Mã phiên bản mới<input id="pol_ver" value="POL-${today}"></label><label class="f">Hiệu lực từ<input id="pol_from" type="date" value="${today}"></label><button class="primary" data-act="savePol" ${can('settings.edit') ? '' : 'disabled'}>Lưu phiên bản</button></div></div>
  </div>
  ${can('settings.edit') ? `<div class="panel" id="assetPanel"><h3 style="margin-top:0">Dung lượng ảnh chụp</h3><p class="small muted">Ảnh chụp web mẫu lưu trong cơ sở dữ liệu. Mỗi lần quét xong, ảnh của lượt quét cũ cùng web mẫu tự xóa; nút dưới đây dọn phần còn lại (dữ liệu tính năng, giá không bị ảnh hưởng).</p>
    <div class="row" style="gap:10px;align-items:center"><span id="assetStats" class="small">Đang tính…</span>
      <button data-act="cleanupAssets">Dọn ảnh lượt quét cũ</button>
      <label class="small">và ảnh lượt quét quá <input id="cleanupDays" type="number" min="0" value="0" style="width:60px"> ngày (0 = không)</label></div></div>` : ''}
  <div class="panel"><h3 style="margin-top:0">Lịch sử phiên bản</h3><table><thead><tr><th>Loại</th><th>Phiên bản</th><th>Hiệu lực</th><th>Người duyệt</th><th>Giá trị</th></tr></thead><tbody>
    ${m.settings.map((s) => `<tr><td>${s.kind}</td><td>${esc(s.version)}</td><td>${esc(s.effective_from)} → ${esc(s.effective_to || 'nay')}</td><td>${esc(s.approved_by_name || '')}</td><td class="small muted">${esc(JSON.stringify(s.data))}</td></tr>`).join('')}</tbody></table></div>
  <div class="panel tablewrap"><h3 style="margin-top:0">Danh mục định mức ${esc(cat.version)}</h3><p class="small muted">${esc(cat.note)} Sửa trong <code>data/catalog.json</code>.</p>
    <table><thead><tr><th>Mã</th><th>Đầu việc</th><th>Nhóm</th><th>Vai trò</th><th>Đơn vị</th><th class="n">O</th><th class="n">M</th><th class="n">P</th><th>Tiêu chí hoàn thành</th></tr></thead><tbody>
    ${cat.items.map((i) => `<tr><td class="small">${i.code}</td><td>${esc(i.title)}</td><td>${i.group}</td><td>${i.role}</td><td>${esc(i.unit)}</td><td class="n">${i.o}</td><td class="n">${i.m}</td><td class="n">${i.p}</td><td class="small muted">${esc(i.done)}</td></tr>`).join('')}</tbody></table></div>`;
  if (can('settings.edit')) loadAssetStats();
}

async function viewMetrics() {
  const m = await api('/api/metrics');
  $app.innerHTML = `<h1>Hiệu chỉnh độ chính xác</h1><p class="muted">${esc(m.note)}</p>
  <div class="kpis"><div class="kpi"><div class="l">Hồ sơ đủ dữ liệu</div><div class="v">${m.n}</div></div>
    <div class="kpi"><div class="l">WAPE giờ công</div><div class="v">${m.wape_pct == null ? '—' : num(m.wape_pct) + '%'}</div></div>
    <div class="kpi"><div class="l">Sai lệch có hướng (âm = thiếu)</div><div class="v">${m.bias_pct == null ? '—' : num(m.bias_pct) + '%'}</div></div>
    <div class="kpi"><div class="l">Tỷ lệ ước lượng thiếu &gt;20%</div><div class="v">${m.under20_pct == null ? '—' : num(m.under20_pct) + '%'}</div></div></div>
  <div class="grid2" style="margin-top:14px">
  <div class="panel"><h3 style="margin-top:0">Theo hồ sơ</h3><table><thead><tr><th>Hồ sơ</th><th class="n">Dự toán</th><th class="n">Thực tế</th><th class="n">Thay đổi phạm vi</th></tr></thead><tbody>
  ${m.projects.map((p) => `<tr><td><a href="#/p/${p.id}">${esc(p.code)}</a> ${esc(p.name)}</td><td class="n">${num(p.est)}</td><td class="n">${num(p.act)}</td><td class="n">${num(p.change_hours)}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">Chưa có giờ thực tế.</td></tr>'}</tbody></table></div>
  <div class="panel"><h3 style="margin-top:0">Theo nhóm công việc</h3><table><thead><tr><th>Nhóm</th><th class="n">Dự toán</th><th class="n">Thực tế</th><th class="n">Lệch</th></tr></thead><tbody>
  ${m.by_group.map((g) => `<tr><td>${esc(g.grp || '—')}</td><td class="n">${num(g.est)}</td><td class="n">${num(g.act)}</td><td class="n">${g.act ? num(((g.est - g.act) / g.act) * 100) + '%' : '—'}</td></tr>`).join('')}</tbody></table></div></div>`;
}

// ---------- sự kiện ----------
const pid = () => S.project.project.id;
const val = (id) => document.getElementById(id)?.value?.trim();
// Ô "thêm mới" đã dùng xong → trả về rỗng để không bị khôi phục chữ cũ
const clearFields = (...ids) => ids.forEach((id) => { const el = document.getElementById(id); if (el) el.value = el.defaultValue = ''; });
const run = (fn) => async (el) => { try { el.disabled = true; await fn(el); } catch (e) { toast(e.message, true); } finally { el.disabled = false; } };

// Bộ chọn file gắn cố định vào document.body (không bao giờ bị $app.innerHTML xóa mất khi hệ thống đang quét nền / đếm chính xác)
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
      // Sau khi đóng hộp thoại Windows File Explorer (dù bấm Open hay Cancel), mở lại cập nhật tiến độ sau 1.2s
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
  S.uploadStatus = { zone: 'home', err: false, msg: `⏳ Đang tải & đọc file "${file.name}"…` };
  const btn = document.getElementById('np_file_btn');
  const zone = document.querySelector('[data-dropzone="home"]');
  const oldText = btn?.textContent;
  try {
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang đọc file & tính giá…'; }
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
      n || unm ? `Đã quét "${file.name}": ${cxTag}${n} tính năng chuẩn${unm ? ` (+${unm} mục đặc thù)` : ''} → ${r.preview?.package_code ? 'gói ' + r.preview.package_code + ' · ' : ''}${vnd(r.preview?.price_net)} (chưa VAT)`
        : `Đã tải "${file.name}" — chưa khớp tính năng chuẩn nào, hãy tick chọn thêm ở mục 2`,
      !(n || unm),
    );
    location.hash = `#/p/${r.id}`;
  } catch (e) {
    S.uploadStatus = { zone: 'home', err: true, msg: `⛔ Không đọc/tải được file "${file.name}": ${e.message}` };
    toast(e.message, true);
    viewProjects().catch(() => { });
  } finally {
    S.uploadingFile = false;
    S.pickerOpenUntil = 0;
    if (btn) { btn.disabled = false; btn.textContent = oldText || '📎 Chọn file tính năng & Báo giá'; }
    zone?.classList.remove('uploading');
  }
}

async function uploadProjectFile(file, mode = 'quick', snapshot = null) {
  if (!file || S.uploadingFile) return;
  const targetPid = snapshot?.pid || pid();
  const zoneKey = mode === 'suggest' ? 'profile' : mode;
  const replaceChecked = snapshot?.replace ?? !!document.getElementById(`reqFileReplace_${zoneKey}`)?.checked;
  const scopeMode = mode === 'suggest' ? 'suggest' : (replaceChecked ? 'replace' : 'merge');
  S.uploadingFile = true;
  S.uploadStatus = { pid: targetPid, zone: zoneKey, err: false, msg: `⏳ Đang tải & quét chuyên sâu file "${file.name}"…` };
  const zone = document.querySelector(`[data-dropzone="${zoneKey}"]`);
  try {
    zone?.classList.add('uploading');
    renderProject();
    toast(`⏳ Đang đọc & phân tích file "${file.name}"…`);
    const fd = new FormData();
    fd.append('file', file);
    fd.append('scope_mode', scopeMode);
    const r = await apiUpload(`/api/projects/${targetPid}/requirement-file`, fd);
    if (r.file?.id) S.openFileScans.add(Number(r.file.id));
    if (scopeMode === 'suggest') {
      S.briefSug = { ...r.analysis, filename: r.file?.filename || file.name };
      S.uploadStatus = { pid: targetPid, zone: zoneKey, err: false, msg: `✓ Đã quét xong "${file.name}" — kiểm tra bảng đề xuất bên dưới.` };
      toast(`Đã quét & phân tích độ phức tạp "${file.name}" — xem chi tiết đề xuất bên dưới.`);
    } else {
      const n = (r.analysis?.items || []).filter((x) => x.wanted).length;
      const unm = (r.analysis?.unmapped || []).length;
      const cx = r.analysis?.complexity;
      const cxTag = cx ? `Độ phức tạp M${cx.level} – ${cx.name} (${cx.score}/${cx.max}đ) · ` : '';
      const okMsg = n || unm
        ? `✓ Đã quét "${file.name}": ${cxTag}${n} tính năng chuẩn${unm ? ` (+${unm} phân hệ riêng)` : ''} → ${r.preview?.package_code ? 'gói ' + r.preview.package_code + ' · ' : ''}${vnd(r.preview?.price_net)} (chưa VAT)`
        : `⚠️ Đã tải "${file.name}" nhưng chưa khớp tính năng chuẩn nào — hãy xem bảng chi tiết hoặc tick chọn thêm ở mục 2`;
      S.uploadStatus = { pid: targetPid, zone: zoneKey, err: !(n || unm), msg: okMsg };
      toast(okMsg, !(n || unm));
    }
    S.uploadingFile = false;
    await openProject(targetPid, true, false);
  } catch (e) {
    S.uploadingFile = false;
    S.uploadStatus = { pid: targetPid, zone: zoneKey, err: true, msg: `⛔ Không đọc/tải được file "${file.name}": ${e.message}` };
    toast(e.message, true);
    renderProject();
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
  setProjFilter: (el) => {
    S.projFilter = el.dataset.filter === 'archived' ? 'archived' : 'active';
    S.projSelected.clear();
    viewProjects(true);
  },
  clearProjSel: () => {
    S.projSelected.clear();
    viewProjects(true);
  },
  toggleArchiveProj: run(async (el) => {
    const id = Number(el.dataset.id);
    const arch = el.dataset.arch === '1';
    const code = el.dataset.code || `#${id}`;
    await api(`/api/projects/${id}/archive`, 'POST', { archived: arch });
    S.projSelected.delete(id);
    toast(arch ? `Đã ẩn báo giá ${code} (xem lại tại mục "Đã ẩn")` : `Đã hiện lại báo giá ${code}`);
    await viewProjects(false);
  }),
  deleteProj: run(async (el) => {
    const id = Number(el.dataset.id);
    const code = el.dataset.code || `#${id}`;
    const name = el.dataset.name || '';
    if (!confirm(`Xóa vĩnh viễn báo giá ${code}${name ? ` (${name})` : ''}?\n\nLưu ý: Hành động này không thể hoàn tác. Nếu chỉ muốn dọn gọn danh sách, bạn có thể bấm nút "Ẩn".`)) return;
    await api(`/api/projects/${id}`, 'DELETE');
    S.projSelected.delete(id);
    toast(`Đã xóa báo giá ${code}`);
    await viewProjects(false);
  }),
  bulkProj: run(async (el) => {
    const op = el.dataset.op;
    const ids = [...S.projSelected];
    if (!ids.length) return;
    if (op === 'delete') {
      if (!confirm(`Xóa vĩnh viễn ${ids.length} báo giá đã chọn?\n\nHành động này sẽ xóa toàn bộ dữ liệu, file và ảnh chụp của các báo giá đó và không thể hoàn tác.`)) return;
    }
    const r = await api('/api/projects/bulk-action', 'POST', { action: op, ids });
    S.projSelected.clear();
    toast(op === 'delete' ? `Đã xóa ${r.count} báo giá` : op === 'archive' ? `Đã ẩn ${r.count} báo giá (xem lại tại mục "Đã ẩn")` : `Đã hiện lại ${r.count} báo giá`);
    await viewProjects(false);
  }),
  archiveCurrentProj: run(async (el) => {
    const id = pid();
    const code = S.project?.project?.code || `#${id}`;
    const arch = el.dataset.arch === '1';
    await api(`/api/projects/${id}/archive`, 'POST', { archived: arch });
    if (arch) {
      toast(`Đã ẩn báo giá ${code} khỏi danh sách chính`);
      clearInterval(S.poll);
      location.hash = '#/';
    } else {
      toast(`Đã hiện lại báo giá ${code} trên danh sách chính`);
      await reload();
    }
  }),
  deleteCurrentProj: run(async () => {
    const p = S.project?.project;
    if (!p) return;
    if (!confirm(`Xóa vĩnh viễn báo giá ${p.code} (${p.name})?\n\nHành động này không thể hoàn tác. Nếu muốn giữ lại dữ liệu để tra cứu sau, hãy chọn "Ẩn báo giá".`)) return;
    clearInterval(S.poll);
    await api(`/api/projects/${p.id}`, 'DELETE');
    S.project = null;
    toast(`Đã xóa báo giá ${p.code}`);
    location.hash = '#/';
  }),
  delVersion: run(async (el) => {
    const vid = Number(el.dataset.id);
    const code = el.dataset.code || `#${vid}`;
    if (!confirm(`Xóa phiên bản báo giá ${code}?`)) return;
    await api(`/api/versions/${vid}`, 'DELETE');
    if (S.versionView?.id === vid) S.versionView = null;
    toast(`Đã xóa phiên bản ${code}`);
    await reload();
  }),
  pickHomeFile: () => openFilePicker({ kind: 'home' }),
  pickReqFile: (el) => {
    const mode = el.dataset.mode || 'quick';
    const zoneKey = mode === 'suggest' ? 'profile' : mode;
    openFilePicker({
      kind: 'project',
      mode,
      pid: pid(),
      replace: !!document.getElementById(`reqFileReplace_${zoneKey}`)?.checked,
    });
  },
  delReqFile: run(async (el) => {
    if (!confirm('Xóa file đính kèm này khỏi hồ sơ? (Các tính năng đã chọn vẫn giữ nguyên)')) return;
    await api(`/api/projects/${pid()}/files/${el.dataset.id}`, 'DELETE');
    S.openFileScans.delete(Number(el.dataset.id));
    toast('Đã xóa file đính kèm');
    await reload();
  }),
  rescanReqFile: run(async (el) => {
    const fid = Number(el.dataset.id);
    toast('⏳ Đang quét chi tiết lại nội dung & phân tích độ phức tạp…');
    const r = await api(`/api/projects/${pid()}/files/${fid}/rescan`, 'POST', {});
    S.openFileScans.add(fid);
    const cx = r.analysis?.complexity;
    const st = r.analysis?.deep_scan?.doc_stats;
    toast(`Đã quét phân tích lại: ${cx ? `M${cx.level} – ${cx.name} (${cx.score}/${cx.max}đ)` : ''}${st ? ` · ${st.item_count} hạng mục (${st.custom_item_count} đặc thù)` : ''} → ${vnd(r.preview?.price_net)} (chưa VAT)`);
    await reload();
  }),
  addCustomWbs: run(async (el) => {
    const fid = Number(el.dataset.id);
    const r = await api(`/api/projects/${pid()}/files/${fid}/add-custom-lines`, 'POST', {});
    S.openFileScans.add(fid);
    toast(`Đã đưa ${r.added} hạng mục đặc thù vào dòng dự toán WBS ngoài gói → Giá mới: ${vnd(r.preview?.price_net)} (chưa VAT)`);
    await reload();
  }),
  addDetectedRef: run(async (el) => {
    const r = await api(`/api/projects/${pid()}/refs`, 'POST', { url: el.dataset.url });
    toast(r.survey_run_id ? `Đã thêm & bắt đầu quét ${el.dataset.url}` : `Đã thêm ${el.dataset.url}`);
    await reload();
  }),
  applyBrief: run(async () => { const r = await api(`/api/projects/${pid()}/brief-apply`, 'POST', { brief: document.getElementById('qBrief').value }); toast(r.found ? `Đã nhận ra ${r.found} tính năng từ mô tả` : 'Không nhận ra tính năng nào — hãy tick tay ở mục 2', !r.found); reload(); }),
  printQuick: (el) => { window.open(`/quote/project/${pid()}`, '_blank'); },
  gotoFeats: () => document.getElementById('qFeats')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
  toggleFeatView: () => { S.featView = S.featView === 'tier' ? 'cat' : 'tier'; renderQuick(); },
  copyQuote: run(async () => {
    const P = S.project; const p = P.project; const r = P.preview;
    const pkgCode = p.pricing.package_code || P.meta.auto_package || '';
    const Q = S.quick;
    const reqQty = (f) => { const rq = P.requirements.find((x) => x.feature === f && x.decision === 'include'); return rq?.quantity != null ? Number(rq.quantity) : null; };
    const dlQ = reqQty('DESIGN_LEVEL');
    const isEco = Q?.options ? Q.options.mode === 'economy' : !dlQ;
    const opt = Q?.options;
    const modeLabel = isEco ? 'Tiết kiệm (Giao diện dựng sẵn chuẩn SEO)' : `Thiết kế riêng may đo (mức M${dlQ || opt?.level || 2})`;
    const refUrl = P.refs[0]?.url || '';
    const nPages = reqQty('PAGES') ?? p.pricing?.volumes?.templates ?? 6;
    const nProds = reqQty('DATA_PRODUCTS') ?? p.pricing?.volumes?.products ?? 0;
    const nPosts = reqQty('DATA_POSTS') ?? p.pricing?.volumes?.posts ?? 0;
    const nGb = reqQty('HOSTING_STORAGE') ?? p.pricing?.volumes?.storage?.gb ?? 1;
    const lines = [
      `BÁO GIÁ THIẾT KẾ WEBSITE - MATBAO WS`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `• Dự án: ${p.name || ''}`,
      p.customer_name ? `• Khách hàng: ${p.customer_name}` : null,
      refUrl ? `• Web mẫu tham khảo: ${refUrl}` : null,
      `• Phương án: ${modeLabel}`,
      `• Gói đề xuất: ${pkgCode}${r.package_name ? ' – ' + r.package_name : ''}`,
      `• Quy mô dự tính: ${nPages} mẫu trang · ${nProds} sản phẩm · ${nPosts} bài viết · hosting ${nGb} GB`,
      `• Giá dịch vụ (chưa VAT): ${vnd(r.price_net)}`,
      `• Tổng thanh toán (gồm VAT ${r.vat_pct ?? 8}%): ${vnd(r.total_incl_vat)}`,
      (r.recurring || []).length ? `• Duy trì hằng năm: ${r.recurring.map((x) => `${vnd(x.amount)}/${x.period} (${x.title})`).join(', ')}` : null,
      `• Thời hạn báo giá: 30 ngày`,
      `━━━━━━━━━━━━━━━━━━━━━━━━━━━`,
      `Liên hệ Mắt Bão WS để được tư vấn & triển khai chi tiết!`
    ].filter(Boolean).join('\n');
    try {
      await navigator.clipboard.writeText(lines);
      toast('Đã sao chép báo giá! Bạn có thể dán (Ctrl+V) gửi ngay cho khách qua Zalo.');
    } catch {
      const ta = document.createElement('textarea');
      ta.value = lines; document.body.appendChild(ta); ta.select();
      document.execCommand('copy'); document.body.removeChild(ta);
      toast('Đã sao chép báo giá (gửi qua Zalo)!');
    }
  }),
  autoPkg: run(async () => { await savePricing({ package_code: null, package_price: null }); }),
  setBaseline: run(async () => { if (!confirm('Lấy các tính năng đang chọn làm giá gốc? Phần phát sinh sẽ tính lại từ 0.')) return; await api(`/api/projects/${pid()}/baseline`, 'POST', {}); toast('Đã đặt giá gốc mới'); reload(); }),
  saveProfile: run(async () => {
    const b = { rev: S.project.project.rev };
    document.querySelectorAll('[data-pf]').forEach((i) => { b[i.dataset.pf] = i.value; });
    await api(`/api/projects/${pid()}`, 'PUT', b); toast('Đã lưu'); reload();
  }),
  suggestBrief: run(async () => {
    const brief = document.querySelector('[data-pf=brief]').value;
    if (!brief.trim()) {
      S.briefSug = null;
      toast(S.project.refs.length
        ? 'Brief đang trống. Nhập yêu cầu của khách, hoặc sang tab "Khảo sát web mẫu" để phân tích web tham khảo.'
        : 'Brief đang trống — nhập yêu cầu của khách trước khi phân tích.', true);
      return;
    }
    S.briefSug = await api(`/api/projects/${pid()}/brief-suggest`, 'POST', { brief }); renderProject();
  }),
  applySuggest: run(async () => {
    const items = [...document.querySelectorAll('[data-sug]')].filter((c) => c.checked).map((c) => S.briefSug.items[Number(c.dataset.sug)]);
    for (const it of items) await api(`/api/projects/${pid()}/requirements`, 'POST', { feature: it.feature, quantity: it.quantity ?? undefined, acceptance: it.acceptance, notes: 'Từ brief: ' + it.evidence, decision: it.wanted ? 'pending' : 'exclude' });
    for (const q of S.briefSug.open_questions || []) await api(`/api/projects/${pid()}/questions`, 'POST', { text: q, blocking: false });
    for (const u of S.briefSug.unmapped || []) await api(`/api/projects/${pid()}/questions`, 'POST', { text: `Yêu cầu đặc thù cần làm rõ / bóc tách riêng: ${u.title}`, blocking: false });
    S.briefSug = null; toast(`Đã thêm ${items.length} yêu cầu`); location.hash = `#/p/${pid()}/reqs`;
  }),
  addRef: run(async () => { const r = await api(`/api/projects/${pid()}/refs`, 'POST', { url: val('newRef') }); toast(r.survey_run_id ? 'Đã thêm và bắt đầu khảo sát web này' : 'Đã thêm web tham khảo'); clearFields('newRef'); reload(); }),
  applyPlan: run(async (el) => {
    const p = S.quick?.budget_plan?.plans?.[Number(el.dataset.plan)];
    if (!p) return;
    await api(`/api/projects/${pid()}/apply-plan`, 'POST', p.apply);
    toast('Đã áp dụng phương án theo ngân sách'); await reload();
  }),
  useAutoPkg: run(async () => { await savePricing({ package_code: null, package_price: null }); }),
  designMode: run(async (el) => { await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: 'DESIGN_LEVEL', include: el.dataset.mode === 'match' }); await reload(); }),
  rescan: run(async (el) => { await api(`/api/projects/${pid()}/survey`, 'POST', { ref_id: Number(el.dataset.id) }); toast('Đang quét lại web mẫu (1–4 phút)'); reload(); }),
  surveyAll: run(async () => { const r = await api(`/api/projects/${pid()}/survey-all`, 'POST', {}); toast(`Đã bắt đầu khảo sát ${r.queued} web`); reload(); }),
  deepScan: run(async () => {
    const P = S.project; const url = P.project.pricing?.volumes?.url && P.refs.some((x) => x.url === P.project.pricing.volumes.url) ? P.project.pricing.volumes.url : P.refs[0]?.url;
    await api(`/api/projects/${pid()}/deep-scan`, 'POST', { url }); toast('Đang đếm toàn bộ web mẫu — vài phút đến vài chục phút tuỳ web'); reload();
  }),
  deepStop: run(async (el) => { await api(`/api/deep-scans/${el.dataset.id}/stop`, 'POST', {}); reload(); }),
  deepApply: run(async (el) => { await api(`/api/deep-scans/${el.dataset.id}/apply`, 'POST', {}); toast('Đã điền số đếm được vào các ô'); reload(); }),
  bulkDecide: run(async (el) => {
    const d = el.dataset.d;
    if (!confirm(d === 'include' ? 'Đánh dấu LÀM cho tất cả yêu cầu đang chờ / hỏi lại?' : 'Đánh dấu BỎ cho tất cả yêu cầu đang chờ / hỏi lại?')) return;
    const r = await api(`/api/projects/${pid()}/requirements/bulk-decision`, 'POST', { decision: d }); toast(`Đã cập nhật ${r.n} yêu cầu`); reload();
  }),
  delRef: run(async (el) => { if (confirm('Xóa web tham khảo?')) { await api(`/api/refs/${el.dataset.id}`, 'DELETE'); reload(); } }),
  survey: run(async (el) => { await api(`/api/projects/${pid()}/survey`, 'POST', { ref_id: Number(el.dataset.id), max_urls: Number(val('mx' + el.dataset.id)) }); toast('Đã đưa vào hàng đợi khảo sát'); reload(); }),
  addReq: run(async () => { await api(`/api/projects/${pid()}/requirements`, 'POST', { feature: val('nr_feature'), quantity: val('nr_qty') ? Number(val('nr_qty')) : undefined, acceptance: val('nr_acc') }); clearFields('nr_qty', 'nr_acc'); reload(); }),
  delReq: run(async (el) => { if (confirm('Xóa yêu cầu (kèm câu hỏi và dòng dự toán liên quan)?')) { await api(`/api/requirements/${el.dataset.id}`, 'DELETE'); reload(); } }),
  addQ: run(async () => { await api(`/api/projects/${pid()}/questions`, 'POST', { text: val('nq_text'), blocking: document.getElementById('nq_block').checked }); clearFields('nq_text'); reload(); }),
  genLines: run(async () => { if (S.project.lines.some((l) => l.source === 'auto') && !confirm('Sinh lại sẽ thay toàn bộ dòng tự động (dòng thêm tay được giữ). Tiếp tục?')) return; const r = await api(`/api/projects/${pid()}/estimate/generate`, 'POST', {}); toast(`Đã sinh ${r.lines} dòng`); reload(); }),
  addLine: run(async () => {
    const code = val('nl_code'); const it = S.meta.catalog.items.find((i) => i.code === code);
    await api(`/api/projects/${pid()}/lines`, 'POST', { code: code || null, title: val('nl_title') || it?.title, grp: it?.group || val('nl_grp'), role: it?.role || val('nl_role'), unit: it?.unit, qty: val('nl_qty'), o: val('nl_o') || it?.o, m: val('nl_m') || it?.m, p: val('nl_p') || it?.p, manual_reason: val('nl_reason') });
    clearFields('nl_title', 'nl_o', 'nl_m', 'nl_p', 'nl_reason');
    reload();
  }),
  delLine: run(async (el) => { const reason = prompt('Lý do xóa dòng?'); if (reason) { await api(`/api/lines/${el.dataset.id}`, 'DELETE'); reload(); } }),
  addRisk: run(async () => { await api(`/api/projects/${pid()}/risks`, 'POST', { title: 'Rủi ro mới', prob_pct: 20, impact: 1000000 }); reload(); }),
  delRisk: run(async (el) => { await api(`/api/risks/${el.dataset.id}`, 'DELETE'); reload(); }),
  addExt: run(async () => { await api(`/api/projects/${pid()}/external`, 'POST', { title: 'Chi phí mới', amount: 0 }); reload(); }),
  delExt: run(async (el) => { await api(`/api/external/${el.dataset.id}`, 'DELETE'); reload(); }),
  recommend: run(async () => { S.rec = await api(`/api/projects/${pid()}/recommend`); renderProject(); }),
  pickPkg: run(async (el) => {
    if (el.dataset.eco) await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: 'DESIGN_LEVEL', include: false });
    await savePricing({ mode: 'package', package_code: el.dataset.code, package_price: null });
  }),
  addCare: run(async () => {
    const c = S.meta.packages.lines.find((l) => l.id === 'WEB_CARE').packages.find((x) => x.code === val('careSel')); if (!c) return;
    await savePricing({ recurring: [...(S.project.project.pricing.recurring || []), { title: `${c.code} ${c.name} (Web Care)`, amount: c.price.min, period: 'tháng' }] });
  }),
  delRecurring: run(async (el) => { const r = [...(S.project.project.pricing.recurring || [])]; r.splice(Number(el.dataset.i), 1); await savePricing({ recurring: r }); }),
  newVersion: run(async () => { const r = await api(`/api/projects/${pid()}/versions`, 'POST', {}); toast(r.reused ? 'Dữ liệu không đổi — dùng lại phiên bản hiện có' : 'Đã tạo phiên bản'); await reload(); await ACT_viewVersion(r.id); }),
  viewVersion: run(async (el) => ACT_viewVersion(Number(el.dataset.id))),
  vAct: run(async (el) => {
    const a = el.dataset.a; let note;
    if (a === 'reject') { note = prompt('Lý do từ chối?'); if (!note) return; }
    if (a === 'approve') { note = prompt('Ghi chú duyệt (tùy chọn)') ?? ''; }
    await api(`/api/versions/${el.dataset.id}/${a}`, 'POST', { note }); toast('Đã cập nhật'); reload();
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
  cleanupAssets: run(async () => {
    const r = await api('/api/admin/cleanup', 'POST', { older_than_days: Number(val('cleanupDays') || 0) });
    toast(`Đã xóa ${r.removed} ảnh, giải phóng ${r.freed_mb} MB`); loadAssetStats();
  }),
  saveRc: run(async () => {
    const data = {}; document.querySelectorAll('[data-rc]').forEach((i) => { data[i.dataset.rc] = Number(i.value); });
    await api('/api/settings', 'POST', { kind: 'rate_card', version: val('rc_ver'), effective_from: val('rc_from'), note: val('rc_note'), data }); await loadMeta(); toast('Đã lưu đơn giá'); viewSettings();
  }),
  savePol: run(async () => {
    const data = { ...S.meta.policy.data }; document.querySelectorAll('[data-pol]').forEach((i) => { data[i.dataset.pol] = i.type === 'number' ? Number(i.value) : i.value; });
    await api('/api/settings', 'POST', { kind: 'policy', version: val('pol_ver'), effective_from: val('pol_from'), data }); await loadMeta(); toast('Đã lưu chính sách'); viewSettings();
  }),
};
async function ACT_viewVersion(id) {
  const v = await api(`/api/versions/${id}`);
  const prevMeta = S.project.versions.find((x) => x.version === v.version - 1);
  v.prev = prevMeta ? await api(`/api/versions/${prevMeta.id}`) : null;
  S.versionView = v; S.tab = 'versions'; renderProject();
}
function readActuals() {
  return [...document.querySelectorAll('#actTbl tbody tr')].map((tr) => Object.fromEntries([...tr.querySelectorAll('[data-a]')].map((i) => [i.dataset.a, i.value])));
}
async function savePricing(patch) {
  await api(`/api/projects/${pid()}`, 'PUT', { pricing: patch, rev: S.project.project.rev });
  S.rec = null; await reload();
}

document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (d?.dataset?.filescan) {
    const fid = Number(d.dataset.filescan);
    if (d.open) S.openFileScans.add(fid);
    else S.openFileScans.delete(fid);
  }
}, true);

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (el && ACT[el.dataset.act]) { e.preventDefault(); ACT[el.dataset.act](el); return; }
  // Cho phép bấm vào bất kỳ chỗ trống nào trong khung .upload-box để mở hộp thoại chọn file nhanh chóng
  const zone = e.target.closest?.('[data-dropzone]');
  if (zone && !e.target.closest('label, input, button, a')) {
    const dz = zone.dataset.dropzone;
    if (dz === 'home' && can('project.edit')) {
      openFilePicker({ kind: 'home' });
    } else if (dz && dz !== 'home' && can('requirement.edit')) {
      openFilePicker({
        kind: 'project',
        mode: dz,
        pid: pid(),
        replace: !!document.getElementById(`reqFileReplace_${dz}`)?.checked,
      });
    }
  }
});
// Enter trong ô tên miền = bấm nút
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.isComposing) return;
  const map = { np_domain: 'createProject', newRef: 'addRef' };
  const act = map[e.target.id];
  if (act) { e.preventDefault(); const btn = document.querySelector(`[data-act="${act}"]`); if (btn && !btn.disabled) ACT[act](btn); }
});
document.addEventListener('dragover', (e) => {
  const z = e.target.closest?.('[data-dropzone]');
  if (!z) return;
  e.preventDefault();
  z.classList.add('dragover');
});
document.addEventListener('dragleave', (e) => {
  const z = e.target.closest?.('[data-dropzone]');
  if (z && !z.contains(e.relatedTarget)) z.classList.remove('dragover');
});
document.addEventListener('drop', (e) => {
  const z = e.target.closest?.('[data-dropzone]');
  if (!z) return;
  e.preventDefault();
  z.classList.remove('dragover');
  const f = e.dataTransfer?.files?.[0];
  if (!f) return;
  if (z.dataset.dropzone === 'home') uploadHomeFile(f);
  else if (can('requirement.edit')) uploadProjectFile(f, z.dataset.dropzone);
});

document.addEventListener('input', (e) => {
  if (e.target?.id === 'featSearch') {
    S.featQuery = e.target.value;
    const pos = e.target.selectionStart;
    renderQuick();
    const el = document.getElementById('featSearch');
    if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(pos, pos); } catch { } }
  } else if (e.target?.id === 'projSearch') {
    S.projQuery = e.target.value;
    const pos = e.target.selectionStart;
    viewProjects(true);
    const el = document.getElementById('projSearch');
    if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(pos, pos); } catch { } }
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
    viewProjects(true);
    return;
  }
  if (t.dataset.projsel) {
    const id = Number(t.dataset.projsel);
    if (t.checked) S.projSelected.add(id); else S.projSelected.delete(id);
    viewProjects(true);
    return;
  }
  if ((t.tagName === 'INPUT' && !['checkbox', 'radio', 'file'].includes(t.type)) || t.tagName === 'TEXTAREA') t.defaultValue = t.value;
  try {
    if (t.dataset.fileline) {
      await api(`/api/projects/${pid()}/file-lines/${t.dataset.fileline}/toggle`, 'POST', { include: t.checked });
      await reload();
    } else if (t.dataset.measure) {
      await api(`/api/projects/${pid()}/measure`, 'POST', { key: t.dataset.measure, band: Number(t.value) });
      await reload();
    } else if ('qlevel' in t.dataset) {
      const lv = Number(t.value);
      await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: 'DESIGN_LEVEL', include: lv > 0, quantity: lv > 0 ? lv : null });
      await reload();
    } else if (t.dataset.qfeat) {
      await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: t.dataset.qfeat, include: t.checked });
      await reload();
    } else if (t.dataset.fqty) {
      const q = Math.max(1, Number(t.value || 1));
      await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: t.dataset.fqty, include: true, quantity: q });
      await reload();
    } else if ('qsitemap' in t.dataset) {
      // chọn cấp bố cục S → số mẫu trang = sức chứa của cấp đó
      const cap = S.meta.catalog.sitemap_capacity?.[t.value];
      if (cap) { await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: 'PAGES', include: true, quantity: cap }); await reload(); }
    } else if (t.dataset.qqty) {
      const q = t.value === '' ? 0 : Number(t.value);
      await api(`/api/projects/${pid()}/quick-feature`, 'POST', { feature: t.dataset.qqty, include: q > 0, quantity: q > 0 ? q : null });
      await reload();
    } else if (t.dataset.qinfo) {
      const val = t.dataset.qinfo === 'budget' ? parseMoney(t.value) : t.value;
      if (t.dataset.qinfo === 'budget' && t.value.trim() && val == null) { toast('Ngân sách không hợp lệ — ví dụ: 10tr, 7,5 triệu, 10.000.000', true); return; }
      await api(`/api/projects/${pid()}`, 'PUT', { [t.dataset.qinfo]: val });
      await reload();
    } else if (t.dataset.rq) {
      await api(`/api/requirements/${t.dataset.rq}`, 'PUT', { [t.dataset.k]: t.dataset.k === 'quantity' ? (t.value === '' ? null : Number(t.value)) : t.value });
      await reload();
    } else if (t.dataset.q) {
      await api(`/api/questions/${t.dataset.q}`, 'PUT', { [t.dataset.k]: t.type === 'checkbox' ? t.checked : t.value });
      await reload();
    } else if (t.dataset.ln) {
      const v = t.type === 'checkbox' ? (t.checked ? 1 : 0) : t.value;
      const reason = prompt('Lý do điều chỉnh (bắt buộc, lưu vào lịch sử)?');
      if (!reason) { await reload(); return; }
      await api(`/api/lines/${t.dataset.ln}`, 'PUT', { [t.dataset.k]: t.dataset.k === 'billing_override' ? v || null : v, reason });
      await reload();
    } else if (t.dataset.rk || t.dataset.ex) {
      const id = t.dataset.rk || t.dataset.ex; const route = t.dataset.rk ? 'risks' : 'external';
      await api(`/api/${route}/${id}`, 'PUT', { [t.dataset.k]: t.type === 'checkbox' ? (t.checked ? 1 : 0) : t.type === 'number' ? Number(t.value) : t.value });
      await reload();
    } else if (t.dataset.pr) {
      const k = t.dataset.pr; let v = t.type === 'number' ? (t.value === '' ? null : Number(t.value)) : t.value;
      if (k.startsWith('risk_override.')) { const ro = { ...(S.project.project.pricing.risk_override || {}) }; ro[k.split('.')[1]] = v; await savePricing({ risk_override: ro }); }
      else await savePricing({ [k]: v });
    } else if (t.dataset.refnote) {
      await api(`/api/refs/${t.dataset.refnote}`, 'PUT', { learn_notes: t.value }); toast('Đã lưu ghi chú');
    }
  } catch (err) { toast(err.message, true); reload(); }
});

boot().catch((e) => { $app.innerHTML = `<p class="checks"><span class="error">${esc(e.message)}</span></p>`; });
