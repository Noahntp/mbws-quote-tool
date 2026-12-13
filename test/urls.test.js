import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeDomain, domainOf, normalizeUrl, normalizeInput, dedupeKey, classify, groupTemplates, sampleUrls, parseRobots, robotsAllows, sameSite } from '../server/crawler/urls.js';
import { isPublicIp } from '../server/crawler/ssrf.js';

test('chuẩn hóa URL: bỏ tham số theo dõi, hash, dấu / cuối', () => {
  assert.equal(normalizeUrl('https://Shop.VN/san-pham/?utm_source=fb&id=2&fbclid=x#top'), 'https://shop.vn/san-pham/?id=2'); // giữ / cuối để mở đúng trang
  assert.equal(dedupeKey('https://shop.vn/san-pham/'), dedupeKey('https://shop.vn/san-pham')); // nhưng so trùng thì là một
  assert.equal(normalizeInput('shop.vn'), 'https://shop.vn/');
  assert.equal(normalizeUrl('javascript:alert(1)'), null);
  assert.equal(normalizeUrl('ftp://shop.vn/a'), null);
  assert.equal(normalizeUrl('https://shop.vn/tin-tuc/http://shop.vn/sp.html'), null); // lồng giao thức
  assert.equal(normalizeUrl('https://shop.vn/lien-he/tw'), null); // link rác social
  assert.equal(normalizeUrl('https://shop.vn/lien-he/in'), null); // link rác in
  assert.equal(normalizeUrl('https://shop.vn/nuoc-uong/nuoc-uong/'), null); // lặp đoạn CMS
});

test('loại trùng phân trang & sắp xếp', () => {
  assert.equal(dedupeKey('https://shop.vn/san-pham/page/3'), 'https://shop.vn/san-pham');
  assert.equal(dedupeKey('https://shop.vn/san-pham?page=2&orderby=price'), 'https://shop.vn/san-pham');
});

test('cùng phạm vi: www và không www', () => {
  assert.ok(sameSite('https://www.shop.vn/a', 'shop.vn'));
  assert.ok(!sameSite('https://evil.vn/a', 'shop.vn'));
});

test('phân loại mẫu trang', () => {
  assert.equal(classify('https://shop.vn/').template, 'home');
  assert.equal(classify('https://shop.vn/san-pham').template, 'product:list');
  assert.equal(classify('https://shop.vn/san-pham/gao-st25').template, 'product:detail');
  assert.equal(classify('https://shop.vn/danh-muc-san-pham/phu-tung-toyota').template, 'product:list');
  assert.equal(classify('https://shop.vn/danh-muc-san-pham/toyota/vios').template, 'product:list');
  assert.equal(classify('https://shop.vn/collections/all/products/ao-thun').template, 'product:detail');
  assert.equal(classify('https://shop.vn/chuyen-muc/tin-tuc').template, 'blog:list');
  assert.equal(classify('https://shop.vn/tin-tuc/bai-1').template, 'blog:detail');
  assert.equal(classify('https://shop.vn/lien-he').template, 'contact');
});

test('1.000 URL chung mẫu chỉ là 1 nhóm mẫu trang; lấy mẫu phủ mọi nhóm', () => {
  const urls = ['https://shop.vn/', 'https://shop.vn/lien-he', ...Array.from({ length: 1000 }, (_, i) => `https://shop.vn/san-pham/sp-${i}`)];
  const groups = groupTemplates(urls);
  assert.equal(groups.find((g) => g.template === 'product:detail').urls.length, 1000);
  assert.equal(groups.length, 3);
  const picked = sampleUrls(groups, 5);
  assert.deepEqual(new Set(picked.map((p) => p.template)), new Set(['home', 'contact', 'product:detail']));
});

test('lấy mẫu: không đọc bản dịch /en/ của trang đã chọn; nhóm URL phẳng đông (sản phẩm) được đọc sớm & nhiều mẫu hơn', () => {
  const B = 'https://phutung.vn';
  const prods = Array.from({ length: 300 }, (_, i) => `${B}/phu-tung-so-${i}-toyota-vios/`);
  const urls = [`${B}/`, `${B}/en/`, `${B}/lien-he/`, `${B}/en/lien-he/`, `${B}/gio-hang/`, `${B}/en/gio-hang/`, `${B}/san-pham/`, `${B}/en/san-pham/`,
    ...prods, ...prods.map((u) => u.replace(B, `${B}/en`))];
  const picked = sampleUrls(groupTemplates(urls), 12, 2);
  const paths = picked.map((p) => new URL(p.url).pathname);
  assert.ok(!paths.includes('/en/lien-he/') && !paths.includes('/en/gio-hang/') && !paths.includes('/en/'), `không lấy bản dịch: ${paths.join(' ')}`);
  const prodPicked = picked.filter((p) => p.template === 'other:d1');
  assert.ok(prodPicked.length >= 3, `nhóm sản phẩm phẳng phải có ≥ 3 mẫu (thực tế ${prodPicked.length})`);
  assert.ok(picked.filter((p) => p.template === 'other:d2').length <= 1, 'nhóm toàn bản dịch /en/ chỉ lấy tối đa 1 mẫu');
  assert.ok(picked.findIndex((p) => p.template === 'other:d1') < picked.findIndex((p) => p.template === 'contact'), 'trang sản phẩm đọc trước trang liên hệ');
});

test('robots.txt: luật dài nhất thắng, Allow thắng khi bằng nhau', () => {
  const r = parseRobots('User-agent: *\nDisallow: /admin\nAllow: /admin/public\nDisallow: /*?sort=\nSitemap: https://shop.vn/sitemap.xml');
  assert.equal(robotsAllows(r, 'https://shop.vn/admin/x'), false);
  assert.equal(robotsAllows(r, 'https://shop.vn/admin/public/a'), true);
  assert.equal(robotsAllows(r, 'https://shop.vn/sp?sort=price'), false);
  assert.equal(robotsAllows(r, 'https://shop.vn/sp'), true);
  assert.deepEqual(r.sitemaps, ['https://shop.vn/sitemap.xml']);
});

test('chặn SSRF: IP nội bộ / metadata không được truy cập', () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '192.168.1.1', '172.16.0.5', '169.254.169.254', '100.64.0.1', '::1', 'fe80::1', 'fc00::1', '::ffff:127.0.0.1']) assert.equal(isPublicIp(ip), false, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2001:4860:4860::8888']) assert.equal(isPublicIp(ip), true, ip);
});

test('chỉ cần gõ tên miền: mọi dạng nhập đều về trang chủ', () => {
  assert.equal(normalizeDomain('bachhoaxanh.com'), 'https://bachhoaxanh.com/');
  assert.equal(normalizeDomain('  WWW.BachHoaXanh.com  '), 'https://www.bachhoaxanh.com/');
  assert.equal(normalizeDomain('https://pizza4ps.com/vn/menu?x=1#top'), 'https://pizza4ps.com/');
  assert.equal(normalizeDomain('http://shop.com.vn/san-pham'), 'http://shop.com.vn/');
  assert.match(normalizeDomain('cửahàng.vn'), /^https:\/\/xn--[a-z0-9-]+\.vn\/$/); // tên miền tiếng Việt → punycode
  assert.equal(normalizeDomain('abc .vn'), 'https://abc.vn/'); // gõ thừa dấu cách vẫn nhận
  assert.equal(domainOf('https://www.abc.vn/'), 'abc.vn');
  for (const bad of ['', 'abc', 'localhost', '192.168.1.1', 'http://10.0.0.1/', 'ftp://abc.vn', '-abc.vn', 'javascript:alert(1)']) assert.equal(normalizeDomain(bad), null, bad);
});

test('web PHP kiểu cũ: hậu tố -Sp.html là sản phẩm, -tt.html là tin; phân trang cùng mẫu danh sách; đường dẫn rác bỏ qua', async () => {
  const { classify } = await import('../server/crawler/urls.js');
  assert.equal(classify('https://inoxkienan.com/Lo-Nuong-Banh-Mi-Xoay-37-Sp.html').template, 'product:detail');
  assert.equal(classify('https://inoxkienan.com/Huong-Dan-Bao-Tri-Lo-Xoay-456-tt.html').template, 'blog:detail'); // không nhầm là trang chính sách
  assert.equal(classify('https://inoxkienan.com/tin-tuc.html/page-20').template, 'blog:list');
  assert.equal(classify('https://x.vn/blog/page/2').template, 'blog:list');
  assert.equal(classify('https://inoxkienan.com/modules.php?amp%3Bfile=save&name=Gioithieu').kind, 'junk');
  assert.equal(classify('https://x.vn/chinh-sach-bao-mat').template, 'policy');
});
