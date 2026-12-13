// Quét chuyên sâu tài liệu yêu cầu tính năng (.docx, .xlsx, .csv, .pdf, .txt...) và phân tích độ phức tạp.
// Đầu ra hoàn toàn TẤT ĐỊNH, minh bạch 6 tiêu chí, chống thổi giá & chống bỏ sót phạm vi:
//  1. Tự động phân vùng tài liệu: loại bỏ điều khoản pháp lý hợp đồng chung (ĐIỀU 1..15, Căn cứ, Chữ ký, SLA vận hành)
//     và nhận diện các hạng mục quyền lợi gói chuẩn để không tính nhầm thành module lập trình riêng.
//  2. Tự động phát hiện và loại trừ toàn bộ phân hệ khách ghi sang GIAI ĐOẠN 2 / Phase 2, quy trình cũ, ví dụ minh họa.
//  3. Gom nhóm thông minh theo cấu trúc phân hệ (Hierarchical Module Grouping): gộp các gạch đầu dòng con thuộc cùng một
//     nghiệp vụ đặc thù thành 1 Module hoàn chỉnh với định mức giờ PERT (O/M/P) sát thực tế thay vì cắt vụn từng câu.
//  4. Quy đổi sang thang M1–M8, bố cục S1–S8, dung lượng Hosting (GB), danh sách vai trò, hệ thống tích hợp & cảnh báo rủi ro.

import { strip, scanLineFeatures, segmentScopedLines, BOILERPLATE_RE } from './brief.js';
import { estimateStorage } from './volume.js';

const NAMES = { 1: 'Tối giản', 2: 'Cơ bản', 3: 'Tiêu chuẩn', 4: 'Mở rộng', 5: 'Nâng cao', 6: 'Phức tạp', 7: 'Chuyên sâu', 8: 'Cao cấp' };
const fmt = (n) => Number(n || 0).toLocaleString('vi-VN');

export const FILE_RUBRIC = [
  {
    key: 'pages_structure',
    title: 'Cấu trúc trang & Sơ đồ nội dung',
    how: 'Số mẫu trang / màn hình chức năng phát hiện hoặc suy ra từ tài liệu',
    bands: [
      { lt: 8, label: 'Gọn (≤ 7 mẫu trang · S1–S2)', pts: 0 },
      { lt: 13, label: 'Tiêu chuẩn (8 – 12 mẫu trang · S3–S4)', pts: 1 },
      { lt: 20, label: 'Mở rộng (13 – 19 mẫu trang · S5–S6)', pts: 2 },
      { lt: Infinity, label: 'Đa phân hệ / Cổng lớn (≥ 20 mẫu trang · S7–S8)', pts: 3 },
    ],
  },
  {
    key: 'ui_custom',
    title: 'Mức độ thiết kế UI/UX & Hiệu ứng',
    how: 'Yêu cầu giao diện mẫu chuẩn, thiết kế độc quyền Figma/StoryBrand hay tương tác động/3D',
    bands: [
      { lt: 1, label: 'Mẫu chuẩn / Thay màu & nội dung cơ bản', pts: 0 },
      { lt: 2, label: 'Tùy chỉnh nhận diện, lắp ghép Section & Landing', pts: 1 },
      { lt: 3, label: 'Thiết kế UI/UX độc quyền (Figma / StoryBrand / AIDA)', pts: 2 },
      { lt: Infinity, label: 'Tương tác nâng cao (Animation, 3D/VR/360, Builder)', pts: 3 },
    ],
  },
  {
    key: 'business_logic',
    title: 'Độ sâu nghiệp vụ & Phân quyền vai trò',
    how: 'Luồng tương tác người dùng, số vai trò & quy tắc xử lý đơn hàng/thành viên',
    bands: [
      { lt: 1, label: 'Giới thiệu thông tin & thu thập liên hệ (1 chiều)', pts: 0 },
      { lt: 2, label: 'Bán hàng giỏ hàng / tài khoản cơ bản', pts: 1 },
      { lt: 3, label: 'Nghiệp vụ nâng cao (Loyalty, Đặt lịch, Mini Game, Tracking)', pts: 2 },
      { lt: Infinity, label: 'Đa vai trò B2B / Quy trình duyệt đa bộ phận & đối soát', pts: 3 },
    ],
  },
  {
    key: 'integrations',
    title: 'Tích hợp hệ thống & Kết nối bên thứ ba',
    how: 'Số lượng & độ sâu kết nối API (cổng thanh toán, vận chuyển, Omni, tỷ giá, AI, ERP/CRM)',
    bands: [
      { lt: 1, label: 'Widget cơ bản (Zalo, Messenger, Maps, GA4)', pts: 0 },
      { lt: 2, label: 'Kết nối Thanh toán / Vận chuyển / API tỷ giá & Mail tự động', pts: 1 },
      { lt: 3, label: 'Đồng bộ đa kênh Omni / Cổng quốc tế / Trợ lý AI', pts: 2 },
      { lt: Infinity, label: 'Tích hợp hai chiều ERP / CRM / Core API / SSO', pts: 3 },
    ],
  },
  {
    key: 'data_i18n',
    title: 'Quy mô dữ liệu, Đa ngôn ngữ & Chuyển đổi',
    how: 'Khối lượng sản phẩm/bài viết, số ngôn ngữ và yêu cầu migrate dữ liệu web cũ',
    bands: [
      { lt: 1, label: 'Gọn (1 ngôn ngữ, dữ liệu khởi tạo < 300 mục)', pts: 0 },
      { lt: 2, label: 'Vừa (Song ngữ, 300–1.500 mục hoặc chuyển dữ liệu web cũ)', pts: 1 },
      { lt: 3, label: 'Lớn (≥ 3 ngôn ngữ, mở rộng quốc tế hoặc 1.500–5.000 mục)', pts: 2 },
      { lt: Infinity, label: 'Quy mô Global / Dữ liệu lớn (> 5.000 mục hoặc ≥ 4 ngôn ngữ)', pts: 3 },
    ],
  },
  {
    key: 'custom_bespoke',
    title: 'Phân hệ lập trình đặc thù & Hạ tầng/Bảo mật',
    how: 'Số phân hệ/module viết riêng ngoài gói chuẩn & yêu cầu SLA/bảo mật/chịu tải',
    bands: [
      { lt: 1, label: '100% nằm trong danh mục gói chuẩn', pts: 0 },
      { lt: 2, label: '1 – 2 chức năng tùy chỉnh ngoài gói', pts: 1 },
      { lt: 3, label: '3 – 4 phân hệ đặc thù hoặc yêu cầu hạ tầng/bảo mật riêng', pts: 2 },
      { lt: Infinity, label: '≥ 5 phân hệ viết riêng hoặc kiến trúc Enterprise (SSO/Pentest/On-Prem/Realtime)', pts: 3 },
    ],
  },
];

export const FILE_LEVEL_FROM = [0, 2, 4, 6, 8, 10, 12, 14];
export const FILE_ENTERPRISE_FROM = 16;
export const FILE_MAX_SCORE = FILE_RUBRIC.reduce((n, r) => n + r.bands[r.bands.length - 1].pts, 0);
export const FILE_SCALE_TEXT = FILE_LEVEL_FROM.map((from, i) => {
  const to = i < 7 ? FILE_LEVEL_FROM[i + 1] - 1 : null;
  return `${to == null ? `${from}+` : from === to ? from : `${from}–${to}`} điểm → M${i + 1}`;
}).join(' · ') + ` · từ ${FILE_ENTERPRISE_FROM} điểm: Enterprise`;

const bandOf = (rub, v) => Math.max(0, rub.bands.findIndex((b) => Number(v || 0) < b.lt));

export function fileLevelFromScore(score) {
  let i = 0;
  while (i < 7 && score >= FILE_LEVEL_FROM[i + 1]) i++;
  const level = i + 1;
  const lo = FILE_LEVEL_FROM[i];
  const next = i < 7 ? FILE_LEVEL_FROM[i + 1] : FILE_ENTERPRISE_FROM;
  const enterprise = score >= FILE_ENTERPRISE_FROM;
  const fraction = enterprise ? 1 : next > lo ? Math.round(((score - lo) / (next - lo)) * 100) / 100 : 0;
  return { level, name: NAMES[level], fraction, enterprise };
}

function displayFileMetric(key, ms) {
  switch (key) {
    case 'pages_structure':
      return ms.pages_detail || `~${fmt(ms.pages_count || ms.pages_structure || 6)} mẫu trang${ms.sitemap_level ? ` (S${ms.sitemap_level})` : ''}`;
    case 'ui_custom':
      return ms.ui_detail || (ms.ui_custom >= 3 ? 'Hiệu ứng / tương tác cao' : ms.ui_custom === 2 ? 'Thiết kế UI/UX riêng' : ms.ui_custom === 1 ? 'Tùy chỉnh Section / Landing' : 'Theo mẫu chuẩn');
    case 'business_logic':
      return ms.logic_detail || (ms.business_logic >= 3 ? 'Đa vai trò / B2B' : ms.business_logic === 2 ? 'Thành viên / Đặt lịch / Loyalty' : ms.business_logic === 1 ? 'Giỏ hàng & đơn hàng' : 'Giới thiệu & liên hệ');
    case 'integrations':
      return ms.integrations_detail || 'Tích hợp cơ bản';
    case 'data_i18n':
      return ms.data_detail || '1 ngôn ngữ, quy mô gọn';
    case 'custom_bespoke':
      return ms.bespoke_detail || 'Không có mục ngoài gói';
    default:
      return String(ms[key] ?? '');
  }
}

export function assessFileComplexity(measured = {}, overrides = {}) {
  const rows = FILE_RUBRIC.map((rub) => {
    const auto = bandOf(rub, measured[rub.key]);
    const ov = overrides?.[rub.key];
    const band = Number.isInteger(ov) && ov >= 0 && ov < rub.bands.length ? ov : auto;
    return {
      key: rub.key,
      title: rub.title,
      how: rub.how,
      value: displayFileMetric(rub.key, measured),
      auto_band: auto,
      band,
      label: rub.bands[band].label,
      pts: rub.bands[band].pts,
      overridden: band !== auto,
    };
  });
  const score = rows.reduce((n, r) => n + r.pts, 0);
  const reasons = rows.filter((r) => r.pts > 0).map((r) => `${r.title}: ${r.label}${r.overridden ? ' (sale chỉnh)' : ''}`);
  return {
    version: 2,
    source: 'file',
    score,
    max: FILE_MAX_SCORE,
    ...fileLevelFromScore(score),
    rows,
    reasons: reasons.length ? reasons : ['Tài liệu yêu cầu gọn, nằm trọn trong danh mục gói chuẩn'],
    scale_text: FILE_SCALE_TEXT,
  };
}

// ---------- Từ điển nhận diện chuyên sâu ----------
const PAGE_PATTERNS = [
  ['home', 'Trang chủ', /\btrang chu\b/],
  ['about', 'Giới thiệu chung', /\b(gioi thieu|ve chung toi|about us|ho so doanh nghiep)\b/],
  ['history', 'Lịch sử & Tầm nhìn', /\b(lich su hinh thanh|tam nhin|su menh|gia tri cot loi)\b/],
  ['team', 'Đội ngũ / Ban lãnh đạo', /\b(ban lanh dao|doi ngu|chuyen gia|co cau to chuc)\b/],
  ['product_list', 'Danh mục sản phẩm', /\b(danh muc san pham|trang san pham|danh sach san pham|trang cua hang)\b/],
  ['product_detail', 'Chi tiết sản phẩm', /\b(chi tiet san pham|trang chi tiet sp)\b/],
  ['product_compare', 'So sánh sản phẩm', /\b(so sanh san pham)\b/],
  ['service_list', 'Danh sách dịch vụ', /\b(trang dich vu|danh sach dich vu|giai phap)\b/],
  ['service_detail', 'Chi tiết dịch vụ', /\b(chi tiet dich vu|chi tiet giai phap)\b/],
  ['project_list', 'Dự án / Portfolio', /\b(du an tieu bieu|cong trinh|portfolio|case study|ho so nang luc)\b/],
  ['news_list', 'Tin tức / Blog', /\b(tin tuc|blog|cam nang|kien thuc|su kien)\b/],
  ['news_detail', 'Chi tiết bài viết', /\b(chi tiet tin|chi tiet bai viet)\b/],
  ['career', 'Tuyển dụng', /\b(tuyen dung|co hoi nghe nghiep|ung tuyen)\b/],
  ['contact', 'Liên hệ', /\b(trang lien he|thong tin lien he)\b/],
  ['faq', 'Hỏi đáp (FAQ)', /\b(cau hoi thuong gap|faq|hoi dap)\b/],
  ['gallery', 'Thư viện Ảnh / Video', /\b(thu vien anh|thu vien video|gallery|lookbook)\b/],
  ['catalog_dl', 'Tài liệu / Catalogue tải về', /\b(tai tai lieu|download catalogue|brochure|bieu mau tai ve)\b/],
  ['agency', 'Hệ thống đại lý / Chi nhánh', /\b(he thong dai ly|he thong cua hang|mang luoi chi nhanh|diem ban|showroom)\b/],
  ['pricing', 'Bảng giá dịch vụ', /\b(trang bang gia|bieu phi|goi dich vu)\b/],
  ['warranty', 'Tra cứu bảo hành / Đơn hàng', /\b(tra cuu bao hanh|tra cuu don hang|kiem tra bao hanh|kich hoat bao hanh)\b/],
  ['policy', 'Chính sách & Điều khoản', /\b(chinh sach bao mat|chinh sach doi tra|dieu khoan su dung|chinh sach thanh toan)\b/],
  ['partner', 'Đối tác & Khách hàng', /\b(doi tac|khach hang tieu bieu|chung nhan|giai thuong)\b/],
  ['b2b_portal', 'Cổng Đại lý / Khách hàng B2B', /\b(cong dai ly|portal dai ly|dat hang si|b2b portal|tai khoan dai ly|external users)\b/],
];

const ROLE_PATTERNS = [
  ['guest', 'Khách vãng lai', /\b(khach vang lai|nguoi xem|khach truy cap)\b/],
  ['member', 'Thành viên / Khách hàng đăng nhập', /\b(thanh vien|khach mua hang|nguoi mua|khach hang dang nhap|external users|customer)\b/],
  ['dealer_b2b', 'Đại lý / Khách sỉ B2B', /\b(dai ly|khach si|nha phan phoi|b2b|cap dai ly|gia si)\b/],
  ['affiliate', 'Cộng tác viên / Affiliate', /\b(cong tac vien|ctv\b|affiliate|gioi thieu hoa hong)\b/],
  ['vendor', 'Nhà cung cấp / Gian hàng (Vendor)', /\b(nha cung cap|gian hang|nguoi ban|seller|vendor|merchant)\b/],
  ['editor', 'Biên tập viên / Chứng từ (DOC)', /\b(bien tap vien|quan tri noi dung|documentation team|bo phan doc\b|phong doc\b)\b/],
  ['sales_cskh', 'Nhân viên Sales / CSKH', /\b(nhan vien kinh doanh|bo phan cskh|cskh|cham soc khach hang|tu van vien|sale admin|bo phan cs\b)\b/],
  ['accountant', 'Kế toán / Đối soát (ACC)', /\b(ke toan|phong ke toan|doi soat|thu ngan|accounting|acc\b)\b/],
  ['warehouse', 'Quản lý kho / Vận hành (OPS)', /\b(quan ly kho|thu kho|dieu phoi don|phong operation|operation)\b/],
  ['admin', 'Quản trị viên hệ thống (Admin)', /\b(quan tri vien|super admin|admin he thong|phan quyen quan tri|internal users)\b/],
];

// Kiểm tra đồ họa 3D thật trên chuỗi gốc chưa bỏ dấu đ/Đ để không bao giờ bắt nhầm "Cam kết chất lượng 3Đ" thành "3D"
function hasReal3D(rawStr) {
  const without3D = String(rawStr || '').replace(/3[đĐ]/g, '');
  return /\b3[dD]\b/.test(without3D);
}

function hasUiAdvanced(rawStr, normStr) {
  if (hasReal3D(rawStr)) return true;
  return /\b(animation|gsap|lottie|parallax|vr\b|ar\b|360\s*do|xoay 360|webgl|three\.?js|micro[\s-]*interaction|hieu ung chuyen dong|tuong tac keo tha|configurator|customizer|dark\s*mode)\b/.test(normStr);
}

const B2B_WORKFLOW_RE = /\b(b2b|cap dai ly|chiet khau theo cap|bang gia si|cong no|han muc tin dung|phe duyet\s*\d*\s*cap|quy trinh duyet|release booking|debit note|ocean freight|local charge|bill of lading|draft bl|final bl|cutoff time|dau gia|livestream|multi[\s-]*vendor|hoa hong da tang|affiliate|vi dien tu noi bo|vi diem|doi soat tu dong|split payment)\b/;
const HIGH_NFR_RE = /\b(pentest|kiem thu xam nhap|owasp|iso\s*27001|pci[\s-]*dss|sso\b|saml|oauth2|ldap|active directory|2fa|xac thuc 2 lop|otp sms|on[\s-]*premise|server noi bo|load balanc|high availability|microservices|kubernetes|k8s|docker swarm|ccu\b|chiu tai cao|chiu tai\s+\d|99[.,]95%|99[.,]99%|websocket)\b/;
const NFR_ITEM_RE = /\b(pentest|owasp|sso\b|2fa|otp sms|on[\s-]*premise|load balanc|chiu tai\s+\d|ccu\b|99[.,]9\d%|docker|kubernetes|ci\/cd|wcag|accessibility)\b/;

// Các dòng mô tả quyền lợi chuẩn của gói Mắt Bão WS (trong phụ lục hợp đồng/bảng gói) → không tính thành module lập trình riêng
const MBWS_STANDARD_BENEFIT_RE = /\b(cam ket chat luong 3d|dung y\s*[-–]\s*dung hen|cam ket sla tiep nhan|doi tuong phu hop|mau website cam ket|gia dau tu ban dau|gia gia han hang nam|cong nhap lieu\s*\(tang kem\)|tu quan tri noi dung truc tiep|toi uu ty le chuyen doi\s*\(cro\)|tiet giam nhan su van hanh|van hanh web care|san xuat bai viet pr|san xuat video ai|theo doi 24\/7.*sao luu|toan bo tinh nang thuc hien day du 100%|khong phat sinh tinh nang|bo cuc trang chu\s*\(section blocks\)|trang con\s*&\s*trang du an|trang gioi thieu\s*\(soan thao)\b/;

const NAMED_SYSTEMS = [
  ['VNPay', /\bvnpay\b/], ['MoMo', /\bmomo\b/], ['ZaloPay', /\bzalopay\b/], ['OnePay', /\bonepay\b/],
  ['Stripe', /\bstripe\b/], ['PayPal', /\bpaypal\b/], ['VietQR', /\b(vietqr|smart qr)\b/],
  ['GHN', /\b(ghn|giao hang nhanh)\b/], ['GHTK', /\b(ghtk|giao hang tiet kiem)\b/], ['ViettelPost', /\b(viettel\s*post)\b/],
  ['Ahamove', /\bahamove\b/], ['Zalo OA / ZNS', /\b(zalo oa|zns)\b/], ['Telegram Bot', /\btelegram\b/],
  ['Shopee', /\bshopee\b/], ['TikTok Shop', /\btiktok\b/], ['Lazada', /\blazada\b/],
  ['SAP', /\bsap\b/], ['Odoo', /\bodoo\b/], ['MISA eShop', /\bmisa[\s-]*eshop\b|\beshop misa\b/], ['MISA (kế toán / AMIS)', /\bmisa\b(?![\s-]*eshop)/], ['KiotViet', /\bkiotviet\b/],
  ['Sapo', /\bsapo\b/], ['Haravan', /\bharavan\b/], ['HubSpot', /\bhubspot\b/], ['Salesforce', /\bsalesforce\b/],
  ['Bravo', /\bbravo\b/], ['SSO / Active Directory', /\b(sso|saml|ldap|active directory)\b/],
  ['Tỷ giá Ngân hàng (FX API)', /\b(ti gia|ty gia)\s+(usd|ngoai te|ngan hang|techcombank|vietcombank)\b/],
  ['Hệ thống Hãng tàu (Samudera/IAL)', /\b(samudera|trans asia|ial)\b/],
  ['Webmail Filter', /\bwebmail\b/],
  ['Google Sheets API', /\bgoogle sheet\b/], ['GA4 / Meta Pixel', /\b(ga4|google analytics|facebook pixel|meta pixel)\b/],
];

const RISK_RULES = [
  {
    code: 'OPEN_COMPARISON',
    severity: 'high',
    title: 'So sánh mở với siêu ứng dụng / sàn lớn (chưa đóng ranh giới phạm vi)',
    test: (_raw, norm) => /\b(giong nhu|tuong tu|nhu san|kieu nhu)\s+(shopee|lazada|tiki|amazon|alibaba|grab|traveloka|booking\.com|agoda|airbnb|tiktok)\b/.test(norm),
    re: /\b(giong nhu|tuong tu|nhu san|kieu nhu)\s+(shopee|lazada|tiki|amazon|alibaba|grab|traveloka|booking\.com|agoda|airbnb|tiktok)\b/,
    mitigation: 'Cần chốt danh sách màn hình và luồng nghiệp vụ cụ thể bằng văn bản; không nhận cam kết "giống 100%" sàn lớn ở hợp đồng giá cố định.',
  },
  {
    code: 'HIGH_LOAD_SLA',
    severity: 'high',
    title: 'Yêu cầu chịu tải lớn (CCU cao) hoặc cam kết Uptime 99.99% / Load Test',
    test: (_raw, norm) => /\b(\d{2,}\s*(?:nghin|ngan|k)\s*(?:user|nguoi dung|truy cap|ccu)|hang tram nghin|trieu luot|ccu\b|99[.,]99%|load\s*test|chiu tai cao)\b/.test(norm),
    re: /\b(\d{2,}\s*(?:nghin|ngan|k)\s*(?:user|nguoi dung|truy cap|ccu)|hang tram nghin|trieu luot|ccu\b|99[.,]99%|load\s*test|chiu tai cao)\b/,
    mitigation: 'Hạ tầng hosting gói chuẩn không bao gồm cụm chịu tải cao; cần tách riêng kiến trúc Cloud/Load Balancing và kịch bản Load Test.',
  },
  {
    code: 'ENTERPRISE_SEC_SSO',
    severity: 'high',
    title: 'Yêu cầu kiểm định bảo mật (Pentest / ISO) hoặc đăng nhập tập trung (SSO / 2FA / OTP)',
    test: (_raw, norm) => /\b(pentest|kiem thu bao mat|kiem thu xam nhap|iso\s*27001|pci[\s-]*dss|sso\b|saml|ldap|active directory|2fa|otp sms)\b/.test(norm),
    re: /\b(pentest|kiem thu bao mat|kiem thu xam nhap|iso\s*27001|pci[\s-]*dss|sso\b|saml|ldap|active directory|2fa|otp sms)\b/,
    mitigation: 'Xác nhận rõ đơn vị độc lập nào nghiệm thu Pentest, chi phí cổng SMS Brandname OTP do ai chi trả và tài liệu IdP cho SSO.',
  },
  {
    code: 'REALTIME_3D_MEDIA',
    severity: 'high',
    title: 'Tính năng thời gian thực (Realtime / Livestream / Đấu giá) hoặc đồ họa 3D / VR / AR',
    test: (raw, norm) => hasReal3D(raw) || /\b(livestream|dau gia truc tuyen|dau gia realtime|websocket|chat noi bo realtime|vr\b|ar\b|360\s*do|xoay 360|webgl|video drm)\b/.test(norm),
    re: /\b(livestream|dau gia truc tuyen|dau gia realtime|websocket|chat noi bo realtime|3d\b|vr\b|ar\b|360\s*do|xoay 360|webgl|video drm)\b/,
    mitigation: 'Cần làm rõ nguồn cung cấp model 3D/ảnh 360, băng thông streaming và bóc tách thành dòng dự toán kỹ thuật riêng.',
  },
  {
    code: 'COMPLEX_FINANCE_B2B',
    severity: 'high',
    title: 'Nghiệp vụ tài chính / đối soát chứng từ / hoa hồng đa tầng / công nợ B2B',
    test: (_raw, norm) => /\b(vi dien tu|vi noi bo|hoa hong da cap|hoa hong da tang|affiliate da tang|cong no dai ly|han muc tin dung|doi soat tu dong|chia doanh thu|debit note|local charge)\b/.test(norm),
    re: /\b(vi dien tu|vi noi bo|hoa hong da cap|hoa hong da tang|affiliate da tang|cong no dai ly|han muc tin dung|doi soat tu dong|chia doanh thu|debit note|local charge)\b/,
    mitigation: 'Yêu cầu chốt mẫu biểu chứng từ (Debit Note / Công nợ), công thức tính tỷ giá/phí và quy trình phê duyệt giữa các phòng ban.',
  },
  {
    code: 'ON_PREMISE_INFRA',
    severity: 'medium',
    title: 'Triển khai trên hạ tầng máy chủ riêng (On-Premise / Server nội bộ khách)',
    test: (_raw, norm) => /\b(on[\s-]*premise|server noi bo|may chu noi bo|datacenter rieng|vpn noi bo|cai len server rieng)\b/.test(norm),
    re: /\b(on[\s-]*premise|server noi bo|may chu noi bo|datacenter rieng|vpn noi bo|cai len server rieng)\b/,
    mitigation: 'Kiểm tra yêu cầu bàn giao mã nguồn, cấu hình môi trường, quyền VPN/SSH và giới hạn phạm vi bảo hành khi khách tự vận hành máy chủ.',
  },
  {
    code: 'UNDOCUMENTED_API',
    severity: 'medium',
    title: 'Tích hợp hệ thống nội bộ / ERP / Webmail / Phần mềm hãng thứ ba chưa kèm đặc tả API',
    test: (_raw, norm) => /\b(erp|crm|sap\b|odoo|bravo|misa|phan mem internal|phan mem noi bo|core api|dms\b|webmail loc du lieu)\b/.test(norm) && !/\b(swagger|openapi|postman|api doc|tai lieu api|endpoint)\b/.test(norm),
    re: /\b(erp|crm|sap\b|odoo|bravo|misa|phan mem internal|phan mem noi bo|core api|dms\b|webmail)\b/,
    mitigation: 'Xác nhận phương thức trao đổi dữ liệu (REST API hay Import/Export file Excel/PDF) và tài khoản môi trường thử nghiệm (Sandbox).',
  },
  {
    code: 'OPEN_ENDED_SCOPE',
    severity: 'medium',
    title: 'Câu chữ mở ("và các tính năng phát sinh khác", "tùy chỉnh không giới hạn")',
    test: (_raw, norm) => /\b(va cac tinh nang khac|chinh sua khong gioi han|tuy chinh khong gioi han|theo moi yeu cau phat sinh)\b/.test(norm),
    re: /\b(va cac tinh nang khac|chinh sua khong gioi han|tuy chinh khong gioi han|theo moi yeu cau phat sinh)\b/,
    mitigation: 'Cần quy định rõ số vòng góp ý giao diện / số Đơn xử lý (ĐXL) và nguyên tắc báo giá bổ sung cho yêu cầu ngoài danh mục đã chốt.',
  },
];

// Tính định mức giờ công PERT (O/M/P) hợp lý cho một phân hệ đặc thù dựa trên độ sâu luồng nghiệp vụ thực tế
function estimateModuleWbs(moduleTitle, combinedRaw, combinedNorm) {
  const isUi = hasUiAdvanced(combinedRaw, combinedNorm) || /\b(ban do tuong tac|so do tang|chon can ho|showroom)\b/.test(combinedNorm);
  const isNfr = HIGH_NFR_RE.test(combinedNorm) || NFR_ITEM_RE.test(combinedNorm);
  const isHeavyInt = /\b(erp|crm|sap\b|salesforce|odoo|sso\b|saml|ldap|active directory|dong bo 2 chieu|dong bo hai chieu|livestream|dau gia|websocket|multi[\s-]*vendor|vi noi bo|hoa hong da tang)\b/.test(combinedNorm);

  if (isHeavyInt) {
    return {
      tier: 'very_high',
      tier_label: 'Đặc thù hệ thống',
      reason: 'Tích hợp hai chiều / thời gian thực / SSO hoặc nghiệp vụ tài chính đa tầng phức tạp',
      wbs_hint: {
        title: `[Phân hệ đặc thù] ${moduleTitle}`.slice(0, 140),
        grp: /\b(erp|crm|sap|salesforce|sso|saml|ldap|api|webhook|dong bo)\b/.test(combinedNorm) ? 'INT' : 'BE',
        role: 'BE',
        unit: 'phân hệ',
        qty: 1,
        o: 18, m: 28, p: 46,
        manual_reason: `Phân hệ tích hợp / nghiệp vụ phức tạp cao từ file: ${moduleTitle}`,
      },
    };
  }

  if (isUi) {
    return {
      tier: 'high',
      tier_label: 'Tương tác / Đồ họa cao',
      reason: 'Giao diện tương tác đồ họa / 3D / Configurator ngoài thư viện Section chuẩn',
      wbs_hint: {
        title: `[Giao diện đặc thù] ${moduleTitle}`.slice(0, 140),
        grp: 'UI',
        role: 'FE',
        unit: 'module giao diện',
        qty: 1,
        o: 12, m: 18, p: 30,
        manual_reason: `Thiết kế & lập trình tương tác đặc thù từ file: ${moduleTitle}`,
      },
    };
  }

  if (isNfr) {
    return {
      tier: 'high',
      tier_label: 'Hạ tầng & Bảo mật',
      reason: 'Đáp ứng tiêu chuẩn kiểm định bảo mật, chịu tải hoặc triển khai hạ tầng riêng',
      wbs_hint: {
        title: `[Hạ tầng / Bảo mật] ${moduleTitle}`.slice(0, 140),
        grp: 'BASE',
        role: 'BE',
        unit: 'gói kỹ thuật',
        qty: 1,
        o: 10, m: 16, p: 26,
        manual_reason: `Cấu hình hạ tầng / bảo mật chuyên biệt từ file: ${moduleTitle}`,
      },
    };
  }

  // Chấm độ sâu luồng nghiệp vụ cho các module B2B / workflow / tra cứu / báo cáo
  let o = 6; let m = 9; let p = 14;
  const reasons = [];
  if (/\b(excel|csv|pdf|upload|tai file|xuat file|import|export|template|uy nhiem chi)\b/.test(combinedNorm)) {
    o += 2; m += 3; p += 5;
    reasons.push('xử lý file Excel/PDF/chứng từ');
  }
  if (/\b(duyet|phe duyet|release|reject|cancel|xac nhan|trang thai|pending|cutoff|hoan thanh)\b/.test(combinedNorm)) {
    o += 3; m += 5; p += 8;
    reasons.push('luồng trạng thái duyệt/xác nhận');
  }
  if (/\b(ocean freight|local charge|debit note|cong no|chiet khau|hoa hong|doi soat|b2b|dai ly|cskh.*doc|cs\s+nhap|acc\b)\b/.test(combinedNorm)) {
    o += 4; m += 6; p += 10;
    reasons.push('phối hợp đa bộ phận / tính phí chứng từ');
  }
  if (/\b(ti gia|ty gia|api|webhook|webmail|mail tu dong|thong bao tu dong|nhay len thong bao)\b/.test(combinedNorm)) {
    o += 2; m += 4; p += 6;
    reasons.push('tự động hóa thông báo / đồng bộ tỷ giá & mail');
  }

  o = Math.min(22, o);
  m = Math.min(32, m);
  p = Math.min(50, p);

  const tier = m >= 24 ? 'very_high' : m >= 14 ? 'high' : 'medium';
  const tierLabel = tier === 'very_high' ? 'Đặc thù hệ thống' : tier === 'high' ? 'Nghiệp vụ / Tích hợp sâu' : 'Tùy chỉnh vừa';
  return {
    tier,
    tier_label: tierLabel,
    reason: reasons.length ? `Phân hệ nghiệp vụ riêng (${reasons.join(', ')})` : 'Chức năng tra cứu / công cụ tính toán / biểu mẫu ngoài gói chuẩn',
    wbs_hint: {
      title: `[Module riêng] ${moduleTitle}`.slice(0, 140),
      grp: /\b(api|webhook|ti gia|ty gia|webmail)\b/.test(combinedNorm) && !/\b(debit note|booking|bl\b)\b/.test(combinedNorm) ? 'INT' : 'BE',
      role: 'BE',
      unit: 'module',
      qty: 1,
      o, m, p,
      manual_reason: `Bóc tách phân hệ đặc thù từ file yêu cầu: ${moduleTitle}`,
    },
  };
}

const CATALOG_TIER = {
  ERP_INTEGRATION: ['very_high', 'Đặc thù hệ thống', 'Tích hợp ERP/CRM/Core API cần khảo sát & đối soát'],
  AI_ASSISTANT: ['high', 'Nghiệp vụ / Tích hợp sâu', 'Trợ lý AI Chat/Voice huấn luyện theo dữ liệu'],
  PAYMENT_INTL: ['high', 'Nghiệp vụ / Tích hợp sâu', 'Cổng thanh toán quốc tế đa tiền tệ'],
  INTERNATIONAL: ['high', 'Nghiệp vụ / Tích hợp sâu', 'Bản địa hóa đa thị trường quốc tế'],
  OMNI_SYNC: ['medium', 'Tùy chỉnh vừa', 'Kết nối phần mềm quản lý bán hàng đa kênh Omni'],
  OMNI_CONTENT: ['medium', 'Tùy chỉnh vừa', 'Phân phối nội dung đa kênh tự động'],
  LOYALTY: ['medium', 'Tùy chỉnh vừa', 'Tích điểm, hạng thành viên & voucher'],
  BOOKING: ['medium', 'Tùy chỉnh vừa', 'Đặt lịch hẹn / quản lý slot'],
  QR_GAME: ['medium', 'Tùy chỉnh vừa', 'Mini Game tương tác & ưu đãi mua lại'],
  TRACKING: ['medium', 'Tùy chỉnh vừa', 'Tracking hành vi & cá nhân hóa'],
  MULTILANG: ['medium', 'Tùy chỉnh vừa', 'Cấu hình cấu trúc đa ngôn ngữ'],
  DATA_MIGRATION: ['medium', 'Tùy chỉnh vừa', 'Chuyển đổi dữ liệu & redirect 301 từ web cũ'],
  PAYMENT_ONLINE: ['medium', 'Tùy chỉnh vừa', 'Tích hợp cổng thanh toán trực tuyến'],
  SHIPPING: ['medium', 'Tùy chỉnh vừa', 'Kết nối API đơn vị vận chuyển'],
  CART: ['medium', 'Tùy chỉnh vừa', 'Giỏ hàng & quy trình đặt hàng'],
  MEMBER_LOGIN: ['medium', 'Tùy chỉnh vừa', 'Tài khoản thành viên & phân quyền'],
  FILTER: ['medium', 'Tùy chỉnh vừa', 'Bộ lọc sản phẩm theo thuộc tính'],
  BRAND_STORY: ['medium', 'Tùy chỉnh vừa', 'Thiết kế luồng StoryBrand / AIDA'],
};

const TIER_RANK = { low: 1, medium: 2, high: 3, very_high: 4 };

// Nhận diện tiêu đề chương / bảng / phân hệ (chú ý không dùng \b sau chữ tiếng Việt có dấu vì JS coi ký tự có dấu là \W)
const NON_SECTION_TOPIC_NORM_RE = /^(vi du|vd|quy trinh|hien trang|hien tai|truong hop|phuong an|luu y|ghi chu|muc tieu|khach hang co the|sau khi|nhu sau|quan ly sau khi|tai khoan internal|tai khoan external)(\s|$)/;

function detectSectionHeading(rawLine) {
  const sheetM = rawLine.match(/^\[Bảng:\s*(.+?)\]$/i);
  if (sheetM) return { title: `Bảng: ${sheetM[1].trim()}`, isSpecificModule: false };
  const mdM = rawLine.match(/^#{1,4}\s+(.{2,90})$/);
  if (mdM) return { title: mdM[1].trim(), isSpecificModule: !/\b(giao dien|tinh nang|yeu cau chung|tong quan|dac ta)\b/.test(strip(mdM[1])) };

  if (rawLine.includes('|')) {
    const cells = rawLine.split('|').map((c) => c.trim()).filter(Boolean);
    if (cells.length === 1 && cells[0].length >= 4 && cells[0].length <= 80 && !/[:：]/.test(cells[0])) {
      const n = strip(cells[0]);
      if (/^(phan|muc|chuong|module|phan he|[ivx]{1,4}[.)])\b/.test(n) || (cells[0] === cells[0].toUpperCase() && /[A-ZÀ-Ỹ]/.test(cells[0]))) {
        return { title: cells[0], isSpecificModule: false };
      }
    }
    if (cells.length === 2 && /^([IVX]{1,4}|[A-Z])\.?$/.test(cells[0]) && cells[1].length <= 75) {
      return { title: `${cells[0]}. ${cells[1]}`, isSpecificModule: false };
    }
    return null;
  }

  if (rawLine.length > 88 || rawLine.length < 3) return null;
  if (/^(?:PHẦN|CHƯƠNG|MỤC|PHÂN HỆ|MODULE)\s+[IVXLC\dA-Z]+[:.\-–\s]/i.test(rawLine)) {
    return { title: rawLine.replace(/[:\-–]+$/, '').trim(), isSpecificModule: false };
  }
  if (/^[IVX]{1,4}[.)]\s+\S/.test(rawLine)) {
    return { title: rawLine.replace(/[:\-–]+$/, '').trim(), isSpecificModule: false };
  }
  if (/^\d{1,2}\.\s+[A-ZÀ-ỸĐ0-9\s/&()\-–]{4,75}$/.test(rawLine) && rawLine === rawLine.toUpperCase()) {
    return { title: rawLine.trim(), isSpecificModule: false };
  }
  // Đề mục module ngắn gọn kết thúc bằng dấu hai chấm, vd: "- Tra cứu lịch tàu:", "- Submit Booking:", "- Documentation:", "- Hàng xuất:"
  if (/:\s*$/.test(rawLine)) {
    const cleaned = rawLine.replace(/^([-•*+]|\d{1,2}[./)])\s*/, '').replace(/:\s*$/, '').trim();
    const normCleaned = strip(cleaned);
    if (
      cleaned.length >= 4 && cleaned.length <= 48
      && cleaned.split(/\s+/).length <= 7
      && !NON_SECTION_TOPIC_NORM_RE.test(normCleaned)
      && !/\b(nhu sau|co the|trang thai)\b/.test(normCleaned)
      && !BOILERPLATE_RE.test(normCleaned)
    ) {
      const isGeneric = /^(cac chuc nang|danh sach|yeu cau|giao dien|tong quan|mo ta)\b/.test(normCleaned);
      return { title: cleaned, isSpecificModule: !isGeneric };
    }
  }
  if (!/^[-•*+\d]/.test(rawLine) && rawLine === rawLine.toUpperCase() && /[A-ZÀ-Ỹ]{3}/.test(rawLine) && rawLine.split(/\s+/).length >= 2 && rawLine.split(/\s+/).length <= 10) {
    if (!/^(CỘNG HÒA|ĐỘC LẬP|CÔNG TY|TẬP ĐOÀN|HỢP ĐỒNG|BÊN A|BÊN B|ĐẠI DIỆN)/.test(rawLine)) {
      return { title: rawLine.trim(), isSpecificModule: false };
    }
  }
  return null;
}

function isTableHeaderRow(rawLine, normLine) {
  if (/^hang muc tieu chuan\s+quy chuan cam ket\b/.test(normLine)) return true;
  if (/^tt\s+khoan muc\s+goi dich vu\b/.test(normLine)) return true;
  if (!rawLine.includes('|')) return false;
  const cells = normLine.split('|').map((c) => c.trim()).filter(Boolean);
  if (cells.length < 2) return false;
  const headerHits = cells.filter((c) => /^(stt|no\.?|ma|hang muc|tinh nang|ten tinh nang|chuc nang|mo ta|mo ta chi tiet|chi tiet|so luong|sl|don vi|yeu cau|trang thai|bat buoc|ghi chu|phan he|nhom)$/.test(c));
  return headerHits.length >= 2;
}

function isMetadataOrBoilerplate(rawLine, normLine) {
  if (/^(khach hang|chu dau tu|ten cong ty|cong ty|don vi|ben a|ben b|dien thoai|sdt|hotline|email|ngan sach|kinh phi|budget|website tham khao|web mau|link tham khao)\s*[:\-–]/i.test(rawLine)) {
    return true;
  }
  if (/^(?:CÔNG TY|TẬP ĐOÀN)\s+(?:CỔ PHẦN|TNHH)\b/i.test(rawLine) && rawLine.length <= 85) return true;
  if (!rawLine.includes('|') && BOILERPLATE_RE.test(normLine) && rawLine.length < 110) {
    if (/\b(cong hoa xa hoi|doc lap - tu do|ma so thue|so tai khoan|dai dien boi|kinh gui|tran trong)\b/.test(normLine)) return true;
  }
  return false;
}

function cleanRowPresentation(rawLine) {
  const isTable = rawLine.includes('|');
  if (isTable) {
    const cells = rawLine.split('|').map((c) => c.trim()).filter(Boolean);
    const meaningful = cells.filter((c) => !/^\d{1,3}$/.test(c) && !/^(có|co|không|khong|ko|yes|no|✓|✔|✕|✗|✘|x)$/i.test(c) && !/^(không|khong|chưa|chua)\s*\(/i.test(c));
    const title = (meaningful[0] || cells[0] || rawLine).slice(0, 120);
    const detail = meaningful.slice(1).join(' · ').slice(0, 220);
    return { title, detail };
  }
  const stripped = rawLine.replace(/^([-•*+✓✔☑☐]|\[\s*[xX ]?\s*\]|\d{1,2}(?:\.\d{1,2})?[./)]|[a-z][.)])\s+/, '').trim();
  const colonIdx = stripped.search(/\s*[:–—]\s+/);
  if (colonIdx >= 4 && colonIdx <= 65) {
    return {
      title: stripped.slice(0, colonIdx).trim(),
      detail: stripped.slice(colonIdx).replace(/^\s*[:–—]\s+/, '').trim().slice(0, 220),
    };
  }
  return { title: stripped.slice(0, 120), detail: stripped.length > 120 ? stripped.slice(0, 240) : '' };
}

function resolveSitemapLevel(catalog, pagesCount) {
  const cap = catalog?.sitemap_capacity || { 1: 6, 2: 7, 3: 10, 4: 11, 5: 14, 6: 17, 7: 21, 8: 28 };
  const levels = Object.keys(cap).map(Number).sort((a, b) => a - b);
  return levels.find((s) => cap[s] >= pagesCount) || levels[levels.length - 1] || 3;
}

/**
 * Quét chuyên sâu toàn bộ tài liệu yêu cầu, gom nhóm phân hệ đặc thù & chấm điểm độ phức tạp hợp lý.
 */
export function deepScanAndAnalyzeFile(catalog, { text = '', filename = '', kind = 'txt', pages = null, sug = null, overrides = {} } = {}) {
  const rawText = String(text || '');
  const { lines: scopedEntries, explicitPkg, filteredLegal } = segmentScopedLines(rawText);
  const activeRawText = scopedEntries.filter((e) => !e.deferred).map((e) => e.rawLine).join('\n');
  const normActive = strip(activeRawText);

  let currentSection = 'Yêu cầu chung';
  let currentIsSpecificModule = false;
  let parentBroadSection = null;
  let inExampleBlock = false;

  const sectionMap = new Map();
  const ensureSection = (name, isSpecific = false) => {
    if (!sectionMap.has(name)) {
      sectionMap.set(name, {
        title: name,
        is_specific_module: isSpecific,
        item_count: 0,
        catalog_count: 0,
        custom_count: 0,
        excluded_count: 0,
        max_tier: 'low',
      });
    }
    return sectionMap.get(name);
  };

  const scannedItems = [];
  // Gom các dòng đặc thù: nếu nằm trong một phân hệ cụ thể (vd "Tra cứu lịch tàu", "Documentation", "Accounting — Hàng xuất")
  // thì gộp thành 1 Module nghiệp vụ duy nhất thay vì cắt nhỏ từng câu văn.
  const moduleBuckets = new Map(); // bucketKey -> { moduleTitle, section, isNfr, rawLines: [], normLines: [], subItems: [] }

  const addCustomToBucket = (bucketKey, moduleTitle, section, isNfr, title, rawLine, normLine) => {
    if (!moduleBuckets.has(bucketKey)) {
      moduleBuckets.set(bucketKey, { moduleTitle, section, isNfr, rawLines: [], normLines: [], subItems: [] });
    }
    const b = moduleBuckets.get(bucketKey);
    if (isNfr) b.isNfr = true;
    b.rawLines.push(rawLine);
    b.normLines.push(normLine);
    if (b.subItems.length < 6 && title && !b.subItems.includes(title)) b.subItems.push(title);
  };

  for (const entry of scopedEntries) {
    const { rawLine, normLine, deferred } = entry;
    const heading = detectSectionHeading(rawLine);
    if (heading) {
      inExampleBlock = false;
      if (heading.isSpecificModule) {
        // Hỗ trợ phân hệ cha → phân hệ con (vd: Accounting → Hàng xuất / Hàng nhập)
        if (/^(accounting|ke toan|tai khoan va phan quyen|dang ky tai khoan)/i.test(strip(heading.title))) {
          parentBroadSection = heading.title;
          currentSection = heading.title;
        } else if (parentBroadSection && /^(hang xuat|hang nhap|\d+\/\s*tai khoan)/i.test(strip(heading.title))) {
          currentSection = `${parentBroadSection} — ${heading.title}`;
        } else {
          parentBroadSection = null;
          currentSection = heading.title;
        }
        currentIsSpecificModule = true;
      } else {
        parentBroadSection = null;
        currentSection = heading.title;
        currentIsSpecificModule = false;
      }
      ensureSection(currentSection, currentIsSpecificModule);
      continue;
    }

    if (!normLine || normLine.length < 3) continue;
    if (isTableHeaderRow(rawLine, normLine)) continue;
    if (isMetadataOrBoilerplate(rawLine, normLine)) continue;

    // Nhận diện dòng bối cảnh / quy trình cũ / ví dụ minh họa để không nhân đôi giờ công (so trên normLine không dấu để không vướng \b tiếng Việt)
    const normNoBullet = normLine.replace(/^([-•*+]|\d{1,2}[./)])\s*/, '');
    if (/^(vi du|vd)(\s|:|$)/.test(normNoBullet)) {
      inExampleBlock = true;
      continue;
    }
    if (/^(quy trinh cu|hien trang|muc tieu la)(\s|:|$)/.test(normNoBullet)) {
      continue;
    }

    // Dòng quyền lợi nền / cam kết chất lượng của gói chuẩn MBWS trong phụ lục hợp đồng
    if (MBWS_STANDARD_BENEFIT_RE.test(normLine)) {
      const { title, detail } = cleanRowPresentation(rawLine);
      const isExcludedOpt = /\b(mua rieng theo nhu cau|khong phat sinh)\b/.test(normLine);
      const sec = ensureSection(currentSection, currentIsSpecificModule);
      sec.item_count++;
      if (isExcludedOpt) sec.excluded_count++; else sec.catalog_count++;
      scannedItems.push({
        index: scannedItems.length + 1,
        section: currentSection,
        title,
        detail,
        raw: rawLine.slice(0, 240),
        status: isExcludedOpt ? 'excluded' : 'included',
        kind: 'catalog',
        matched_features: isExcludedOpt ? [] : [{ code: 'PACKAGE_STD', title: 'Quy chuẩn gói MBWS', quantity: null, wanted: true }],
        tier: 'low',
        tier_label: 'Cơ bản (Quyền lợi gói)',
        reason: 'Tiêu chuẩn cam kết đi kèm trong gói dịch vụ Mắt Bão WS',
        wbs_hint: null,
      });
      continue;
    }

    const lineScan = scanLineFeatures(catalog, rawLine);
    const { title, detail } = cleanRowPresentation(rawLine);
    if (title.length < 3) continue;

    // Chú ý: nếu trong phân hệ đặc thù hãng tàu/B2B mà chữ "Booking" là nghiệp vụ vận tải biển (submit Booking, SI, BL, container, Samudera)
    // chứ không phải đặt lịch hẹn đơn giản của gói chuẩn, vẫn phải đưa vào module nghiệp vụ đặc thù của phân hệ đó!
    const isCustomDomainBooking = lineScan.matches.length === 1 && lineScan.matches[0].code === 'BOOKING'
      && /\b(submit booking|release booking|reject|si\b|loading list|bl\b|samudera|trans asia|ial|container|cutoff)\b/.test(`${ strip(currentSection) } ${normLine}`);

    if (lineScan.matches.length > 0 && !isCustomDomainBooking) {
      const activeMatches = deferred ? [] : lineScan.matches.filter((m) => m.wanted);
      const status = activeMatches.length > 0 ? 'included' : 'excluded';
      let topTier = 'low';
      let topLabel = 'Cơ bản (Gói có sẵn)';
      let topReason = deferred ? 'Khách đề xuất triển khai ở Giai đoạn 2' : 'Nằm trong danh mục tính năng chuẩn của gói Mắt Bão WS';
      for (const m of lineScan.matches) {
        const ct = CATALOG_TIER[m.code];
        if (ct && TIER_RANK[ct[0]] > TIER_RANK[topTier]) {
          [topTier, topLabel, topReason] = ct;
        } else if (m.code === 'DESIGN_LEVEL' && m.wanted && (m.quantity || 3) >= 5 && TIER_RANK.high > TIER_RANK[topTier]) {
          topTier = 'high'; topLabel = 'Thiết kế chuyên sâu'; topReason = `Yêu cầu may đo giao diện mức M${m.quantity}`;
        }
      }
      const sec = ensureSection(currentSection, currentIsSpecificModule);
      sec.item_count++;
      if (status === 'included') sec.catalog_count++;
      else sec.excluded_count++;
      if (status === 'included' && TIER_RANK[topTier] > TIER_RANK[sec.max_tier]) sec.max_tier = topTier;

      scannedItems.push({
        index: scannedItems.length + 1,
        section: currentSection,
        title,
        detail,
        raw: rawLine.slice(0, 240),
        status,
        deferred_phase2: deferred || undefined,
        kind: 'catalog',
        matched_features: lineScan.matches.map((m) => ({ code: m.code, title: m.title, quantity: m.quantity, wanted: deferred ? false : m.wanted })),
        tier: topTier,
        tier_label: deferred ? '⏸ Giai đoạn 2' : topLabel,
        reason: topReason,
        wbs_hint: null,
      });
      continue;
    }

    // Dòng mô tả mẫu trang Sitemap
    const pageHit = PAGE_PATTERNS.find(([, , re]) => re.test(normLine));
    if (pageHit && rawLine.length <= 140 && !B2B_WORKFLOW_RE.test(normLine) && !hasUiAdvanced(rawLine, normLine) && !HIGH_NFR_RE.test(normLine)) {
      const sec = ensureSection(currentSection, currentIsSpecificModule);
      sec.item_count++;
      if (deferred || lineScan.negated) sec.excluded_count++; else sec.catalog_count++;
      scannedItems.push({
        index: scannedItems.length + 1,
        section: currentSection,
        title,
        detail,
        raw: rawLine.slice(0, 240),
        status: (deferred || lineScan.negated) ? 'excluded' : 'included',
        deferred_phase2: deferred || undefined,
        kind: 'sitemap_page',
        matched_features: [{ code: 'PAGES', title: `Trang: ${pageHit[1]}`, quantity: null, wanted: !(deferred || lineScan.negated) }],
        tier: 'low',
        tier_label: 'Cơ bản (Mẫu trang)',
        reason: `Thuộc cấu trúc sơ đồ trang (${pageHit[1]})`,
        wbs_hint: null,
      });
      continue;
    }

    // Bỏ qua các dòng ví dụ con rất ngắn nằm dưới khối "Ví dụ:" (như "- Schedule changes.", "- Port congestion.") — gộp vào mô tả phân hệ cha
    if (inExampleBlock && rawLine.length < 55) {
      if (currentIsSpecificModule && !deferred) {
        addCustomToBucket(`sec:${currentSection}`, currentSection, currentSection, false, title, rawLine, normLine);
      }
      continue;
    }

    const isStructuredRow = lineScan.isTable || /^([-•*++✓✔☑☐]|\[\s*[xX ]?\s*\]|\d{1,2}(?:\.\d{1,2})?[./)]|[a-z][.)])\s+\S/.test(rawLine);
    const hasCustomSignal = isCustomDomainBooking || B2B_WORKFLOW_RE.test(normLine) || hasUiAdvanced(rawLine, normLine) || HIGH_NFR_RE.test(normLine) || NFR_ITEM_RE.test(normLine)
      || /\b(tra cuu|lich tau|tinh toan|cong cu tinh|so sanh|bao hanh|ma qr|lo hang|imei|serial|dau gia|livestream|affiliate|cong tac vien|dai ly|chiet khau|bao cao|report|thong ke|bieu do|xuat file|import|export|api|webhook|sso|2fa|otp|container|etd|eta|uy nhiem chi)\b/.test(normLine);

    if ((isStructuredRow || hasCustomSignal || (currentIsSpecificModule && rawLine.length >= 16)) && rawLine.length >= 10 && rawLine.length <= 2500 && !BOILERPLATE_RE.test(normLine)) {
      const status = (deferred || lineScan.negated) ? 'excluded' : 'included';
      const isNfr = NFR_ITEM_RE.test(normLine) || HIGH_NFR_RE.test(normLine);
      const sec = ensureSection(currentSection, currentIsSpecificModule);
      sec.item_count++;

      if (status === 'included') {
        // Nếu nằm trong phân hệ nghiệp vụ cụ thể (vd "Tra cứu lịch tàu", "Documentation", "Accounting — Hàng xuất"),
        // gộp toàn bộ các bước của phân hệ đó vào chung 1 Module WBS duy nhất để định giá hợp lý, không tính trùng lặp!
        const bucketKey = currentIsSpecificModule ? `sec:${currentSection}` : `item:${scannedItems.length + 1}`;
        const modTitle = currentIsSpecificModule ? currentSection : title;
        addCustomToBucket(bucketKey, modTitle, currentSection, isNfr, title, rawLine, normLine);
      } else {
        sec.excluded_count++;
      }

      const lineEst = estimateModuleWbs(title, rawLine, normLine);
      scannedItems.push({
        index: scannedItems.length + 1,
        section: currentSection,
        title,
        detail,
        raw: rawLine.slice(0, 240),
        status,
        deferred_phase2: deferred || undefined,
        kind: isNfr ? 'non_functional' : 'custom',
        matched_features: [],
        tier: status === 'excluded' ? 'low' : lineEst.tier,
        tier_label: deferred ? '⏸ Giai đoạn 2 (Chưa tính đợt 1)' : status === 'excluded' ? '✕ Khách bỏ' : lineEst.tier_label,
        reason: deferred ? 'Phân hệ khách đề xuất để sang Giai đoạn 2 — đã loại khỏi giá Giai đoạn 1' : lineEst.reason,
        grouped_module: (status === 'included' && currentIsSpecificModule) ? currentSection : null,
        wbs_hint: (status === 'included' && !currentIsSpecificModule) ? lineEst.wbs_hint : null,
      });
    }
  }

  // Tổng hợp danh sách các Module đặc thù đã gom nhóm (customModules)
  const customModules = [];
  for (const b of moduleBuckets.values()) {
    const combinedRaw = b.rawLines.join('\n');
    const combinedNorm = b.normLines.join(' ');
    const est = estimateModuleWbs(b.moduleTitle, combinedRaw, combinedNorm);
    const subSummary = b.subItems.filter((s) => strip(s) !== strip(b.moduleTitle)).slice(0, 4).join('; ');
    const evidence = (subSummary || b.rawLines[0] || b.moduleTitle).slice(0, 220);
    const sec = sectionMap.get(b.section);
    if (sec) {
      sec.custom_count++;
      if (TIER_RANK[est.tier] > TIER_RANK[sec.max_tier]) sec.max_tier = est.tier;
    }
    customModules.push({
      title: b.moduleTitle,
      sub_items: b.subItems,
      evidence,
      section: b.section,
      kind: b.isNfr ? 'non_functional' : 'custom',
      ...est,
    });
  }

  // Đồng bộ thêm unmapped từ AI (chỉ khi AI đọc từ ảnh/PDF scan mà bộ gom nhóm chưa có)
  if (sug?.engine && /^claude/i.test(sug.engine)) {
    for (const u of sug.unmapped || []) {
      const normU = strip(u.title);
      if (!normU || customModules.some((c) => strip(c.title).includes(normU) || normU.includes(strip(c.title)))) continue;
      const est = estimateModuleWbs(u.title, u.evidence || u.title, strip(`${u.title} ${u.evidence || ''}`));
      customModules.push({ title: u.title, sub_items: [], evidence: u.evidence || u.title, section: 'Yêu cầu đặc thù', kind: 'custom', ...est });
    }
  }

  // Gắn định mức WBS của module đã gộp vào dòng đầu tiên đại diện cho module đó trên bảng chi tiết
  const attachedModules = new Set();
  for (const it of scannedItems) {
    if (it.grouped_module && !attachedModules.has(it.grouped_module)) {
      const mod = customModules.find((m) => m.title === it.grouped_module);
      if (mod) {
        it.tier = mod.tier;
        it.tier_label = mod.tier_label;
        it.reason = mod.reason;
        it.wbs_hint = mod.wbs_hint;
        attachedModules.add(it.grouped_module);
      }
    }
  }

  // ---------- Tổng hợp tín hiệu kiến trúc trên phần phạm vi thực hiện (Giai đoạn 1) ----------
  const itemsByCode = Object.fromEntries((sug?.items || []).map((x) => [x.feature, x]));
  const wanted = (code) => itemsByCode[code]?.wanted === true;
  const qtyOf = (code) => (wanted(code) && itemsByCode[code]?.quantity != null ? Number(itemsByCode[code].quantity) : null);

  // 1. Sơ đồ trang & Sitemap S1–S8
  const detectedPageLabels = PAGE_PATTERNS.filter(([, , re]) => re.test(normActive)).map(([, label]) => label);
  const impliedPages = new Set(detectedPageLabels);
  impliedPages.add('Trang chủ');
  impliedPages.add('Liên hệ');
  if (wanted('PRODUCT_CATALOG')) { impliedPages.add('Danh mục sản phẩm'); impliedPages.add('Chi tiết sản phẩm'); }
  if (wanted('CART')) { impliedPages.add('Giỏ hàng & Đặt hàng'); }
  if (wanted('BLOG')) { impliedPages.add('Tin tức / Blog'); impliedPages.add('Chi tiết bài viết'); }
  if (wanted('MEMBER_LOGIN') || wanted('LOYALTY')) { impliedPages.add('Tài khoản thành viên'); }
  if (wanted('BOOKING')) { impliedPages.add('Đặt lịch (Booking)'); }
  if (wanted('LANDING')) {
    const lq = qtyOf('LANDING') || 1;
    for (let i = 1; i <= Math.min(lq, 5); i++) impliedPages.add(lq > 1 ? `Landing Page #${i}` : 'Landing Page');
  }
  // Không cộng dồn các phân hệ đặc thù vào số mẫu trang gói chuẩn (PAGES) vì phần giao diện & luồng của phân hệ đặc thù đã được tính trực tiếp trong giờ công WBS ngoài gói (chống tính trùng ADD_TEMPLATE)
  const explicitPages = qtyOf('PAGES');
  const estimatedPages = explicitPages || Math.max(5, impliedPages.size);
  const sitemapLevel = resolveSitemapLevel(catalog, estimatedPages);

  // 2. Mức độ thiết kế UI/UX
  const dlItem = itemsByCode.DESIGN_LEVEL;
  const explicitTemplate = dlItem?.wanted === false;
  let uiIdx = 0;
  let uiDetail = 'Theo mẫu giao diện chuẩn';
  if (hasUiAdvanced(activeRawText, normActive) || customModules.some((c) => c.wbs_hint?.grp === 'UI')) {
    uiIdx = 3;
    uiDetail = 'Hiệu ứng chuyển động / Đồ họa tương tác nâng cao (Animation / 3D / Interactive)';
  } else if (!explicitTemplate && dlItem?.explicit_level && dlItem.quantity <= 2 && !wanted('BRAND_STORY')) {
    uiIdx = dlItem.quantity === 2 ? 1 : 0;
    uiDetail = `Giao diện theo cấp độ gói cam kết (M${dlItem.quantity})`;
  } else if (!explicitTemplate && (wanted('BRAND_STORY') || (dlItem?.wanted && (!dlItem.explicit_level || dlItem.quantity >= 3)))) {
    uiIdx = 2;
    uiDetail = wanted('BRAND_STORY') ? 'Thiết kế chuẩn nhận diện + Kể chuyện thương hiệu (StoryBrand / AIDA)' : 'Thiết kế UI/UX riêng theo nhận diện / Figma';
  } else if (!explicitTemplate && (wanted('SECTION_CUSTOM') || wanted('LANDING') || (qtyOf('BANNER_DESIGN') || 0) >= 6 || (qtyOf('LOGO_DESIGN') || 0) >= 6)) {
    uiIdx = 1;
    uiDetail = 'Tùy chỉnh nhận diện, Banner & lắp ghép Section riêng';
  } else if (explicitTemplate) {
    uiIdx = 0;
    uiDetail = 'Khách chọn giao diện mẫu dựng sẵn (Tiết kiệm)';
  }

  // 3. Độ sâu nghiệp vụ & Phân quyền vai trò
  const detectedRoles = ROLE_PATTERNS.filter(([, , re]) => re.test(normActive)).map(([, label]) => label);
  if (!detectedRoles.length) detectedRoles.push('Khách truy cập', 'Quản trị viên (Admin)');
  else if (!detectedRoles.some((r) => /Admin/.test(r))) detectedRoles.push('Quản trị viên (Admin)');

  let logicIdx = 0;
  let logicDetail = 'Giới thiệu thông tin & thu thập form liên hệ';
  if (B2B_WORKFLOW_RE.test(normActive) || detectedRoles.length >= 4) {
    logicIdx = 3;
    logicDetail = `Quy trình đa vai trò (${detectedRoles.length} nhóm quyền: ${detectedRoles.slice(0, 3).join(', ')}…)`;
  } else if (wanted('LOYALTY') || wanted('BOOKING') || wanted('QR_GAME') || wanted('TRACKING')) {
    logicIdx = 2;
    const tags = [
      wanted('LOYALTY') && 'Tích điểm/Loyalty',
      wanted('BOOKING') && 'Đặt lịch',
      wanted('QR_GAME') && 'Mini Game',
      wanted('TRACKING') && 'Cá nhân hóa',
    ].filter(Boolean);
    logicDetail = `Nghiệp vụ tương tác 2 chiều (${tags.join(', ')})`;
  } else if (wanted('CART') || wanted('MEMBER_LOGIN') || (wanted('PRODUCT_CATALOG') && wanted('FILTER'))) {
    logicIdx = 1;
    logicDetail = wanted('CART') ? 'Giỏ hàng, đặt hàng & quản lý đơn tiêu chuẩn' : 'Danh mục lọc thuộc tính / Tài khoản cơ bản';
  }

  // 4. Tích hợp hệ thống & Bên thứ ba
  const integrationsList = NAMED_SYSTEMS.filter(([, re]) => re.test(normActive)).map(([name]) => name);
  let intIdx = 0;
  let intDetail = integrationsList.length ? `Widget cơ bản (${integrationsList.slice(0, 3).join(', ')})` : 'Nhúng liên hệ / bản đồ cơ bản';
  const apiConnCount = (wanted('PAYMENT_ONLINE') ? (qtyOf('PAYMENT_ONLINE') || 1) : 0)
    + (wanted('PAYMENT_INTL') ? (qtyOf('PAYMENT_INTL') || 1) : 0)
    + (wanted('SHIPPING') ? (qtyOf('SHIPPING') || 1) : 0)
    + (wanted('OMNI_SYNC') ? 1 : 0)
    + (wanted('AI_ASSISTANT') ? 1 : 0);
  const hasBankFxOrWebmail = /\b((ti gia|ty gia)\s+(usd|ngan hang|techcombank|vietcombank)|webmail loc du lieu)\b/.test(normActive);

  if (wanted('ERP_INTEGRATION') || /\b(sso\b|saml|ldap|active directory|core api|dong bo 2 chieu|dong bo hai chieu)\b/.test(normActive)) {
    intIdx = 3;
    intDetail = `Tích hợp sâu hệ thống (${integrationsList.filter((s) => !/GA4/.test(s)).slice(0, 4).join(', ') || 'ERP / CRM / Core API'})`;
  } else if (wanted('OMNI_SYNC') || wanted('OMNI_CONTENT') || wanted('AI_ASSISTANT') || wanted('PAYMENT_INTL') || apiConnCount >= 3) {
    intIdx = 2;
    const parts = [
      wanted('OMNI_SYNC') && 'Kết nối Omni/Sàn',
      wanted('AI_ASSISTANT') && 'Trợ lý AI',
      wanted('PAYMENT_INTL') && 'Thanh toán quốc tế',
      apiConnCount >= 3 && `${apiConnCount} kết nối dịch vụ`,
    ].filter(Boolean);
    intDetail = parts.join(' · ') + (integrationsList.length ? ` (${integrationsList.slice(0, 3).join(', ')})` : '');
  } else if (wanted('PAYMENT_ONLINE') || wanted('SHIPPING') || wanted('ORDER_NOTIFY_ZALO') || wanted('LEAD_CHATBOT') || hasBankFxOrWebmail) {
    intIdx = 1;
    const parts = [
      wanted('PAYMENT_ONLINE') && 'Thanh toán online',
      wanted('SHIPPING') && 'Vận chuyển',
      wanted('ORDER_NOTIFY_ZALO') && 'Báo đơn Zalo/Telegram',
      wanted('LEAD_CHATBOT') && 'Chatbot kịch bản',
      hasBankFxOrWebmail && 'Tự kéo tỷ giá Ngân hàng & Mail tự động',
    ].filter(Boolean);
    intDetail = parts.join(', ');
  }

  // 5. Quy mô dữ liệu, Đa ngôn ngữ & Chuyển đổi
  const prods = qtyOf('DATA_PRODUCTS') || 0;
  const posts = qtyOf('DATA_POSTS') || 0;
  const totalRecords = prods + posts;
  const totalLangs = wanted('MULTILANG') ? 1 + (qtyOf('MULTILANG') || 1) : 1;
  const hasMigrate = wanted('DATA_MIGRATION');
  const hasIntl = wanted('INTERNATIONAL');

  let dataIdx = 0;
  if (totalRecords > 5000 || totalLangs >= 4 || (hasIntl && totalLangs >= 3)) {
    dataIdx = 3;
  } else if (totalLangs >= 3 || hasIntl || totalRecords >= 1500) {
    dataIdx = 2;
  } else if (totalLangs === 2 || hasMigrate || totalRecords >= 300) {
    dataIdx = 1;
  }
  const dataParts = [
    `${totalLangs} ngôn ngữ`,
    prods ? `${fmt(prods)} SP` : null,
    posts ? `${fmt(posts)} bài viết` : null,
    hasMigrate ? 'chuyển dữ liệu web cũ' : null,
    hasIntl ? 'bản địa hóa quốc tế' : null,
  ].filter(Boolean);
  const dataDetail = dataParts.join(' · ');

  // 6. Phân hệ lập trình đặc thù ngoài gói & Hạ tầng / Bảo mật cao
  const customCount = customModules.length;
  const veryHighCount = customModules.filter((c) => c.tier === 'very_high').length;
  const highCount = customModules.filter((c) => c.tier === 'high').length;
  const hasEnterpriseNfr = HIGH_NFR_RE.test(normActive);

  let bespokeIdx = 0;
  if (customCount >= 5 || veryHighCount >= 2 || (hasEnterpriseNfr && (customCount >= 2 || veryHighCount >= 1))) {
    bespokeIdx = 3;
  } else if (customCount >= 3 || veryHighCount >= 1 || highCount >= 2 || hasEnterpriseNfr) {
    bespokeIdx = 2;
  } else if (customCount >= 1) {
    bespokeIdx = 1;
  }
  const bespokeDetail = customCount === 0 && !hasEnterpriseNfr
    ? '0 phân hệ ngoài gói chuẩn'
    : `${customCount} phân hệ/module ngoài gói${veryHighCount ? ` (${veryHighCount} đặc thù cao)` : ''}${hasEnterpriseNfr ? ' · Yêu cầu Bảo mật/Chịu tải riêng' : ''}`;

  // 7. Ước lượng dung lượng lưu trữ Hosting (GB)
  const storageEst = estimateStorage({ pages: estimatedPages, products: prods, posts });
  const explicitGb = qtyOf('HOSTING_STORAGE');

  // 8. Quét cảnh báo rủi ro & điểm mơ hồ (chỉ trên phần phạm vi thực hiện)
  const activeLinesList = scopedEntries.filter((e) => !e.deferred).map((e) => e.rawLine);
  const risks = [];
  for (const rule of RISK_RULES) {
    if (!rule.test(activeRawText, normActive)) continue;
    const hitLine = activeLinesList.find((l) => (rule.code === 'REALTIME_3D_MEDIA' && hasReal3D(l)) || rule.re.test(strip(l))) || '';
    risks.push({
      code: rule.code,
      severity: rule.severity,
      title: rule.title,
      evidence: hitLine.slice(0, 200),
      mitigation: rule.mitigation,
    });
  }

  // Ghi nhận thông báo rõ ràng nếu tài liệu có phân hệ Giai đoạn 2 đã được tách riêng khỏi giá Giai đoạn 1
  const deferredSections = [...new Set(scannedItems.filter((x) => x.deferred_phase2).map((x) => x.section))];

  // 9. Chấm điểm độ phức tạp tài liệu
  const samplePages = [...impliedPages].slice(0, 4).join(', ');
  const measured = {
    pages_structure: estimatedPages,
    pages_count: estimatedPages,
    sitemap_level: sitemapLevel,
    pages_detail: `${explicitPages ? fmt(explicitPages) : '~' + fmt(estimatedPages)} mẫu trang (S${sitemapLevel}${samplePages ? ' · ' + samplePages + (impliedPages.size > 4 ? '…' : '') : ''})`,
    ui_custom: uiIdx,
    ui_detail: uiDetail,
    business_logic: logicIdx,
    logic_detail: logicDetail,
    integrations: intIdx,
    integrations_detail: intDetail,
    data_i18n: dataIdx,
    data_detail: dataDetail,
    custom_bespoke: bespokeIdx,
    bespoke_detail: bespokeDetail,
  };

  const assessment = assessFileComplexity(measured, overrides);

  // Tổng hợp giờ công PERT của các phân hệ đặc thù (đã gom nhóm chống trùng lặp)
  const customHours = customModules.reduce((acc, c) => {
    const h = c.wbs_hint;
    if (!h) return acc;
    const pert = (h.o + 4 * h.m + h.p) / 6;
    return {
      count: acc.count + 1,
      hours_o: acc.hours_o + h.o,
      hours_m: acc.hours_m + h.m,
      hours_p: acc.hours_p + h.p,
      hours_pert: Math.round((acc.hours_pert + pert) * 10) / 10,
    };
  }, { count: 0, hours_o: 0, hours_m: 0, hours_p: 0, hours_pert: 0 });

  // Chống tính tiền 2 lần (Double-counting Guard):
  // Nếu tài liệu KHÔNG yêu cầu thiết kế đồ họa UI nâng cao/Figma riêng (uiIdx <= 1) và không có ERP/AI/Global,
  // mà điểm phức tạp cao chủ yếu do các module nghiệp vụ riêng (đã được bóc tách tính tiền trực tiếp qua giờ WBS ngoài gói),
  // thì cấp giao diện nền (recommended_design_level) giữ ở mức hợp lý M3–M4 (nền tảng HERO 1–4) để khách không bị tính trùng cả gói HERO 6–8 lẫn giờ code riêng!
  let recommendedDesignLevel = assessment.level;
  if (!dlItem?.explicit_level && uiIdx <= 1 && !wanted('ERP_INTEGRATION') && !wanted('INTERNATIONAL') && !wanted('AI_ASSISTANT') && customModules.length > 0) {
    recommendedDesignLevel = Math.min(recommendedDesignLevel, detectedRoles.length >= 4 ? 4 : 3);
  }
  if (explicitPkg?.line === 'HERO') {
    recommendedDesignLevel = explicitPkg.num;
  }

  const complexityPayload = {
    ...assessment,
    recommended_design_level: recommendedDesignLevel,
    explicit_package: explicitPkg?.code || null,
    filtered_legal: filteredLegal || false,
    deferred_sections: deferredSections,
    filename: filename || null,
    at: new Date().toISOString(),
    measured,
    overrides: overrides || {},
  };

  const deepScan = {
    scanned_at: complexityPayload.at,
    doc_stats: {
      kind,
      pages: pages || null,
      total_lines: scopedEntries.length,
      filtered_legal: filteredLegal,
      section_count: sectionMap.size || 1,
      item_count: scannedItems.length,
      included_count: scannedItems.filter((x) => x.status === 'included').length,
      excluded_count: scannedItems.filter((x) => x.status === 'excluded').length,
      deferred_phase2_count: scannedItems.filter((x) => x.deferred_phase2).length,
      catalog_item_count: scannedItems.filter((x) => x.status === 'included' && (x.kind === 'catalog' || x.kind === 'sitemap_page')).length,
      custom_item_count: customModules.length,
      risk_count: risks.length,
    },
    recommendations: {
      explicit_package: explicitPkg?.code || null,
      design_level: recommendedDesignLevel,
      design_name: NAMES[recommendedDesignLevel] || assessment.name,
      system_complexity_level: assessment.level,
      design_mode: explicitTemplate ? 'economy' : (dlItem?.wanted || recommendedDesignLevel >= 3 || customModules.length >= 2 ? 'match' : 'economy'),
      explicit_design_level: dlItem?.explicit_level ? dlItem.quantity : null,
      explicit_template: explicitTemplate,
      sitemap_level: sitemapLevel,
      sitemap_name: NAMES[sitemapLevel] || '',
      estimated_pages: estimatedPages,
      pages_explicit: explicitPages != null,
      estimated_storage_gb: explicitGb ?? storageEst.gb,
      storage_how: storageEst.how,
      storage_explicit: explicitGb != null,
    },
    architecture: {
      detected_pages: [...impliedPages],
      detected_roles: detectedRoles,
      integrations_list: integrationsList,
      deferred_sections: deferredSections,
    },
    custom_effort: customHours,
    custom_items: customModules,
    sections: [...sectionMap.values()],
    scanned_items: scannedItems.slice(0, 120),
    risks,
  };

  return { complexity: complexityPayload, deep_scan: deepScan };
}
