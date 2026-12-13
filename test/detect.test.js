// Kiểm thử bộ nhận diện tính năng trên trang HTML mẫu (offline, không cần mạng).
// Mỗi ca tái hiện một tình huống thật đã gặp khi quét: trang dịch vụ nhắc tên tính năng,
// link chứa chuỗi "m.me", pixel Zalo, nút "Mua ngay", khung tìm kiếm dạng div, link quy cách sản phẩm…
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { detectInPage } from '../server/crawler/detect.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(async () => { await browser?.close(); });

async function detect(html, url = 'https://shop.test/', head = '') {
  const page = await browser.newPage();
  await page.route('**/*', (r) => (r.request().url() === url
    ? r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${html}</body></html>` })
    : r.abort()));
  await page.goto(url);
  const d = await page.evaluate(detectInPage);
  await page.close();
  const f = {};
  for (const x of d.features) if (!f[x.feature] || x.verification === 'observed') f[x.feature] = x.verification;
  return { f, d };
}
const observed = (f, k) => assert.equal(f[k], 'observed', `${k} phải được tick sẵn (observed), thực tế: ${f[k]}`);
const notTicked = (f, k) => assert.notEqual(f[k], 'observed', `${k} KHÔNG được tick sẵn, thực tế: ${f[k]}`);
const absent = (f, k) => assert.equal(f[k], undefined, `${k} không được nhận ra, thực tế: ${f[k]}`);

test('WooCommerce: nút thêm vào giỏ, ô tìm kiếm name=s, giá', async () => {
  const { f, d } = await detect(`
    <form role="search"><input name="s" placeholder="Tìm sản phẩm…"></form>
    <h1>Gạo ST25</h1><p class="price">250.000₫</p>
    <form class="cart"><button type="submit" name="add-to-cart" class="single_add_to_cart_button">Thêm vào giỏ hàng</button></form>`);
  observed(f, 'CART'); observed(f, 'SEARCH');
  assert.ok(d.price_count >= 1);
});

test('Trang dịch vụ chỉ NHẮC TỚI tính năng trong bảng so sánh → không tick sẵn', async () => {
  const { f } = await detect(`
    <table><tr><td>Giỏ hàng</td><td>✓</td></tr><tr><td>Chat Facebook Messenger</td><td>✓</td></tr>
    <tr><td>Tích điểm, hạng thành viên</td><td>✓</td></tr><tr><td>Đặt lịch booking</td><td>✓</td></tr><tr><td>Chatbot AI</td><td>✓</td></tr></table>
    <a href="https://redeem.mementophoto.ai/worldchefs/">Ảnh sự kiện</a>
    <script id="filter-config">var myAjax = {"filter": "price", "chatbot": true, "customerchat": 1};</script>`);
  absent(f, 'CART'); absent(f, 'MESSENGER'); absent(f, 'FILTER'); absent(f, 'AI_ASSISTANT');
  notTicked(f, 'LOYALTY'); notTicked(f, 'BOOKING');
});

test('Nhà hàng: đặt bàn ở hệ thống riêng, bản đồ, gọi điện, Zalo, Messenger, đa ngôn ngữ', async () => {
  const page = `
    <link rel="alternate" hreflang="vi" href="https://shop.test/vi"><link rel="alternate" hreflang="en" href="https://shop.test/en">
    <a href="https://booking.nhahang.test/" target="_blank"><span>RESERVATION</span></a>
    <iframe data-src="https://www.google.com/maps/embed?pb=xyz"></iframe>
    <a href="tel:0901234567">Gọi</a> <a href="https://zalo.me/0901234567">Zalo</a>
    <div id="fb-customer-chat" class="fb-customerchat"></div>`;
  const { f } = await detect(page);
  for (const k of ['BOOKING', 'MAP', 'PHONE_CALL', 'CHAT_ZALO', 'MESSENGER', 'MULTILANG']) observed(f, k);
});

test('Nút "Đặt lịch tư vấn" trên web dịch vụ không phải tính năng đặt chỗ', async () => {
  const { f } = await detect('<a href="#lien-he">Đặt lịch tư vấn</a>');
  notTicked(f, 'BOOKING');
});

test('Trang danh mục: khối lọc có ô chọn, link đăng nhập; pixel Zalo không phải chat; form đăng nhập không phải form liên hệ', async () => {
  const { f } = await detect(`
    <a href="/dang-nhap">Đăng nhập</a>
    <aside class="sidebar"><h3>Lọc theo giá</h3>
      <label><input type="checkbox"> Dưới 100.000đ</label><label><input type="checkbox"> 100–200.000đ</label><label><input type="checkbox"> Trên 200.000đ</label></aside>
    <form><input type="email" name="email"><input type="password" name="pw"><button>Đăng nhập</button></form>
    <script src="https://px.dmp.zaloapp.com/ztr.js?id=1"></script>`);
  observed(f, 'FILTER'); observed(f, 'MEMBER_LOGIN');
  absent(f, 'CHAT_ZALO'); absent(f, 'CONTACT_FORM');
});

test('Siêu thị online: nhiều nút "Mua ngay" cạnh giá, khung tìm kiếm dạng div', async () => {
  const items = [1, 2, 3, 4].map((i) => `<div class="item"><div>Mì gói ${i}</div><div>${i}5.000đ</div><div class="btn">Mua ngay</div></div>`).join('');
  const { f } = await detect(`<div id="input_open_search" style="width:300px;height:30px">Bạn tìm gì ở cửa hàng</div>${items}`);
  observed(f, 'CART'); observed(f, 'SEARCH');
});

test('Nút hotline đặt hàng cạnh giá sản phẩm là PHONE_CALL, không phải CART', async () => {
  const items = [1, 2, 3, 4].map((i) => `
    <div class="product">
      <h3>Nước khoáng Lavie ${i}L</h3>
      <div class="price">${i * 50}.000₫</div>
      <a href="tel:0933494804" class="btn">ĐẶT HÀNG 0933 494 804</a>
    </div>`).join('');
  const { f } = await detect(`<div>${items}</div>`);
  absent(f, 'CART');
  observed(f, 'PHONE_CALL');
});

test('Một nút "Mua ngay" đơn lẻ (landing page) chỉ là có thể có', async () => {
  const { f } = await detect('<h1>Khóa học</h1><a href="#dang-ky">Mua ngay</a>');
  notTicked(f, 'CART');
});

test('Link quy cách sản phẩm (?pack=&size=) không phải bộ lọc', async () => {
  const { f } = await detect(`
    <a href="/products/sua-chua?pack=100g&size=thung">100g</a><a href="/products/sua-chua?pack=400ml&size=loc">400ml</a>
    <a href="/products/sua-tuoi?pack=1l&size=hop">1L</a>`);
  absent(f, 'FILTER');
});

test('Link lọc tới trang danh mục là bộ lọc', async () => {
  const { f } = await detect('<a href="/danh-muc/gao?brand=st25">ST25</a><a href="/danh-muc/gao?price=0-100000">Dưới 100k</a>');
  observed(f, 'FILTER');
});

test('Ô tìm kiếm trong khung chat nhân viên không phải tìm kiếm trên web', async () => {
  const { f } = await detect('<div class="staff-chat"><input id="staff-chat-search-input" placeholder="Tìm theo nội dung, SĐT"></div>');
  notTicked(f, 'SEARCH');
});

test('Giá liền chữ ("303.096₫Thêm") vẫn được đếm', async () => {
  const { d } = await detect('<div>303.096₫Thêm vào giỏ</div><div>1.200.000 đ</div><div>99.000 VNĐ</div><div>Đã có 10.000 đơn hàng</div>');
  assert.equal(d.price_count, 3);
});

test('Link đăng nhập sang hệ thống ngoài chỉ là có thể có', async () => {
  const { f } = await detect('<a href="https://id.other-service.test/login">Đăng nhập</a>');
  notTicked(f, 'MEMBER_LOGIN');
});

test('nhận diện trang chặn máy quét (CAPTCHA / chống bot), không nhầm trang thường có reCAPTCHA ở form', async () => {
  const { botWall } = await import('../server/crawler/worker.js');
  assert.ok(botWall({ url: 'https://www.alibaba.com/_____tmd_____/punish?x5secdata=abc', title: '', text: '' }));
  assert.ok(botWall({ url: 'https://x.vn/', title: 'Just a moment...', text: 'checking your browser before accessing x.vn' }));
  assert.ok(botWall({ url: 'https://x.vn/', title: 'x', text: 'sorry, we have detected unusual traffic from your network. please slide to verify' }));
  assert.ok(botWall({ url: 'https://x.vn/', title: 'x', text: 'short', marker: true }));
  const normal = 'trang chủ nhà hàng thực đơn đặt bàn liên hệ '.repeat(200) + ' form liên hệ có captcha';
  assert.equal(botWall({ url: 'https://x.vn/', title: 'Nhà hàng ABC', text: normal }), null);
  assert.equal(botWall({ url: 'https://x.vn/lien-he', title: 'Liên hệ', text: normal, marker: false }), null);
});

test('Form đăng ký hợp tác nhiều trường chỉ là "có thể có" landing (phụ lục drinkwana tính là form biểu mẫu); form thanh toán / liên hệ ngắn thì không', async () => {
  const { f } = await detect(`<section><h1>Đăng ký hợp tác bán lẻ</h1><form>
    <input name="name" placeholder="Họ và tên"><input type="tel" name="phone"><input type="email" name="email">
    <select name="city"><option>Chọn tỉnh</option><option>HCM</option></select>
    <label><input type="radio" name="kind" checked> NPP / Đại lý</label><label><input type="radio" name="kind"> Siêu thị</label>
    <label><input type="checkbox" name="need"> Bảng giá</label><button>Gửi thông tin đăng ký</button></form></section>`);
  assert.equal(f.LANDING, 'inferred'); // không tự tick: sale xác nhận
  const { f: f2 } = await detect(`<form><h2>Thanh toán</h2><input name="a"><input name="b"><input name="c"><input name="d">
    <label><input type="radio" name="pay"> COD</label><label><input type="radio" name="pay"> Chuyển khoản</label><button>Đặt hàng</button></form>`);
  absent(f2, 'LANDING');
  const { f: f3 } = await detect(`<form><input type="email" placeholder="Email"><textarea></textarea><button>Gửi liên hệ</button></form>`);
  absent(f3, 'LANDING');
});

test('web B2B: nút class giỏ hàng nhưng chữ "Liên hệ báo giá sỉ" không phải giỏ hàng; form đăng ký dài chỉ là "có thể có" landing', async () => {
  const { f } = await detect(`<div class="product"><h1>Nước ép dứa</h1><button class="btn add-to-cart">Liên hệ báo giá sỉ</button></div>
    <section><h2>Đăng ký hợp tác bán lẻ</h2><form><input name="a"><input type="tel" name="b"><input type="email" name="c">
    <select name="d"><option>Tỉnh</option></select><label><input type="radio" name="k"> NPP</label><label><input type="radio" name="k"> Siêu thị</label>
    <label><input type="checkbox" name="n"> Bảng giá</label><button>Gửi đăng ký</button></form></section>`, 'https://brand.test/vi/doi-tac/sieu-thi');
  notTicked(f, 'CART');
  notTicked(f, 'LANDING');
  assert.equal(f.LANDING, 'inferred');
  // trang dựng bằng công cụ landing (LadiPage) thì đúng là landing page
  const { f: f2 } = await detect(`<script src="https://w.ladicdn.com/v2/source/ladipage.min.js"></script><h1>Ưu đãi tháng 11</h1>`, 'https://brand.test/');
  observed(f2, 'LANDING');
});

test('đếm số mục bài viết / dịch vụ hiện trên trang danh sách (web nền tảng: mọi thẻ trỏ chung 1 trang chi tiết)', async () => {
  const card = (t) => `<div class="card post"><img src="a.jpg"><h3>${t}</h3><a href="chi-tiet-tin-tuc.html">Xem thêm</a></div>`;
  const { d } = await detect(`<header><nav><ul><li><h3>Menu một</h3></li><li><h3>Menu hai</h3></li><li><h3>Menu ba</h3></li></ul></nav></header>
    <h2>Tất cả bài viết</h2><div class="grid">${['Thủ tục thành lập công ty TNHH', 'Quyết toán thuế cuối năm', 'Nhà đầu tư nước ngoài góp vốn', 'Đăng ký nhãn hiệu sớm', 'Tăng vốn điều lệ: hồ sơ'].map(card).join('')}</div>`, 'https://site.test/tin-tuc.html');
  assert.equal(d.list_items.count, 5); // không đếm menu đầu trang
  assert.match(d.list_items.titles[0], /thành lập công ty/);
});

test('lưới sản phẩm không có tiêu đề h2–h4 (ảnh + tên trong liên kết) vẫn đếm được; đọc số trang cuối của phân trang', async () => {
  const card = (i) => `<div class="col-3 item"><div class="img"><a href="/nuoc/sp-${i}.html"><img src="a.jpg"></a></div><div class="tit"><a href="/nuoc/sp-${i}.html">Nước tinh khiết số ${i} bình 19L</a></div></div>`;
  const { d } = await detect(`<nav class="menu"><a href="/a.html">Giới thiệu công ty</a><a href="/b.html">Liên hệ với chúng tôi</a><a href="/c.html">Tin tức mới nhất</a></nav>
    <div class="grid">${Array.from({ length: 12 }, (_, i) => card(i + 1)).join('')}</div>
    <div class="pagination"><a href="/san-pham/&page=0">‹</a><a href="/san-pham/&page=2">2</a><a href="/san-pham/&page=3">3</a><a href="/san-pham/&page=4">»</a></div>`, 'https://shop.test/san-pham/');
  assert.equal(d.list_items.count, 12);
  assert.equal(d.pagination_max, 4);
});

test('nhận diện đa dạng bộ lọc sản phẩm (thanh chọn hãng xe/dòng xe/đời xe, widget WooCommerce, cột lọc mức giá) và các tính năng cơ bản', async () => {
  // 1. Thanh lọc phụ tùng ô tô (Hãng xe / Tên xe / Năm sản xuất) + giỏ hàng + các tính năng cơ bản (Responsive, SEO, SSL, GSC, PageSpeed, COD, Zalo VR, CF7)
  const head = `
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="description" content="Chuyên cung cấp phụ tùng ô tô Toyota, Ford, Honda chính hãng giá tốt nhất">
    <link rel="canonical" href="https://phutung.test/san-pham/">
    <meta name="google-site-verification" content="abc123xyz">`;
  const { f } = await detect(`
    <div class="box-search-car">
      <select name="manufacturer"><option>Hãng xe</option><option>TOYOTA</option><option>FORD</option></select>
      <select name="model"><option>Tên xe (Model xe)</option><option>INNOVA</option><option>VIOS</option></select>
      <select name="year"><option>Năm sản xuất (Đời xe)</option><option>2022</option><option>2024</option></select>
      <button type="button">Tìm kiếm</button>
    </div>
    <a href="/gio-hang/">Giỏ hàng (0)</a>
    <img src="/sp1.webp" loading="lazy"><img src="/sp2.webp" loading="lazy">
    <form class="wpcf7-form"><input type="text" name="your-name" placeholder="Họ tên"><input type="text" name="text-88" placeholder="Số điện thoại của bạn"><button>Gửi</button></form>
    <div id="button-contact-vr"><div id="zalo-vr"><a href="#">Zalo</a></div><div id="phone-vr"><a href="#">Gọi</a></div></div>
    <footer><a href="http://online.gov.vn/Home/WebDetails/12345">Đã thông báo BCT</a></footer>
  `, 'https://phutung.test/san-pham/', head);
  for (const k of ['FILTER', 'CART', 'PAYMENT_COD', 'RESPONSIVE', 'SEO', 'SSL_BACKUP', 'GSC_INDEX', 'PAGE_SPEED', 'CONTACT_FORM', 'CHAT_ZALO', 'PHONE_CALL']) {
    observed(f, k);
  }
  assert.equal(f.BCT_NOTIFY, 'inferred');

  // 2. Cột sidebar lọc theo khoảng giá dạng danh sách liên kết & widget WooCommerce layered nav + lịch đặt tour
  const { f: f2 } = await detect(`
    <aside class="shop-sidebar">
      <div class="widget"><h3>Khoảng giá</h3>
        <ul><li><a href="/san-pham?muc-gia=duoi-500k">Dưới 500k</a></li><li><a href="/san-pham?muc-gia=500k-1tr">500k - 1tr</a></li><li><a href="/san-pham?muc-gia=tren-1tr">Trên 1tr</a></li></ul>
      </div>
    </aside>
    <div class="tour-box"><div>Số khách 2</div><div>Lịch &amp; giá ‹ THÁNG 12 / 2026 ›</div><button type="button">Đặt tour ngay</button></div>
  `, 'https://tour.test/danh-muc-san-pham/tour-bien/');
  observed(f2, 'FILTER');
  observed(f2, 'BOOKING');
});

test('ca thật phutungotovietnam: 3 ô chọn Hãng xe / Tên xe / Năm sản xuất trong khung không có class filter vẫn là bộ lọc; WhatsApp & nút chia sẻ là mạng xã hội', async () => {
  const opts = (first, xs) => `<option value="">${first}</option>` + xs.map((x, i) => `<option value="${i + 1}">${x}</option>`).join('');
  const { f, d } = await detect(`
    <div class="dv-timkiem-hom"><ul><li>
      <div class="col-md-3 row-frm"><select name="" class="form-control cls_tinang_home" onchange="timkiem_home('/search/')">${opts('Hãng xe', ['TOYOTA', 'FORD', 'MAZDA'])}</select></div>
      <div class="col-md-3 row-frm"><select name="" class="form-control cls_tinang_home" onchange="timkiem_home('/search/')">${opts('Tên xe (Model xe)', ['INNOVA', 'VIOS', 'FORTUNER'])}</select></div>
      <div class="col-md-3 row-frm"><select name="" class="form-control cls_tinang_home" onchange="timkiem_home('/search/')">${opts('Năm sản xuất (Đời xe)', ['2019', '2020', '2021'])}</select></div>
    </li></ul></div>
    <ul class="rightNav"><li><a href="https://wa.me/84901357698">WHATSAPP</a></li></ul>`);
  observed(f, 'FILTER');
  assert.match(d.features.find((x) => x.feature === 'FILTER').detail, /Hãng xe/);
  observed(f, 'SOCIAL');
});

test('ca thật tuongnguyenwater: ô "Nội dung tìm kiếm" là tìm kiếm, không phải form liên hệ; 2 ô chọn Tỉnh / Quận trong form đặt hàng không phải bộ lọc', async () => {
  const { f } = await detect(`
    <form action=""><input type="text" name="seach_key" placeholder="Nội dung tìm kiếm"><button>Tìm</button></form>
    <div class="address"><select name="tinh"><option>Tỉnh / Thành</option><option>HCM</option><option>Hà Nội</option></select>
      <select name="quan"><option>Quận / Huyện</option><option>Q1</option><option>Q3</option></select></div>`);
  observed(f, 'SEARCH');
  absent(f, 'CONTACT_FORM');
  absent(f, 'FILTER');
});

test('đa ngôn ngữ Tiếng Việt + English trên trang <html lang="vi"> chỉ tính 2 ngôn ngữ (1 ngôn ngữ bổ sung), không đếm trùng thành 3', async () => {
  const pg = await browser.newPage();
  await pg.route('**/*', (route) => (route.request().url() === 'https://bilingual.test/'
    ? route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: '<!doctype html><html lang="vi"><body><nav><a href="/">Tiếng Việt</a><a href="/en">English</a></nav></body></html>' })
    : route.abort()));
  await pg.goto('https://bilingual.test/');
  const d = await pg.evaluate(detectInPage);
  await pg.close();
  assert.equal(d.metrics.languages, 2, `phải đếm đúng 2 ngôn ngữ (vi + en), thực tế ${d.metrics.languages}`);
  assert.ok(d.features.some((x) => x.feature === 'MULTILANG' && x.verification === 'observed'));
});

test('ca thật 8186.matbao.website & webdulich826: popup đăng nhập ẩn, thanh tìm tour có ngày, nút Đặt tour → /lien-he và link ngôn ngữ href="#" không được tick nhầm', async () => {
  const { f, d } = await detect(`
    <header>
      <a href="/lien-he">Đặt tour ngay</a>
      <a href="#">Tiếng Việt</a><a href="#">English</a>
    </header>
    <form id="search_form" class="babe-search-form" action="/search-tour">
      <input type="text" name="date_from" placeholder="Ngày khởi hành">
      <span>Số khách 0</span><span>Giá</span>
      <button type="submit">Tìm kiếm</button>
    </form>
    <div style="display:none">
      <form class="woocommerce-form woocommerce-form-login login">
        <input type="text" name="username"><input type="password" name="password"><button type="submit">Đăng nhập</button>
      </form>
    </div>
  `);
  absent(f, 'MEMBER_LOGIN');
  notTicked(f, 'BOOKING');
  notTicked(f, 'MULTILANG');
  assert.equal(d.metrics.languages, 0);
});
