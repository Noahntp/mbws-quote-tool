// Đánh giá web mẫu bằng API quét của matbao.ws — chính công cụ "Gói web phù hợp" trên matbao.ws — để công cụ báo giá
// ra cùng mức giao diện M, bố cục S, số sản phẩm, bài viết và dung lượng như web công ty.
// API lỗi / quá giờ / không đọc được web → trả null và công cụ dùng số tự đo như trước.
//   MBWS_SCAN_API=off              tắt hẳn
//   MBWS_SCAN_API=https://…/mbwsscan  đổi địa chỉ API (mặc định của matbao.ws)
const DEFAULT_API = 'https://www.matbao.ws/api/ext/mbwsscan';

// Khi chạy kiểm thử (node --test) không gọi API thật, trừ khi bài kiểm thử tự đặt địa chỉ API.
export function mbwsScanApi() {
  const v = (process.env.MBWS_SCAN_API || '').trim();
  if (v.toLowerCase() === 'off') return null;
  if (!v && process.env.NODE_TEST_CONTEXT) return null;
  return (v || DEFAULT_API).replace(/\/+$/, '');
}

const count = (v) => { const n = Number(v); return Number.isFinite(n) && n >= 0 ? Math.round(n) : null; };
const level = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 8 ? n : null; };
const levelOf = (num, label, prefix) => level(num) ?? level(String(label || '').match(new RegExp(`${prefix}(\\d)`))?.[1]);

/** Một mục kết quả của API → số đã kiểm tra hợp lệ. Web matbao.ws không đọc chính xác được (isExactScan=false) → null. */
export function parseMbwsItem(it) {
  if (!it || it.isExactScan !== true) return null;
  const gb = Number(it.hostingGb);
  return {
    host: String(it.host || ''),
    products: count(it.products), posts: count(it.posts), pages: count(it.pagesCount), menu: count(it.menuItems),
    s: levelOf(it.sitemapLevelNum, it.sitemap, 'S'), s_label: it.sitemap ? String(it.sitemap) : null,
    m: levelOf(it.uxLevelNum, it.uxUi, 'M'), m_label: it.uxUi ? String(it.uxUi) : null,
    hosting_gb: Number.isFinite(gb) && gb > 0 ? gb : null,
    platform: it.platform ? String(it.platform) : null, scanned_at: it.scannedAt || null,
  };
}

/** Quét một web mẫu bằng API matbao.ws. Không bao giờ ném lỗi: thất bại → null. */
export async function fetchMbwsScan(url, { timeoutMs = 60000, fetchImpl = globalThis.fetch } = {}) {
  const api = mbwsScanApi();
  if (!api || !url) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetchImpl(`${api}/scan`, {
      method: 'POST', signal: ctrl.signal,
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({ urls: [url] }),
    });
    if (!r.ok) return null;
    const j = await r.json();
    return j?.ok ? parseMbwsItem(j.items?.[0]) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
