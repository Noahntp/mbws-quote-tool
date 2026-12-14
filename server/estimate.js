// Từ yêu cầu đã chốt → dòng dự toán (WBS); đối chiếu bảng tiêu chí gói matbao.ws để biết
// phần nào nằm trong gói (không tính lại) và phần nào phải tính thêm.
import { computeQuote } from './pricing.js';

export function itemByCode(catalog, code) { return catalog.items.find((i) => i.code === code); }
export function featureByCode(catalog, code) { return catalog.features.find((f) => f.code === code); }

/** Tạo dòng tự động: các đầu việc nền + đầu việc theo từng yêu cầu được chọn làm. */
export function buildAutoLines(catalog, requirements) {
  const out = [];
  for (const code of catalog.base_items) {
    const it = itemByCode(catalog, code);
    out.push(lineFrom(it, 1, { feature: null, requirement_id: null }));
  }
  for (const r of requirements) {
    if (r.decision !== 'include') continue;
    const f = featureByCode(catalog, r.feature);
    if (!f) continue;
    const q = Number(r.quantity ?? f.default_qty ?? 1);
    for (const spec of f.items) {
      const it = itemByCode(catalog, spec.code);
      if (!it) continue;
      const qty = Math.max(1, Math.ceil(q / (spec.per || 1)));
      out.push(lineFrom(it, qty, { feature: f.code, requirement_id: r.id, requirement_code: r.code }));
    }
  }
  return out;
}

function lineFrom(it, qty, extra) {
  return { code: it.code, title: it.title, group: it.group, role: it.role, unit: it.unit, qty, o: it.o, m: it.m, p: it.p, source: 'auto', ...extra };
}

// ---------- Đọc bảng tiêu chí gói ----------
export function packageList(packagesData) {
  const out = [];
  for (const line of packagesData.lines) {
    if (!['WEB_ZERO', 'WEB_HERO'].includes(line.id)) continue;
    for (const p of line.packages) out.push({ line, pkg: p });
  }
  return out;
}

export function findPackage(packagesData, code) {
  for (const line of packagesData.lines) {
    const p = line.packages.find((x) => x.code === code);
    if (p) return { line, pkg: p };
  }
  return null;
}

// So khớp tên tiêu chí bỏ qua dấu cách & hoa/thường: bảng ZERO ghi "tin tức / Blog", bảng HERO ghi "tin tức/Blog"
const normTitle = (s) => String(s).toLowerCase().normalize('NFC').replace(/\s+/g, '');
function criterionValue(ctx, title) {
  const t = normTitle(title);
  const c = ctx.line.criteria.find((c) => normTitle(c.title).startsWith(t));
  if (!c) return undefined;
  return ctx.pkg.features?.[c.no] ?? undefined;
}
const maxNumber = (v) => {
  if (!v) return null;
  const nums = String(v).match(/\d[\d.]*/g);
  if (!nums) return null;
  const n = Math.max(...nums.map((s) => Number(s.replace(/\./g, ''))));
  return /\+/.test(v) ? Infinity : n;
};
// "0.5 GB", "4,5 GB" → số GB (dấu chấm/phẩy là phần thập phân, khác maxNumber); "Theo dự án" → null
export const gbOf = (v) => { const m = String(v ?? '').match(/(\d+(?:[.,]\d+)?)\s*GB/i); return m ? Number(m[1].replace(',', '.')) : null; };
const levelOf = (v) => { const m = String(v || '').match(/[MS](\d)/); return m ? Number(m[1]) : null; };

/** Mức may đo M1–M8 của gói (theo bảng tiêu chí matbao.ws). */
export function packageDesignLevel(ctx) { return levelOf(criterionValue(ctx, 'Giao diện thiết kế theo yêu cầu')); }

// Gói tối thiểu của từng mức giao diện M / bố cục S trên công cụ "Gói web phù hợp" của matbao.ws (minCode)
const LEVEL_MIN_CODE = { 1: 'ZERO 1', 2: 'ZERO 3', 3: 'ZERO 6', 4: 'HERO 4', 5: 'HERO 5', 6: 'HERO 6', 7: 'HERO 7', 8: 'HERO 8' };
const unitsCap = (pkg) => maxNumber(pkg.news_units); // "130 đơn vị tin" → 130, "7.500+ đơn vị tin" → không giới hạn

/**
 * Gói tối thiểu theo đúng cách chọn gói của matbao.ws: gói đủ tổng đơn vị tin (sản phẩm + bài viết), rồi nâng lên gói tối thiểu
 * của mức giao diện M, bố cục S (theo số mẫu trang) và dung lượng hosting. Trả về { index, code, note } hoặc null khi chưa có số nào.
 */
export function matbaoMinPackage(catalog, packagesData, requirements) {
  const list = packageList(packagesData);
  const qty = (f) => { const r = (requirements || []).find((x) => x.feature === f && x.decision === 'include'); return r ? Number(r.quantity) || 0 : 0; };
  const fmt = (n) => Number(n).toLocaleString('vi-VN');
  let best = null;
  const need = (i, why) => { if (i >= 0 && (!best || i > best.index)) best = { index: i, code: list[i].pkg.code, why }; };
  const at = (code) => list.findIndex((c) => c.pkg.code === code);
  const units = qty('DATA_PRODUCTS') + qty('DATA_POSTS');
  if (units > 0) {
    const i = list.findIndex((c) => (unitsCap(c.pkg) ?? 0) >= units);
    need(i >= 0 ? i : list.length - 1, `tổng ${fmt(units)} đơn vị tin (${fmt(qty('DATA_PRODUCTS'))} SP + ${fmt(qty('DATA_POSTS'))} bài viết)`);
  }
  const m = qty('DESIGN_LEVEL');
  if (LEVEL_MIN_CODE[m]) need(at(LEVEL_MIN_CODE[m]), `giao diện M${m}`);
  const pages = qty('PAGES');
  if (pages > 0) {
    const caps = Object.entries(catalog.sitemap_capacity || {}).map(([s, c]) => [Number(s), Number(c)]).sort((a, b) => a[0] - b[0]);
    const s = (caps.find(([, c]) => c >= pages) || caps[caps.length - 1])?.[0];
    if (LEVEL_MIN_CODE[s]) need(at(LEVEL_MIN_CODE[s]), `bố cục S${s} (~${fmt(pages)} mẫu trang)`);
  }
  const gb = qty('HOSTING_STORAGE');
  if (gb > 0) {
    const i = list.findIndex((c) => (Number(c.pkg.hosting_gb) || gbOf(c.pkg.hosting) || 0) >= gb);
    need(i >= 0 ? i : list.length - 1, `hosting ${fmt(gb)} GB`);
  }
  return best && { ...best, note: `Theo cách chọn gói của matbao.ws: ${best.why} → cần tối thiểu gói ${best.code}` };
}

/**
 * Giá gói. Gói có khoảng giá (12/2026: HERO 6: 21–40 tr, HERO 7: 42–60 tr, HERO 8: 63–80 tr) được đặt theo độ phức tạp
 * của web mẫu (gói từ mức may đo cần trở lên): fraction 0 → giá thấp nhất, 1 → cao nhất. Enterprise → giá cao nhất của HERO 8.
 * hint = { level, fraction, enterprise } (từ đánh giá độ phức tạp), không có → giá thấp nhất.
 */
export function packagePrice(ctx, hint) {
  const { min, max } = ctx.pkg.price;
  if (!hint || min === max) return min;
  const lv = packageDesignLevel(ctx);
  if (hint.enterprise && lv === 8) return max;
  if (lv == null || lv < hint.level) return min; // gói thấp hơn mức cần (thường đã bị loại)
  // gói đúng mức hoặc phải nâng lên gói cao hơn (vì tính năng): giữ cùng vị trí trong khoảng giá → nâng gói luôn có chi phí
  return Math.round((min + (max - min) * Math.max(0, Math.min(1, hint.fraction || 0))) / 500000) * 500000;
}

/** Gói có bao phủ một yêu cầu không? Trả về {status: 'included'|'paid_addon'|'capacity'|'not_included', ...} */
export function coverage(catalog, packagesData, ctx, feature, qty, opts = {}) {
  const addons = packagesData.addons || [];
  if (feature.capacity === 'design_level') {
    // Mức giao diện M của gói theo bảng tiêu chí matbao.ws (ZERO 1–2: M1, ZERO 3–5: M2, ZERO 6–8 & HERO 1–3: M3, HERO 4–8: M4–M8)
    // — trùng bảng "M → gói tối thiểu" của công cụ Gói web phù hợp trên matbao.ws, nên dòng ZERO được chọn khi M ≤ M3.
    const lv = levelOf(criterionValue(ctx, 'Giao diện thiết kế theo yêu cầu'));
    return lv != null && qty <= lv ? { status: 'included', note: `May đo M${lv}` } : { status: 'not_included', hard: true, note: `Gói chỉ đến M${lv ?? '?'}, yêu cầu M${qty}` };
  }
  if (feature.capacity === 'sitemap') {
    const lv = levelOf(criterionValue(ctx, 'Bố cục trang web'));
    const cap = catalog.sitemap_capacity[String(lv)] ?? 0;
    if (qty <= cap) return { status: 'included', capacity: cap, note: `Sitemap S${lv} (~${cap} mẫu trang)` };
    // Vượt sức chứa: mỗi mẫu trang thêm tính theo đơn giá mẫu trang CỦA CHÍNH GÓI (giá gói ÷ số mẫu trang) — dễ giải thích,
    // không bao giờ để 1 mẫu trang đắt hơn cả gói (trước đây tính theo giờ công đầy đủ ~4,7 tr/mẫu).
    const over = qty - cap;
    // matbao.ws bán theo cấp bố cục (S1–S8): chỉ cho thêm 1 mẫu trang lẻ; cần nhiều hơn phải lên gói đúng cấp
    const allowed = 1;
    const maxCap = Math.max(0, ...packageList(packagesData).map((c) => catalog.sitemap_capacity[String(levelOf(criterionValue(c, 'Bố cục trang web')))] ?? 0));
    if (over > allowed && qty <= maxCap) return { status: 'not_included', hard: true, capacity: cap, note: `Sitemap S${lv} ~${cap} mẫu trang, cần ${qty} — vượt quá nhiều, cần gói lớn hơn` };
    const unit = Math.max(100000, Math.round(ctx.pkg.price.min / Math.max(cap, 1) / 100000) * 100000);
    return { status: 'capacity', capacity: cap, over, addons: [{ code: 'ADD_TEMPLATE', name: `Thêm mẫu trang ngoài sức chứa gói ${ctx.pkg.code}`, qty: over, unit_price: unit, recurring: null }],
      note: `Sitemap S${lv} ~${cap} mẫu trang, vượt ${over} → ${over} × ${unit.toLocaleString('vi-VN')} ₫ (giá gói ÷ ${cap} mẫu trang)` };
  }
  if (feature.capacity === 'hosting') {
    // Gói ZERO/HERO 1–5 ghi rõ GB; HERO 6–8 "Theo dự án" → mốc GB của matbao.ws (hosting_gb: 10 / 15 / 20 GB);
    // dữ liệu gói cũ chưa có mốc → tính như mức cao nhất có niêm yết. Phần vượt mua thêm.
    const listed = gbOf(ctx.pkg.hosting);
    const project = listed == null && Number(ctx.pkg.hosting_gb) > 0 ? Number(ctx.pkg.hosting_gb) : null;
    const cap = listed ?? project ?? Math.max(0, ...packageList(packagesData).map((c) => gbOf(c.pkg.hosting) ?? 0));
    const capNote = listed != null ? `Gói gồm ${cap} GB hosting` : `Hosting "${ctx.pkg.hosting || 'theo dự án'}" — tính ${project != null ? '' : 'như '}${cap} GB${project != null ? ' (mốc của matbao.ws)' : ''}`;
    if (qty <= cap) return { status: 'included', capacity: cap, note: capNote };
    const ad = addons.find((a) => a.code === 'ADD_HOSTING_1GB');
    const n = Math.ceil(qty - cap - 1e-9);
    if (!ad) return { status: 'not_included', capacity: cap, note: `${capNote}, cần ${qty} GB — chưa có giá mua thêm dung lượng` };
    return { status: 'paid_addon', capacity: cap, addons: [{ code: ad.code, name: ad.name, qty: n, unit_price: ad.price, recurring: ad.recurring }], note: `${capNote}, cần ${qty} GB → mua thêm ${n} GB` };
  }
  if (feature.capacity === 'products' || feature.capacity === 'posts') {
    // matbao.ws: sản phẩm + bài viết dùng chung hạn mức "đơn vị tin" của gói (vd ZERO 6: 580) → tổng còn trong hạn mức thì không mua thêm
    const uCap = unitsCap(ctx.pkg);
    if (opts.units > 0 && uCap != null && opts.units <= uCap) {
      return { status: 'included', capacity: uCap, note: `Gói gồm ${uCap === Infinity ? 'không giới hạn' : uCap.toLocaleString('vi-VN')} đơn vị tin (SP + bài viết), cần ${opts.units.toLocaleString('vi-VN')}` };
    }
    const title = feature.capacity === 'products' ? 'Số lượng sản phẩm' : 'Số lượng bài viết';
    const cap = maxNumber(criterionValue(ctx, title)) ?? 0;
    if (qty <= cap) return { status: 'included', capacity: cap, note: `Gói cho tối đa ${cap === Infinity ? 'không giới hạn' : cap}` };
    const ad = addons.find((a) => a.code === (feature.capacity === 'products' ? 'ADD_PRODUCTS_20' : 'ADD_POSTS_200'));
    const per = feature.capacity === 'products' ? 20 : 200;
    const n = Math.ceil((qty - cap) / per);
    return { status: 'paid_addon', capacity: cap, addons: [{ code: ad.code, name: ad.name, qty: n, unit_price: ad.price, recurring: ad.recurring }], note: `Vượt ${qty - cap}, mua thêm ${n} × ${ad.unit}` };
  }
  if (feature.capacity === 'banners' || feature.capacity === 'logos') {
    const isBanner = feature.capacity === 'banners';
    const cap = maxNumber(criterionValue(ctx, isBanner ? 'Sáng tạo banner' : 'Sáng tạo logo')) ?? 0;
    const label = isBanner ? 'banner' : 'mẫu logo';
    if (qty <= cap) return { status: 'included', capacity: cap, note: `Gói gồm sáng tạo ${cap} ${label}` };
    const over = Math.ceil(qty - cap);
    const unit = isBanner ? 300000 : 500000;
    return {
      status: 'capacity', capacity: cap, over,
      addons: [{ code: isBanner ? 'ADD_BANNER' : 'ADD_LOGO', name: `Thiết kế thêm ${label} ngoài định mức gói ${ctx.pkg.code}`, qty: over, unit_price: unit, recurring: null }],
      note: `Gói gồm ${cap} ${label}, vượt ${over} → ${over} × ${unit.toLocaleString('vi-VN')} ₫`,
    };
  }
  if (feature.capacity === 'dxl') {
    const cap = maxNumber(criterionValue(ctx, 'Mắt Bão WS hỗ trợ chỉnh sửa giao diện')) ?? 0;
    if (cap <= 0) return { status: 'not_included', capacity: 0, note: 'Gói chỉ gồm Video hướng dẫn (Đơn xử lý ĐXL có từ ZERO 4)' };
    if (qty <= cap) return { status: 'included', capacity: cap, note: `Gói tặng sẵn ${cap} Đơn xử lý (ĐXL)` };
    const over = Math.ceil(qty - cap);
    const unit = 250000;
    return {
      status: 'capacity', capacity: cap, over,
      addons: [{ code: 'ADD_DXL', name: `Mua thêm Đơn xử lý (ĐXL) ngoài gói ${ctx.pkg.code}`, qty: over, unit_price: unit, recurring: null }],
      note: `Gói gồm ${cap} ĐXL, vượt ${over} ĐXL`,
    };
  }
  if (feature.capacity === 'section_factory') {
    if (ctx.line.id === 'WEB_HERO') return { status: 'included', note: 'Gói HERO gồm tùy biến Layout & thiết kế Section riêng' };
    const secVar = criterionValue(ctx, 'Đổi biến thể Section');
    if (!secVar || secVar.startsWith('✕')) return { status: 'not_included', note: 'ZERO 1–4 giữ nguyên mẫu gốc; lắp ghép Section thư viện có từ ZERO 5' };
    const cap = maxNumber(criterionValue(ctx, 'Thêm / bớt Section')) ?? 2;
    if (qty <= cap) return { status: 'included', capacity: cap, note: `Website Factory: lắp ghép tối đa ${cap} Section thư viện` };
    return { status: 'not_included', capacity: cap, note: `Gói cho thêm/bớt ${cap} Section thư viện, cần ${qty} — chọn gói cao hơn` };
  }
  if (feature.capacity === 'email_monthly') {
    const cap = maxNumber(criterionValue(ctx, 'Email thông báo đơn hàng')) ?? 0;
    if (qty <= cap) return { status: 'included', capacity: cap, note: `Gói gồm ${cap.toLocaleString('vi-VN')} email tự động/tháng` };
    const need = qty - cap;
    const mailTiers = addons
      .filter((a) => /^ADD_EMAIL_\d+$/.test(a.code))
      .map((a) => ({ ...a, month: Number((a.name.match(/([\d.]+)\s*email\/tháng/i) || [])[1]?.replace(/\./g, '')) || 0 }))
      .filter((a) => a.month > 0)
      .sort((a, b) => a.month - b.month);
    const tiers = mailTiers.length ? mailTiers : [{ code: 'ADD_EMAIL_1', name: 'Mua thêm email tự động – Mail 1: 1.000 email/tháng (12.000/năm)', price: 2000000, month: 1000, recurring: 'yearly' }];
    const fit = tiers.find((t) => t.month >= need);
    const chosen = fit
      ? [{ code: fit.code, name: fit.name, qty: 1, unit_price: fit.price, recurring: fit.recurring || 'yearly' }]
      : [{ code: tiers[tiers.length - 1].code, name: tiers[tiers.length - 1].name, qty: Math.ceil(need / tiers[tiers.length - 1].month), unit_price: tiers[tiers.length - 1].price, recurring: tiers[tiers.length - 1].recurring || 'yearly' }];
    return { status: 'paid_addon', capacity: cap, addons: chosen, note: `Gói gồm ${cap.toLocaleString('vi-VN')} email/tháng, cần ${qty.toLocaleString('vi-VN')} → ${chosen[0].name}` };
  }
  if (feature.capacity === 'bct_notify') {
    if (ctx.pkg.price.min >= 30000000) return { status: 'included', note: 'Miễn phí thông báo Bộ Công Thương (tặng kèm gói từ 30 triệu)' };
    const ad = addons.find((a) => a.code === 'ADD_BCT');
    const price = ad ? ad.price : 1000000;
    const n = Math.max(1, Math.round(qty || 1));
    return {
      status: 'paid_addon',
      addons: [{ code: 'ADD_BCT', name: ad?.name || 'Dịch vụ Thông báo website với Bộ Công Thương (ưu đãi khách MBWS)', qty: n, unit_price: price, recurring: null }],
      note: `Ưu đãi khách MBWS: ${price.toLocaleString('vi-VN')} ₫/website (miễn phí từ gói 30 triệu)`,
    };
  }
  if (feature.capacity === 'source_handover') {
    const raw = criterionValue(ctx, 'Bàn giao mã nguồn');
    const mult = Number((String(raw || '').match(/x\s*([\d.,]+)/i) || [])[1]?.replace(',', '.')) || 4.5;
    const renew = Number(ctx.pkg.renewal_per_year || 0);
    const fee = Math.max(1000000, Math.round((renew * mult) / 100000) * 100000);
    return {
      status: 'paid_addon',
      addons: [{ code: 'ADD_SOURCE_CODE', name: `Bàn giao mã nguồn gói ${ctx.pkg.code} (phí gia hạn × ${mult})`, qty: 1, unit_price: fee, recurring: null }],
      note: `Phí bàn giao mã nguồn = phí gia hạn/năm × ${mult} (${fee.toLocaleString('vi-VN')} ₫, mục #48 matbao.ws; miễn phí 1 lần cài lên hosting khác)`,
    };
  }
  if (feature.min_package) {
    const order = packageList(packagesData).map((x) => x.pkg.code);
    const curIdx = order.indexOf(ctx.pkg.code);
    const minIdx = order.indexOf(feature.min_package);
    if (minIdx >= 0 && curIdx >= 0 && curIdx < minIdx) {
      return { status: 'not_included', note: `Có sẵn từ gói ${feature.min_package} — ở gói ${ctx.pkg.code} tính thêm ngoài gói` };
    }
    if (!feature.criteria) return { status: 'included', note: feature.covered_note || `Có sẵn từ gói ${feature.min_package}` };
  }
  if (!feature.criteria) return { status: 'not_included', note: 'Không có trong bảng tiêu chí gói — tính ngoài gói' };
  for (const spec of feature.criteria) {
    const [title, mustContain] = spec.split('=');
    const v = criterionValue(ctx, title);
    if (v === undefined || v === null || v === '') return { status: 'not_included', note: `Dòng gói không có tiêu chí "${title}"` };
    // "✕" hoặc có điều kiện như "✕ (mặc định không có) ✓ (khi DN mở TK BIDV)" (Giỏ hàng ZERO 1) → mặc định không có
    if (v.startsWith('✕')) return { status: 'not_included', note: v === '✕' ? `Gói không có "${title}"` : `"${title}" của gói: ${v}` };
    if (mustContain && !v.includes(mustContain)) return { status: 'not_included', note: `"${title}" của gói là ${v}` };
    if (/₫/.test(v) && !/miễn phí/i.test(v)) {
      const ad = addons.find((a) => a.code === feature.addon_if_paid);
      if (ad) return { status: 'paid_addon', addons: [{ code: ad.code, name: ad.name, qty: 1, unit_price: ad.price, recurring: ad.recurring }], note: `"${title}" tính phí ${v}` };
    }
  }
  if (feature.code === 'MULTILANG') {
    const ad = addons.find((a) => a.code === 'ADD_LANGUAGE');
    if (ad && qty > 0) {
      const n = Math.min(Math.round(qty), 5); // ngôn ngữ thứ 2: pct; mỗi ngôn ngữ sau: pct/2; tính tối đa 5
      const pct = ad.pct * (1 + (n - 1) / 2);
      // Trần cơ sở tính % dựng ngôn ngữ ở mức gói tiêu chuẩn (21 triệu - HERO 5) để các gói dung lượng lớn HERO 6–8 không bị đội phí ngôn ngữ bất hợp lý
      const basePrice = Math.min(ctx.pkg.price.min, 21000000);
      const unit = Math.round((basePrice * pct) / 100 / 100000) * 100000;
      return { status: 'paid_addon', addons: [{ code: ad.code, name: `${ad.name} (${n} ngôn ngữ bổ sung)`, qty: 1, unit_price: unit, recurring: null }], note: `Gói có đa ngôn ngữ; dựng nội dung ${n} ngôn ngữ bổ sung = ${pct}% giá gói cơ sở (${ad.pct}% ngôn ngữ đầu, ${ad.pct / 2}% mỗi ngôn ngữ sau)` };
    }
  }
  return { status: 'included', note: feature.covered_note || 'Có trong gói' };
}

/**
 * Gắn cờ billing cho từng dòng theo gói đã chọn; tách dòng mẫu trang khi vượt sức chứa gói.
 * Dòng có billing_override giữ nguyên lựa chọn tay.
 */
// Ô số lượng / mức thiết kế: quyết định CHỌN GÓI (luật matbao.ws), không được "gồm trọn" bỏ qua
const SCOPE_QTY = new Set(['PAGES', 'DATA_PRODUCTS', 'DATA_POSTS', 'HOSTING_STORAGE', 'DESIGN_LEVEL']);
/**
 * Tính năng THẤY RÕ trên web mẫu (source_kind 'observed') gồm trọn trong giá gói, giống "Chi phí trọn gói" của matbao.ws:
 * báo giá theo web mẫu = đúng giá niêm yết của gói matbao.ws chọn, không cộng add-on / giờ công cho các mục này.
 * Mục sale thêm sau (client) hoặc đọc từ mô tả vẫn tính phát sinh như cũ.
 */
export const absorbedByPackage = (r) => r?.source_kind === 'observed' && !!r.feature && !SCOPE_QTY.has(r.feature);
const ABSORBED_NOTE = 'Có trên web mẫu — gồm trọn trong giá gói (như báo giá matbao.ws)';

export function applyPackage(catalog, packagesData, ctx, lines, requirements) {
  const reqById = Object.fromEntries(requirements.map((r) => [r.id, r]));
  // tổng đơn vị tin (SP + bài viết) — matbao.ws tính chung một hạn mức cho cả hai
  const units = requirements.filter((r) => r.decision === 'include' && ['DATA_PRODUCTS', 'DATA_POSTS'].includes(r.feature)).reduce((n, r) => n + (Number(r.quantity) || 0), 0);
  const covOpts = { units };
  const cov = {}; const addons = [];
  const out = [];
  for (const l of lines) {
    if (l.billing_override) { out.push({ ...l, billing: l.billing_override, coverage_note: 'Chọn tay' }); continue; }
    if (!l.feature) { out.push({ ...l, billing: l.source === 'manual' ? 'extra' : 'package', coverage_note: l.source === 'manual' ? 'Dòng thêm tay' : 'Đầu việc nền của gói' }); continue; }
    const f = featureByCode(catalog, l.feature);
    const r = reqById[l.requirement_id];
    const q = Number(r?.quantity ?? f.default_qty ?? 1);
    if (absorbedByPackage(r)) {
      cov[l.feature + ':' + l.requirement_id] ||= { status: 'included', absorbed: true, note: ABSORBED_NOTE };
      out.push({ ...l, billing: 'package', coverage_note: ABSORBED_NOTE });
      continue;
    }
    if (!cov[l.feature + ':' + l.requirement_id]) {
      cov[l.feature + ':' + l.requirement_id] = coverage(catalog, packagesData, ctx, f, q, covOpts);
      for (const a of cov[l.feature + ':' + l.requirement_id].addons || []) addons.push({ ...a, reason: `${r?.code || ''} ${f.title}` });
    }
    const c = cov[l.feature + ':' + l.requirement_id];
    if (c.status === 'capacity') { // phần vượt sức chứa (sitemap, banner, logo, ĐXL...) đã cộng bằng add-on riêng, không tính trùng giờ công
      out.push({ ...l, billing: 'package', coverage_note: `Vượt định mức gói: ${c.note}` });
      continue;
    }
    out.push({ ...l, billing: c.status === 'not_included' ? 'extra' : 'package', coverage_note: c.note });
  }
  // Tính năng không sinh dòng giờ công (dung lượng hosting, hạn mức email tự động...): vẫn đối chiếu gói để cộng add-on nếu vượt
  for (const r of requirements) {
    if (r.decision !== 'include' || !r.feature || cov[r.feature + ':' + r.id]) continue;
    const f = featureByCode(catalog, r.feature);
    if (!f) continue;
    if (absorbedByPackage(r)) { cov[r.feature + ':' + r.id] = { status: 'included', absorbed: true, note: ABSORBED_NOTE }; continue; }
    const c = coverage(catalog, packagesData, ctx, f, Number(r.quantity ?? f.default_qty ?? 1), covOpts);
    cov[r.feature + ':' + r.id] = c;
    for (const a of c.addons || []) addons.push({ ...a, reason: `${r.code || ''} ${f.title}` });
  }
  return { lines: out, addons, coverage: cov };
}

/**
 * Đánh giá tổng quy mô dự án khi có phân hệ lập trình đặc thù (source='manual', include!=false).
 * Trả về null nếu không có phân hệ lập trình riêng (dùng quy tắc gói chuẩn như cũ).
 * Khi có phân hệ lập trình riêng: "gói nào ra gói đó, không dùng gói nền + cộng ngoài gói" —
 * tính tổng giá trị dự án (khung web chuẩn + công lập trình riêng) để xếp thẳng vào đúng gói HERO tương ứng.
 */
export function customProjectValuation(catalog, packagesData, { requirements, lines, rates, policy, external = [], risks = [], priceHint = null }) {
  const activeManual = (lines || []).filter((l) => l.source === 'manual' && l.include !== false);
  if (!activeManual.length) return null;

  const qManual = computeQuote({
    mode: 'package', rates, policy,
    lines: activeManual.map((l) => ({ ...l, billing: 'extra' })),
    external: [], risks, addons: [],
    package: { code: '_BASE', price: 0 },
  });
  const manualSell = Number(qManual.extras_sell ?? 0);
  if (!(manualSell > 0)) return null;

  const stdLines = (lines || []).filter((l) => l.source !== 'manual');
  const dl = (requirements || []).find((r) => r.feature === 'DESIGN_LEVEL' && r.decision === 'include');
  const dlFeature = featureByCode(catalog, 'DESIGN_LEVEL');
  let baseWebPrice = null;
  for (const ctx of packageList(packagesData)) {
    if (ctx.line.id !== 'WEB_HERO') continue;
    const ap = applyPackage(catalog, packagesData, ctx, stdLines, requirements || []);
    let hard = Object.values(ap.coverage).find((c) => c.hard);
    if (!hard && dl && dlFeature) {
      const c = coverage(catalog, packagesData, ctx, dlFeature, Number(dl.quantity || 1));
      if (c.status === 'not_included') hard = c;
    }
    if (hard) continue;
    const pPrice = packagePrice(ctx, priceHint);
    const qBase = computeQuote({
      mode: 'package', rates, policy, lines: ap.lines, external: [], risks: [], addons: [],
      package: { code: ctx.pkg.code, price: pPrice, price_min: ctx.pkg.price.min, price_max: ctx.pkg.price.max },
    });
    const baseTotal = Number(qBase.price_list ?? pPrice);
    if (baseWebPrice == null || baseTotal < baseWebPrice) baseWebPrice = baseTotal;
  }
  if (baseWebPrice == null) {
    const h1 = findPackage(packagesData, 'HERO 1');
    baseWebPrice = h1 ? h1.pkg.price.min : 9000000;
  }

  return {
    targetPrice: baseWebPrice + manualSell,
    baseWebPrice,
    manualSell,
    manualCount: activeManual.length,
  };
}

/**
 * Đối chiếu một gói cụ thể với phạm vi dự án (dùng chung cho recommendPackages, buildInput và simulatePrice).
 * Khi dự án có phân hệ lập trình riêng (valuation != null):
 *  - Gói ZERO không áp dụng.
 *  - Gói HERO có trần giá thấp hơn tổng quy mô dự án không làm "gói nền" (đánh dấu ineligible).
 *  - Gói HERO đúng phân khúc (vd 21–40tr → HERO 6, 42–60tr → HERO 7, 63–80tr+ → HERO 8) gộp trọn phân hệ vào giá gói (extras_sell = 0).
 */
export function resolvePackageFit(catalog, packagesData, ctx, { requirements, lines, priceHint = null, valuation = null }) {
  const applied = applyPackage(catalog, packagesData, ctx, lines, requirements);
  const dl = (requirements || []).find((r) => r.feature === 'DESIGN_LEVEL' && r.decision === 'include');
  const dlFeature = featureByCode(catalog, 'DESIGN_LEVEL');
  let hard = Object.values(applied.coverage).find((c) => c.hard);
  if (!hard && dl && dlFeature) {
    const c = coverage(catalog, packagesData, ctx, dlFeature, Number(dl.quantity || 1));
    if (c.status === 'not_included') hard = c;
  }
  // Không đề xuất gói thấp hơn gói tối thiểu theo cách chọn gói của matbao.ws (đơn vị tin, M, S, hosting)
  if (!hard) {
    const min = matbaoMinPackage(catalog, packagesData, requirements);
    const idx = packageList(packagesData).findIndex((c) => c.pkg.code === ctx.pkg.code);
    if (min && idx < min.index) hard = { status: 'not_included', hard: true, note: min.note };
  }
  if (!valuation) {
    return { applied, hard, price: packagePrice(ctx, priceHint), absorbed: false, project_custom: false };
  }
  const heroPkgs = packageList(packagesData).filter((x) => x.line.id === 'WEB_HERO');
  const topHeroCode = heroPkgs[heroPkgs.length - 1]?.pkg.code || 'HERO 8';
  const isTopHero = ctx.line.id === 'WEB_HERO' && ctx.pkg.code === topHeroCode;
  if (ctx.line.id === 'WEB_ZERO') {
    hard = hard || { status: 'not_included', hard: true, note: `Dự án có ${valuation.manualCount} phân hệ lập trình riêng — chỉ áp dụng dòng HERO, không dùng gói ZERO dựng sẵn` };
    return { applied, hard, price: packagePrice(ctx, priceHint), absorbed: false, project_custom: false };
  }
  if (!isTopHero && valuation.targetPrice > ctx.pkg.price.max) {
    hard = hard || {
      status: 'not_included',
      hard: true,
      note: `Quy mô dự án (~${Math.round(valuation.targetPrice).toLocaleString('vi-VN')} ₫) vượt khung gói ${ctx.pkg.code} (tối đa ${Math.round(ctx.pkg.price.max).toLocaleString('vi-VN')} ₫)`,
    };
    return { applied, hard, price: packagePrice(ctx, priceHint), absorbed: false, project_custom: false };
  }
  // Gói HERO đạt quy mô → gộp trọn toàn bộ phân hệ yêu cầu vào chính gói này (không tách "gói nền + ngoài gói")
  const absorbedLines = applied.lines.map((l) => (
    l.billing === 'extra' || l.source === 'manual'
      ? { ...l, billing: 'package', coverage_note: `Gồm trong gói ${ctx.pkg.code}` }
      : l
  ));
  const lv = packageDesignLevel(ctx);
  const hintLv = priceHint?.level || 0;
  let floorPrice = ctx.pkg.price.min;
  if (priceHint?.enterprise && lv === 8) floorPrice = ctx.pkg.price.max;
  else if (priceHint && lv != null && hintLv >= lv) floorPrice = packagePrice(ctx, priceHint);
  const price = Math.max(floorPrice, valuation.targetPrice);
  return {
    applied: { ...applied, lines: absorbedLines },
    hard,
    price,
    absorbed: true,
    project_custom: price > ctx.pkg.price.max,
  };
}

/** Xếp hạng các gói ZERO/HERO theo tổng giá bán (gói + add-on + phần ngoài gói). */
export function recommendPackages(catalog, packagesData, { requirements, lines, rates, policy, external = [], risks = [], priceHint = null }) {
  const results = [];
  const valuation = customProjectValuation(catalog, packagesData, { requirements, lines, rates, policy, external, risks, priceHint });
  for (const ctx of packageList(packagesData)) {
    const fit = resolvePackageFit(catalog, packagesData, ctx, { requirements, lines, priceHint, valuation });
    const q = computeQuote({
      mode: 'package', rates, policy, lines: fit.applied.lines, external, risks, addons: fit.applied.addons,
      package: { code: ctx.pkg.code, price: fit.price, price_min: ctx.pkg.price.min, price_max: ctx.pkg.price.max, renewal_per_year: ctx.pkg.renewal_per_year, project_custom: fit.project_custom },
    });
    const extras = fit.applied.lines.filter((l) => l.billing === 'extra');
    results.push({
      code: ctx.pkg.code, name: ctx.pkg.name, line: ctx.line.id,
      package_price: ctx.pkg.price, price_used: fit.price, renewal_per_year: ctx.pkg.renewal_per_year,
      eligible: !fit.hard, blocker: fit.hard?.note || null,
      addons: fit.applied.addons,
      extra_lines: extras.map((l) => `${l.title} ×${l.qty}${l.coverage_note ? ' — ' + l.coverage_note : ''}`),
      price_list: Number(q.price_list ?? 0), floor: Number(q.floor ?? 0), cost_total: Number(q.cost_total ?? 0),
      below_floor: q.price_list != null && q.price_list < q.floor,
    });
  }
  const ranked = results.filter((r) => r.eligible).sort((a, b) => a.price_list - b.price_list || a.package_price.min - b.package_price.min);
  // Gói rẻ nhất mà còn phải "làm thêm ngoài gói" (tính giờ công) — nếu có gói cao hơn gồm TRỌN phạm vi và chỉ đắt hơn
  // trong ngưỡng (mặc định 5%), đề xuất gói đó: khách nhận thêm quyền lợi gói, báo giá gọn, không lẫn hạng mục làm riêng.
  const tol = Number(policy?.package_upgrade_tolerance_pct ?? 5);
  if (ranked[0]?.extra_lines.length && tol > 0) {
    const whole = ranked.find((r) => !r.extra_lines.length && r.price_list <= ranked[0].price_list * (1 + tol / 100));
    if (whole) {
      whole.upgrade_reason = `Chỉ đắt hơn ${Math.round(((whole.price_list - ranked[0].price_list) / ranked[0].price_list) * 1000) / 10}% so với gói ${ranked[0].code} + làm thêm ngoài gói, nhưng gồm trọn phạm vi trong gói`;
      ranked.splice(ranked.indexOf(whole), 1); ranked.unshift(whole);
    }
  }
  // Loại các gói cấp thấp hơn bị cộng phát sinh/add-on thành ĐẮT HƠN HOẶC NGANG một gói cấp cao hơn cùng dòng
  // (tránh cảnh bảng giá lộn xộn kiểu HERO 2 = 25,2tr đắt hơn HERO 3 = 21,8tr, hay ZERO 2 = 3,4tr đắt hơn ZERO 3 = 3tr).
  const dominated = [];
  const cleanRanked = [];
  for (const r of ranked) {
    const better = ranked.find((h) => h !== r && h.line === r.line && h.package_price.min > r.package_price.min
      && h.extra_lines.length <= r.extra_lines.length
      && (h.price_list <= r.price_list || (r.extra_lines.length > 0 && !h.extra_lines.length && tol > 0 && h.price_list <= r.price_list * (1 + tol / 100))));
    if (better && r !== ranked[0]) {
      dominated.push({
        ...r,
        eligible: false,
        blocker: `Cộng phát sinh thành ${Math.round(r.price_list).toLocaleString('vi-VN')} ₫ — chọn thẳng gói ${better.code} (${Math.round(better.price_list).toLocaleString('vi-VN')} ₫) lợi hơn & nhiều quyền lợi hơn`,
      });
    } else {
      cleanRanked.push(r);
    }
  }
  return { best: cleanRanked[0] || null, ranked: cleanRanked, ineligible: [...results.filter((r) => !r.eligible), ...dominated] };
}

/**
 * Mỗi tính năng có từ gói nào (gói rẻ nhất bao phủ), đọc từ bảng tiêu chí matbao.ws.
 * Dùng để xếp danh mục tính năng theo cấp gói trên màn hình báo giá nhanh.
 */
export function featureTiers(catalog, packagesData) {
  const list = packageList(packagesData).map((c, i) => ({ c, i })).sort((a, b) => a.c.pkg.price.min - b.c.pkg.price.min || a.i - b.i).map((x) => x.c);
  const out = {};
  for (const f of catalog.features) {
    const q = f.default_qty ?? 1;
    const st = list.map((c) => ({ c, cov: coverage(catalog, packagesData, c, f, q) }));
    const first = st.find((x) => x.cov.status === 'included' || (x.cov.status === 'paid_addon' && !['products', 'posts', 'hosting', 'email_monthly'].includes(f.capacity)));
    const free = st.find((x) => x.cov.status === 'included');
    out[f.code] = first ? {
      code: first.c.pkg.code, name: first.c.pkg.name, price: first.c.pkg.price.min, line: first.c.line.id,
      all: first.c === list[0],
      paid_until: first !== free && free ? free.c.pkg.code : null,
      addon_note: first !== free ? first.cov.note : null,
      note: free?.cov.note && free.cov.note !== 'Có trong gói' ? free.cov.note : null,
    } : null;
  }
  return out;
}
