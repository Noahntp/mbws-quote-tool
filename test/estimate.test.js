// Kiểm tra việc đối chiếu yêu cầu với bảng tiêu chí gói matbao.ws (data/packages.json).
// Nếu đồng bộ lại giá mà bảng trên web đổi cấu trúc, các ca này sẽ báo ngay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { coverage, findPackage, featureTiers, recommendPackages, buildAutoLines, matbaoMinPackage } from '../server/estimate.js';

const catalog = JSON.parse(fs.readFileSync(new URL('../data/catalog.json', import.meta.url)));
const packages = JSON.parse(fs.readFileSync(new URL('../data/packages.json', import.meta.url)));
const feature = (code) => catalog.features.find((f) => f.code === code);
const cov = (pkg, code, qty = 1) => coverage(catalog, packages, findPackage(packages, pkg), feature(code), qty).status;
// Giá / dung lượng đọc từ bảng gói hiện hành để đồng bộ lại giá không làm hỏng các ca kiểm tra logic
const listed = (code) => findPackage(packages, code).pkg.price;
const gbIn = (code) => Number(findPackage(packages, code).pkg.hosting.match(/[\d.]+/)[0]);

test('tên tiêu chí khác dấu cách giữa bảng ZERO và HERO vẫn khớp (Blog có từ ZERO 2)', () => {
  assert.equal(cov('ZERO 1', 'BLOG'), 'not_included');
  assert.equal(cov('ZERO 2', 'BLOG'), 'included');
  assert.equal(cov('HERO 1', 'BLOG'), 'included');
});

test('mỗi tính năng nằm đúng cấp gói theo matbao.ws', () => {
  const t = featureTiers(catalog, packages);
  const at = (code) => (t[code] ? (t[code].all ? 'ALL' : t[code].code) : null);
  for (const code of ['SEARCH', 'FILTER', 'CONTACT_FORM', 'CHAT_ZALO', 'MESSENGER', 'PHONE_CALL', 'MAP', 'SOCIAL', 'ANALYTICS', 'SEO']) assert.equal(at(code), 'ALL', code);
  assert.equal(at('PRODUCT_CATALOG'), 'ZERO 2');
  assert.equal(at('CART'), 'ZERO 2');
  assert.equal(at('BLOG'), 'ZERO 2');
  assert.equal(at('MULTILANG'), 'HERO 1');
  assert.equal(at('BOOKING'), 'HERO 3');
  assert.equal(at('MEMBER_LOGIN'), 'ZERO 2'); // tài khoản khách mua hàng đi kèm giỏ hàng; tích điểm/hạng (LOYALTY) mới cần HERO 4
  assert.equal(at('LOYALTY'), 'HERO 4');
  assert.equal(at('OMNI_CONTENT'), 'HERO 5');
  assert.equal(at('AI_ASSISTANT'), 'HERO 6');
  assert.equal(at('INTERNATIONAL'), 'HERO 7');
  assert.equal(at('ERP_INTEGRATION'), 'HERO 8');
  assert.equal(at('SHIPPING'), null);
  assert.equal(t.OMNI_SYNC.paid_until, 'ZERO 5'); // ZERO 1–4 tính 500.000 ₫, miễn phí từ ZERO 5
});

test('vượt số sản phẩm của gói → mua thêm 500.000 ₫ / 20 sản phẩm', () => {
  const c = coverage(catalog, packages, findPackage(packages, 'ZERO 1'), feature('DATA_PRODUCTS'), 70);
  assert.equal(c.status, 'paid_addon');
  assert.equal(c.addons[0].qty, 2); // ZERO 1 cho 30 SP, vượt 40 → 2 × 20
});

test('mức giao diện M theo bảng tiêu chí gói (trùng bảng "M → gói tối thiểu" của matbao.ws): ZERO 1–2 M1, ZERO 3–5 M2, ZERO 6–8 M3', () => {
  assert.equal(cov('ZERO 1', 'DESIGN_LEVEL', 1), 'included');
  assert.equal(cov('ZERO 1', 'DESIGN_LEVEL', 2), 'not_included');
  assert.equal(cov('ZERO 3', 'DESIGN_LEVEL', 2), 'included');
  assert.equal(cov('ZERO 6', 'DESIGN_LEVEL', 3), 'included');
  assert.equal(cov('ZERO 8', 'DESIGN_LEVEL', 4), 'not_included');
  assert.equal(cov('HERO 1', 'DESIGN_LEVEL', 3), 'included');
  assert.equal(cov('HERO 1', 'DESIGN_LEVEL', 4), 'not_included');
  assert.equal(cov('HERO 4', 'DESIGN_LEVEL', 4), 'included');
});

test('gói tối thiểu đúng cách chọn gói của matbao.ws: đơn vị tin (SP + bài) rồi nâng theo M, S, hosting', () => {
  const req = (o) => Object.entries(o).map(([feature, quantity], i) => ({ id: i + 1, feature, quantity, decision: 'include' }));
  const S = (s) => catalog.sitemap_capacity[String(s)]; // mức S của matbao.ws → số mẫu trang công cụ dùng
  // số API matbao.ws trả về ngày 14/12/2026
  assert.equal(matbaoMinPackage(catalog, packages, req({ DATA_PRODUCTS: 5966, DATA_POSTS: 3214, DESIGN_LEVEL: 2, PAGES: S(6), HOSTING_STORAGE: 20 })).code, 'HERO 8'); // phutungotovietnam: 9.180 đơn vị tin
  const happy = matbaoMinPackage(catalog, packages, req({ DATA_PRODUCTS: 10, DATA_POSTS: 20, DESIGN_LEVEL: 5, PAGES: S(1), HOSTING_STORAGE: 1 }));
  assert.equal(happy.code, 'HERO 5'); assert.match(happy.note, /giao diện M5/); // happyrice: M5 → tối thiểu HERO 5
  const inox = matbaoMinPackage(catalog, packages, req({ DATA_PRODUCTS: 10, DATA_POSTS: 325, DESIGN_LEVEL: 2, PAGES: S(3), HOSTING_STORAGE: 1.5 }));
  assert.equal(inox.code, 'ZERO 6'); assert.match(inox.note, /bố cục S3/); // inoxkienan: 335 đơn vị tin (ZERO 4) nhưng S3 → ZERO 6
  assert.equal(matbaoMinPackage(catalog, packages, req({ DATA_PRODUCTS: 100, DATA_POSTS: 900 })).code, 'HERO 1'); // 1.000 ≤ 1.100 đơn vị tin
  assert.equal(matbaoMinPackage(catalog, packages, req({ HOSTING_STORAGE: 5 })).code, 'HERO 2'); // mốc 5 GB
  assert.equal(matbaoMinPackage(catalog, packages, []), null);
});

test('sản phẩm + bài viết dùng chung hạn mức "đơn vị tin" của gói như matbao.ws', async () => {
  const { applyPackage } = await import('../server/estimate.js');
  const z6 = findPackage(packages, 'ZERO 6'); // 180 SP / 400 bài nhưng ∑ 580 đơn vị tin
  const reqs = req2({ DATA_PRODUCTS: 200, DATA_POSTS: 150 });
  assert.deepEqual(applyPackage(catalog, packages, z6, [], reqs).addons, []); // 350 ≤ 580 → không mua thêm SP
  assert.equal(coverage(catalog, packages, z6, feature('DATA_PRODUCTS'), 200).status, 'paid_addon'); // không biết tổng → đếm riêng như cũ
  const over = applyPackage(catalog, packages, z6, [], req2({ DATA_PRODUCTS: 400, DATA_POSTS: 300 })); // 700 > 580
  assert.ok(over.addons.some((a) => a.code === 'ADD_PRODUCTS_20'));
});
const req2 = (o) => Object.entries(o).map(([feature, quantity], i) => ({ id: i + 1, code: 'R' + i, feature, quantity, decision: 'include' }));

test('ô có điều kiện "✕ (mặc định không có) ✓ (khi DN mở TK BIDV)" → mặc định không có trong gói', () => {
  const pk = structuredClone(packages);
  const ctx = findPackage(pk, 'ZERO 1');
  const no = ctx.line.criteria.find((c) => c.title === 'Giỏ hàng').no;
  ctx.pkg.features[no] = '✕ (mặc định không có) ✓ (khi DN mở TK BIDV)';
  const c = coverage(catalog, pk, ctx, feature('CART'), 1);
  assert.equal(c.status, 'not_included');
  assert.match(c.note, /khi DN mở TK BIDV/);
  assert.equal(cov('ZERO 2', 'CART'), 'included');
});

// Giá thật khi ký (bảng giá cũ 11/2026): happyrice ≈ 7,11 tr (HERO 1 lúc đó 7 tr), drinkwana ≈ 18 tr.
// Từ 14/12/2026 chọn gói theo đúng cách của matbao.ws: happyrice 7 mẫu trang → S2 → ZERO 3.
test('2 web mẫu: happyrice (bán hàng, 1 ngôn ngữ, 7 mẫu trang) ra ZERO 3 như matbao.ws; drinkwana (song ngữ, landing đăng ký đối tác) có phần dựng tiếng Anh', () => {
  const rates = { PM: 200000, DESIGN: 200000, FE: 200000, BE: 200000, DATA: 150000, QA: 150000 };
  const policy = { target_margin_pct: 30, min_margin_pct: 25, rounding_step: 1000, package_cost_pct: 60 };
  const quote = (feats) => {
    const reqs = feats.map(([feature, quantity], i) => ({ id: i + 1, code: 'R' + i, feature, quantity, decision: 'include' }));
    const pk = { ...packages, addons: [...packages.addons, { code: 'ADD_LANGUAGE', name: 'Dựng nội dung ngôn ngữ bổ sung', pct: 30, price: 0 }] };
    return recommendPackages(catalog, pk, { requirements: reqs, lines: buildAutoLines(catalog, reqs), rates, policy, priceHint: { level: 1, fraction: 0.5 } }).best;
  };
  const common = [['SEARCH', 1], ['CONTACT_FORM', 1], ['PHONE_CALL', 1], ['SOCIAL', 1], ['BLOG', 1], ['PRODUCT_CATALOG', 1], ['FILTER', 1], ['MAP', 1], ['DESIGN_LEVEL', 1]];
  const happy = quote([...common, ['CART', 1], ['CHAT_ZALO', 1], ['MEMBER_LOGIN', 1], ['PAGES', 7], ['DATA_PRODUCTS', 6], ['DATA_POSTS', 8]]);
  assert.equal(happy.code, 'ZERO 3'); assert.equal(happy.price_list, listed('ZERO 3').min);
  const wana = quote([...common, ['MULTILANG', 1], ['ANALYTICS', 1], ['LANDING', 1], ['PAGES', 8], ['DATA_PRODUCTS', 13]]);
  // drinkwana 18 tr là hợp đồng làm riêng (phụ lục: dựng lại 5 giao diện + 8 tính năng phát sinh + gói ngôn ngữ), không phải gói HERO.
  // Theo cách chọn gói của matbao.ws: 8 mẫu trang → S3 → ZERO 6 (matbao.ws không có luật gói riêng cho đa ngôn ngữ);
  // dòng ZERO chỉ có tiếng Việt → phần đa ngôn ngữ & landing tính làm thêm ngoài gói.
  assert.equal(wana.code, 'ZERO 6', `drinkwana ${wana.code} ${wana.price_list}`);
  assert.ok(wana.price_list > listed('ZERO 6').min, 'phải cộng phần làm thêm');
  assert.ok(wana.extra_lines.some((l) => /đa ngôn ngữ/i.test(l)), 'phải tính phần dựng tiếng Anh');
});

test('dung lượng hosting: gói gồm sẵn GB, vượt thì mua thêm theo GB; "Theo dự án" theo mốc matbao.ws (HERO 6/7/8 = 10/15/20 GB)', async () => {
  const { gbOf, applyPackage } = await import('../server/estimate.js');
  assert.equal(gbOf('0.5 GB'), 0.5); assert.equal(gbOf('4,5 GB'), 4.5); assert.equal(gbOf('Theo dự án'), null);
  const pk = { ...packages, addons: [...packages.addons, { code: 'ADD_HOSTING_1GB', name: 'Thêm 1 GB hosting', price: 500000, unit: '1 GB', recurring: 'yearly' }] };
  const f = feature('HOSTING_STORAGE');
  const c = (pkg, q) => coverage(catalog, pk, findPackage(pk, pkg), f, q);
  assert.equal(c('ZERO 2', 1).status, 'included');
  const z1 = c('ZERO 1', 2); // gói 1,2 GB, cần 2 GB → thiếu 0,8 → mua thêm 1 GB (làm tròn lên)
  assert.equal(z1.status, 'paid_addon'); assert.equal(z1.addons[0].qty, Math.ceil(2 - gbIn('ZERO 1')));
  assert.equal(c('HERO 5', 8).status, 'included');
  assert.equal(c('HERO 8', 20).status, 'included'); // matbao.ws: HERO 8 "Theo dự án" = 20 GB (phutungotovietnam ~20 GB)
  assert.equal(c('HERO 7', 15).status, 'included');
  const h7 = c('HERO 7', 18); // 15 GB, cần 18 → mua thêm 3 GB
  assert.equal(h7.status, 'paid_addon'); assert.equal(h7.addons[0].qty, 3);
  assert.match(h7.note, /mốc của matbao\.ws/);
  // dữ liệu gói đồng bộ trước khi có mốc (không có hosting_gb) → như mức cao nhất có niêm yết (8 GB)
  const old = structuredClone(pk); for (const l of old.lines) for (const p of l.packages) delete p.hosting_gb;
  const o7 = coverage(catalog, old, findPackage(old, 'HERO 7'), f, 10);
  assert.equal(o7.status, 'paid_addon'); assert.equal(o7.addons[0].qty, 2);
  assert.equal(coverage(catalog, packages, findPackage(packages, 'ZERO 1'), f, 3).status, 'not_included'); // chưa có giá mua thêm → không tự cộng 0đ
  // không có đầu việc nhưng vẫn cộng add-on khi áp gói
  const reqs = [{ id: 1, code: 'R1', feature: 'HOSTING_STORAGE', quantity: 3, decision: 'include' }];
  const ap = applyPackage(catalog, pk, findPackage(pk, 'ZERO 1'), [], reqs);
  assert.deepEqual(ap.addons.map((a) => [a.code, a.qty]), [['ADD_HOSTING_1GB', Math.ceil(3 - gbIn('ZERO 1'))]]);
});

test('mẫu trang vượt sức chứa: mua thêm ít theo đơn giá mẫu của gói; vượt nhiều phải lên gói lớn hơn', () => {
  const pg = feature('PAGES');
  const z6 = coverage(catalog, packages, findPackage(packages, 'ZERO 6'), pg, 11); // S3 ~10 mẫu (theo phụ lục HERO 1), cần 11
  assert.equal(z6.status, 'capacity');
  // giá gói ÷ 10 mẫu (vd 5 tr ÷ 10 = 500k), không phải ~4,7 tr giờ công
  assert.deepEqual(z6.addons.map((a) => [a.code, a.qty, a.unit_price]), [['ADD_TEMPLATE', 1, Math.round(listed('ZERO 6').min / 10 / 100000) * 100000]]);
  const z2 = coverage(catalog, packages, findPackage(packages, 'ZERO 2'), pg, 11); // S1 ~6 mẫu, cần 11 → không được "mua lẻ" thay gói
  assert.equal(z2.status, 'not_included'); assert.equal(z2.hard, true);
  assert.equal(coverage(catalog, packages, findPackage(packages, 'HERO 8'), pg, 30).status, 'capacity'); // vượt cả gói lớn nhất → vẫn mua thêm được
  assert.equal(coverage(catalog, packages, findPackage(packages, 'HERO 1'), pg, 10).status, 'included'); // phụ lục HERO 1: trang chủ + 5–7 trang con + blog
});

// Hợp đồng thật S04359 ký HERO 1 – 7 tr (bảng giá cũ). Theo cách chọn gói của matbao.ws (14/12/2026): 9 mẫu trang → S3 → ZERO 6,
// 200 SP + 150 bài = 350 đơn vị tin nằm trong 580 của ZERO 6 → không phát sinh.
test('hợp đồng inoxkienan.com (S04359): theo cách chọn gói của matbao.ws ra ZERO 6, giá niêm yết, không phát sinh', () => {
  const rates = { PM: 200000, DESIGN: 200000, FE: 200000, BE: 200000, DATA: 150000, QA: 150000 };
  const policy = { target_margin_pct: 30, min_margin_pct: 25, rounding_step: 1000, package_cost_pct: 60 };
  // số đo khi quét inoxkienan.com (sau khi nhận đúng đường dẫn -Sp.html / -tt.html / phân trang): 9 mẫu trang
  const feats = [['CART', 1], ['CHAT_ZALO', 1], ['PHONE_CALL', 1], ['MAP', 1], ['SOCIAL', 1], ['BLOG', 1], ['CONTACT_FORM', 1], ['PRODUCT_CATALOG', 1], ['PAGES', 9], ['DATA_PRODUCTS', 200], ['DATA_POSTS', 150], ['HOSTING_STORAGE', 1], ['DESIGN_LEVEL', 1]];
  const reqs = feats.map(([feature, quantity], i) => ({ id: i + 1, code: 'R' + i, feature, quantity, decision: 'include' }));
  const best = recommendPackages(catalog, packages, { requirements: reqs, lines: buildAutoLines(catalog, reqs), rates, policy, priceHint: { level: 1, fraction: 0.5 } }).best;
  assert.equal(best.code, 'ZERO 6');
  assert.equal(best.price_list, listed('ZERO 6').min);
  assert.equal(best.addons.length, 0);
});

test('gói rẻ nhất phải làm thêm ngoài gói → nếu gói cao hơn gồm trọn phạm vi chỉ đắt hơn trong ngưỡng thì đề xuất gói đó', () => {
  const rates = { PM: 200000, DESIGN: 200000, FE: 200000, BE: 200000, DATA: 150000, QA: 150000 };
  const feats = [['SEARCH', 1], ['CONTACT_FORM', 1], ['BLOG', 1], ['PRODUCT_CATALOG', 1], ['LANDING', 1], ['PAGES', 8], ['DESIGN_LEVEL', 1]];
  const reqs = feats.map(([feature, quantity], i) => ({ id: i + 1, code: 'R' + i, feature, quantity, decision: 'include' }));
  const run = (tol) => recommendPackages(catalog, packages, { requirements: reqs, lines: buildAutoLines(catalog, reqs), rates, policy: { target_margin_pct: 30, min_margin_pct: 25, rounding_step: 1000, package_cost_pct: 60, package_upgrade_tolerance_pct: tol }, priceHint: { level: 1, fraction: 0 } }).best;
  const cheapest = run(0);
  assert.equal(cheapest.code, 'ZERO 6'); // 8 mẫu trang → S3 → tối thiểu ZERO 6 (luật matbao.ws); landing làm ngoài gói theo giờ công
  assert.ok(cheapest.extra_lines.length > 0);
  assert.equal(run(100).code, 'ZERO 6'); // HERO 3 đắt hơn ~124% → ngoài ngưỡng 100%
  const whole = run(150); // ngưỡng đủ rộng → chọn gói gồm trọn landing
  assert.equal(whole.code, 'HERO 3');
  assert.equal(whole.extra_lines.length, 0);
  assert.match(whole.upgrade_reason, /gồm trọn phạm vi/);
});
