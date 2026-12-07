// Đọc thẻ gói trên matbao.ws (bố cục 12/2026: nhãn "ĐĂNG KÝ MỚI", HERO 6–8 gia hạn theo tháng, thêm "đơn vị tin").
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseHeroCard, parseRenewal } from '../scripts/sync-packages.js';

const ZERO1 = `ZERO 1
TIÊU CHUẨN

Thay logo, màu sắc, sản phẩm, banner

ĐĂNG KÝ MỚI
2.000.000₫
Gia hạn:
1.200.000₫/năm
1.2 GB
📦 30 SP/DV
📝 100 bài viết
130 đơn vị tin
NHU CẦU
Web giới thiệu, doanh nghiệp mới, bán hàng quy mô nhỏ
GIÁ TRỊ
1
Tặng tên miền miễn phí biz.vn hoặc id.vn
2
Đã bao gồm hosting 1.2 GB không giới hạn băng thông
+ (4)
⚡ Đăng ký`;

const HERO6 = `HERO 6
DỰ ÁN

Nghiệp vụ web đặc thù theo dự án

ĐĂNG KÝ MỚI
21 – 40 triệu
Gia hạn từ:
1.750.000₫/tháng
Theo dự án
📦 700 – 1.500 SP
📝 1.600 – 3.000 bài
4.500 đơn vị tin
NHU CẦU
Tăng lợi nhuận -> AI tối ưu chi phí & tự động hóa
GIÁ TRỊ
1
Gồm tính năng HERO 1, 2, 3, 4 & 5
+ (9)
⚡ Đăng ký`;

test('thẻ gói giá cố định, gia hạn theo năm', () => {
  const p = parseHeroCard(ZERO1);
  assert.equal(p.code, 'ZERO 1');
  assert.equal(p.name, 'TIÊU CHUẨN');
  assert.equal(p.tagline, 'Thay logo, màu sắc, sản phẩm, banner');
  assert.deepEqual(p.price, { min: 2000000, max: 2000000 });
  assert.equal(p.renewal_per_year, 1200000);
  assert.deepEqual(p.renewal, { amount: 1200000, period: 'year', from: false });
  assert.equal(p.hosting, '1.2 GB');
  assert.equal(p.hosting_gb, 1.2);
  assert.equal(p.products, '30 SP/DV');
  assert.equal(p.posts, '100 bài viết');
  assert.equal(p.news_units, '130 đơn vị tin');
  assert.equal(p.need, 'Web giới thiệu, doanh nghiệp mới, bán hàng quy mô nhỏ');
  assert.deepEqual(p.highlights, ['Tặng tên miền miễn phí biz.vn hoặc id.vn', 'Đã bao gồm hosting 1.2 GB không giới hạn băng thông']);
});

test('thẻ gói có khoảng giá, "Gia hạn từ" theo tháng → quy ra năm', () => {
  const p = parseHeroCard(HERO6);
  assert.deepEqual(p.price, { min: 21000000, max: 40000000 });
  assert.deepEqual(p.renewal, { amount: 1750000, period: 'month', from: true });
  assert.equal(p.renewal_per_year, 21000000);
  assert.equal(p.hosting, 'Theo dự án');
  assert.equal(p.hosting_gb, 10); // mốc "Theo dự án" của matbao.ws cho HERO 6
  assert.equal(p.news_units, '4.500 đơn vị tin');
});

test('thẻ gói bố cục cũ ("GIÁ ĐẦU TƯ BAN ĐẦU") vẫn đọc được; thẻ không có giá bị bỏ qua', () => {
  const old = ZERO1.replace('ĐĂNG KÝ MỚI', 'GIÁ ĐẦU TƯ BAN ĐẦU').replace('130 đơn vị tin\n', '');
  const p = parseHeroCard(old);
  assert.deepEqual(p.price, { min: 2000000, max: 2000000 });
  assert.equal(p.news_units, null);
  assert.equal(parseHeroCard('Lọc\nTìm nhanh').price, null);
});

test('thẻ gói bố cục 07/12/2026 ("GIÁ TRỊ - ZERO 1", "+ Xem thêm (4)") vẫn tách đúng nhu cầu và giá trị', () => {
  const p = parseHeroCard(ZERO1.replace('GIÁ TRỊ\n', 'GIÁ TRỊ - ZERO 1\n').replace('+ (4)\n⚡ Đăng ký', '+ Xem thêm (4)\n⚡ Đăng ký gói ZERO 1 →'));
  assert.equal(p.need, 'Web giới thiệu, doanh nghiệp mới, bán hàng quy mô nhỏ');
  assert.deepEqual(p.highlights, ['Tặng tên miền miễn phí biz.vn hoặc id.vn', 'Đã bao gồm hosting 1.2 GB không giới hạn băng thông']);
});

test('parseRenewal', () => {
  assert.deepEqual(parseRenewal('4.000.000₫/năm', 'Gia hạn:'), { amount: 4000000, period: 'year', from: false, per_year: 4000000 });
  assert.deepEqual(parseRenewal('Từ 3.500.000₫/tháng'), { amount: 3500000, period: 'month', from: true, per_year: 42000000 });
  assert.equal(parseRenewal('Theo dự án'), null);
});
