// Kiểm thử luồng upload file tính năng theo yêu cầu của khách (.docx, .xlsx, .csv, .pdf, .txt, .xls/html)
// → đọc nội dung & bảng biểu → nhận diện tính năng, khối lượng, mục loại trừ, mục đặc thù → tính ra gói & báo giá.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbws-fileupload-'));
process.env.DATA_DIR = dir;
// Đảm bảo kiểm thử chạy tất định theo bộ đọc từ khóa & bảng biểu (không phụ thuộc mạng/API key ngoài)
const savedAnthropicKey = process.env.ANTHROPIC_API_KEY;
const savedAnthropicToken = process.env.ANTHROPIC_AUTH_TOKEN;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;

const { app } = await import('../server/app.js');
const { closeDb } = await import('../server/db.js');
const { extractRequirementFile } = await import('../server/file-reader.js');
const { suggestFromDocument } = await import('../server/brief.js');

const catalog = JSON.parse(fs.readFileSync(new URL('../data/catalog.json', import.meta.url), 'utf8'));

let server; let base;
before(async () => {
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  if (savedAnthropicKey !== undefined) process.env.ANTHROPIC_API_KEY = savedAnthropicKey;
  if (savedAnthropicToken !== undefined) process.env.ANTHROPIC_AUTH_TOKEN = savedAnthropicToken;
  server?.close();
  await closeDb();
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
});

// Tạo gói ZIP chuẩn (Local File Header + Deflate + Central Directory + EOCD) để tạo file .docx / .xlsx thật
function makeZip(files) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const rawBuf = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const compBuf = zlib.deflateRawSync(rawBuf);

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0, 6);
    lh.writeUInt16LE(8, 8); // deflate
    lh.writeUInt32LE(0, 14); // crc32 (không bắt buộc với inflateRaw)
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);

    localParts.push(lh, nameBuf, compBuf);
    cdParts.push(cd, nameBuf);
    offset += lh.length + nameBuf.length + compBuf.length;
  }
  const cdBuf = Buffer.concat(cdParts);
  const count = Object.keys(files).length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(count, 8);
  eocd.writeUInt16LE(count, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, cdBuf, eocd]);
}

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function makeDocxBuffer({ paragraphs = [], table = [] }) {
  const pXml = paragraphs.map((p) => `<w:p><w:r><w:t>${xmlEsc(p)}</w:t></w:r></w:p>`).join('');
  const tblXml = table.length
    ? `<w:tbl>${table.map((row) => `<w:tr>${row.map((cell) => `<w:tc><w:p><w:r><w:t>${xmlEsc(cell)}</w:t></w:r></w:p></w:tc>`).join('')}</w:tr>`).join('')}</w:tbl>`
    : '';
  const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${pXml}${tblXml}</w:body></w:document>`;
  return makeZip({ 'word/document.xml': docXml });
}

function makeXlsxBuffer(rows, sheetName = 'Yêu cầu tính năng') {
  const shared = [];
  const idxOf = (s) => {
    let i = shared.indexOf(s);
    if (i < 0) { i = shared.length; shared.push(s); }
    return i;
  };
  const colLetter = (c) => String.fromCharCode(65 + c);
  const rowXml = rows.map((row, rIdx) => {
    const cells = row.map((val, cIdx) => {
      if (val == null || val === '') return '';
      const ref = `${colLetter(cIdx)}${rIdx + 1}`;
      if (typeof val === 'number') return `<c r="${ref}"><v>${val}</v></c>`;
      return `<c r="${ref}" t="s"><v>${idxOf(String(val))}</v></c>`;
    }).join('');
    return `<row r="${rIdx + 1}">${cells}</row>`;
  }).join('');

  return makeZip({
    'xl/sharedStrings.xml': `<?xml version="1.0" encoding="UTF-8"?><sst>${shared.map((s) => `<si><t>${xmlEsc(s)}</t></si>`).join('')}</sst>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${xmlEsc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>${rowXml}</sheetData></worksheet>`,
  });
}

test('đọc file Word (.docx) và Excel (.xlsx): giữ cấu trúc bảng, nhận diện đúng tính năng, số lượng, phủ định và mục đặc thù', async () => {
  const xlsx = makeXlsxBuffer([
    ['Khách hàng: Công ty Cổ phần Nội Thất Á Đông'],
    ['Ngân sách dự kiến: 25 triệu'],
    ['Website tham khảo: https://noithatadong-mau.vn'],
    ['STT', 'Hạng mục tính năng', 'Mô tả chi tiết', 'Số lượng', 'Yêu cầu'],
    [1, 'Thiết kế giao diện riêng', 'May đo theo Figma nhận diện thương hiệu M3', 9, 'Có'],
    [2, 'Số trang giao diện', 'Trang chủ, giới thiệu, sản phẩm, dự án, tin tức, liên hệ...', 9, 'Có'],
    [3, 'Danh mục & lọc sản phẩm', 'Bộ lọc theo chất liệu, kích thước, màu sắc', '', 'Có'],
    [4, 'Nhập liệu sản phẩm', 'Sản phẩm nội thất có ảnh sạch', 160, 'Có'],
    [5, 'Giỏ hàng & đặt hàng', 'Đặt mua nhanh không cần đăng nhập', 1, 'Có'],
    [6, 'Thanh toán trực tuyến', 'Tích hợp cổng VNPay và MoMo', 2, 'Có'],
    [7, 'Tích điểm & hạng thành viên', 'Đổi điểm voucher', '', 'Không (giai đoạn 2)'],
    [8, 'Đa ngôn ngữ', 'Tiếng Việt - Tiếng Anh - Tiếng Nhật', '', 'Có'],
    [9, 'Tiện ích & Marketing', 'Nút gọi hotline, Chat Zalo, Bản đồ Google Maps, Chuẩn SEO, GA4', '', 'Có'],
    [10, 'Dung lượng lưu trữ hosting', 'Lưu ảnh 3D sản phẩm độ phân giải cao', 6, 'Có'],
    [11, 'Phòng trưng bày 3D VR 360', 'Xoay không gian 360 độ tương tác trực tiếp trên trình duyệt', '', 'Có'],
  ]);

  const doc = await extractRequirementFile('Bang_tinh_nang_NoiThat.xlsx', xlsx);
  assert.equal(doc.kind, 'xlsx');
  const sug = await suggestFromDocument(catalog, doc);

  assert.equal(sug.meta.customer_name, 'Công ty Cổ phần Nội Thất Á Đông');
  assert.equal(sug.meta.budget, 25000000);
  assert.deepEqual(sug.meta.ref_urls, ['noithatadong-mau.vn']);

  const byCode = Object.fromEntries(sug.items.map((x) => [x.feature, x]));
  assert.equal(byCode.DESIGN_LEVEL?.wanted, true);
  assert.equal(byCode.DESIGN_LEVEL?.quantity, 3);
  assert.equal(byCode.PAGES?.quantity, 9);
  assert.equal(byCode.DATA_PRODUCTS?.quantity, 160);
  assert.equal(byCode.FILTER?.wanted, true);
  assert.equal(byCode.CART?.wanted, true);
  assert.equal(byCode.PAYMENT_ONLINE?.wanted, true);
  assert.equal(byCode.PAYMENT_ONLINE?.quantity, 2);
  assert.equal(byCode.LOYALTY?.wanted, false, 'dòng ghi Không (giai đoạn 2) phải đánh dấu wanted=false');
  assert.equal(byCode.MULTILANG?.wanted, true);
  assert.equal(byCode.MULTILANG?.quantity, 2, 'Việt - Anh - Nhật = 2 ngôn ngữ bổ sung');
  assert.equal(byCode.HOSTING_STORAGE?.quantity, 6);
  assert.equal(byCode.CHAT_ZALO?.wanted, true);
  assert.equal(byCode.PHONE_CALL?.wanted, true);
  assert.equal(byCode.SEO?.wanted, true);
  assert.equal(byCode.ANALYTICS?.wanted, true);
  assert.ok(sug.unmapped.some((u) => /3D VR 360/i.test(u.title)), 'phải phát hiện tính năng đặc thù ngoài danh mục gói');

  // Kiểm tra .docx có bảng
  const docx = makeDocxBuffer({
    paragraphs: ['Yêu cầu thiết kế website bán mỹ phẩm', 'Dùng giao diện mẫu có sẵn (phương án tiết kiệm)'],
    table: [
      ['Tính năng', 'Chi tiết', 'Trạng thái'],
      ['Danh mục sản phẩm & tìm kiếm', 'Khoảng 80 sản phẩm, 30 bài viết blog', 'Có'],
      ['Giỏ hàng', 'Đặt hàng COD', 'Có'],
      ['Kết nối vận chuyển GHN', 'Tự tính phí ship Giao Hàng Nhanh', 'Có'],
      ['Đặt lịch spa', 'Chưa triển khai ở đợt này', 'Không'],
    ],
  });
  const docW = await extractRequirementFile('yeu-cau-my-pham.docx', docx);
  assert.equal(docW.kind, 'docx');
  const sugW = await suggestFromDocument(catalog, docW);
  const wBy = Object.fromEntries(sugW.items.map((x) => [x.feature, x]));
  assert.equal(wBy.DESIGN_LEVEL?.wanted, false, 'giao diện mẫu có sẵn → DESIGN_LEVEL wanted=false');
  assert.equal(wBy.DATA_PRODUCTS?.quantity, 80);
  assert.equal(wBy.DATA_POSTS?.quantity, 30);
  assert.equal(wBy.CART?.wanted, true);
  assert.equal(wBy.SHIPPING?.wanted, true);
  assert.equal(wBy.BOOKING?.wanted, false);
  // Tự động bổ sung bộ lọc sản phẩm & các tính năng cơ bản đi kèm website bán hàng (0đ phát sinh ngoài gói)
  for (const basicCode of ['FILTER', 'PAYMENT_COD', 'RESPONSIVE', 'SEO', 'SSL_BACKUP', 'PAGE_SPEED', 'GSC_INDEX', 'CONTACT_FORM', 'PHONE_CALL']) {
    assert.equal(wBy[basicCode]?.wanted, true, `Phải tự động nhận diện tính năng cơ bản ${basicCode}`);
  }
});

test('đọc CSV kiểu Excel Việt Nam (UTF-8 BOM + dấu chấm phẩy) và file PDF tiếng Việt có sẵn', async () => {
  const csvContent = '\uFEFFSTT;Tính năng;Số lượng;Ghi chú\n1;"Form liên hệ tư vấn\ngửi về email";1;Có\n2;Tin tức / Blog;50 bài viết;Có\n3;Chat Zalo & Messenger;1;Có\n';
  const parsedCsv = await extractRequirementFile('tinh_nang.csv', Buffer.from(csvContent, 'utf8'));
  assert.equal(parsedCsv.kind, 'csv');
  const sugCsv = await suggestFromDocument(catalog, parsedCsv);
  const cBy = Object.fromEntries(sugCsv.items.map((x) => [x.feature, x]));
  assert.equal(cBy.CONTACT_FORM?.wanted, true);
  assert.equal(cBy.BLOG?.wanted, true);
  assert.equal(cBy.DATA_POSTS?.quantity, 50);
  assert.equal(cBy.CHAT_ZALO?.wanted, true);
  assert.equal(cBy.MESSENGER?.wanted, true);

  // Kiểm tra file PDF thực tế trong repo (nếu có)
  const samplePdf = path.resolve('Hợp đồng inoxkienan.com.pdf');
  if (fs.existsSync(samplePdf)) {
    const pdfDoc = await extractRequirementFile('Hợp đồng inoxkienan.com.pdf', fs.readFileSync(samplePdf));
    assert.equal(pdfDoc.kind, 'pdf');
    assert.ok(pdfDoc.text.includes('KIẾN AN'), 'phải giải mã đúng dấu tiếng Việt từ PDF');
  }

  await assert.rejects(() => extractRequirementFile('rong.txt', Buffer.alloc(0)), /trống/);
  await assert.rejects(() => extractRequirementFile('virus.exe', Buffer.from('MZ1234')), /chưa hỗ trợ/);
});

test('API tạo hồ sơ từ file upload (multipart/form-data) → tự chọn gói, tính giá ngay, tải lại & xóa được file', async () => {
  const xlsx = makeXlsxBuffer([
    ['Khách hàng: Công ty Thực Phẩm Sạch Xanh'],
    ['Điện thoại: 0909123456'],
    ['Ngân sách: 20tr'],
    ['STT', 'Tính năng', 'Chi tiết', 'Yêu cầu'],
    [1, 'Giao diện thiết kế riêng M2', '8 mẫu trang giao diện', 'Có'],
    [2, 'Danh mục sản phẩm & Bộ lọc', '120 sản phẩm nông sản sạch', 'Có'],
    [3, 'Giỏ hàng & Thanh toán VNPay', 'Mua hàng và thanh toán online', 'Có'],
    [4, 'Tin tức & Chuẩn SEO', '40 bài viết cẩm nang, Chat Zalo, Form liên hệ', 'Có'],
    [5, 'Tích điểm voucher', 'Để giai đoạn sau', 'Không'],
    [6, 'Tra cứu nguồn gốc nông sản bằng mã QR lô hàng', 'Quét mã xem nhật ký canh tác', 'Có'],
  ]);

  const fd = new FormData();
  fd.append('file', new Blob([xlsx], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'Yeu_cau_ThucPhamXanh.xlsx');

  const res = await fetch(`${base}/api/projects/from-file`, {
    method: 'POST',
    headers: { 'x-user-id': '1' },
    body: fd,
  });
  assert.equal(res.status, 200);
  const created = await res.json();
  assert.ok(created.id > 0);
  assert.ok(created.preview.package_code, 'phải tự đề xuất được gói phù hợp');
  assert.match(created.preview.package_code, /^HERO/, 'có yêu cầu thiết kế riêng M2 → phải chọn dòng HERO');
  assert.ok(created.preview.price_net > 0, 'phải tính ra giá trước VAT > 0 ngay lập tức');
  assert.ok(created.preview.total_incl_vat > created.preview.price_net, 'phải tính tổng gồm VAT');

  // Mở hồ sơ kiểm tra chi tiết
  const pRes = await fetch(`${base}/api/projects/${created.id}`, { headers: { 'x-user-id': '1' } });
  const P = await pRes.json();
  assert.equal(P.project.customer_name, 'Công ty Thực Phẩm Sạch Xanh');
  assert.equal(P.project.budget, 20000000);
  assert.equal(P.files.length, 1);
  assert.equal(P.files[0].filename, 'Yeu_cau_ThucPhamXanh.xlsx');

  const reqBy = Object.fromEntries(P.requirements.map((r) => [r.feature, r]));
  assert.equal(reqBy.CART?.decision, 'include');
  assert.equal(reqBy.PAYMENT_ONLINE?.decision, 'include');
  assert.equal(reqBy.DATA_PRODUCTS?.quantity, 120);
  assert.equal(reqBy.PAGES?.quantity, 8);
  assert.equal(reqBy.LOYALTY?.decision, 'exclude');
  assert.ok(P.questions.some((q) => /QR lô hàng/.test(q.text)), 'mục đặc thù ngoài danh mục phải được ghi vào câu hỏi làm rõ');

  // In được báo giá sơ bộ gửi khách ngay từ hồ sơ tạo bằng file
  const quoteHtml = await (await fetch(`${base}/quote/project/${created.id}`, { headers: { 'x-user-id': '1' } })).text();
  assert.match(quoteHtml, /BÁO GIÁ SƠ BỘ/);
  assert.match(quoteHtml, /Công ty Thực Phẩm Sạch Xanh/);

  // Tải lại file gốc qua đường dẫn /storage/files/:pid/:fid
  const dl = await fetch(`${base}/storage/files/${created.id}/${P.files[0].id}`);
  assert.equal(dl.status, 200);
  const dlBuf = Buffer.from(await dl.arrayBuffer());
  assert.equal(dlBuf.length, xlsx.length);

  // Upload file thứ 2 ở chế độ 'merge' (tăng lên 500 sản phẩm + thêm song ngữ) → giá phải tăng
  const priceBefore = P.preview.price_net;
  const fd2 = new FormData();
  fd2.append('scope_mode', 'merge');
  fd2.append('file', new Blob(['Bổ sung yêu cầu: 500 sản phẩm, song ngữ Tiếng Việt - Tiếng Anh, hosting 15GB'], { type: 'text/plain' }), 'bo_sung.txt');
  const res2 = await (await fetch(`${base}/api/projects/${created.id}/requirement-file`, { method: 'POST', headers: { 'x-user-id': '1' }, body: fd2 })).json();
  assert.ok(res2.preview.price_net > priceBefore, `giá sau bổ sung (${res2.preview.price_net}) phải cao hơn trước (${priceBefore})`);

  // Upload file ở chế độ 'replace' (khách đổi ý sang web giới thiệu tối giản, giao diện dựng sẵn) → chuyển về gói ZERO tiết kiệm
  const fd3 = new FormData();
  fd3.append('scope_mode', 'replace');
  fd3.append('file', new Blob(['Giao diện mẫu có sẵn tiết kiệm, 5 trang giới thiệu công ty, form liên hệ, chat Zalo, bản đồ Google Map'], { type: 'text/plain' }), 'rut_gon_tiet_kiem.txt');
  const res3 = await (await fetch(`${base}/api/projects/${created.id}/requirement-file`, { method: 'POST', headers: { 'x-user-id': '1' }, body: fd3 })).json();
  assert.match(res3.preview.package_code, /^ZERO/, 'chế độ replace về giao diện dựng sẵn phải chọn gói ZERO');
  assert.ok(res3.preview.price_net < priceBefore, 'giá gói rút gọn phải thấp hơn bản HERO trước đó');

  // Xóa file đính kèm
  const delRes = await fetch(`${base}/api/projects/${created.id}/files/${P.files[0].id}`, { method: 'DELETE', headers: { 'x-user-id': '1' } });
  assert.equal(delRes.status, 200);
  const dlAfter = await fetch(`${base}/storage/files/${created.id}/${P.files[0].id}`);
  assert.equal(dlAfter.status, 404);
});

test('các hạng mục tiêu chí bổ sung từ matbao.ws: phân bậc gói, tính phí add-on (Banner, Logo, Email, ĐXL, Section Factory, BCT, Mã nguồn) và đọc từ file', async () => {
  const { coverage, findPackage, featureTiers } = await import('../server/estimate.js');
  const packages = JSON.parse(fs.readFileSync(new URL('../data/packages.json', import.meta.url), 'utf8'));
  const t = featureTiers(catalog, packages);
  const at = (code) => (t[code] ? (t[code].all ? 'ALL' : t[code].code) : null);

  for (const c of ['PAYMENT_COD', 'RESPONSIVE', 'PAGE_SPEED', 'MARKETPLACE_IMPORT', 'FILE_DATA_IMPORT', 'GSC_INDEX', 'SSL_BACKUP', 'FREE_DOMAIN']) {
    assert.equal(at(c), 'ALL', `Tiêu chí ${c} phải có sẵn trong mọi gói`);
  }
  assert.equal(at('DXL_QUOTA'), 'ZERO 4');
  assert.equal(at('SECTION_CUSTOM'), 'ZERO 5');
  assert.equal(at('SEO_ASSISTANT'), 'ZERO 5');
  assert.equal(at('ORDER_NOTIFY_ZALO'), 'ZERO 5');
  assert.equal(at('LEAD_CHATBOT'), 'ZERO 8');
  assert.equal(at('CACHE_CDN'), 'HERO 1');
  assert.equal(at('QR_GAME'), 'HERO 1');
  assert.equal(at('BRAND_STORY'), 'HERO 2');
  assert.equal(at('LIVE_TRAINING'), 'HERO 3');
  assert.equal(at('PAYMENT_INTL'), 'HERO 6');

  const feat = (code) => catalog.features.find((f) => f.code === code);
  // Banner & Logo: trong hạn mức gói = included, vượt gói = cộng phần vượt
  assert.equal(coverage(catalog, packages, findPackage(packages, 'ZERO 4'), feat('BANNER_DESIGN'), 3).status, 'included');
  const overBanner = coverage(catalog, packages, findPackage(packages, 'ZERO 1'), feat('BANNER_DESIGN'), 5);
  assert.equal(overBanner.status, 'capacity');
  assert.equal(overBanner.addons[0].qty, 4); // ZERO 1 gồm 1 banner, cần 5 → vượt 4

  // Email tự động/tháng: vượt hạn mức #40 → tự chọn gói Mail 1–9 tương ứng
  assert.equal(coverage(catalog, packages, findPackage(packages, 'HERO 1'), feat('EMAIL_MONTHLY'), 200).status, 'included');
  const overMail = coverage(catalog, packages, findPackage(packages, 'ZERO 2'), feat('EMAIL_MONTHLY'), 1200); // ZERO 2 có 70, thiếu 1130 → Mail 2 (1.500/tháng)
  assert.equal(overMail.status, 'paid_addon');
  assert.equal(overMail.addons[0].code, 'ADD_EMAIL_2');

  // Khai báo Bộ Công Thương: +1.000.000đ ở gói < 30tr, miễn phí ở gói >= 30tr (HERO 7, HERO 8)
  const bctZ2 = coverage(catalog, packages, findPackage(packages, 'ZERO 2'), feat('BCT_NOTIFY'), 1);
  assert.equal(bctZ2.status, 'paid_addon');
  assert.equal(bctZ2.addons[0].unit_price, 1000000);
  assert.equal(coverage(catalog, packages, findPackage(packages, 'HERO 7'), feat('BCT_NOTIFY'), 1).status, 'included');

  // Bàn giao mã nguồn (#48): phí gia hạn/năm × hệ số gói
  const srcZ1 = coverage(catalog, packages, findPackage(packages, 'ZERO 1'), feat('SOURCE_HANDOVER'), 1);
  assert.equal(srcZ1.status, 'paid_addon');
  assert.equal(srcZ1.addons[0].unit_price, Math.round(findPackage(packages, 'ZERO 1').pkg.renewal_per_year * 4.5));

  // Upload file yêu cầu có các tiêu chí mới → nhận diện đúng & cộng phí chuẩn xác
  const fd = new FormData();
  const txt = [
    'Khách hàng: Công ty Mỹ Phẩm Thiên Nhiên',
    '- Giao diện Responsive mobile mượt mà, tốc độ tải trang dưới 2 giây, chứng chỉ SSL và backup dữ liệu',
    '- Nhập liệu sản phẩm từ Shopee lên website (không cần đồng bộ kho tự động)',
    '- Thiết kế 6 banner quảng bá và 4 mẫu logo thương hiệu',
    '- Lắp ghép 4 section từ thư viện Website Factory, tặng 5 điểm ĐXL',
    '- Hạn mức 1.200 email tự động/tháng, báo đơn mới về nhóm Zalo',
    '- Đăng ký thông báo website với Bộ Công Thương và bàn giao mã nguồn cài lên server riêng',
  ].join('\n');
  fd.append('file', new Blob([txt], { type: 'text/plain' }), 'yeu_cau_tieu_chi_mbws.txt');
  const res = await (await fetch(`${base}/api/projects/from-file`, { method: 'POST', headers: { 'x-user-id': '1' }, body: fd })).json();
  const codes = new Set(res.analysis.items.filter((x) => x.wanted).map((x) => x.feature));
  for (const expected of ['RESPONSIVE', 'PAGE_SPEED', 'SSL_BACKUP', 'MARKETPLACE_IMPORT', 'BANNER_DESIGN', 'LOGO_DESIGN', 'SECTION_CUSTOM', 'DXL_QUOTA', 'EMAIL_MONTHLY', 'ORDER_NOTIFY_ZALO', 'BCT_NOTIFY', 'SOURCE_HANDOVER']) {
    assert.ok(codes.has(expected), `Phải nhận diện được tiêu chí ${expected} từ file`);
  }
  assert.ok(!codes.has('OMNI_SYNC'), 'Chỉ nhập sản phẩm từ Shopee (mục #13 miễn phí) không được tính nhầm thành đồng bộ Omni');
  assert.ok(res.preview.price_net > 10000000, 'Giá phải bao gồm gói + phí BCT + phí bàn giao source + gói mail vượt hạn mức');
});

test('quét chi tiết file & phân tích độ phức tạp 6 tiêu chí: phân biệt web giới thiệu gọn (M1) với tài liệu Enterprise B2B/ERP/3D (M8)', async () => {
  // 1. Tài liệu web giới thiệu gọn → M1, không đánh dấu Enterprise, mặc định phương án Tiết kiệm (ZERO) nhưng mở đủ 2 thẻ so sánh
  const fdSimple = new FormData();
  const simpleTxt = [
    'YÊU CẦU LÀM WEBSITE GIỚI THIỆU VĂN PHÒNG LUẬT',
    '1. Trang chủ',
    '2. Trang giới thiệu về chúng tôi',
    '3. Trang danh sách dịch vụ tư vấn',
    '4. Trang tin tức pháp luật',
    '5. Trang liên hệ & bản đồ Google Maps',
    '- Tích hợp nút gọi hotline và Chat Zalo tư vấn',
    '- Tối ưu chuẩn SEO cơ bản',
  ].join('\n');
  fdSimple.append('file', new Blob([simpleTxt], { type: 'text/plain' }), 'gioi_thieu_luat.txt');
  const rSimple = await (await fetch(`${base}/api/projects/from-file`, { method: 'POST', headers: { 'x-user-id': '1' }, body: fdSimple })).json();
  assert.equal(rSimple.analysis.complexity.source, 'file');
  assert.equal(rSimple.analysis.complexity.rows.length, 6);
  assert.equal(rSimple.analysis.complexity.level, 1, 'web giới thiệu 5 trang gọn phải ở mức M1');
  assert.equal(rSimple.analysis.complexity.enterprise, false);
  assert.match(rSimple.preview.package_code, /^ZERO/, 'tài liệu M1 không yêu cầu may đo riêng mặc định dùng gói ZERO tiết kiệm');

  const qSimple = await (await fetch(`${base}/api/projects/${rSimple.id}/quick`, { headers: { 'x-user-id': '1' } })).json();
  assert.ok(qSimple.options, 'phải mở 2 thẻ phương án: giao diện dựng sẵn vs theo mức giao diện của web mẫu');
  assert.equal(qSimple.options.mode, 'economy');
  // luật matbao.ws (14/12/2026): giao diện M2 chỉ cần tối thiểu ZERO 3, không ép lên dòng HERO
  assert.equal(qSimple.options.match.package, 'ZERO 3');

  // 2. Tài liệu đặc tả hệ thống B2B / ERP / 3D / Đa quốc gia / Chịu tải cao → M8 Enterprise, bóc tách từng phân hệ & cảnh báo rủi ro
  const enterpriseXlsx = makeXlsxBuffer([
    ['Khách hàng: Tập đoàn Công Nghiệp Á Châu'],
    ['I', 'GIAO DIỆN & TRẢI NGHIỆM TƯƠNG TÁC'],
    ['STT', 'Hạng mục', 'Mô tả chi tiết', 'Số lượng', 'Yêu cầu'],
    [1, 'Thiết kế UI/UX độc quyền theo Figma', 'Hiệu ứng animation GSAP, cấu trúc StoryBrand, 24 mẫu trang chuyên biệt', 24, 'Có'],
    [2, 'Showroom 3D WebGL xoay 360 độ', 'Cho phép khách xoay mô hình máy móc 3D và cấu hình thông số trực tiếp (Configurator)', 1, 'Có'],
    ['II', 'NGHIỆP VỤ BÁN HÀNG B2B & ĐA VAI TRÒ'],
    [3, 'Hệ thống sản phẩm & bộ lọc kỹ thuật', '3.500 sản phẩm công nghiệp, 2.000 bài viết kỹ thuật, chuyển dữ liệu từ web cũ', 3500, 'Có'],
    [4, 'Cổng Đại lý B2B đa cấp & Công nợ', 'Phân quyền 5 vai trò: Khách lẻ, Đại lý cấp 1/2, Nhân viên Sales, Kế toán đối soát, Super Admin; bảng giá sỉ theo hạn mức tín dụng', 1, 'Có'],
    [5, 'Đấu giá lô hàng trực tuyến Realtime', 'Đấu giá thời gian thực qua WebSocket giống như sàn Alibaba', 1, 'Có'],
    [6, 'Ví nội bộ & Hoa hồng Affiliate đa tầng', 'Tự động chia thưởng hoa hồng 3 cấp đại lý và đối soát công nợ cuối tháng', 1, 'Có'],
    [7, 'Tích điểm & Hạng thành viên Loyalty', 'Đặt lịch bảo trì máy móc trực tuyến', 1, 'Có'],
    ['III', 'TÍCH HỢP HỆ THỐNG & THỊ TRƯỜNG QUỐC TẾ'],
    [8, 'Tích hợp hai chiều ERP SAP & CRM Salesforce', 'Đồng bộ tồn kho, công nợ và đơn hàng realtime qua Core API', 1, 'Có'],
    [9, 'Thanh toán quốc tế & Vận chuyển', 'Stripe, PayPal, VNPay, kết nối GHN và đồng bộ sàn Omni Shopee', 2, 'Có'],
    [10, 'Đa ngôn ngữ & Mở rộng quốc tế', '4 ngôn ngữ: Tiếng Việt - Tiếng Anh - Tiếng Nhật - Tiếng Hàn, trợ lý AI tư vấn 24/7', 3, 'Có'],
    ['IV', 'HẠ TẦNG, BẢO MẬT & KIỂM ĐỊNH'],
    [11, 'Đăng nhập tập trung SSO & Xác thực 2FA OTP SMS', 'Kết nối Active Directory nội bộ của tập đoàn', 1, 'Có'],
    [12, 'Kiểm thử xâm nhập Pentest & Chịu tải cao', 'Đạt chuẩn OWASP, chịu tải 50 nghìn user CCU, cam kết uptime 99.99% trên server nội bộ On-Premise', 1, 'Có'],
    [13, 'Mini game vòng quay', 'Tạm bỏ ở giai đoạn 1', '', 'Không'],
  ], 'Đặc tả kỹ thuật B2B');

  const fdEnt = new FormData();
  fdEnt.append('file', new Blob([enterpriseXlsx], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), 'RFP_TapDoan_AChau_B2B.xlsx');
  const rEnt = await (await fetch(`${base}/api/projects/from-file`, { method: 'POST', headers: { 'x-user-id': '1' }, body: fdEnt })).json();

  const cx = rEnt.analysis.complexity;
  const ds = rEnt.analysis.deep_scan;
  assert.equal(cx.level, 8, `RFP B2B/ERP/3D lớn phải đạt M8 (thực tế M${cx.level}, ${cx.score}/${cx.max}đ)`);
  assert.equal(cx.enterprise, true, 'vượt ngưỡng điểm Enterprise phải gắn cờ enterprise=true');
  assert.equal(rEnt.preview.package_code, 'HERO 8');
  assert.ok(rEnt.preview.price_net >= 80000000, `HERO 8 Enterprise phải lấy mức trần ≥ 80tr (thực tế ${rEnt.preview.price_net})`);

  // Kiểm tra bóc tách sâu từng phân hệ, vai trò, hệ thống tích hợp & cảnh báo rủi ro
  assert.ok(ds.doc_stats.section_count >= 4, 'phải tách được các phân hệ I, II, III, IV trong bảng Excel');
  assert.ok(ds.doc_stats.custom_item_count >= 4, 'phải nhận diện được các module lập trình đặc thù ngoài gói');
  assert.ok(ds.doc_stats.excluded_count >= 1, 'phải đếm đúng mục khách ghi Không');
  assert.ok(ds.custom_effort.hours_pert > 50, 'phải tính tổng giờ PERT gợi ý cho các mục đặc thù');
  assert.ok(ds.architecture.detected_roles.some((r) => /B2B/.test(r)), 'phải nhận diện vai trò Đại lý B2B');
  assert.ok(ds.architecture.integrations_list.includes('SAP'), 'phải nhận diện hệ thống SAP');

  const riskCodes = new Set(ds.risks.map((r) => r.code));
  for (const expectedRisk of ['OPEN_COMPARISON', 'HIGH_LOAD_SLA', 'ENTERPRISE_SEC_SSO', 'REALTIME_3D_MEDIA', 'COMPLEX_FINANCE_B2B']) {
    assert.ok(riskCodes.has(expectedRisk), `Phải cảnh báo rủi ro ${expectedRisk}`);
  }

  // Bản in báo giá gửi khách phải in kèm bảng "Cơ sở xác định mức thiết kế & độ phức tạp" theo tài liệu và KHÔNG đề xuất gói ZERO
  const qEnt = await (await fetch(`${base}/api/projects/${rEnt.id}/quick`, { headers: { 'x-user-id': '1' } })).json();
  assert.equal(qEnt.options, null, 'dự án có phân hệ lập trình riêng / >= 25tr không được hiện phương án Tiết kiệm ZERO');
  assert.ok(qEnt.zero_disallowed, 'phải trả về lý do ẩn dòng ZERO');
  const recEnt = await (await fetch(`${base}/api/projects/${rEnt.id}/recommend`, { headers: { 'x-user-id': '1' } })).json();
  assert.equal(recEnt.economy.length, 0, 'danh sách đề xuất dự án lớn/đặc thù không được kèm gói ZERO');
  assert.ok(recEnt.ranked.every((x) => x.line === 'WEB_HERO'), 'chỉ xếp hạng dòng HERO');

  const html = await (await fetch(`${base}/quote/project/${rEnt.id}`, { headers: { 'x-user-id': '1' } })).text();
  assert.match(html, /Cơ sở xác định mức thiết kế/);
  assert.match(html, /RFP_TapDoan_AChau_B2B\.xlsx/);
  assert.match(html, /Phát hiện trong tài liệu/);
  assert.doesNotMatch(html, /Phương án tiết kiệm:/, 'bản in báo giá dự án đặc thù/lớn không được đề xuất phương án tiết kiệm ZERO');
});

test('chỉnh thang điểm độ phức tạp file, quét phân tích lại file đã lưu & đưa 1-click mục đặc thù vào dự toán WBS', async () => {
  const txt = [
    'PHẦN I: GIAO DIỆN & NỘI DUNG',
    '- Website bán thiết bị lọc nước, 9 mẫu trang, 200 sản phẩm, giỏ hàng COD và VNPay',
    'PHẦN II: MODULE ĐẶC THÙ RIÊNG',
    '- Công cụ tính công suất máy lọc theo số người và diện tích gia đình',
    '- Module tra cứu lịch thay lõi lọc định kỳ bằng mã Serial / QR dán trên máy',
  ].join('\n');
  const fd = new FormData();
  fd.append('file', new Blob([txt], { type: 'text/plain' }), 'loc_nuoc_dac_thu.txt');
  const created = await (await fetch(`${base}/api/projects/from-file`, { method: 'POST', headers: { 'x-user-id': '1' }, body: fd })).json();
  const pid = created.id;
  const fid = created.file.id;
  const baseScore = created.analysis.complexity.score;
  assert.equal(created.analysis.deep_scan.doc_stats.custom_item_count, 2);

  // 1. Sale chỉnh tiêu chí ui_custom lên mức 3 (3 điểm) → điểm & mức M tự động tính lại và đồng bộ vào file
  const ovRes = await (await fetch(`${base}/api/projects/${pid}/measure`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': '1' },
    body: JSON.stringify({ key: 'ui_custom', band: 3 }),
  })).json();
  assert.equal(ovRes.ok, true);
  assert.ok(ovRes.score > baseScore, 'chỉnh tiêu chí lên band 3 phải tăng điểm độ phức tạp');

  const qAfterOv = await (await fetch(`${base}/api/projects/${pid}/quick`, { headers: { 'x-user-id': '1' } })).json();
  const uiRow = qAfterOv.complexity.rows.find((r) => r.key === 'ui_custom');
  assert.equal(uiRow.overridden, true);
  assert.equal(uiRow.pts, 3);

  // 2. Quét phân tích lại file (reset_overrides=true) → quay về điểm tự động ban đầu mà không cần upload lại file
  const rescanRes = await (await fetch(`${base}/api/projects/${pid}/files/${fid}/rescan`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': '1' },
    body: JSON.stringify({ reset_overrides: true }),
  })).json();
  assert.equal(rescanRes.ok, true);
  assert.equal(rescanRes.analysis.complexity.score, baseScore, 'reset_overrides phải trả về đúng điểm tự động ban đầu');

  // 3. Ngay khi tải file / quét lại, 2 mục đặc thù đã tự động đưa vào dự toán & xếp thẳng vào gói HERO tương ứng (không tách gói nền + ngoài gói);
  //    Sale (user 1) có thể bật/tắt từng phân hệ đặc thù trên Báo giá nhanh, và Kỹ thuật (user 2) chốt sang WBS chính thức
  const pBefore = await (await fetch(`${base}/api/projects/${pid}`, { headers: { 'x-user-id': '1' } })).json();
  assert.equal(pBefore.lines.length, 2, '2 module đặc thù phải được tạo tự động trong dự toán');
  assert.equal(pBefore.preview.extras_sell, 0, 'gói nào ra gói đó: phân hệ đặc thù gộp trọn vào đúng bậc gói HERO, không tách gói nền + ngoài gói');
  assert.ok(pBefore.preview.price_net >= 15000000, `giá báo phải phản ánh cả 2 phân hệ đặc thù (thực tế ${pBefore.preview.price_net})`);
  const fullPriceWithCustom = pBefore.preview.price_net;

  // Sale tắt thử 1 module đặc thù → giá giảm ngay; bật lại → giá về đúng mức cũ
  const firstLineId = pBefore.lines[0].id;
  const offRes = await (await fetch(`${base}/api/projects/${pid}/file-lines/${firstLineId}/toggle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': '1' },
    body: JSON.stringify({ include: false }),
  })).json();
  assert.equal(offRes.ok, true);
  assert.ok(offRes.preview.price_net < fullPriceWithCustom, 'tắt 1 module đặc thù phải giảm giá tương ứng');

  const onRes = await (await fetch(`${base}/api/projects/${pid}/file-lines/${firstLineId}/toggle`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': '1' },
    body: JSON.stringify({ include: true }),
  })).json();
  assert.equal(onRes.preview.price_net, fullPriceWithCustom);

  // Kỹ thuật (user 2 - tech) bấm chốt các dòng đặc thù sang WBS chính thức (idempotent khi bấm lần 2)
  const wbsRes = await (await fetch(`${base}/api/projects/${pid}/files/${fid}/add-custom-lines`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': '2' },
    body: JSON.stringify({}),
  })).json();
  assert.equal(wbsRes.ok, true);
  assert.equal(wbsRes.added, 2);
  assert.equal(wbsRes.preview.price_net, fullPriceWithCustom);

  const wbsRes2 = await (await fetch(`${base}/api/projects/${pid}/files/${fid}/add-custom-lines`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': '2' },
    body: JSON.stringify({}),
  })).json();
  assert.equal(wbsRes2.added, 0);
  assert.equal(wbsRes2.skipped, 2);
});

test('quét chuyên sâu & giá hợp lý: lọc điều khoản hợp đồng/3Đ (không thổi giá) và gom nhóm phân hệ B2B + tách Giai đoạn 2 (không bỏ sót)', async () => {
  // Ca A: Hợp đồng gói tiêu chuẩn có điều khoản pháp lý ĐIỀU 1..4, Cam kết 3Đ, KiotViet/Sapo Omni, dòng "Mua riêng theo nhu cầu"
  //       → không được bắt nhầm 3Đ thành đồ họa 3D, không bắt nhầm KiotViet thành ERP HERO 8, không sinh module ngoài gói ảo
  const contractTxt = [
    'CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM',
    'HỢP ĐỒNG CUNG CẤP DỊCH VỤ WEBSITE',
    '• Căn cứ quy định tại Bộ luật dân sự và Luật thương mại.',
    'BÊN A: CÔNG TY TNHH THƯƠNG MẠI KIM KHÍ ĐẠI PHÁT',
    'Tài khoản công ty: 0071001202693 – Vietcombank - CN Hồ Chí Minh',
    'ĐIỀU 1. ĐĂNG KÝ MỚI VÀ TRIỂN KHAI',
    '1.5. Dữ liệu có thể lấy từ website cũ, Shopee, TikTok Shop, Lazada. Phí bàn giao mã nguồn được tính trên phí gia hạn hàng năm. Bộ Công Thương là dịch vụ riêng nếu không ghi trong Service Order.',
    'ĐIỀU 2. ĐƠN GIÁ: [WHERO1_V2] Web Hero 1 - Chuyên nghiệp 12 Tháng 9,000,000 ₫',
    'ĐIỀU 3. CAM KẾT CHẤT LƯỢNG DỊCH VỤ 3Đ (Đúng Ý – Đúng Hẹn – Đồng Hành), SLA Level 1 < 10 phút',
    'PHỤ LỤC ĐẶC TẢ KỸ THUẬT',
    'Cấp độ thiết kế giao diện: Cấp độ 1 (Xem thông tin & mua hàng online cơ bản)',
    'Dung lượng lưu trữ: 4.0 GB (250 sản phẩm, 500 bài viết), 8 mẫu trang',
    'Kết nối phần mềm Omni (Haravan, Sapo, KiotViet): Miễn phí kết nối phần mềm quản lý đa kênh Omni',
    'Chăm sóc khách hàng & Loyalty: Thu thập thông tin khách hàng qua form liên hệ',
    'Trợ lý AI & Tự động hóa: Tự động gửi thông tin đơn hàng / form',
    'Sản xuất Video AI truyền thông: Mua riêng theo nhu cầu',
    'Thanh toán Online & Vận chuyển: COD + Chuyển khoản + BIDV Smart QR miễn phí',
  ].join('\n');

  const fdContract = new FormData();
  fdContract.append('file', new Blob([contractTxt], { type: 'text/plain' }), 'Hop_dong_goi_chuan.txt');
  const rCon = await (await fetch(`${base}/api/projects/from-file`, { method: 'POST', headers: { 'x-user-id': '1' }, body: fdContract })).json();
  assert.equal(rCon.analysis.deep_scan.doc_stats.filtered_legal, true, 'phải lọc bỏ vùng điều khoản pháp lý chung');
  assert.equal(rCon.analysis.deep_scan.doc_stats.custom_item_count, 0, 'hợp đồng gói chuẩn không được sinh module đặc thù ảo');
  assert.equal(rCon.preview.package_code, 'HERO 1', `hợp đồng gói HERO 1 phải ra đúng HERO 1 (thực tế ${rCon.preview.package_code})`);
  assert.ok(rCon.preview.price_net <= 12000000, `giá gói chuẩn phải hợp lý ≤ 12tr (thực tế ${rCon.preview.price_net})`);

  // Ca B: Tài liệu nghiệp vụ B2B hãng tàu nhiều phân hệ con, có Quy trình cũ, Ví dụ và phân hệ Hàng nhập để sang GIAI ĐOẠN 2
  //       → phải gom thành đúng 5 phân hệ Giai đoạn 1 (loại Hàng nhập GĐ 2), cộng giờ WBS hợp lý (~30–60tr thay vì 7tr hay >120tr)
  const b2bSpec = [
    'CÁC CHỨC NĂNG CHÍNH WEBSITE ĐẠI LÝ HÃNG TÀU',
    'CÔNG TY CỔ PHẦN VẬN TẢI BIỂN ĐÔNG DƯƠNG',
    '- Đăng ký tài khoản và phân quyền:',
    '1/ Tài khoản Internal Users: tạo tài khoản cho CSKH, DOC, ACC thao tác trên web.',
    '2/ Tài khoản External Users: khách đăng ký submit Booking, SI, loading list theo template có sẵn và lưu kho data làm report.',
    '- Tra cứu lịch tàu:',
    '- Khách hàng tra cứu lịch tàu của hãng Samudera trên website, ban đầu tải file excel lên.',
    '- Submit Booking:',
    '- Khách đăng nhập submit Booking trực tiếp, nhảy thông báo cho CSKH duyệt release file Booking PDF hoặc bấm reject gửi mail báo hủy.',
    '- Ví dụ submit Booking trên Website IAL:',
    '- Sau khi điền thông tin, hệ thống gửi mail kèm STT.',
    '- Documentation:',
    '- Khách submit SI bằng file Excel theo Cutoff time; DOC tải xuống làm BL rồi upload Draft/Final BL gửi khách.',
    '- Accounting:',
    '- Hàng xuất:',
    '- Quy trình cũ: Hiện tại CS làm file excel gửi DOC rồi gửi ACC rất mất thời gian.',
    '- Phát triển module để CS nhập Ocean Freight -> DOC nhập Local Charge -> tự động kéo tỉ giá USD của ngân hàng Techcombank hàng ngày -> ACC kiểm tra và gửi mail Debit Note, khách tải ảnh Ủy nhiệm chi xác nhận thanh toán.',
    '- Hàng nhập:',
    '- Phòng kế toán đề xuất phát triển thêm Module quản lý hàng nhập ở GIAI ĐOẠN 2 sau khi hàng xuất ổn định.',
    '- Khi có hàng nhập về phòng Doc làm Inbound Summary + thu phí DEM/DET và hoàn phí dư.',
    '- Tracking container và shipment:',
    '- Khách tra cứu theo số Booking/BL, số container, ETD, ETA, ATD, ATA.',
  ].join('\n');

  const fdB2b = new FormData();
  fdB2b.append('file', new Blob([b2bSpec], { type: 'text/plain' }), 'Chuc_nang_Hang_Tau.txt');
  const rB2b = await (await fetch(`${base}/api/projects/from-file`, { method: 'POST', headers: { 'x-user-id': '1' }, body: fdB2b })).json();
  const dsB2b = rB2b.analysis.deep_scan;
  assert.ok(dsB2b.architecture.deferred_sections.some((s) => /Hàng nhập/.test(s)), 'phải tự động tách phân hệ Hàng nhập sang Giai đoạn 2');
  assert.ok(!dsB2b.custom_items.some((c) => /Hàng nhập|Ví dụ|Quy trình cũ/i.test(c.title)), 'không được tính tiền Giai đoạn 2, Ví dụ hoặc Quy trình cũ');
  assert.ok(dsB2b.custom_items.length >= 5 && dsB2b.custom_items.length <= 7, `phải gom gọn thành 5–7 phân hệ nghiệp vụ (thực tế ${dsB2b.custom_items.length})`);
  assert.ok(rB2b.preview.price_net >= 30000000 && rB2b.preview.price_net <= 65000000, `báo giá hệ thống B2B 6 phân hệ phải nằm trong vùng hợp lý 30–65tr (thực tế ${rB2b.preview.price_net})`);
  // Gói nào ra gói đó: không gắn "gói nền HERO 4" cho dự án 40–60tr; phải xếp thẳng vào HERO 6 (21–40tr) hoặc HERO 7 (42–60tr)
  const expectedB2bPkg = rB2b.preview.price_net > 40000000 ? 'HERO 7' : 'HERO 6';
  assert.equal(rB2b.preview.package_code, expectedB2bPkg, `dự án B2B ${rB2b.preview.price_net}đ phải xếp thẳng gói ${expectedB2bPkg}, không dùng gói nền HERO 4`);
  const pB2b = await (await fetch(`${base}/api/projects/${rB2b.id}`, { headers: { 'x-user-id': '1' } })).json();
  assert.equal(pB2b.preview.extras_sell, 0, 'dự án B2B xếp đúng gói dự án không tách phần ngoài gói');

  // Ca C: Kết nối MISA eShop = kết nối phần mềm bán hàng (Omni), không phải ERP; "đồng bộ" không bị hiểu nhầm là "bỏ"
  const misa = await suggestFromDocument(catalog, { text: 'Đồng bộ sản phẩm, tồn kho, đơn hàng 2 chiều với phần mềm MISA eShop qua API, giỏ hàng, 200 sản phẩm', filename: 'misa.txt' });
  const mBy = Object.fromEntries(misa.items.map((x) => [x.feature, x]));
  assert.equal(mBy.OMNI_SYNC?.wanted, true, 'MISA eShop phải tính là kết nối Omni');
  assert.equal(mBy.ERP_INTEGRATION, undefined, 'MISA eShop không được tính nhầm thành ERP (HERO 8)');
  assert.equal(mBy.PRODUCT_CATALOG?.wanted, true, '"Đồng bộ sản phẩm" không phải "bỏ sản phẩm"');
  assert.ok(misa.open_questions.some((q) => /MISA eShop/.test(q)), 'phải tạo câu hỏi xác nhận connector MISA eShop');
  const noMisa = await suggestFromDocument(catalog, { text: 'Web bán hàng, giỏ hàng. Không cần tích hợp MISA eShop', filename: 'x.txt' });
  assert.equal(noMisa.items.find((x) => x.feature === 'OMNI_SYNC')?.wanted, false);
  assert.ok(!noMisa.open_questions.some((q) => /MISA eShop/.test(q)));
  const b2bMatched = new Set(rB2b.analysis.items.filter((x) => x.wanted).map((x) => x.feature));
  for (const expectedBasic of ['SEARCH', 'FILTER', 'RESPONSIVE', 'SEO', 'SSL_BACKUP', 'PAGE_SPEED', 'GSC_INDEX', 'CONTACT_FORM', 'PHONE_CALL']) {
    assert.ok(b2bMatched.has(expectedBasic), `Tài liệu hệ thống hãng tàu phải có đủ tính năng cơ bản & lọc/tra cứu: ${expectedBasic}`);
  }
});

// Tạo gói OLE2 Compound File chuẩn (512-byte sector, miniCutoff=4096) để kiểm thử đọc trực tiếp .doc & .xls Office 97–2003 nhị phân
function makeOle2Buffer(streamsObj) {
  const secSize = 512;
  const streamEntries = Object.entries(streamsObj).map(([name, raw]) => {
    // Pad hoặc giữ stream >= 4096 để ghi qua FAT chính (chuẩn MS-CFB)
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    return { name, buf };
  });

  // Sector 0: FAT, Sector 1: Directory, Sector 2+: các stream (>= 4096 byte mỗi stream hoặc tắt miniCutoff=0)
  const sectors = [];
  const fat = [];
  // Đặt chỗ sector 0 (FAT) và sector 1 (Directory)
  sectors.push(Buffer.alloc(secSize), Buffer.alloc(secSize));
  fat.push(-3, -2); // -3 = FATSECT, -2 = ENDOFCHAIN

  const dirMeta = [];
  for (const st of streamEntries) {
    const startSec = sectors.length;
    const nSecs = Math.max(1, Math.ceil(st.buf.length / secSize));
    for (let i = 0; i < nSecs; i++) {
      const sb = Buffer.alloc(secSize);
      st.buf.copy(sb, 0, i * secSize, Math.min(st.buf.length, (i + 1) * secSize));
      sectors.push(sb);
      fat.push(i + 1 < nSecs ? startSec + i + 1 : -2);
    }
    dirMeta.push({ name: st.name, startSec, size: st.buf.length });
  }

  // Ghi FAT vào sector 0
  const fatSec = sectors[0];
  fatSec.fill(0xff);
  for (let i = 0; i < fat.length; i++) fatSec.writeInt32LE(fat[i], i * 4);

  // Ghi Directory vào sector 1 (tối đa 4 entry × 128 byte)
  const dirSec = sectors[1];
  const writeDirEntry = (idx, name, objType, startSec, size) => {
    const off = idx * 128;
    const nameUtf16 = Buffer.from(name + '\0', 'utf16le');
    nameUtf16.copy(dirSec, off, 0, Math.min(64, nameUtf16.length));
    dirSec.writeUInt16LE(Math.min(64, nameUtf16.length), off + 0x40);
    dirSec[off + 0x42] = objType;
    dirSec.writeInt32LE(-1, off + 0x44);
    dirSec.writeInt32LE(-1, off + 0x48);
    dirSec.writeInt32LE(idx === 0 ? 1 : -1, off + 0x4c);
    dirSec.writeInt32LE(startSec, off + 0x74);
    dirSec.writeUInt32LE(size, off + 0x78);
  };
  writeDirEntry(0, 'Root Entry', 5, -2, 0);
  dirMeta.forEach((m, i) => writeDirEntry(i + 1, m.name, 2, m.startSec, m.size));

  // Header 512 byte
  const hdr = Buffer.alloc(secSize, 0xff);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(hdr, 0);
  hdr.fill(0, 8, 0x4c);
  hdr.writeUInt16LE(0x003e, 0x18);
  hdr.writeUInt16LE(0x0003, 0x1a);
  hdr.writeUInt16LE(0xfffe, 0x1c);
  hdr.writeUInt16LE(9, 0x1e); // 512-byte sector
  hdr.writeUInt16LE(6, 0x20); // 64-byte mini sector
  hdr.writeUInt32LE(1, 0x2c); // 1 FAT sector
  hdr.writeInt32LE(1, 0x30); // Directory at sector 1
  hdr.writeUInt32LE(0, 0x38); // miniCutoff = 0 để mọi stream đọc trực tiếp từ FAT
  hdr.writeInt32LE(-2, 0x3c);
  hdr.writeUInt32LE(0, 0x40);
  hdr.writeInt32LE(-2, 0x44);
  hdr.writeUInt32LE(0, 0x48);
  hdr.writeInt32LE(0, 0x4c); // DIFAT[0] = sector 0

  return Buffer.concat([hdr, ...sectors]);
}

test('đọc trực tiếp file Office 97–2003 cũ (.doc & .xls BIFF8), PowerPoint (.pptx), .rtf và tải file vào hồ sơ đang quét nền', async () => {
  // 1. Kiểm thử Word 97–2003 (.doc nhị phân có Piece Table UTF-16LE + bảng \x07)
  const docText = 'Yêu cầu làm web nội thất\rTính năng\x07Chi tiết\x07\rGiỏ hàng & đặt hàng\x07Thanh toán VNPay, 120 sản phẩm\x07\rChat Zalo\x07Có\x07\r';
  const textUtf16 = Buffer.from(docText, 'utf16le');
  const wd = Buffer.alloc(0x200 + textUtf16.length);
  wd.writeUInt16LE(0xa5ec, 0x0000);
  wd.writeUInt16LE(0x0200, 0x000a); // dùng 1Table
  wd.writeUInt32LE(0, 0x01a2); // fcClx = 0
  const pcdtPayloadLen = 8 + 8; // 2 CPs (8 byte) + 1 PCD (8 byte)
  const tbl = Buffer.alloc(1 + 4 + pcdtPayloadLen);
  tbl[0] = 0x02; // Pcdt
  tbl.writeUInt32LE(pcdtPayloadLen, 1);
  tbl.writeUInt32LE(0, 5); // CP[0] = 0
  tbl.writeUInt32LE(docText.length, 9); // CP[1] = charCount
  tbl.writeUInt32LE(0x200, 15); // fc = 0x200 (UTF-16LE, bit 30 = 0)
  wd.writeUInt32LE(tbl.length, 0x01a6); // lcbClx
  textUtf16.copy(wd, 0x200);

  const legacyDocBuf = makeOle2Buffer({ WordDocument: wd, '1Table': tbl });
  const parsedDoc = await extractRequirementFile('yeu_cau_cu.doc', legacyDocBuf);
  assert.equal(parsedDoc.kind, 'doc');
  assert.match(parsedDoc.text, /Giỏ hàng & đặt hàng \| Thanh toán VNPay, 120 sản phẩm/);
  const sugDoc = await suggestFromDocument(catalog, parsedDoc);
  assert.ok(sugDoc.items.some((x) => x.feature === 'CART' && x.wanted));
  assert.ok(sugDoc.items.some((x) => x.feature === 'PAYMENT_ONLINE' && x.wanted));

  // 2. Kiểm thử Excel 97–2003 (.xls BIFF8 nhị phân có SST tiếng Việt UTF-16LE + LABELSST + NUMBER)
  const biffRec = (type, payload) => {
    const h = Buffer.alloc(4);
    h.writeUInt16LE(type, 0);
    h.writeUInt16LE(payload.length, 2);
    return Buffer.concat([h, payload]);
  };
  const bofGlobals = Buffer.alloc(16); bofGlobals.writeUInt16LE(0x0600, 0); bofGlobals.writeUInt16LE(0x0005, 2);
  const bofSheet = Buffer.alloc(16); bofSheet.writeUInt16LE(0x0600, 0); bofSheet.writeUInt16LE(0x0010, 2);
  const sstStrings = ['Tính năng', 'Đặt lịch spa & Tích điểm voucher', 'Có'];
  const sstParts = [Buffer.alloc(8)];
  sstParts[0].writeUInt32LE(sstStrings.length, 0);
  sstParts[0].writeUInt32LE(sstStrings.length, 4);
  for (const s of sstStrings) {
    const sh = Buffer.alloc(3);
    sh.writeUInt16LE(s.length, 0);
    sh[2] = 0x01; // UTF-16LE
    sstParts.push(sh, Buffer.from(s, 'utf16le'));
  }
  const labelSst = (r, c, idx) => {
    const b = Buffer.alloc(10);
    b.writeUInt16LE(r, 0); b.writeUInt16LE(c, 2); b.writeUInt16LE(0, 4); b.writeUInt32LE(idx, 6);
    return biffRec(0x00fd, b);
  };
  const numCell = (r, c, val) => {
    const b = Buffer.alloc(14);
    b.writeUInt16LE(r, 0); b.writeUInt16LE(c, 2); b.writeUInt16LE(0, 4); b.writeDoubleLE(val, 6);
    return biffRec(0x0203, b);
  };
  const wbStream = Buffer.concat([
    biffRec(0x0809, bofGlobals),
    biffRec(0x00fc, Buffer.concat(sstParts)),
    biffRec(0x000a, Buffer.alloc(0)),
    biffRec(0x0809, bofSheet),
    labelSst(0, 0, 0),
    labelSst(1, 0, 1), numCell(1, 1, 1), labelSst(1, 2, 2),
    biffRec(0x000a, Buffer.alloc(0)),
  ]);
  const legacyXlsBuf = makeOle2Buffer({ Workbook: wbStream });
  const parsedXls = await extractRequirementFile('bang_tinh_cu.xls', legacyXlsBuf);
  assert.equal(parsedXls.kind, 'xls');
  assert.match(parsedXls.text, /Đặt lịch spa & Tích điểm voucher \| 1 \| Có/);

  // 3. Kiểm thử PowerPoint (.pptx) & RTF (.rtf)
  const pptxBuf = makeZip({
    'ppt/slides/slide1.xml': '<p:sld><a:p><a:r><a:t>Thiết kế website đa ngôn ngữ Tiếng Việt - Tiếng Anh, 300 sản phẩm, giỏ hàng</a:t></a:r></a:p></p:sld>',
  });
  const parsedPptx = await extractRequirementFile('brief_khach.pptx', pptxBuf);
  assert.equal(parsedPptx.kind, 'pptx');
  assert.match(parsedPptx.text, /đa ngôn ngữ Tiếng Việt - Tiếng Anh/);

  const rtfText = '{\\rtf1\\ansi{\\fonttbl{\\f0 Arial;}}\\pard Form li\\u234?n h\\u7879? v\\u224? Chat Zalo\\par}';
  const parsedRtf = await extractRequirementFile('yeu_cau.rtf', Buffer.from(rtfText, 'ascii'));
  assert.equal(parsedRtf.kind, 'rtf');
  assert.match(parsedRtf.text, /Form liên hệ và Chat Zalo/);

  // 4. Tải file yêu cầu có tên tiếng Việt trực tiếp vào hồ sơ đang chạy quét web mẫu (kiểm thử luồng hồ sơ giống phutungotovietnam.com.vn)
  const pCreate = await (await fetch(`${base}/api/projects`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': '1' },
    body: JSON.stringify({ ref_urls: ['phutung-test-upload.vn'] }),
  })).json();
  const boundary = '----MBWSBoundaryTest9988';
  const rawPart = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="scope_mode"\r\n\r\nmerge\r\n`, 'utf8'),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="Yêu cầu bổ sung Đắc Yến.doc"\r\nContent-Type: application/msword\r\n\r\n`, 'utf8'),
    legacyDocBuf,
    Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
  ]);
  const upRes = await fetch(`${base}/api/projects/${pCreate.id}/requirement-file`, {
    method: 'POST',
    headers: { 'x-user-id': '1', 'content-type': `multipart/form-data; boundary=${boundary}` },
    body: rawPart,
  });
  assert.equal(upRes.status, 200);
  const upJson = await upRes.json();
  assert.equal(upJson.ok, true);
  assert.equal(upJson.file.filename, 'Yêu cầu bổ sung Đắc Yến.doc');
  assert.ok(upJson.preview.price_net > 0);
});

