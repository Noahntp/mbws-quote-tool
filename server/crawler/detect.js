// Hàm chạy TRONG trang (page.evaluate) — phải tự chứa, không tham chiếu biến ngoài.
// Chỉ đọc DOM, không bấm, không gửi form.
// Nguyên tắc: "observed" (tick sẵn) chỉ khi có PHẦN TỬ CHỨC NĂNG thật (nút, ô nhập, form, link tới đúng
// tên miền dịch vụ, script widget). Chữ chỉ được nhắc trong nội dung → "inferred" (có thể có, không tick sẵn).
export function detectInPage() {
  const out = [];
  const add = (feature, detail, verification = 'observed') => out.push({ feature, detail: String(detail).replace(/\s+/g, ' ').trim().slice(0, 240), verification });
  const qa = (s, root = document) => { try { return [...root.querySelectorAll(s)]; } catch { return []; } };
  const NONVISUAL = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'TITLE']);
  const isReal = (el) => el && !NONVISUAL.has(el.tagName) && !el.closest('script,style,template,noscript');
  const shown = (el) => {
    if (!isReal(el)) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const label = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim();
  const here = location.hostname.replace(/^www\./, '');
  const links = qa('a[href]').map((a) => {
    const href = a.getAttribute('href') || '';
    let u = null; try { u = new URL(href, location.href); } catch {}
    return { a, href, u, host: u ? u.hostname.replace(/^www\./, '').toLowerCase() : '', path: u ? (u.pathname + u.search).toLowerCase() : '', text: label(a) };
  });
  const same = (l) => l.host === here || l.host.endsWith('.' + here);
  const hostIs = (l, ...hs) => hs.some((h) => l.host === h || l.host.endsWith('.' + h));
  const findLink = (pred) => links.find((l) => { try { return pred(l); } catch { return false; } });
  const scriptSrcs = qa('script[src]').map((s) => s.src.toLowerCase());
  const inlineJs = qa('script:not([src])').map((s) => s.textContent.slice(0, 4000)).join('\n').toLowerCase();
  const iframeSrcs = qa('iframe').map((f) => (f.getAttribute('src') || f.getAttribute('data-src') || f.getAttribute('data-lazy-src') || f.getAttribute('data-litespeed-src') || f.getAttribute('data-ezsrc') || f.getAttribute('data-orig-src') || '').toLowerCase());
  const buttons = qa('button, a, input[type=submit], input[type=button], [role=button]').filter(isReal);
  const text = (document.body?.innerText || '').replace(/\s+/g, ' ');
  const lower = text.toLowerCase();
  const short = (s, n = 60) => s.slice(0, n);

  // ---------- Giỏ hàng ----------
  const isCallOrContact = (e) => {
    const href = (e.getAttribute('href') || '').toLowerCase();
    if (/^(tel:|mailto:|sms:)/i.test(href) || href.includes('zalo.me')) return true;
    const txt = label(e);
    if (/(hotline|gọi|tổng đài|liên hệ|tư vấn|báo giá|call|zalo|sđt|đt|\b0[0-9\s.-]{8,14}\b)/i.test(txt)) return true;
    if (e.closest('[class*="hotline" i], [class*="contact" i], [class*="call" i], [class*="phone" i], [class*="support" i], [id*="support" i], [class*="online" i], [id*="online" i]')) return true;
    return false;
  };
  const isInfoLink = (e) => {
    if (e.tagName !== 'A') return false;
    const href = (e.getAttribute('href') || '').toLowerCase();
    return /(quy-trinh|quy-che|chinh-sach|huong-dan|dieu-khoan|gioi-thieu|tin-tuc|lien-he|bao-mat|thanh-toan)/.test(href);
  };
  const NOT_BUY = /(liên hệ|báo giá|xem thêm|xem chi tiết|tư vấn|đăng ký|hotline|contact|quote|enquir|inquir|read more|learn more|details)/i;
  const addToCart = qa('button[name="add-to-cart"], .add_to_cart_button, .single_add_to_cart_button, form[action*="/cart" i] button, [data-action*="add-to-cart" i], [data-action*="addtocart" i], [class*="add-to-cart" i], [id*="add-to-cart" i], [class*="addtocart" i], [class*="btn-cart" i]')
    .find((e) => isReal(e) && !NOT_BUY.test(label(e)) && !isCallOrContact(e)); // class kiểu giỏ hàng nhưng chữ "Liên hệ báo giá" = nút xin báo giá
  const cartBtn = buttons.find((e) => /(thêm vào giỏ|cho vào giỏ|add to (cart|bag|basket)|giỏ hàng của bạn)/i.test(label(e)) && !isCallOrContact(e));
  const cartLink = findLink((l) => same(l) && /(^|\/)(gio-hang|cart|checkout|thanh-toan|basket)(\/|$|\?|\.)/.test(l.u.pathname.toLowerCase()));
  const BUY = /(^|\b)(mua ngay|mua hàng|chọn mua|đặt mua|buy now|order now|thêm vào giỏ|đặt hàng)(\b|$)/i;
  const NOT_ACTION = /(quy trình|quy chế|hướng dẫn|chính sách|quy định|điều khoản|cẩm nang|faq|tin tức|bài viết|liên hệ|giới thiệu|bảo mật|thanh toán)/i;
  const buyCandidates = qa('button, a, input[type=submit], input[type=button], [role=button], div.btn, div[class*="btn" i], div[class*="button" i], span[class*="btn" i]');
  const buyBtns = buyCandidates.filter((e) => isReal(e) && label(e).length <= 50 && BUY.test(label(e)) && !NOT_ACTION.test(label(e)) && !isCallOrContact(e) && !isInfoLink(e) && !(e.tagName !== 'A' && e.closest('a')));
  const orderLink = findLink((l) => /^(delivery|order|dat-?mon|giao-?hang|shop)\./.test(l.host) || /^(delivery|order online|đặt món|giao hàng|đặt món online)$/i.test(l.text));
  const priceCount = ((document.body?.innerText || '').match(/\d{1,3}(?:[.,]\d{3})+\s?(?:₫|đồng|vnđ|vnd|đ(?![a-zà-ỹ]))/gi) || []).length;
  let cartObserved = false;
  if (addToCart) { add('CART', `Nút thêm vào giỏ: "${short(label(addToCart) || addToCart.className)}"`); cartObserved = true; }
  else if (cartBtn) { add('CART', `Nút "${short(label(cartBtn))}"`); cartObserved = true; }
  else if (cartLink) { add('CART', `Liên kết giỏ hàng ${cartLink.u.pathname}`); cartObserved = true; }
  else if (buyBtns.length >= 3 && priceCount >= 3) { add('CART', `${buyBtns.length} nút "${short(label(buyBtns[0]))}" cạnh giá sản phẩm`); cartObserved = true; }
  else if (buyBtns.length) add('CART', `Chỉ có nút "${short(label(buyBtns[0]))}" (chưa thấy giỏ hàng)`, 'inferred');
  else if (orderLink) add('CART', `Đặt món/đặt hàng ở hệ thống riêng: ${orderLink.host}`, 'inferred');

  const codMention = /(thanh toán khi nhận hàng|ship\s*cod|thu hộ\s*cod|chuyển khoản ngân hàng)/i.test(text);
  if (cartObserved) {
    add('PAYMENT_COD', codMention ? 'Hỗ trợ thanh toán khi nhận hàng (COD) / chuyển khoản ngân hàng' : 'Đặt hàng cơ bản (COD / chuyển khoản) đi kèm giỏ hàng');
  } else if (codMention && buyBtns.length > 0) {
    add('PAYMENT_COD', 'Nội dung đặt hàng nhắc tới thanh toán COD / chuyển khoản', 'inferred');
  }

  // ---------- Tìm kiếm ----------
  const searchInput = qa('input[type=search], form[role=search] input, [role=search] input, input[name=s], input[name=q], input[name=keyword], input[name=key], input[name=search], input[name=query], input[name=k], input[placeholder*="tìm" i], input[placeholder*="search" i], input[aria-label*="tìm" i], input[aria-label*="search" i]').find((el) => isReal(el) && !el.closest('[id*="chat" i], [class*="chat" i]') && !/chat/i.test(el.id + ' ' + (el.name || '')));
  const searchBox = qa('[id*="search" i], [class*="search" i]').find((el) => shown(el) && !['INPUT', 'FORM'].includes(el.tagName) && !el.closest('[id*="chat" i], [class*="chat" i]') && /(tìm|search)/i.test(label(el)) && label(el).length < 80);
  const searchLink = findLink((l) => same(l) && /(^|\/)(tim-kiem|search)(\/|$|\?)|[?&](s|q|key|keyword)=/.test(l.path));
  const searchBtn = buttons.find((e) => /^(tìm kiếm|search)$/i.test(label(e)) || /search|tim-kiem/i.test(e.getAttribute('aria-label') || ''));
  if (searchInput) add('SEARCH', `Ô tìm kiếm ${searchInput.tagName.toLowerCase()}[name=${searchInput.getAttribute('name') || ''}] "${short(searchInput.getAttribute('placeholder') || '', 40)}"`);
  else if (searchBox) add('SEARCH', `Khung tìm kiếm "${short(label(searchBox))}"`);
  else if (searchLink) add('SEARCH', `Liên kết tìm kiếm ${searchLink.u.pathname}${searchLink.u.search}`);
  else if (searchBtn) add('SEARCH', `Nút tìm kiếm "${short(label(searchBtn) || searchBtn.getAttribute('aria-label') || '')}"`, 'inferred');

  // ---------- Bộ lọc ----------
  const FILTER_WORDS = /(bộ lọc|lọc theo|lọc sản phẩm|lọc kết quả|lọc nâng cao|lọc giá|khoảng giá|mức giá|giá từ|giá bán|thương hiệu|hãng sản xuất|hãng xe|dòng xe|tên xe|model xe|đời xe|năm sản xuất|xuất xứ|chất liệu|kích cỡ|kích thước|màu sắc|chọn danh mục|danh mục sản phẩm|loại sản phẩm|nhóm sản phẩm|phân loại|thuộc tính|car manufacturer|vehicle|production year|filter|refine|price range|brand|manufacturer|material|origin)/i;
  const isNonFilterForm = (el) => {
    if (el.querySelector('input[type=password], input[type=email], input[type=tel], textarea')) return true;
    if (el.querySelector('input[name*="phone" i], input[name*="tel" i], input[name*="email" i], input[name*="sdt" i], input[name*="address" i], input[name*="dia-chi" i]')) return true;
    const t = (el.innerText || '').slice(0, 400).toLowerCase();
    return /(đăng nhập|mật khẩu|thanh toán|checkout|họ và tên|đăng ký hợp tác|nhận báo giá)/.test(t);
  };
  const cmsFilterWidget = qa('.widget_layered_nav, .woocommerce-widget-layered-nav, .widget_price_filter, .price_slider_wrapper, .woof, .wpfFilterWrapper, .yith-wcan-filters, .facetwp-facet, .berocket_single_filter_widget, .jet-smart-filters, .prdctfltr_wc, [class*="product-filter" i], [class*="filter-product" i], [class*="box-filter" i], [class*="filter-box" i], [data-filter-group]')
    .find((el) => isReal(el) && !isNonFilterForm(el) && qa('input, select, a[href], [role=checkbox], [role=slider], [data-filter], [data-term]', el).length >= 2);
  const filterBox = qa('aside, form, [class*="filter" i], [id*="filter" i], [class*="facet" i], [class*="sidebar" i], [class*="refine" i], [class*="search" i], [id*="search" i], [class*="tim-kiem" i], [class*="timkiem" i], [id*="timkiem" i]')
    .filter((el) => shown(el) && el.tagName !== 'BODY' && !isNonFilterForm(el))
    .find((el) => {
      const controls = qa('input[type=checkbox], input[type=radio], input[type=range], select:not([name*=sort i]):not([name*=orderby i]):not([name*=lang i]):not([name*=currency i]), [role=checkbox], [role=slider], [role=option]', el).length;
      if (controls < 2) return false;
      const sample = ((el.innerText || '').slice(0, 1800) + ' ' + qa('select, input', el).map((c) => (c.getAttribute('name') || '') + ' ' + (c.getAttribute('aria-label') || '') + ' ' + (c.getAttribute('placeholder') || '')).join(' '));
      return FILTER_WORDS.test(sample);
    });
  const FACET_HEADING = /^(bộ lọc(\s+sản phẩm)?|lọc theo\s+\S.*|khoảng giá|mức giá|lọc giá|giá sản phẩm|thương hiệu|hãng sản xuất|hãng xe|dòng xe|đời xe|xuất xứ|màu sắc|kích cỡ|kích thước|chất liệu|price(\s+range)?|filter by\s+\S.*|brands?)$/i;
  const sidebarFilterBlock = qa('aside, [class*="sidebar" i], [class*="filter" i], [id*="filter" i], [class*="widget" i]')
    .filter((el) => isReal(el) && !el.closest('header, nav, footer') && !isNonFilterForm(el))
    .find((el) => {
      const hd = qa('h2, h3, h4, h5, .widget-title, [class*="filter-title" i], legend', el).find((h) => {
        const ht = label(h);
        return ht.length >= 4 && ht.length <= 45 && FACET_HEADING.test(ht);
      });
      return hd && qa('a[href], input[type=checkbox], input[type=radio], [role=checkbox], [data-filter]', el).length >= 3;
    });
  // Thanh lọc nhiều ô chọn đứng cạnh nhau (vd Hãng xe / Tên xe / Năm sản xuất) dù khung chứa không có class "filter"/"search"
  const facetSelects = qa('select').filter((s) => shown(s) && s.options.length >= 3
    && !/(sort|orderby|order_by|lang|language|currency|quantity|qty|so-?luong|tinh|province|city|quan|district)/i.test(`${s.name || ''} ${s.id || ''} ${s.className || ''}`)
    && !(s.closest('form') && isNonFilterForm(s.closest('form'))));
  const selectSample = (s) => `${s.options[0]?.text || ''} ${s.getAttribute('aria-label') || ''} ${s.name || ''} ${s.id || ''} ${s.closest('label')?.innerText || ''} ${s.previousElementSibling?.tagName === 'LABEL' ? s.previousElementSibling.innerText : ''}`;
  let selectFilterBar = null;
  for (const s of facetSelects) {
    let el = s.parentElement;
    for (let i = 0; i < 5 && el && el !== document.body; i++, el = el.parentElement) {
      const group = facetSelects.filter((x) => el.contains(x));
      if (group.length < 2) continue;
      const byWords = FILTER_WORDS.test(group.map(selectSample).join(' '));
      const byHandler = group.some((x) => /(search|filter|tim-?kiem|timkiem|loc_|loc\(|locsp|filter_)/i.test(`${x.getAttribute('onchange') || ''} ${x.getAttribute('data-action') || ''}`));
      if (byWords || byHandler) selectFilterBar = { el, group };
      break;
    }
    if (selectFilterBar) break;
  }
  const isProductPage = /"@type"\s*:\s*\[?\s*"product"/i.test(qa('script[type="application/ld+json"]').map((x) => x.textContent).join(' '));
  const filterLinks = isProductPage ? [] : links.filter((l) => same(l) && !/\/(products?|san-pham|sp)\/[^/]+\/?$/.test(l.u.pathname.toLowerCase()) && /[?&](brand|brands|vendor|manufacturer|maker|thuong-?hieu|hang|hang-?xe|dong-?xe|model|doi-?xe|nam|xuat-?xu|origin|price|gia|muc-?gia|khoang-?gia|min_?price|max_?price|price_?min|price_?max|filter[^=]*|f_[a-z0-9_-]+|query_type_[a-z0-9_-]+|attr[^=]*|pa_[a-z0-9_-]+|color|mau|mau-?sac|size|kich-?thuoc|kich-?co|chat-?lieu|material|category|cat|danh-?muc|loai)=[^&]+/.test(l.path));
  const distinctFilterUrls = [...new Set(filterLinks.map((l) => l.u.pathname + l.u.search))];
  const filterBtn = buttons.find((e) => /^(bộ lọc(\s+sản phẩm|\s+tìm kiếm|\s+nâng cao)?|lọc\s+(sản phẩm|nâng cao|kết quả)|lọc\s*&\s*sắp xếp|lọc|filters?|product\s+filters?|filter\s*&\s*sort)(\s*\(\d+\))?$/i.test(label(e)));
  if (cmsFilterWidget) add('FILTER', `Widget lọc sản phẩm: "${short(cmsFilterWidget.innerText || cmsFilterWidget.className, 70)}"`);
  else if (filterBox) add('FILTER', `Khối lọc có ô chọn: "${short(filterBox.innerText || '', 70)}"`);
  else if (selectFilterBar) add('FILTER', `Thanh lọc ${selectFilterBar.group.length} ô chọn: ${selectFilterBar.group.map((x) => short((x.options[0]?.text || x.name || '').trim(), 25)).join(' / ')}`);
  else if (sidebarFilterBlock) add('FILTER', `Cột lọc thuộc tính: "${short(sidebarFilterBlock.innerText || '', 70)}"`);
  else if (distinctFilterUrls.length >= 2) add('FILTER', `${distinctFilterUrls.length} liên kết lọc, ví dụ ${filterLinks[0].u.search}`);
  else if (filterBtn) add('FILTER', `Nút "${short(label(filterBtn))}"`);
  else if (qa('select[name*=sort i], select[name*=orderby i]').some(isReal)) add('FILTER', 'Chỉ có ô sắp xếp (chưa thấy bộ lọc thuộc tính)', 'inferred');

  // ---------- Form liên hệ ----------
  const isSearchOrCartForm = (f) => {
    if ((f.getAttribute('role') || '').toLowerCase() === 'search') return true;
    if (/\b(cart|woocommerce-cart-form|search-form|searchform)\b/i.test(f.className || '')) return true;
    if (f.querySelector('button[name="add-to-cart"], .single_add_to_cart_button')) return true;
    return false;
  };
  const SEARCHY = /(tìm|tim[-_ ]?kiem|search|seach|keyword|từ khóa|tu[-_ ]?khoa|^\s*(q|s|k|key)\b)/i;
  const hasContactField = (f) => {
    if (f.querySelector('textarea, input[type=email], input[type=tel]')) return true;
    const inputs = qa('input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=search]):not([type=checkbox]):not([type=radio])', f);
    const metaOf = (inp) => `${inp.getAttribute('name') || ''} ${inp.getAttribute('id') || ''} ${inp.getAttribute('placeholder') || ''} ${inp.getAttribute('aria-label') || ''}`;
    const contactLike = inputs.filter((inp) => {
      const meta = metaOf(inp);
      if (SEARCHY.test(meta)) return false; // ô "Nội dung tìm kiếm" là tìm kiếm, không phải liên hệ
      return /(phone|mobile|tel|sdt|sđt|dien[-_ ]?thoai|điện thoại|hotline|email|e-mail|loi[-_ ]?nhan|lời nhắn|noi[-_ ]?dung|nội dung|message)/i.test(meta);
    });
    if (!contactLike.length) return false;
    // chỉ 1 ô chữ: chỉ tính khi là số điện thoại / email (form "để lại SĐT"), không tính ô "nội dung" đơn lẻ
    return inputs.length >= 2 || contactLike.some((inp) => /(phone|mobile|tel|sdt|sđt|dien[-_ ]?thoai|điện thoại|email|e-mail)/i.test(metaOf(inp)));
  };
  const contactForms = qa('form').filter(isReal).filter((f) => !f.querySelector('input[type=password]') && !isSearchOrCartForm(f) && hasContactField(f));
  const gform = iframeSrcs.find((s) => /docs\.google\.com\/forms|forms\.gle/.test(s));
  if (contactForms.length) add('CONTACT_FORM', `${contactForms.length} form có trường liên hệ (${contactForms.map((f) => [...f.querySelectorAll('input[type=email],input[type=tel],textarea')].map((i) => i.type || i.tagName.toLowerCase()).join('+') || 'text').slice(0, 2).join('; ')})`);
  else if (gform) add('CONTACT_FORM', 'Google Form nhúng');
  // Landing đăng ký: form ≥ 5 trường, có ô lựa chọn, nội dung đăng ký/hợp tác (không phải đăng nhập, thanh toán, giỏ hàng)
  const leadForm = qa('form').filter(shown).find((f) => {
    const fields = f.querySelectorAll('input:not([type=hidden]):not([type=submit]):not([type=button]), select, textarea').length;
    const choices = f.querySelectorAll('input[type=radio], input[type=checkbox], select').length;
    const t = (f.innerText || '').toLowerCase();
    return fields >= 5 && choices >= 2 && /(đăng ký|hợp tác|đại lý|nhà phân phối|nhận báo giá|register|partner|distributor|get a quote)/.test(t) && !/(đăng nhập|mật khẩu|login|password|thanh toán|đặt hàng|checkout|giỏ hàng)/.test(t);
  });
  const landingBuilder = scriptSrcs.some((s) => /ladipage|ldpform|webcake|landingi|unbounce|instapage|leadpages|pagefly|gempages/.test(s)) || /ladipage|webcake/i.test(document.querySelector('meta[name=generator]')?.content || '');
  const landingPath = /(^|\/)(lp|landing(-page)?|chien-dich|campaign|khuyen-mai|uu-dai|promo)(\/|$|-|\.)/i.test(location.pathname);
  if (landingBuilder || (landingPath && leadForm)) add('LANDING', landingBuilder ? 'Trang dựng bằng công cụ landing page (LadiPage/Webcake…)' : `Trang landing ${location.pathname} có form đăng ký`);
  else if (leadForm) add('LANDING', `Form đăng ký ${leadForm.querySelectorAll('input:not([type=hidden]), select, textarea').length} trường: "${short(label(leadForm.closest('section,div') || leadForm), 70)}" — thường chỉ là form liên hệ / đăng ký hợp tác nâng cao, sale xác nhận`, 'inferred');

  // ---------- Kênh liên hệ ----------
  const zalo = findLink((l) => hostIs(l, 'zalo.me', 'chat.zalo.me', 'oa.zalo.me', 'zalo.vn'));
  const zaloWidget = scriptSrcs.find((s) => /sp\.zalo\.me|zalo\.me\/plugins/.test(s))
    || qa('#zalo-vr, .zalo-vr, .zalo-chat-widget, [class*="zalo-chat" i], [class*="btn-zalo" i], [class*="zalo-btn" i], [onclick*="zalo.me" i], [data-href*="zalo.me" i]').find(isReal);
  if (zalo) add('CHAT_ZALO', zalo.u.href);
  else if (zaloWidget) add('CHAT_ZALO', typeof zaloWidget === 'string' ? 'Widget chat Zalo' : `Nút chat Zalo (${zaloWidget.id || short(zaloWidget.className || '', 40)})`);
  const mess = findLink((l) => hostIs(l, 'm.me', 'messenger.com'));
  const messWidget = qa('.fb-customerchat, [class*="fb_customer_chat" i], [class*="fb-customerchat" i]')[0] || (/customerchat/.test(inlineJs) && /connect\.facebook\.net/.test(scriptSrcs.join(' ') + inlineJs));
  if (mess) add('MESSENGER', mess.u.href);
  else if (messWidget) add('MESSENGER', 'Plugin chat Messenger (customerchat)');
  const tel = findLink((l) => /^(tel|callto):/i.test(l.href));
  const phoneWidget = !tel && qa('#phone-vr, .phonering-alo-phone, [onclick*="tel:" i]').find(isReal);
  if (tel) add('PHONE_CALL', tel.href);
  else if (phoneWidget) add('PHONE_CALL', 'Nút gọi điện nổi (floating hotline)');
  const mapFrame = iframeSrcs.find((s) => /google\.[a-z.]+\/maps|maps\.google\.|google\.com\/maps\/embed/.test(s));
  const mapLink = findLink((l) => (/^(maps\.app\.goo\.gl|goo\.gl)$/.test(l.host) && /maps|\//.test(l.path)) || (/google\.[a-z.]+$/.test(l.host) && l.path.startsWith('/maps')));
  if (mapFrame) add('MAP', 'Bản đồ Google Maps nhúng');
  else if (mapLink) add('MAP', `Liên kết Google Maps ${short(mapLink.u.href, 80)}`);
  const SOCIAL_HOSTS = ['facebook.com', 'fb.com', 'youtube.com', 'tiktok.com', 'instagram.com', 'linkedin.com', 'twitter.com', 'x.com', 'pinterest.com', 'wa.me', 'whatsapp.com', 'threads.net', 't.me', 'telegram.me'];
  const socials = [...new Set(links.filter((l) => SOCIAL_HOSTS.some((h) => hostIs(l, h))).map((l) => l.host))];
  const shareWidget = scriptSrcs.find((s) => /addthis\.com|sharethis\.com|addtoany\.com/.test(s)) || qa('.addthis_inline_share_toolbox, .a2a_kit, .sharethis-inline-share-buttons, [class*="social-share" i], [class*="share-buttons" i]').find(isReal);
  if (socials.length) add('SOCIAL', socials.join(', ') + (shareWidget ? ' + nút chia sẻ' : ''));
  else if (shareWidget) add('SOCIAL', 'Nút chia sẻ mạng xã hội (AddThis/ShareThis/AddToAny)');
  const jsAll = scriptSrcs.join(' ') + '\n' + inlineJs;
  if (/googletagmanager\.com|google-analytics\.com|gtag\(|\bga\(['"]create/.test(jsAll)) add('ANALYTICS', 'Mã Google Analytics/GTM');
  if (/connect\.facebook\.net\/[^"']*fbevents|fbq\(['"]init/.test(jsAll)) add('ANALYTICS', 'Facebook Pixel');

  // ---------- Đa ngôn ngữ ----------
  const hreflang = [...new Set(qa('link[rel=alternate][hreflang]').map((l) => (l.getAttribute('hreflang') || '').toLowerCase().split('-')[0]).filter((x) => x && x !== 'x'))];
  const LANG_TEXT = /^(en|vi|vn|ja|jp|ko|kr|zh|cn|fr|de|th|english|tiếng việt|tiếng anh|vietnamese|日本語|한국어|中文|français|deutsch)$/i;
  const normLang = (raw) => {
    const s = String(raw || '').trim().toLowerCase();
    if (/^(vi|vn|tiếng việt|vietnamese)$/.test(s)) return 'vi';
    if (/^(en|english|tiếng anh)$/.test(s)) return 'en';
    if (/^(ja|jp|日本語)$/.test(s)) return 'ja';
    if (/^(ko|kr|한국어)$/.test(s)) return 'ko';
    if (/^(zh|cn|中文)$/.test(s)) return 'zh';
    if (/^(fr|français)$/.test(s)) return 'fr';
    if (/^(de|deutsch)$/.test(s)) return 'de';
    if (/^th$/.test(s)) return 'th';
    return s;
  };
  const isPlaceholderHref = (l) => {
    const raw = (l.href || '').trim();
    if (!raw || /^(#|javascript:)/i.test(raw)) {
      // Nút chuyển ngôn ngữ dùng JS thật (data-lang / onclick có đổi ngôn ngữ) vẫn hợp lệ; thẻ <a href="#"> rỗng trên web mẫu thì không
      return !(l.a.hasAttribute('data-lang') || l.a.hasAttribute('data-locale') || /lang|locale|googtrans/i.test(l.a.getAttribute('onclick') || ''));
    }
    return false;
  };
  const allLangLinks = links.filter((l) => same(l) && (LANG_TEXT.test(l.text) || /^\/(en|vi|vn|ja|jp|ko|kr|zh|cn|fr|de|th)(\/|$)|[?&](lang|language|hl)=/.test(l.path)));
  const langLinks = allLangLinks.filter((l) => !isPlaceholderHref(l));
  const linkCodes = [...new Set(langLinks.map((l) => normLang((l.path.match(/^\/([a-z]{2})(\/|$)/) || l.path.match(/[?&](?:lang|language|hl)=([a-z]{2})/) || [])[1] || l.text)).filter(Boolean))];
  // Nút chọn ngôn ngữ thường chỉ là cờ / ảnh trỏ sang ngôn ngữ KHÁC (vd trang "/" có cờ Anh → "/en/") → cộng ngôn ngữ của trang đang xem
  const pageCode = normLang((location.pathname.match(/^\/([a-z]{2})(\/|$)/) || [])[1] || (document.documentElement.lang || '').slice(0, 2) || 'page');
  const langCodes = linkCodes.length && !linkCodes.includes(pageCode) ? [...linkCodes, pageCode] : linkCodes;
  if (hreflang.length > 1) add('MULTILANG', `hreflang: ${hreflang.join(', ')}`);
  else if (langLinks.length && (langCodes.length >= 2 || langLinks.some((l) => LANG_TEXT.test(l.text)))) add('MULTILANG', `Nút chuyển ngôn ngữ: ${langLinks.slice(0, 3).map((l) => l.text || l.u.pathname).join(', ')}`);
  else if (allLangLinks.length >= 2) add('MULTILANG', `Nút chuyển ngôn ngữ chưa gắn liên kết thực tế (${allLangLinks.slice(0, 3).map((l) => l.text || l.href).join(', ')}) — sale xác nhận`, 'inferred');

  // ---------- Tài khoản, thành viên ----------
  // Chỉ tính ô mật khẩu / nút đăng nhập HIỂN THỊ thật trên trang (bỏ popup đăng nhập ẩn mặc định của theme WordPress/WooCommerce/Flatsome)
  const pwd = qa('input[type=password]').find(shown);
  const LOGIN_PATH = /(^|\/)(dang-nhap|dang-ky|login|log-in|signin|sign-in|register|signup|sign-up|my-account|tai-khoan|account|customer\/account|member)(\/|$|\?|\.)/;
  const loginLink = findLink((l) => same(l) && LOGIN_PATH.test(l.u.pathname.toLowerCase()));
  const loginText = findLink((l) => /^(đăng nhập|đăng ký|login|log in|sign in|sign up|tài khoản( của tôi)?|my account)$/i.test(l.text));
  const loginBtn = buttons.find((e) => shown(e) && /^(đăng nhập|login|log in|sign in)$/i.test(label(e)));
  if (pwd) add('MEMBER_LOGIN', 'Form đăng nhập (ô mật khẩu)');
  else if (loginLink) add('MEMBER_LOGIN', `Liên kết ${loginLink.u.pathname}`);
  else if (loginText && same(loginText)) add('MEMBER_LOGIN', `Liên kết "${loginText.text}"`);
  else if (loginText || loginBtn) add('MEMBER_LOGIN', `"${(loginText || {}).text || label(loginBtn)}" ${loginText && !same(loginText) ? '→ ' + loginText.host + ' (hệ thống ngoài)' : ''}`, 'inferred');
  const loyaltyLink = findLink((l) => same(l) && (/^\/[^/]*(tich-diem|loyalty|rewards?|diem-thuong|thanh-vien-than-thiet|membership)[^/]*\/?$/.test(l.u.pathname.toLowerCase()) || (/^(tích điểm|điểm thưởng|thành viên thân thiết|rewards?|loyalty|membership)$/i.test(l.text))));
  if (loyaltyLink) add('LOYALTY', `Liên kết ${loyaltyLink.u.pathname}`);
  else if (/(tích điểm|điểm thưởng|hạng thành viên|loyalty|reward points)/i.test(lower)) add('LOYALTY', 'Nội dung nhắc tới tích điểm/hạng thành viên', 'inferred');

  // ---------- Nội dung ----------
  const blogLink = findLink((l) => same(l) && /(^|\/)(tin-tuc|blogs?|news|bai-viet|kien-thuc|cam-nang|tin-tuc-su-kien|articles?|posts?|kinh-nghiem[a-z-]*|meo-hay|goc-tu-van)(\/|$|\?|\.)/.test(l.u.pathname.toLowerCase()));
  if (blogLink) add('BLOG', `Liên kết ${blogLink.u.pathname}`);
  else if (qa('article').filter(isReal).length >= 2) add('BLOG', 'Danh sách bài <article>', 'inferred');
  const priceMatches = text.match(/\d{1,3}(?:[.,]\d{3})+\s?(?:₫|đồng|vnđ|vnd|đ(?![a-zà-ỹ]))|(?:₫|\$|usd)\s?\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{2})?/gi) || [];
  const jsonld = qa('script[type="application/ld+json"]').map((s) => s.textContent).join(' ');
  const productSchema = /"@type"\s*:\s*\[?\s*"product"/i.test(jsonld) || document.querySelector('meta[property="og:type"][content*="product" i]') != null;
  const productLink = findLink((l) => same(l) && /(^|\/)(san-pham|products?|shop|cua-hang|collections|danh-muc|menu|thuc-don)(\/|$|\?)/.test(l.u.pathname.toLowerCase()));
  if (productSchema) add('PRODUCT_CATALOG', 'Schema.org Product / og:type product');
  else if (priceMatches.length >= 3) add('PRODUCT_CATALOG', `${priceMatches.length} giá hiển thị (ví dụ ${priceMatches[0]})`);
  else if (productLink) add('PRODUCT_CATALOG', `Liên kết ${productLink.u.pathname}`, 'inferred');

  // ---------- Thanh toán, đặt lịch, chat ----------
  const PAY = /(vnpay|momo|zalopay|onepay|payoo|vietqr|napas|alepay|9pay|appotapay)/;
  const payImg = qa('img').find((i) => PAY.test(((i.getAttribute('src') || '') + ' ' + (i.getAttribute('alt') || '')).toLowerCase()));
  if (payImg || PAY.test(lower)) add('PAYMENT_ONLINE', payImg ? `Logo cổng thanh toán (${short(payImg.getAttribute('alt') || payImg.getAttribute('src') || '', 50)})` : 'Nội dung nhắc tới cổng thanh toán', 'inferred');
  // Vận chuyển: ô tính phí / ước tính thời gian giao theo địa chỉ, hoặc logo đơn vị vận chuyển (kết nối API hay chỉ bảng giá tay → sale xác nhận)
  const SHIP_CO = /(giaohangnhanh|ghn\.vn|giaohangtietkiem|ghtk|viettelpost|vnpost|j&t|jtexpress|ninjavan|ahamove|best-?express|grabexpress|lalamove)/i;
  const shipCalc = /(ước tính (thời gian|phí) (giao|vận chuyển)|tính phí (vận chuyển|giao hàng|ship)|phí vận chuyển dự kiến|where do you want to ship|estimated delivery|shipping (fee|cost) calculator|giao đến:\s*chọn)/i.test(text);
  const shipLogo = qa('img').find((i) => SHIP_CO.test(`${i.getAttribute('src') || ''} ${i.getAttribute('alt') || ''}`));
  if (shipCalc) add('SHIPPING', 'Ô tính phí / ước tính thời gian giao hàng theo địa chỉ — hỏi khách có kết nối API đơn vị vận chuyển không', 'inferred');
  else if (shipLogo) add('SHIPPING', `Logo đơn vị vận chuyển (${short(shipLogo.getAttribute('alt') || shipLogo.getAttribute('src') || '', 50)})`, 'inferred');
  // Mini game / vòng quay may mắn nhận ưu đãi
  const gameEl = qa('[class*="lucky-wheel" i], [class*="luckywheel" i], [id*="lucky" i], [class*="vong-quay" i], [class*="vongquay" i], [class*="wheel-of-fortune" i], [class*="spin-wheel" i], [class*="minigame" i]').find(isReal);
  if (gameEl || /(vòng quay may mắn|quay số trúng thưởng|mini ?game|lật thẻ trúng)/i.test(text)) add('QR_GAME', gameEl ? `Khối mini game / vòng quay (${short(gameEl.id || gameEl.className || '', 40)})` : 'Nội dung nhắc tới mini game / vòng quay may mắn', 'inferred');
  // Tra cứu đơn hàng: trang kiểm tra đơn đi kèm giỏ hàng (ghi vào dẫn chứng giỏ hàng cho sale thấy)
  const orderTrack = findLink((l) => same(l) && (/(kiem-tra-don|tra-cuu-don|order-tracking|track-order|theo-doi-don)/.test(l.path) || /^(kiểm tra đơn hàng|tra cứu đơn hàng|theo dõi đơn hàng|track order)$/i.test(l.text)));
  if (orderTrack && cartObserved) add('CART', `Có trang tra cứu đơn hàng ${orderTrack.u.pathname}`);
  const BOOK_HOSTS = ['tablecheck.com', 'opentable.com', 'quandoo.com', 'resy.com', 'eatigo.com', 'pasgo.vn', 'booking.com', 'agoda.com', 'calendly.com', 'simplybook.me', 'setmore.com', 'fresha.com'];
  const isBookingSearchForm = (f) => {
    const act = (f.getAttribute('action') || '').toLowerCase();
    const meta = `${f.id || ''} ${f.className || ''}`.toLowerCase();
    const submits = qa('button[type=submit], button:not([type]), input[type=submit]', f).map(label).join(' ');
    const hasBookSubmit = /(đặt|book|reserv|xác nhận|confirm|gửi|submit|thanh toán|checkout)/i.test(submits);
    const hasSearchSubmit = /(tìm|search|lọc|filter|tra cứu)/i.test(submits);
    return !hasBookSubmit && (hasSearchSubmit || /search|tim-?kiem|filter/i.test(act) || /\bsearch[-_ ]?form\b/i.test(meta));
  };
  const isContactTarget = (l) => {
    const raw = (l.href || '').trim();
    if (!raw || /^(#|javascript:|tel:|mailto:)/i.test(raw)) return true;
    if (hostIs(l, 'zalo.me', 'm.me')) return true;
    return /(^|\/)(lien-he|contact|contact-us|tu-van|bao-gia)(\/|$|\?|\.)/i.test(l.u?.pathname || '');
  };
  const bookExt = findLink((l) => BOOK_HOSTS.some((h) => hostIs(l, h)));
  const bookPath = findLink((l) => same(l) && /(^|\/)(dat-ban|dat-lich|dat-cho|dat-phong|dat-hen|booking|reservations?|book-a-table|book-now)(\/|$|\?|\.)/.test(l.u.pathname.toLowerCase()));
  const bookForm = qa('form').filter(isReal).find((f) => !isBookingSearchForm(f) && f.querySelector('input[type=date], input[type=time], input[type=datetime-local], input[name*=date i], input[name*=ngay i], input[name*=checkin i], input[name*=check_in i]') && /(đặt bàn|đặt lịch|đặt chỗ|đặt phòng|đặt tour|đặt vé|đặt hẹn|lưu trú|số khách|booking|reservation|reserve|book|check-?in)/i.test(f.innerText || ''));
  const bookSub = findLink((l) => /^(booking|reservations?|reserve|book|datban|dat-ban|datlich|dat-lich)\./.test(l.host));
  const bookCta = findLink((l) => /^(reservations?|đặt bàn|đặt bàn ngay|đặt chỗ|đặt phòng|đặt phòng ngay|đặt tour|đặt tour ngay|đặt vé|book a table|book now|book tour|đặt lịch hẹn)$/i.test(l.text) && !isContactTarget(l) && !/tư vấn/i.test(l.text));
  const bookBtn = buttons.find((e) => /(đặt bàn|đặt lịch|đặt chỗ|đặt phòng|đặt tour|đặt vé|đặt hẹn|booking|book now|book a table|book tour|reservation|reserve)/i.test(label(e)) && !/tư vấn/i.test(label(e)));
  const bookBtnIsContact = bookBtn?.tagName === 'A' && (() => {
    const href = (bookBtn.getAttribute('href') || '').trim();
    if (!href || /^(#|javascript:|tel:|mailto:)/i.test(href)) return true;
    try { const u = new URL(href, location.href); return /(^|\/)(lien-he|contact|contact-us|tu-van|bao-gia)(\/|$|\?|\.)/i.test(u.pathname); } catch { return false; }
  })();
  const hasBookingCalendar = bookBtn && !bookBtnIsContact && (/(lịch\s*&\s*giá|ngày khởi hành|ngày nhận phòng|chọn ngày|số khách\s*\d)/i.test(text) || qa('[class*="calendar" i], [class*="datepicker" i], input[type=date]').some(isReal));
  if (bookForm) add('BOOKING', `Form đặt chỗ có chọn ngày/giờ`);
  else if (bookExt) add('BOOKING', `Liên kết hệ thống đặt chỗ ${bookExt.host}`);
  else if (bookSub) add('BOOKING', `Hệ thống đặt chỗ ${bookSub.host}`);
  else if (bookCta) add('BOOKING', `Nút "${short(bookCta.text)}" → ${short(bookCta.u ? bookCta.u.href : bookCta.href, 60)}`);
  else if (bookPath) add('BOOKING', `Liên kết ${bookPath.u.pathname}`);
  else if (hasBookingCalendar) add('BOOKING', `Lịch chọn ngày & nút "${short(label(bookBtn))}"`);
  else if (bookBtn) add('BOOKING', `Nút "${short(label(bookBtn))}"`, 'inferred');
  else if (/(đặt bàn|đặt lịch|đặt chỗ|đặt phòng|booking|reservation)/i.test(lower)) add('BOOKING', 'Nội dung nhắc tới đặt chỗ', 'inferred');
  const CHAT = /(tawk\.to|subiz|crisp\.chat|tidio|intercom|livechatinc|fchat\.vn|botpress|chatwoot|static\.zdassets|zopim|botbanhang|ahachat|cxgenie|dialogflow|smax\.ai|chatbase|vbot)/;
  const BOT_SCRIPTED = /(fchat\.vn|botbanhang|ahachat|smax\.ai|manychat|harafunnel)/; // chatbot kịch bản thu SĐT
  const BOT_AI = /(cxgenie|dialogflow|chatbase|botpress|vbot|openai|gpt)/; // chatbot AI
  const chatJs = scriptSrcs.find((s) => CHAT.test(s) || BOT_SCRIPTED.test(s)) || iframeSrcs.find((s) => CHAT.test(s));
  if (chatJs && BOT_SCRIPTED.test(chatJs)) add('LEAD_CHATBOT', `Chatbot kịch bản (${short(chatJs.replace(/^https?:\/\//, ''), 50)})`, 'inferred');
  else if (chatJs && BOT_AI.test(chatJs)) add('AI_ASSISTANT', `Chatbot AI (${short(chatJs.replace(/^https?:\/\//, ''), 50)})`, 'inferred');
  else if (chatJs) add('AI_ASSISTANT', `Widget chat trực tuyến (${short(chatJs.replace(/^https?:\/\//, ''), 50)}) — cần hỏi có dùng AI không`, 'inferred');
  const market = findLink((l) => hostIs(l, 'shopee.vn', 'lazada.vn', 'tiki.vn') || (hostIs(l, 'tiktok.com') && /shop/.test(l.path)));
  if (market) add('OMNI_SYNC', `Liên kết sàn: ${market.host}`, 'inferred');

  // ---------- Tính năng nền tảng & cơ bản của website (Responsive, SEO, SSL, Tốc độ, GSC, BCT) ----------
  const viewportMeta = document.querySelector('meta[name="viewport"]')?.getAttribute('content') || '';
  if (/(width\s*=\s*device-width|initial-scale)/i.test(viewportMeta)) {
    add('RESPONSIVE', `Thẻ viewport tương thích đa thiết bị (${short(viewportMeta, 60)})`);
  }
  const metaDesc = (document.querySelector('meta[name="description"]')?.getAttribute('content') || '').trim();
  const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';
  const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content') || '';
  if (metaDesc.length >= 10 || canonical || ogTitle || jsonld.trim().length > 20) {
    const seoParts = [
      metaDesc.length >= 10 && 'meta description',
      canonical && 'canonical',
      ogTitle && 'OpenGraph',
      jsonld.trim().length > 20 && 'Schema JSON-LD',
    ].filter(Boolean);
    add('SEO', `Cấu trúc chuẩn SEO kỹ thuật (${seoParts.join(', ')})`);
  }
  if (location.protocol === 'https:' && document.body && document.body.children.length > 0) {
    add('SSL_BACKUP', 'Chứng chỉ bảo mật SSL (kết nối HTTPS)');
  }
  const gscMeta = document.querySelector('meta[name="google-site-verification"]');
  const sitemapLink = document.querySelector('link[rel="sitemap"]');
  if (gscMeta) add('GSC_INDEX', 'Thẻ xác minh Google Search Console (google-site-verification)');
  else if (sitemapLink) add('GSC_INDEX', `Liên kết Sitemap (${short(sitemapLink.getAttribute('href') || '', 60)})`);
  const lazyOrWebp = qa('img[loading="lazy"], img[data-src], img[data-lazy-src], img[data-litespeed-src], source[type="image/webp"], img[src*=".webp" i]');
  if (lazyOrWebp.length >= 2) {
    add('PAGE_SPEED', `Tối ưu tải ảnh nhanh (${lazyOrWebp.length} phần tử WebP / Lazy-load)`);
  }
  const bctLink = findLink((l) => hostIs(l, 'online.gov.vn'));
  if (bctLink) add('BCT_NOTIFY', `Logo / liên kết Bộ Công Thương (${short(bctLink.u.href, 70)})`, 'inferred');

  // Gợi ý loại trang (để đếm sản phẩm khi URL không có chữ "san-pham")
  const isHomePage = location.pathname === '/' || /^\/(index\.(html?|php))?$/i.test(location.pathname);
  const isInfoPage = /(^|\/)(gioi-thieu|about|lien-he|contact|chinh-sach|policy|dieu-khoan|huong-dan|quy-trinh|quy-che|tuyen-dung|career|tin-tuc|blog|news)(\/|$|\.)/i.test(location.pathname);
  const hasCart = !!(addToCart || cartBtn);
  const hasBuyAction = !!(hasCart || buyBtns.length > 0);
  const isListUrl = /(^|\/)(san-pham|products?|shop|danh-muc|category|collections?)(\/|$)/i.test(location.pathname) && (location.pathname.endsWith('/') || !/\.[a-z0-9]+$/i.test(location.pathname));
  const h1El = qa('h1').find((h) => isReal(h) && label(h).length > 2);
  const isSingleProductTitle = h1El && !/(trang chủ|sản phẩm|tin tức|giới thiệu|liên hệ|dịch vụ|home|shop|products?|category|news|blog)/i.test(label(h1El));

  let pageKind = null;
  if (isHomePage) {
    pageKind = priceMatches.length >= 6 ? 'product_list' : null;
  } else if (!isInfoPage) {
    if (productSchema) {
      pageKind = 'product_detail';
    } else if (hasBuyAction && isSingleProductTitle && !isListUrl) {
      pageKind = 'product_detail';
    } else if (hasCart && priceMatches.length >= 1 && priceMatches.length <= 4 && !isListUrl) {
      pageKind = 'product_detail';
    } else if (priceMatches.length >= 6 || (isListUrl && priceMatches.length >= 2)) {
      pageKind = 'product_list';
    }
  }

  // ---------- Độ phức tạp giao diện (để đánh giá mức may đo M1–M8) ----------
  const allEls = document.getElementsByTagName('*');
  const navLinks = qa('header a[href], nav a[href], [class*="menu" i] a[href], [class*="header" i] a[href]').length;
  // Chỉ đếm khung slider ngoài cùng (không đếm từng slide / nút / chấm phân trang bên trong — trước đây 1 slider bị đếm thành hàng chục)
  const CAROUSEL = '[class*="swiper" i], [class*="slick" i], [class*="carousel" i], [class*="owl-" i], [class*="splide" i], [class*="slider" i]';
  const carousels = qa(CAROUSEL).filter((e) => isReal(e) && !e.parentElement?.closest(CAROUSEL)).length;
  let animated = 0;
  for (let i = 0, n = Math.min(allEls.length, 2500); i < n; i++) { const cs = getComputedStyle(allEls[i]); if ((cs.animationName && cs.animationName !== 'none') || (cs.transitionDuration && cs.transitionDuration !== '0s')) animated++; }
  const framework = window.__NEXT_DATA__ || document.getElementById('__next') || scriptSrcs.some((s) => s.includes('/_next/')) || self.__next_f ? 'Next.js' : window.__NUXT__ || document.getElementById('__nuxt') ? 'Nuxt' : document.querySelector('[ng-version]') ? 'Angular' : document.querySelector('[data-reactroot], #root > div') && scriptSrcs.some((s) => /react|chunk|bundle/.test(s)) ? 'React' : document.querySelector('[data-v-app], #app[data-v-]') ? 'Vue' : null;
  const metrics = {
    elements: allEls.length, links: links.length, nav_links: navLinks, images: qa('img').length,
    forms: qa('form').filter(isReal).length, iframes: iframeSrcs.length, carousels, animated,
    height: Math.round(document.documentElement.scrollHeight), text_len: text.length, framework,
    languages: Math.max(hreflang.length, langCodes.length),
  };
  try {
    const imgs = performance.getEntriesByType('resource').filter((e) => e.initiatorType === 'img' || /\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(e.name));
    const sized = imgs.map((e) => e.encodedBodySize || e.transferSize || 0).filter((b) => b > 200); // bỏ ảnh giả 1×1 của chế độ quét nhẹ
    metrics.img_bytes = sized.reduce((n, b) => n + b, 0); metrics.img_sized = sized.length;
  } catch { metrics.img_bytes = 0; metrics.img_sized = 0; }

  const gen = document.querySelector('meta[name=generator]')?.getAttribute('content')
    || (scriptSrcs.some((s) => s.includes('/wp-content/') || s.includes('/wp-includes/')) ? 'WordPress' : scriptSrcs.some((s) => s.includes('cdn.shopify')) ? 'Shopify' : scriptSrcs.some((s) => s.includes('haravan')) ? 'Haravan' : scriptSrcs.some((s) => /bizweb|sapo/.test(s)) ? 'Sapo' : null);
  return {
    title: document.title,
    lang: document.documentElement.lang || null,
    generator: gen,
    links: links.map((l) => l.href),
    text_excerpt: text.slice(0, 3000),
    price_count: priceMatches.length,
    product_schema: productSchema,
    page_kind: pageKind,
    pagination_max: (() => {
      // số trang lớn nhất trong khối phân trang (?page=12, /page/12, trang-12, &page=12…)
      let max = 1;
      for (const a of qa('a[href]')) {
        const href = a.getAttribute('href') || '';
        const m = href.match(/(?:[?&](?:page|paged|p|trang)=|\/page\/|\/trang-|[?&]pg=)(\d{1,4})\b/i);
        if (m) max = Math.max(max, Number(m[1]));
        else if (/^\d{1,4}$/.test((a.textContent || '').trim()) && a.closest('[class*="pag" i], nav[aria-label*="pag" i], [class*="phan-trang" i]')) max = Math.max(max, Number(a.textContent.trim()));
      }
      return max > 500 ? 1 : max; // số quá lớn thường không phải phân trang
    })(),
    list_items: (() => {
      let best = { count: 0, titles: [] };
      const sig = (x) => x.tagName + '.' + [...x.classList].sort().join('.');
      const done = new Set();
      for (const h of qa('h2, h3, h4').filter(shown)) {
        let el = h;
        for (let i = 0; i < 6 && el && el.parentElement; i++, el = el.parentElement) {
          const par = el.parentElement;
          if (done.has(par) || par.closest('header, nav, footer, aside, [class*="menu" i]')) break;
          const same = [...par.children].filter((c) => sig(c) === sig(el) && c.querySelector('h2, h3, h4'));
          if (same.length >= 3) {
            done.add(par);
            const titles = [...new Set(same.map((c) => (c.querySelector('h2, h3, h4')?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 90)).filter((t) => t.length > 6))];
            if (titles.length > best.count) best = { count: titles.length, titles: titles.slice(0, 5) };
            break;
          }
        }
      }
      // Cách 2: thẻ không có tiêu đề h2–h4 (tên nằm trong liên kết, vd lưới sản phẩm "ảnh + tên") → đếm liên kết khác nhau
      // trong nhóm thẻ lặp lại cùng kiểu
      const groups = new Map();
      for (const a of qa('a[href]')) {
        const text = (a.textContent || '').trim().replace(/\s+/g, ' ');
        const href = a.getAttribute('href') || '';
        if (text.length < 8 || /^(#|javascript:|tel:|mailto:)/i.test(href) || a.closest('header, nav, footer, aside, [class*="menu" i]')) continue;
        let el = a;
        for (let i = 0; i < 6 && el.parentElement; i++, el = el.parentElement) {
          const par = el.parentElement;
          if (par.closest('header, nav, footer, aside, [class*="menu" i]')) break;
          if ([...par.children].filter((c) => sig(c) === sig(el)).length >= 3) {
            const g = groups.get(par) || new Map();
            if (!g.has(href)) g.set(href, text.slice(0, 90));
            groups.set(par, g);
            break;
          }
        }
      }
      for (const g of groups.values()) if (g.size > best.count) best = { count: g.size, titles: [...g.values()].slice(0, 5) };
      return best;
    })(),
    metrics,
    features: out,
  };
}
