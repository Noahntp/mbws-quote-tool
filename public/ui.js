// Hệ thống component tái sử dụng & bộ icon Lucide đồng nhất cho Mắt Bão WS Quotation System.
// Không phụ thuộc thư viện ngoài — giữ nguyên kiến trúc ES Modules thuần của dự án.

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[c]));

// ---------- Bộ Icon SVG (Lucide-style, stroke-width: 1.75) ----------
const svg = (body, cls = 'ico', vb = '0 0 24 24') =>
  `<svg class="${cls}" viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICONS = {
  tag: svg('<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><circle cx="7.5" cy="7.5" r="1.2" fill="currentColor" stroke="none"/>'),
  bolt: '<svg class="ico" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L4.5 13.5h6L9.5 22 19.5 10h-6L13 2z"/></svg>',
  link: svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>', 'field-ico'),
  linkInline: svg('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
  search: svg('<circle cx="11" cy="11" r="7.5"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>'),
  searchField: svg('<circle cx="11" cy="11" r="7.5"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>', 'search-ico'),
  upload: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>'),
  chevDown: svg('<polyline points="6 9 12 15 18 9"/>', 'chev-ico'),
  chevRight: svg('<polyline points="9 18 15 12 9 6"/>'),
  arrowLeft: svg('<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>'),
  arrowRight: svg('<line x1="5" y1="12" x2="19" y2="12"/><polyline points="12 5 19 12 12 19"/>'),
  layers: svg('<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>'),
  doc: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>'),
  eyeOff: svg('<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/><path d="M14.12 14.12a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/>'),
  eye: svg('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'),
  trash: svg('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'),
  printer: svg('<polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/>'),
  copy: svg('<rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
  more: svg('<circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none"/><circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none"/>'),
  layout: svg('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>'),
  compass: svg('<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>'),
  cube: svg('<path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/>'),
  sliders: svg('<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>'),
  receipt: svg('<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1z"/><line x1="8" y1="7" x2="16" y2="7"/><line x1="8" y1="11" x2="16" y2="11"/><line x1="8" y1="15" x2="12" y2="15"/>'),
  checkCircle: svg('<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>'),
  check: svg('<polyline points="20 6 9 17 4 12"/>'),
  clock: svg('<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>'),
  alert: svg('<path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>'),
  info: svg('<circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/>'),
  x: svg('<line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>'),
  refresh: svg('<polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/>'),
  globe: svg('<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>'),
  shield: svg('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>'),
  cart: svg('<circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/>'),
  palette: svg('<circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>'),
  message: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
  cpu: svg('<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><line x1="9" y1="1" x2="9" y2="4"/><line x1="15" y1="1" x2="15" y2="4"/><line x1="9" y1="20" x2="9" y2="23"/><line x1="15" y1="20" x2="15" y2="23"/><line x1="20" y1="9" x2="23" y2="9"/><line x1="20" y1="14" x2="23" y2="14"/><line x1="1" y1="9" x2="4" y2="9"/><line x1="1" y1="14" x2="4" y2="14"/>'),
  plus: svg('<line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>'),
  paperclip: svg('<path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/>'),
  externalLink: svg('<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>'),
  helpCircle: svg('<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><line x1="12" y1="17" x2="12.01" y2="17"/>'),
  download: svg('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/>'),
  user: svg('<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
  sparkles: svg('<path d="M12 3l1.9 5.8L20 10.5l-5.2 2.4L13 19l-2.2-5.9L5 11l5.1-2.1L12 3z"/>'),
  fileCheck: svg('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><polyline points="9 15 11 17 15 13"/>'),
  save: svg('<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/>'),
  menu: svg('<line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="18" x2="21" y2="18"/>'),
  phone: svg('<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/>'),
  edit: svg('<path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/>'),
  send: svg('<line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/>'),
  building: svg('<rect x="4" y="2" width="16" height="20" rx="2"/><line x1="9" y1="6" x2="9.01" y2="6"/><line x1="15" y1="6" x2="15.01" y2="6"/><line x1="9" y1="10" x2="9.01" y2="10"/><line x1="15" y1="10" x2="15.01" y2="10"/><line x1="9" y1="14" x2="9.01" y2="14"/><line x1="15" y1="14" x2="15.01" y2="14"/><path d="M9 22v-4h6v4"/>'),
  calendar: svg('<rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'),
  listCheck: svg('<line x1="10" y1="6" x2="21" y2="6"/><line x1="10" y1="12" x2="21" y2="12"/><line x1="10" y1="18" x2="21" y2="18"/><polyline points="3 6 4 7 6 5"/><polyline points="3 12 4 13 6 11"/><polyline points="3 18 4 19 6 17"/>'),
};

// ---------- Reusable Presentation Components ----------
export const StatusBadge = (text, tone = '', { dot = false, title = '' } = {}) =>
  `<span class="chip ${dot ? 'has-dot ' : ''}${tone}"${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</span>`;

export const Breadcrumb = (items) => `
  <nav class="ws-breadcrumb" aria-label="Đường dẫn">
    ${items.map((it, i) => (
      i < items.length - 1
        ? `<a href="${esc(it.href || '#/')}">${esc(it.label)}</a><span class="ws-bc-sep" aria-hidden="true">${ICONS.chevRight}</span>`
        : `<span class="ws-bc-cur" aria-current="page">${esc(it.label)}</span>`
    )).join('')}
  </nav>`;

export const SectionHeader = ({ title, subtitle = '', badge = '', actions = '' }) => `
  <div class="ds-sec-head">
    <div class="ds-sec-head-text">
      <div class="ds-sec-title-row">
        <h2 class="ds-sec-title">${esc(title)}</h2>
        ${badge}
      </div>
      ${subtitle ? `<p class="ds-sec-sub">${esc(subtitle)}</p>` : ''}
    </div>
    ${actions ? `<div class="ds-sec-actions">${actions}</div>` : ''}
  </div>`;

export const SummaryCard = ({ label, value, hint = '', tone = '', icon = '', act = '' }) => `
  <div class="ds-metric ${tone}${act ? ' is-clickable' : ''}" ${act}>
    <div class="ds-metric-top">
      <span class="ds-metric-label">${esc(label)}</span>
      ${icon ? `<span class="ds-metric-ico">${icon}</span>` : ''}
    </div>
    <div class="ds-metric-val">${value}</div>
    ${hint ? `<div class="ds-metric-hint">${hint}</div>` : ''}
  </div>`;

export const EmptyState = ({ icon = ICONS.info, title, desc = '', action = '' }) => `
  <div class="ds-empty">
    <div class="ds-empty-ico">${icon}</div>
    <div class="ds-empty-title">${esc(title)}</div>
    ${desc ? `<p class="ds-empty-desc">${esc(desc)}</p>` : ''}
    ${action ? `<div class="ds-empty-act">${action}</div>` : ''}
  </div>`;

export const ErrorState = ({ title, message, actions = '' }) => `
  <div class="ds-error-card" role="alert">
    <div class="ds-error-ico">${ICONS.alert}</div>
    <div>
      <h2 class="ds-error-title">${esc(title)}</h2>
      <p class="ds-error-msg">${esc(message)}</p>
      ${actions ? `<div class="ds-error-act">${actions}</div>` : ''}
    </div>
  </div>`;

export const LoadingSkeleton = () => `
  <div class="ds-skel-page" aria-busy="true" aria-label="Đang tải hồ sơ báo giá">
    <div class="ds-skel-head">
      <div class="ds-skel ds-skel-sm" style="width:180px"></div>
      <div class="ds-skel ds-skel-lg" style="width:360px;margin-top:10px"></div>
      <div class="ds-skel ds-skel-sm" style="width:280px;margin-top:8px"></div>
    </div>
    <div class="ds-skel-tabs">
      <div class="ds-skel" style="width:110px;height:34px"></div>
      <div class="ds-skel" style="width:140px;height:34px"></div>
      <div class="ds-skel" style="width:120px;height:34px"></div>
      <div class="ds-skel" style="width:150px;height:34px"></div>
      <div class="ds-skel" style="width:130px;height:34px"></div>
    </div>
    <div class="ds-skel-grid">
      <div>
        <div class="ds-skel-kpis">
          <div class="ds-skel" style="height:86px"></div>
          <div class="ds-skel" style="height:86px"></div>
          <div class="ds-skel" style="height:86px"></div>
          <div class="ds-skel" style="height:86px"></div>
        </div>
        <div class="ds-skel" style="height:220px;margin-top:16px"></div>
        <div class="ds-skel" style="height:180px;margin-top:16px"></div>
      </div>
      <div class="ds-skel" style="height:420px"></div>
    </div>
  </div>`;

export const DropdownMenu = ({ id, label = 'Thao tác khác', text = '', items = [] }) => {
  const visible = items.filter(Boolean);
  if (!visible.length) return '';
  return `
    <div class="ds-dropdown" data-dropdown="${esc(id)}">
      ${text
        ? `<button type="button" class="secondary" data-dd-toggle="${esc(id)}" aria-haspopup="menu" aria-expanded="false"><span>${esc(text)}</span>${ICONS.chevDown}</button>`
        : `<button type="button" class="btn-icon-ghost" data-dd-toggle="${esc(id)}" aria-haspopup="menu" aria-expanded="false" aria-label="${esc(label)}" title="${esc(label)}">${ICONS.more}</button>`}
      <div class="ds-dropdown-menu" role="menu" hidden>
        ${visible.map((it) => {
          if (it.divider) return '<div class="ds-dd-sep" role="separator"></div>';
          return `<button type="button" class="ds-dd-item${it.danger ? ' danger' : ''}" role="menuitem" ${it.attrs || ''}${it.disabled ? ' disabled' : ''}>
            ${it.icon || ''}<span>${esc(it.label)}</span>
          </button>`;
        }).join('')}
      </div>
    </div>`;
};

export const Accordion = ({ id, title, subtitle = '', icon = '', badge = '', open = false, body = '' }) => `
  <section class="ds-acc ${open ? 'is-open' : ''}" data-acc="${esc(id)}">
    <button type="button" class="ds-acc-head" data-acc-toggle="${esc(id)}" aria-expanded="${open ? 'true' : 'false'}">
      <div class="ds-acc-left">
        ${icon ? `<span class="ds-acc-ico">${icon}</span>` : ''}
        <div class="ds-acc-titles">
          <div class="ds-acc-title">${esc(title)}</div>
          ${subtitle ? `<div class="ds-acc-sub">${esc(subtitle)}</div>` : ''}
        </div>
      </div>
      <div class="ds-acc-right">
        ${badge}
        <span class="ds-acc-chev">${ICONS.chevDown}</span>
      </div>
    </button>
    <div class="ds-acc-body" ${open ? '' : 'hidden'}>${body}</div>
  </section>`;

// ---------- Drawer & Modal Overlays (Accessible, Focus Managed) ----------
let lastFocusEl = null;
let activeModalResolver = null;

function ensureRoots() {
  let d = document.getElementById('drawerRoot');
  if (!d) { d = document.createElement('div'); d.id = 'drawerRoot'; document.body.append(d); }
  let m = document.getElementById('modalRoot');
  if (!m) { m = document.createElement('div'); m.id = 'modalRoot'; document.body.append(m); }
  return { drawerRoot: d, modalRoot: m };
}

export function openDrawer({ title, subtitle = '', bodyHtml = '', footerHtml = '', width = '560px' }) {
  const { drawerRoot } = ensureRoots();
  lastFocusEl = document.activeElement;
  drawerRoot.innerHTML = `
    <div class="ds-backdrop" data-close-drawer></div>
    <aside class="ds-drawer" role="dialog" aria-modal="true" aria-label="${esc(title)}" style="--drawer-w:${esc(width)}">
      <div class="ds-drawer-head">
        <div class="ds-drawer-titles">
          <h3 class="ds-drawer-title">${esc(title)}</h3>
          ${subtitle ? `<div class="ds-drawer-sub">${esc(subtitle)}</div>` : ''}
        </div>
        <button type="button" class="btn-icon-ghost" data-close-drawer aria-label="Đóng ngăn chi tiết">${ICONS.x}</button>
      </div>
      <div class="ds-drawer-body">${bodyHtml}</div>
      ${footerHtml ? `<div class="ds-drawer-foot">${footerHtml}</div>` : ''}
    </aside>`;
  document.body.classList.add('has-overlay');
  requestAnimationFrame(() => {
    drawerRoot.querySelector('.ds-drawer')?.classList.add('open');
    drawerRoot.querySelector('.ds-backdrop')?.classList.add('open');
    drawerRoot.querySelector('[data-close-drawer]')?.focus?.();
  });
}

export function closeDrawer() {
  const root = document.getElementById('drawerRoot');
  if (!root || !root.innerHTML) return;
  root.innerHTML = '';
  if (!document.getElementById('modalRoot')?.innerHTML) document.body.classList.remove('has-overlay');
  try { lastFocusEl?.focus?.({ preventScroll: true }); } catch {}
}

export function openConfirmModal({ title, message, confirmText = 'Xác nhận', cancelText = 'Hủy', danger = false }) {
  return new Promise((resolve) => {
    const { modalRoot } = ensureRoots();
    lastFocusEl = document.activeElement;
    activeModalResolver = resolve;
    modalRoot.innerHTML = `
      <div class="ds-backdrop open" data-modal-cancel></div>
      <div class="ds-modal" role="alertdialog" aria-modal="true" aria-labelledby="dsModalTitle">
        <div class="ds-modal-head">
          <span class="ds-modal-ico ${danger ? 'danger' : ''}">${danger ? ICONS.alert : ICONS.helpCircle}</span>
          <h3 id="dsModalTitle" class="ds-modal-title">${esc(title)}</h3>
        </div>
        <div class="ds-modal-body">${esc(message).replace(/\n/g, '<br>')}</div>
        <div class="ds-modal-foot">
          <button type="button" class="secondary" data-modal-cancel>${esc(cancelText)}</button>
          <button type="button" class="${danger ? 'btn-danger' : 'primary'}" data-modal-ok>${esc(confirmText)}</button>
        </div>
      </div>`;
    document.body.classList.add('has-overlay');
    requestAnimationFrame(() => modalRoot.querySelector('[data-modal-ok]')?.focus?.());
  });
}

export function openPromptModal({ title, message = '', placeholder = '', defaultValue = '', required = false, confirmText = 'Lưu', cancelText = 'Hủy' }) {
  return new Promise((resolve) => {
    const { modalRoot } = ensureRoots();
    lastFocusEl = document.activeElement;
    activeModalResolver = resolve;
    modalRoot.innerHTML = `
      <div class="ds-backdrop open" data-modal-cancel></div>
      <div class="ds-modal" role="dialog" aria-modal="true" aria-labelledby="dsModalTitle">
        <div class="ds-modal-head">
          <h3 id="dsModalTitle" class="ds-modal-title">${esc(title)}</h3>
          <button type="button" class="btn-icon-ghost" data-modal-cancel aria-label="Đóng">${ICONS.x}</button>
        </div>
        <form id="dsPromptForm" class="ds-modal-form">
          ${message ? `<p class="ds-modal-body">${esc(message)}</p>` : ''}
          <input id="dsPromptInput" type="text" class="w" value="${esc(defaultValue)}" placeholder="${esc(placeholder)}" ${required ? 'required' : ''}>
          <div class="ds-modal-foot">
            <button type="button" class="secondary" data-modal-cancel>${esc(cancelText)}</button>
            <button type="submit" class="primary">${esc(confirmText)}</button>
          </div>
        </form>
      </div>`;
    document.body.classList.add('has-overlay');
    requestAnimationFrame(() => {
      const inp = document.getElementById('dsPromptInput');
      inp?.focus?.();
      inp?.select?.();
    });
  });
}

function closeModal(val) {
  const root = document.getElementById('modalRoot');
  if (!root || !root.innerHTML) return;
  const r = activeModalResolver;
  activeModalResolver = null;
  root.innerHTML = '';
  if (!document.getElementById('drawerRoot')?.innerHTML) document.body.classList.remove('has-overlay');
  try { lastFocusEl?.focus?.({ preventScroll: true }); } catch {}
  if (r) r(val);
}

export function closeAllDropdowns(exceptId = null) {
  document.querySelectorAll('.ds-dropdown').forEach((dd) => {
    if (exceptId && dd.dataset.dropdown === exceptId) return;
    dd.classList.remove('open');
    dd.querySelector('.ds-dropdown-menu')?.setAttribute('hidden', '');
    dd.querySelector('[data-dd-toggle]')?.setAttribute('aria-expanded', 'false');
  });
}

export function initUiInteractions({ onAccordionToggle } = {}) {
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('[data-close-drawer]')) { closeDrawer(); return; }
    if (e.target.closest?.('[data-modal-cancel]')) { closeModal(null); return; }
    if (e.target.closest?.('[data-modal-ok]')) { closeModal(true); return; }

    const ddBtn = e.target.closest?.('[data-dd-toggle]');
    if (ddBtn) {
      e.preventDefault();
      e.stopPropagation();
      const id = ddBtn.dataset.ddToggle;
      const dd = ddBtn.closest('.ds-dropdown');
      const menu = dd?.querySelector('.ds-dropdown-menu');
      const willOpen = menu?.hasAttribute('hidden');
      closeAllDropdowns(id);
      if (willOpen) {
        dd?.classList.add('open');
        menu?.removeAttribute('hidden');
        ddBtn.setAttribute('aria-expanded', 'true');
      } else {
        dd?.classList.remove('open');
        menu?.setAttribute('hidden', '');
        ddBtn.setAttribute('aria-expanded', 'false');
      }
      return;
    }

    if (e.target.closest?.('.ds-dd-item')) {
      closeAllDropdowns();
      return;
    }

    if (!e.target.closest?.('.ds-dropdown')) {
      closeAllDropdowns();
    }

    const accBtn = e.target.closest?.('[data-acc-toggle]');
    if (accBtn) {
      e.preventDefault();
      const id = accBtn.dataset.accToggle;
      const sec = accBtn.closest('.ds-acc');
      const body = sec?.querySelector('.ds-acc-body');
      const willOpen = body?.hasAttribute('hidden');
      if (willOpen) {
        sec?.classList.add('is-open');
        body?.removeAttribute('hidden');
        accBtn.setAttribute('aria-expanded', 'true');
      } else {
        sec?.classList.remove('is-open');
        body?.setAttribute('hidden', '');
        accBtn.setAttribute('aria-expanded', 'false');
      }
      onAccordionToggle?.(id, !!willOpen);
    }
  });

  document.addEventListener('submit', (e) => {
    if (e.target?.id === 'dsPromptForm') {
      e.preventDefault();
      const val = document.getElementById('dsPromptInput')?.value ?? '';
      closeModal(val);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (document.getElementById('modalRoot')?.innerHTML) { closeModal(null); return; }
      if (document.getElementById('drawerRoot')?.innerHTML) { closeDrawer(); return; }
      closeAllDropdowns();
    }
  });
}
