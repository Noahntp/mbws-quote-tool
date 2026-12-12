// Đọc nội dung văn bản & bảng biểu từ file yêu cầu tính năng của khách hàng:
// Hỗ trợ: .docx, .doc (Word 97-2003), .xlsx, .xls (cả BIFF8 nhị phân & XML/HTML), .pptx, .rtf,
// .csv, .tsv, .pdf, .txt, .md, .json, .html, .htm, .odt/.ods và ảnh / PDF scan (qua AI khi có khóa).
import zlib from 'node:zlib';
import path from 'node:path';

export const MAX_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
const MAX_UNZIP_BYTES = 60 * 1024 * 1024;

const MIME_BY_EXT = {
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.doc': 'application/msword',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xls': 'application/vnd.ms-excel',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.rtf': 'application/rtf',
  '.csv': 'text/csv',
  '.tsv': 'text/tab-separated-values',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.json': 'application/json',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.odt': 'application/vnd.oasis.opendocument.text',
  '.ods': 'application/vnd.oasis.opendocument.spreadsheet',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

export const ACCEPTED_EXTENSIONS = Object.keys(MIME_BY_EXT);

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16) || 32))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10) || 32))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&amp;/gi, '&');
}

function decodeTextBuffer(buf) {
  if (!buf || !buf.length) return '';
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf8');
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le');
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const swapped = Buffer.allocUnsafe(buf.length - 2);
    for (let i = 2; i + 1 < buf.length; i += 2) { swapped[i - 2] = buf[i + 1]; swapped[i - 1] = buf[i]; }
    return swapped.toString('utf16le');
  }
  // Phát hiện UTF-16LE không có BOM (nhiều byte 0 ở vị trí lẻ)
  const sample = Math.min(buf.length, 512);
  if (sample >= 8) {
    let oddZeros = 0; let evenZeros = 0;
    for (let i = 0; i < sample; i++) { if (buf[i] === 0) { if (i % 2 === 1) oddZeros++; else evenZeros++; } }
    if (oddZeros > sample / 6 && evenZeros === 0) return buf.toString('utf16le');
  }
  return buf.toString('utf8');
}

// ---------- Giải nén ZIP (Central Directory — đọc đúng cả file ZIP streaming từ Google Docs/Excel) ----------
function unzipEntries(buf) {
  if (buf.length < 22 || buf.readUInt32LE(0) !== 0x04034b50) {
    throw new Error('File không đúng cấu trúc nén OpenXML (.docx / .xlsx).');
  }
  let eocd = -1;
  const minOff = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minOff; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  const entries = new Map();
  let totalOut = 0;
  const extractAt = (localOff, method, compSize, uncompSize) => {
    if (localOff + 30 > buf.length || buf.readUInt32LE(localOff) !== 0x04034b50) return null;
    if (uncompSize > MAX_UNZIP_BYTES || totalOut + uncompSize > MAX_UNZIP_BYTES * 1.5) {
      throw new Error('Nội dung giải nén vượt giới hạn an toàn.');
    }
    const nLen = buf.readUInt16LE(localOff + 26);
    const xLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + nLen + xLen;
    if (dataStart + compSize > buf.length) return null;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    let out;
    if (method === 0) out = raw;
    else if (method === 8) out = zlib.inflateRawSync(raw, { maxOutputLength: MAX_UNZIP_BYTES });
    else return null;
    totalOut += out.length;
    return out;
  };

  if (eocd >= 0) {
    const count = buf.readUInt16LE(eocd + 10);
    let cdPos = buf.readUInt32LE(eocd + 16);
    for (let i = 0; i < count && cdPos + 46 <= buf.length; i++) {
      if (buf.readUInt32LE(cdPos) !== 0x02014b50) break;
      const method = buf.readUInt16LE(cdPos + 10);
      const compSize = buf.readUInt32LE(cdPos + 20);
      const uncompSize = buf.readUInt32LE(cdPos + 24);
      const nLen = buf.readUInt16LE(cdPos + 28);
      const xLen = buf.readUInt16LE(cdPos + 30);
      const cLen = buf.readUInt16LE(cdPos + 32);
      const localOff = buf.readUInt32LE(cdPos + 42);
      const name = buf.subarray(cdPos + 46, cdPos + 46 + nLen).toString('utf8');
      cdPos += 46 + nLen + xLen + cLen;
      if (name.endsWith('/')) continue;
      if (!/^(word\/|xl\/|ppt\/slides\/|content\.xml$)/i.test(name)) continue;
      const data = extractAt(localOff, method, compSize, uncompSize);
      if (data) entries.set(name, data);
    }
  }
  // Fallback quét tuần tự Local File Header nếu Central Directory bị lệch hoặc thiếu
  if (!entries.size) {
    let pos = 0;
    while (pos + 30 <= buf.length && buf.readUInt32LE(pos) === 0x04034b50) {
      const flag = buf.readUInt16LE(pos + 6);
      const method = buf.readUInt16LE(pos + 8);
      const compSize = buf.readUInt32LE(pos + 18);
      const uncompSize = buf.readUInt32LE(pos + 22);
      const nLen = buf.readUInt16LE(pos + 26);
      const xLen = buf.readUInt16LE(pos + 28);
      const name = buf.subarray(pos + 30, pos + 30 + nLen).toString('utf8');
      const dataStart = pos + 30 + nLen + xLen;
      if ((flag & 8) !== 0 && compSize === 0) break;
      if (!name.endsWith('/') && /^(word\/|xl\/|ppt\/slides\/|content\.xml$)/i.test(name)) {
        const data = extractAt(pos, method, compSize, uncompSize);
        if (data) entries.set(name, data);
      }
      pos = dataStart + compSize;
      if (pos <= dataStart && compSize > 0) break;
      if (compSize === 0 && pos === dataStart) pos = dataStart;
      if (compSize === 0 && buf.readUInt32LE(pos) !== 0x04034b50) break;
    }
  }
  return entries;
}

// ---------- Đọc Word (.docx) ----------
function extractWordParagraph(pXml, { inCell = false } = {}) {
  let xml = pXml
    .replace(/<w:del\b[\s\S]*?<\/w:del>/g, '')
    .replace(/<w:delText\b[\s\S]*?<\/w:delText>/g, '')
    .replace(/<w:instrText\b[\s\S]*?<\/w:instrText>/g, '');
  // Checkbox trong Word form (w14:checkbox / w:checkBox)
  xml = xml.replace(/<w14:checkbox\b[\s\S]*?<\/w14:checkbox>/g, (m) => (/w14:checked[^>]*w14:val="(?:1|true)"/i.test(m) ? '<w:t>[x] </w:t>' : '<w:t>[ ] </w:t>'));
  xml = xml.replace(/<w:checkBox\b[\s\S]*?<\/w:checkBox>/g, (m) => (/<w:checked\b(?![^>]*w:val="(?:0|false)")/i.test(m) ? '<w:t>[x] </w:t>' : '<w:t>[ ] </w:t>'));
  xml = xml.replace(/<w:tab\b[^>]*\/>/g, '\t').replace(/<w:(?:br|cr)\b[^>]*\/>/g, inCell ? '; ' : '\n');
  const parts = [];
  for (const m of xml.matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)) parts.push(decodeXmlEntities(m[1]));
  const text = parts.join('').replace(/[ \t]+/g, ' ').trim();
  if (!text) return '';
  if (!inCell && /<w:numPr\b/.test(pXml) && !/^[-•*\d]/.test(text)) return `- ${text}`;
  return text;
}

function readWordXml(xml) {
  // Chuyển bảng <w:tbl> thành các dòng có dấu " | " để giữ nguyên quan hệ cột (Tên tính năng | Mô tả | Số lượng | Có/Không)
  const withTables = xml.replace(/<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/g, (_, tbl) => {
    const rows = [];
    for (const tr of tbl.matchAll(/<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g)) {
      const cells = [];
      for (const tc of tr[1].matchAll(/<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g)) {
        const ps = [];
        for (const p of tc[1].matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
          const t = extractWordParagraph(p[1], { inCell: true });
          if (t) ps.push(t);
        }
        cells.push(ps.join('; '));
      }
      if (cells.some(Boolean)) rows.push(cells.join(' | '));
    }
    return '\n<w:p><w:t>' + rows.map((r) => r.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')).join('\n') + '</w:t></w:p>\n';
  });

  const lines = [];
  for (const p of withTables.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    const t = extractWordParagraph(p[1], { inCell: false });
    if (t) lines.push(t);
  }
  return lines.join('\n');
}

function readDocx(entries) {
  const doc = entries.get('word/document.xml');
  if (!doc) throw new Error('File Word (.docx) không chứa nội dung văn bản (thiếu word/document.xml).');
  const chunks = [];
  for (const [k, v] of entries.entries()) {
    if (/^word\/header\d*\.xml$/i.test(k)) { const t = readWordXml(v.toString('utf8')); if (t) chunks.push(t); }
  }
  chunks.push(readWordXml(doc.toString('utf8')));
  for (const [k, v] of entries.entries()) {
    if (/^word\/footer\d*\.xml$/i.test(k)) { const t = readWordXml(v.toString('utf8')); if (t) chunks.push(t); }
  }
  return chunks.filter(Boolean).join('\n');
}

// ---------- Đọc Excel (.xlsx) ----------
function colToIdx(ref) {
  const m = String(ref || '').match(/^[A-Z]+/i);
  if (!m) return -1;
  let n = 0;
  for (const ch of m[0].toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

function readXlsx(entries) {
  const shared = [];
  const ssBuf = entries.get('xl/sharedStrings.xml');
  if (ssBuf) {
    const ssXml = ssBuf.toString('utf8');
    for (const si of ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      const cleaned = si[1].replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
      const parts = [];
      for (const t of cleaned.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) parts.push(decodeXmlEntities(t[1]));
      shared.push(parts.join(''));
    }
  }

  // Xác định danh sách sheet theo thứ tự hiển thị
  const sheets = [];
  const wbBuf = entries.get('xl/workbook.xml');
  const relBuf = entries.get('xl/_rels/workbook.xml.rels');
  if (wbBuf && relBuf) {
    const relMap = new Map();
    for (const m of relBuf.toString('utf8').matchAll(/<Relationship\b[^>]*\bId="([^"]+)"[^>]*\bTarget="([^"]+)"/g)) {
      const target = m[2].replace(/^\/+/, '');
      relMap.set(m[1], target.startsWith('xl/') ? target : `xl/${target}`);
    }
    for (const m of wbBuf.toString('utf8').matchAll(/<sheet\b([^>]*)\/?>/g)) {
      const attrs = m[1];
      if (/\bstate="(?:hidden|veryHidden)"/i.test(attrs)) continue;
      const name = decodeXmlEntities((attrs.match(/\bname="([^"]*)"/) || [])[1] || 'Sheet');
      const rid = (attrs.match(/\br:id="([^"]*)"/) || [])[1];
      const pathKey = rid && relMap.get(rid);
      if (pathKey && entries.has(pathKey)) sheets.push({ name, xml: entries.get(pathKey).toString('utf8') });
    }
  }
  if (!sheets.length) {
    const keys = [...entries.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    for (const k of keys) sheets.push({ name: path.basename(k, '.xml'), xml: entries.get(k).toString('utf8') });
  }
  if (!sheets.length) throw new Error('File Excel (.xlsx) không có bảng tính nào.');

  const out = [];
  for (const sh of sheets) {
    const rows = [];
    for (const row of sh.xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      let nextIdx = 0;
      for (const c of row[1].matchAll(/<c\b([^>]*)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1] || '';
        const body = c[2] || '';
        const ref = (attrs.match(/\br="([A-Z]+\d+)"/i) || [])[1];
        const idx = ref ? colToIdx(ref) : nextIdx;
        nextIdx = Math.max(nextIdx, idx) + 1;
        if (!body) continue;
        const type = (attrs.match(/\bt="([^"]+)"/) || [])[1] || '';
        let val = '';
        if (type === 's') {
          const v = Number(((body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1] || '').trim());
          val = Number.isInteger(v) && shared[v] != null ? shared[v] : '';
        } else if (type === 'inlineStr') {
          const parts = [];
          for (const t of body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) parts.push(decodeXmlEntities(t[1]));
          val = parts.join('');
        } else if (type === 'b') {
          const v = ((body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1] || '').trim();
          val = v === '1' ? 'Có' : v === '0' ? 'Không' : v;
        } else if (type === 'e') {
          val = '';
        } else {
          const rawV = decodeXmlEntities(((body.match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1] || '').trim());
          const num = Number(rawV);
          val = rawV !== '' && Number.isFinite(num) && /\.\d{6,}$/.test(rawV) ? String(Math.round(num * 100) / 100) : rawV;
        }
        val = String(val || '').replace(/\r?\n+/g, '; ').replace(/\s+/g, ' ').trim();
        if (val && idx >= 0 && idx < 60) cells[idx] = val;
      }
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      if (cells.some(Boolean)) rows.push(cells.map((x) => x || '').join(' | '));
    }
    if (rows.length) {
      if (sheets.length > 1) out.push(`[Bảng: ${sh.name}]`);
      out.push(...rows);
    }
  }
  return out.join('\n');
}

// ---------- Đọc OpenDocument (.odt / .ods) & PowerPoint (.pptx) ----------
function readOdf(entries) {
  const c = entries.get('content.xml');
  if (!c) throw new Error('File OpenDocument thiếu content.xml.');
  const xml = c.toString('utf8')
    .replace(/<\/table:table-cell>/g, ' | ')
    .replace(/<\/(?:table:table-row|text:p|text:h|text:list-item)>/g, '\n')
    .replace(/<[^>]+>/g, '');
  return decodeXmlEntities(xml).split('\n').map((l) => l.replace(/\s*\|\s*$/, '').replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n');
}

function readPptx(entries) {
  const slideKeys = [...entries.keys()]
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (!slideKeys.length) throw new Error('File PowerPoint (.pptx) không có slide nội dung nào.');
  const out = [];
  for (const [idx, k] of slideKeys.entries()) {
    let xml = entries.get(k).toString('utf8');
    const lines = [];
    xml = xml.replace(/<a:tbl\b[^>]*>([\s\S]*?)<\/a:tbl>/g, (_, tbl) => {
      for (const tr of tbl.matchAll(/<a:tr\b[^>]*>([\s\S]*?)<\/a:tr>/g)) {
        const cells = [];
        for (const tc of tr[1].matchAll(/<a:tc\b[^>]*>([\s\S]*?)<\/a:tc>/g)) {
          const ts = [...tc[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXmlEntities(m[1]).trim()).filter(Boolean);
          cells.push(ts.join(' '));
        }
        if (cells.some(Boolean)) lines.push(cells.join(' | '));
      }
      return '';
    });
    for (const p of xml.matchAll(/<a:p\b[^>]*>([\s\S]*?)<\/a:p>/g)) {
      const ts = [...p[1].matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g)].map((m) => decodeXmlEntities(m[1]));
      const line = ts.join('').replace(/[ \t]+/g, ' ').trim();
      if (line) lines.push(line);
    }
    if (lines.length) {
      if (slideKeys.length > 1) out.push(`[Bảng: Slide ${idx + 1}]`);
      out.push(...lines);
    }
  }
  return out.join('\n');
}

// ---------- Đọc RTF (.rtf) ----------
function parseRtf(raw) {
  let s = String(raw || '');
  // Bỏ các khối header metadata không phải nội dung
  s = s.replace(/\{\\\*\\(?:fonttbl|colortbl|stylesheet|info|generator|pict|themedata|colorschememapping)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, '');
  s = s.replace(/\{\\(?:fonttbl|colortbl|stylesheet|info|pict)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/gi, '');
  s = s
    .replace(/\\(?:cell|tab)\b\s?/g, ' | ')
    .replace(/\\(?:par|pard|line|row|sect)\b\s?/g, '\n')
    .replace(/\\u(-?\d+)\??/g, (_, n) => {
      let code = Number(n);
      if (code < 0) code += 65536;
      return code >= 32 ? String.fromCodePoint(code) : ' ';
    })
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, h) => {
      const b = parseInt(h, 16);
      return b >= 32 ? Buffer.from([b]).toString('latin1') : ' ';
    })
    .replace(/\\[a-zA-Z]+-?\d*\s?/g, '')
    .replace(/[{}]/g, '');
  return s.split('\n').map((l) => l.replace(/(?:\s*\|\s*)+$/, '').replace(/[ \t]+/g, ' ').trim()).filter(Boolean).join('\n');
}

// ---------- Đọc Office 97–2003 OLE2 Compound Document (.doc & .xls BIFF8 nhị phân) ----------
function readOle2Streams(buf) {
  if (buf.length < 512 || buf.readUInt32BE(0) !== 0xd0cf11e0) return null;
  const sectorShift = buf.readUInt16LE(0x1e);
  const miniShift = buf.readUInt16LE(0x20);
  if (sectorShift < 7 || sectorShift > 14) return null;
  const secSize = 1 << sectorShift;
  const miniSize = 1 << (miniShift || 6);
  const firstDirSec = buf.readInt32LE(0x30);
  const miniCutoff = buf.readUInt32LE(0x38) || 4096;
  const firstMiniFatSec = buf.readInt32LE(0x3c);
  const numMiniFatSecs = buf.readUInt32LE(0x40);
  const firstDifatSec = buf.readInt32LE(0x44);
  const numDifatSecs = buf.readUInt32LE(0x48);

  const secOffset = (sec) => 512 + sec * secSize;
  const readSec = (sec) => {
    const off = secOffset(sec);
    return (sec >= 0 && off + secSize <= buf.length) ? buf.subarray(off, off + secSize) : null;
  };

  const difat = [];
  for (let i = 0; i < 109; i++) {
    const s = buf.readInt32LE(0x4c + i * 4);
    if (s >= 0) difat.push(s);
  }
  let difSec = firstDifatSec;
  for (let n = 0; n < numDifatSecs && difSec >= 0 && n < 256; n++) {
    const sb = readSec(difSec);
    if (!sb) break;
    const per = (secSize >> 2) - 1;
    for (let i = 0; i < per; i++) {
      const s = sb.readInt32LE(i * 4);
      if (s >= 0) difat.push(s);
    }
    difSec = sb.readInt32LE(per * 4);
  }

  const fat = [];
  for (const fsSec of difat) {
    const sb = readSec(fsSec);
    if (!sb) continue;
    for (let i = 0; i + 4 <= sb.length; i += 4) fat.push(sb.readInt32LE(i));
  }

  const readChain = (startSec, maxBytes = MAX_UNZIP_BYTES) => {
    const chunks = [];
    let cur = startSec;
    let total = 0;
    const visited = new Set();
    while (cur >= 0 && cur < fat.length && !visited.has(cur) && total < maxBytes) {
      visited.add(cur);
      const sb = readSec(cur);
      if (!sb) break;
      chunks.push(sb);
      total += sb.length;
      cur = fat[cur] ?? -2;
    }
    return Buffer.concat(chunks);
  };

  const dirBuf = readChain(firstDirSec, 4 * 1024 * 1024);
  const entries = [];
  let rootEntry = null;
  for (let off = 0; off + 128 <= dirBuf.length; off += 128) {
    const e = dirBuf.subarray(off, off + 128);
    const nBytes = e.readUInt16LE(0x40);
    const objType = e[0x42];
    if (!objType || nBytes < 2 || nBytes > 64) continue;
    const name = e.subarray(0, nBytes - 2).toString('utf16le');
    const startSec = e.readInt32LE(0x74);
    const size = e.readUInt32LE(0x78);
    const item = { name, objType, startSec, size };
    if (objType === 5 && !rootEntry) rootEntry = item;
    else if (objType === 2) entries.push(item);
  }

  let miniFat = [];
  if (firstMiniFatSec >= 0 && numMiniFatSecs > 0) {
    const mfBuf = readChain(firstMiniFatSec, 2 * 1024 * 1024);
    for (let i = 0; i + 4 <= mfBuf.length; i += 4) miniFat.push(mfBuf.readInt32LE(i));
  }
  const miniStream = rootEntry && rootEntry.startSec >= 0 ? readChain(rootEntry.startSec, MAX_UNZIP_BYTES) : Buffer.alloc(0);

  const readMiniChain = (startMini, size) => {
    const chunks = [];
    let cur = startMini;
    let total = 0;
    const visited = new Set();
    while (cur >= 0 && !visited.has(cur) && total < size) {
      visited.add(cur);
      const off = cur * miniSize;
      if (off + miniSize > miniStream.length) break;
      chunks.push(miniStream.subarray(off, off + miniSize));
      total += miniSize;
      cur = cur < miniFat.length ? miniFat[cur] : -2;
    }
    return Buffer.concat(chunks).subarray(0, size);
  };

  const map = new Map();
  for (const e of entries) {
    if (e.size === 0 || e.startSec < 0) continue;
    const data = e.size < miniCutoff && miniStream.length > 0
      ? readMiniChain(e.startSec, e.size)
      : readChain(e.startSec, Math.min(MAX_UNZIP_BYTES, e.size + secSize)).subarray(0, e.size);
    map.set(e.name, data);
  }
  return map;
}

function cleanWordLegacyText(raw) {
  let s = String(raw || '');
  // Field codes trong Word cũ: \x13 HƯỚNG DẪN \x14 TEXT HIỂN THỊ \x15 → giữ phần hiển thị
  s = s.replace(/\x13[^\x14\x15]*\x14([^\x15]*)\x15/g, '$1').replace(/\x13[^\x15]*\x15/g, '');
  const outLines = [];
  let rowCells = [];
  const flushRow = () => {
    if (rowCells.some(Boolean)) outLines.push(rowCells.join(' | '));
    rowCells = [];
  };
  const parts = s.split(/(\x07\x07|\x07\r|\r\x07|\x07|\r|\n|\x0b|\x0c)/);
  let cur = '';
  for (const tok of parts) {
    if (tok === '\x07') {
      rowCells.push(cur.replace(/[ \t]+/g, ' ').trim());
      cur = '';
    } else if (tok === '\x07\x07' || tok === '\x07\r' || tok === '\r\x07') {
      rowCells.push(cur.replace(/[ \t]+/g, ' ').trim());
      cur = '';
      flushRow();
    } else if (tok === '\r' || tok === '\n' || tok === '\x0b' || tok === '\x0c') {
      if (rowCells.length > 0) {
        if (cur.trim()) cur += '; ';
      } else {
        const line = cur.replace(/[ \t]+/g, ' ').trim();
        if (line) outLines.push(line);
        cur = '';
      }
    } else {
      cur += tok;
    }
  }
  if (cur.trim()) {
    if (rowCells.length) rowCells.push(cur.replace(/[ \t]+/g, ' ').trim());
    else outLines.push(cur.replace(/[ \t]+/g, ' ').trim());
  }
  if (rowCells.length) flushRow();
  return outLines.map((l) => l.replace(/[\x00-\x08\x0e-\x1f]/g, ' ').replace(/\s+/g, ' ').trim()).filter((l) => l.length >= 2).join('\n');
}

function readLegacyDoc(streams) {
  const wd = streams.get('WordDocument');
  if (!wd || wd.length < 64) throw new Error('File .doc không có luồng WordDocument hợp lệ.');
  // Thử giải mã chính xác theo Piece Table (CLX / Pcdt) chuẩn Word 97–2003
  if (wd.length >= 0x01aa) {
    const flags = wd.readUInt16LE(0x000a);
    const tblName = (flags & 0x0200) ? '1Table' : '0Table';
    const tbl = streams.get(tblName) || streams.get(tblName === '1Table' ? '0Table' : '1Table');
    const fcClx = wd.readUInt32LE(0x01a2);
    const lcbClx = wd.readUInt32LE(0x01a6);
    if (tbl && lcbClx > 8 && fcClx + lcbClx <= tbl.length) {
      let pos = fcClx;
      const end = fcClx + lcbClx;
      while (pos < end && tbl[pos] === 0x01 && pos + 3 <= end) {
        const cbGrpprl = tbl.readUInt16LE(pos + 1);
        pos += 3 + cbGrpprl;
      }
      if (pos + 5 <= end && tbl[pos] === 0x02) {
        const pcdtLen = tbl.readUInt32LE(pos + 1);
        const pcdtStart = pos + 5;
        if (pcdtStart + pcdtLen <= end && (pcdtLen - 4) % 12 === 0) {
          const nPieces = (pcdtLen - 4) / 12;
          const cps = [];
          for (let i = 0; i <= nPieces; i++) cps.push(tbl.readUInt32LE(pcdtStart + i * 4));
          const pcdBase = pcdtStart + (nPieces + 1) * 4;
          const textParts = [];
          for (let i = 0; i < nPieces; i++) {
            const charCount = cps[i + 1] - cps[i];
            if (charCount <= 0 || charCount > 2000000) continue;
            const fcRaw = tbl.readUInt32LE(pcdBase + i * 8 + 2);
            const isAnsi = (fcRaw & 0x40000000) !== 0;
            if (isAnsi) {
              const byteOff = (fcRaw & ~0x40000000) >>> 1;
              if (byteOff + charCount <= wd.length) textParts.push(wd.subarray(byteOff, byteOff + charCount).toString('latin1'));
            } else {
              const byteOff = fcRaw & 0x3fffffff;
              const byteLen = charCount * 2;
              if (byteOff + byteLen <= wd.length) textParts.push(wd.subarray(byteOff, byteOff + byteLen).toString('utf16le'));
            }
          }
          const cleaned = cleanWordLegacyText(textParts.join(''));
          if (cleaned.length >= 10) return cleaned;
        }
      }
    }
  }
  // Fallback quét chuỗi Unicode UTF-16LE & ASCII khả đọc trực tiếp trong WordDocument (Word 95 / file đặc biệt)
  const fallback = [];
  const u16 = wd.subarray(Math.min(512, wd.length)).toString('utf16le');
  for (const m of u16.matchAll(/[\p{L}\p{N}][\p{L}\p{N}\p{P}\p{Zs}\r\n\t]{5,}/gu)) fallback.push(m[0].trim());
  return cleanWordLegacyText(fallback.join('\n'));
}

function decodeRkNumber(rk) {
  const isMul100 = (rk & 1) !== 0;
  const isInt = (rk & 2) !== 0;
  let val;
  if (isInt) {
    val = rk >> 2;
  } else {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(0, 0);
    b.writeUInt32LE(rk & 0xfffffffc, 4);
    val = b.readDoubleLE(0);
  }
  if (isMul100) val /= 100;
  return Number.isFinite(val) ? (Math.abs(val - Math.round(val)) < 1e-9 ? String(Math.round(val)) : String(Math.round(val * 100) / 100)) : '';
}

function readBiff8Xls(streams) {
  const wb = streams.get('Workbook') || streams.get('Book');
  if (!wb || wb.length < 16) throw new Error('File .xls không có luồng Workbook hợp lệ.');

  const records = [];
  let pos = 0;
  while (pos + 4 <= wb.length) {
    const type = wb.readUInt16LE(pos);
    const len = wb.readUInt16LE(pos + 2);
    pos += 4;
    if (pos + len > wb.length) break;
    records.push({ type, data: wb.subarray(pos, pos + len) });
    pos += len;
  }

  // 1. Giải mã bảng chuỗi dùng chung SST (0x00FC + các bản ghi CONTINUE 0x003C nối tiếp)
  const sst = [];
  for (let rIdx = 0; rIdx < records.length; rIdx++) {
    if (records[rIdx].type !== 0x00fc) continue;
    const segs = [records[rIdx].data];
    while (rIdx + 1 < records.length && records[rIdx + 1].type === 0x003c) {
      rIdx++;
      segs.push(records[rIdx].data);
    }
    if (segs[0].length < 8) break;
    const uniqueCount = segs[0].readUInt32LE(4);
    let sIdx = 0; let off = 8;
    const ensure = (need) => {
      while (sIdx < segs.length && off + need > segs[sIdx].length) {
        sIdx++; off = 0;
      }
      return sIdx < segs.length;
    };
    const readByte = () => {
      if (!ensure(1)) return 0;
      return segs[sIdx][off++];
    };
    const readU16 = () => {
      if (!ensure(2)) return 0;
      const v = segs[sIdx].readUInt16LE(off); off += 2; return v;
    };
    const readU32 = () => {
      if (!ensure(4)) return 0;
      const v = segs[sIdx].readUInt32LE(off); off += 4; return v;
    };

    for (let n = 0; n < uniqueCount && sIdx < segs.length; n++) {
      if (!ensure(3)) break;
      const cch = readU16();
      const flags = readByte();
      let is16 = (flags & 0x01) !== 0;
      const hasExt = (flags & 0x04) !== 0;
      const hasRich = (flags & 0x08) !== 0;
      const richRuns = hasRich ? readU16() : 0;
      const extSize = hasExt ? readU32() : 0;

      let rem = cch;
      const strParts = [];
      while (rem > 0 && sIdx < segs.length) {
        let availBytes = segs[sIdx].length - off;
        if (availBytes <= 0) {
          sIdx++; off = 0;
          if (sIdx >= segs.length || segs[sIdx].length === 0) break;
          // Đầu mỗi bản ghi CONTINUE nối giữa chừng chuỗi luôn có 1 byte cờ is16 mới
          is16 = (segs[sIdx][off++] & 0x01) !== 0;
          availBytes = segs[sIdx].length - off;
        }
        const availChars = is16 ? (availBytes >> 1) : availBytes;
        const take = Math.min(rem, availChars);
        if (take <= 0) { sIdx++; off = 0; continue; }
        const byteLen = is16 ? take * 2 : take;
        const slice = segs[sIdx].subarray(off, off + byteLen);
        strParts.push(is16 ? slice.toString('utf16le') : slice.toString('latin1'));
        off += byteLen;
        rem -= take;
      }
      sst.push(strParts.join(''));

      let skipBytes = richRuns * 4 + extSize;
      while (skipBytes > 0 && sIdx < segs.length) {
        const avail = segs[sIdx].length - off;
        if (avail <= 0) { sIdx++; off = 0; continue; }
        const step = Math.min(skipBytes, avail);
        off += step;
        skipBytes -= step;
      }
    }
  }

  // 2. Đọc danh sách tên Sheet (BOUNDSHEET 0x0085) và từng ô dữ liệu trong các BOF..EOF worksheet
  const sheetNames = [];
  for (const r of records) {
    if (r.type === 0x0085 && r.data.length >= 8) {
      const hs = r.data[5]; // 0 = visible
      const dt = r.data[4]; // 0 = worksheet
      const nLen = r.data[6];
      const is16 = (r.data[7] & 1) !== 0;
      const raw = r.data.subarray(8, Math.min(r.data.length, 8 + (is16 ? nLen * 2 : nLen)));
      sheetNames.push({ name: is16 ? raw.toString('utf16le') : raw.toString('latin1'), hidden: hs !== 0 || dt !== 0 });
    }
  }

  const out = [];
  let inSheet = false;
  let sheetIdx = -1;
  let sheetRows = new Map();

  const flushSheet = () => {
    if (!sheetRows.size) return;
    const meta = sheetNames[sheetIdx];
    if (meta?.hidden) { sheetRows = new Map(); return; }
    if (sheetNames.filter((s) => !s.hidden).length > 1 && meta?.name) out.push(`[Bảng: ${meta.name}]`);
    const sortedR = [...sheetRows.keys()].sort((a, b) => a - b);
    for (const rNum of sortedR) {
      const cells = sheetRows.get(rNum);
      while (cells.length && !cells[cells.length - 1]) cells.pop();
      if (cells.some(Boolean)) out.push(cells.map((x) => x || '').join(' | '));
    }
    sheetRows = new Map();
  };

  const setCell = (r, c, val) => {
    const clean = String(val ?? '').replace(/\r?\n+/g, '; ').replace(/\s+/g, ' ').trim();
    if (!clean || c < 0 || c >= 60 || r < 0 || r > 20000) return;
    if (!sheetRows.has(r)) sheetRows.set(r, []);
    sheetRows.get(r)[c] = clean;
  };

  for (const rec of records) {
    if (rec.type === 0x0809 && rec.data.length >= 4) { // BOF
      const substreamType = rec.data.readUInt16LE(2);
      if (substreamType === 0x0010) { // Worksheet
        flushSheet();
        inSheet = true;
        sheetIdx++;
      } else {
        inSheet = false;
      }
      continue;
    }
    if (!inSheet) continue;
    if (rec.type === 0x000a) { // EOF
      flushSheet();
      inSheet = false;
      continue;
    }
    const d = rec.data;
    if (rec.type === 0x00fd && d.length >= 10) { // LABELSST
      const row = d.readUInt16LE(0); const col = d.readUInt16LE(2); const idx = d.readUInt32LE(6);
      if (sst[idx] != null) setCell(row, col, sst[idx]);
    } else if ((rec.type === 0x0204 || rec.type === 0x00d6) && d.length >= 9) { // LABEL / RSTRING
      const row = d.readUInt16LE(0); const col = d.readUInt16LE(2); const cch = d.readUInt16LE(6);
      const is16 = (d[8] & 1) !== 0;
      const slice = d.subarray(9, Math.min(d.length, 9 + (is16 ? cch * 2 : cch)));
      setCell(row, col, is16 ? slice.toString('utf16le') : slice.toString('latin1'));
    } else if (rec.type === 0x0203 && d.length >= 14) { // NUMBER
      const row = d.readUInt16LE(0); const col = d.readUInt16LE(2); const v = d.readDoubleLE(6);
      if (Number.isFinite(v)) setCell(row, col, Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : String(Math.round(v * 100) / 100));
    } else if (rec.type === 0x027e && d.length >= 10) { // RK
      const row = d.readUInt16LE(0); const col = d.readUInt16LE(2);
      setCell(row, col, decodeRkNumber(d.readInt32LE(6)));
    } else if (rec.type === 0x00bd && d.length >= 10) { // MULRK
      const row = d.readUInt16LE(0); const firstCol = d.readUInt16LE(2);
      const lastCol = d.readUInt16LE(d.length - 2);
      for (let c = firstCol, off = 4; c <= lastCol && off + 6 <= d.length - 2; c++, off += 6) {
        setCell(row, c, decodeRkNumber(d.readInt32LE(off + 2)));
      }
    }
  }
  flushSheet();
  return out.join('\n');
}

// ---------- Đọc CSV / TSV (hỗ trợ cả dấu phẩy, chấm phẩy kiểu Excel Việt Nam, và ô xuống dòng trong ngoặc kép) ----------
function parseDelimited(text, forcedDelim = null) {
  const src = String(text || '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let delim = forcedDelim;
  if (!delim) {
    const firstLines = src.split('\n').filter((l) => l.trim()).slice(0, 5).join('\n');
    const counts = [['\t', 0], [';', 0], [',', 0]];
    let inQ = false;
    for (const ch of firstLines) {
      if (ch === '"') inQ = !inQ;
      else if (!inQ) for (const c of counts) if (ch === c[0]) c[1]++;
    }
    counts.sort((a, b) => b[1] - a[1]);
    delim = counts[0][1] > 0 ? counts[0][0] : ',';
  }
  const rows = [];
  let row = []; let cell = ''; let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else cell += ch === '\n' ? '; ' : ch;
    } else if (ch === '"' && !cell.trim()) {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell.trim()); cell = '';
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some(Boolean)) rows.push(row.join(' | '));
      row = []; cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some(Boolean)) rows.push(row.join(' | '));
  return rows.join('\n');
}

// ---------- Đọc HTML / SpreadsheetML XML (.html, .htm, .xls xuất từ web/ERP) ----------
function parseHtmlOrXmlSheet(text) {
  if (/<Workbook\b/i.test(text) && /<Row\b/i.test(text)) {
    const rows = [];
    for (const r of text.matchAll(/<Row\b[^>]*>([\s\S]*?)<\/Row>/gi)) {
      const cells = [];
      for (const c of r[1].matchAll(/<Cell\b[^>]*>([\s\S]*?)<\/Cell>/gi)) {
        const d = (c[1].match(/<Data\b[^>]*>([\s\S]*?)<\/Data>/i) || [])[1] || c[1];
        cells.push(decodeXmlEntities(d.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim());
      }
      if (cells.some(Boolean)) rows.push(cells.join(' | '));
    }
    if (rows.length) return rows.join('\n');
  }
  const cleaned = text
    .replace(/<(?:script|style|head|svg|noscript)\b[\s\S]*?<\/(?:script|style|head|svg|noscript)>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:td|th)>/gi, ' | ')
    .replace(/<\/(?:tr|p|div|li|h[1-6]|section|article)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '- ')
    .replace(/<[^>]+>/g, ' ');
  return decodeXmlEntities(cleaned)
    .split('\n')
    .map((l) => l.replace(/(?:\s*\|\s*)+$/, '').replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

// ---------- Đọc PDF ----------
async function readPdf(buf) {
  const { extractText } = await import('unpdf');
  const res = await extractText(new Uint8Array(buf), { mergePages: false });
  const pages = Array.isArray(res.text) ? res.text : [String(res.text || '')];
  const text = pages.map((p) => String(p || '').trim()).filter(Boolean).join('\n\n');
  return { text, pages: res.totalPages || pages.length };
}

/**
 * Đọc file yêu cầu tính năng thành văn bản chuẩn hóa để phân tích & báo giá.
 * Trả về: { filename, ext, contentType, size, text, kind, pages?, rawBlock? }
 */
export async function extractRequirementFile(filename, buffer, mimeHint = '') {
  const cleanName = path.basename(String(filename || 'yeu-cau.txt')).trim() || 'yeu-cau.txt';
  const ext = path.extname(cleanName).toLowerCase();
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('File tải lên đang trống (0 byte).');
  }
  if (buffer.length > MAX_FILE_BYTES) {
    throw new Error(`File quá lớn (${(buffer.length / 1048576).toFixed(1)} MB) — tối đa ${MAX_FILE_BYTES / 1048576} MB.`);
  }
  const contentType = MIME_BY_EXT[ext] || mimeHint || 'application/octet-stream';

  // 1. PDF (%PDF-)
  if (ext === '.pdf' || (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-')) {
    let parsed;
    try {
      parsed = await readPdf(buffer);
    } catch (e) {
      throw new Error(`Không đọc được file PDF "${cleanName}": ${e.message}`);
    }
    const text = normalizeExtractedText(parsed.text);
    const scanned = text.replace(/\s+/g, '').length < 20;
    if (scanned) {
      if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) {
        return {
          filename: cleanName, ext: '.pdf', contentType: 'application/pdf', size: buffer.length,
          kind: 'pdf_scanned', pages: parsed.pages, text: '',
          rawBlock: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: buffer.toString('base64') } },
        };
      }
      throw new Error('File PDF này là bản scan/ảnh (không có lớp chữ). Vui lòng tải file Word (.docx), Excel (.xlsx), CSV, PDF xuất trực tiếp có chữ, hoặc cấu hình ANTHROPIC_API_KEY để đọc bản scan.');
    }
    return { filename: cleanName, ext: '.pdf', contentType: 'application/pdf', size: buffer.length, kind: 'pdf', pages: parsed.pages, text };
  }

  // 2. Ảnh chụp bảng yêu cầu (.png, .jpg, .jpeg, .webp)
  if (['.png', '.jpg', '.jpeg', '.webp'].includes(ext) || /^image\/(png|jpeg|webp)$/i.test(mimeHint)) {
    const mediaType = MIME_BY_EXT[ext] || mimeHint;
    if (process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) {
      return {
        filename: cleanName, ext, contentType: mediaType, size: buffer.length, kind: 'image', text: '',
        rawBlock: { type: 'image', source: { type: 'base64', media_type: mediaType, data: buffer.toString('base64') } },
      };
    }
    throw new Error('Đọc trực tiếp từ ảnh chụp cần cấu hình khóa AI (ANTHROPIC_API_KEY). Vui lòng tải file Word (.docx), Excel (.xlsx), CSV, PDF có chữ hoặc .txt.');
  }

  // 3. Gói ZIP: .docx, .xlsx, .pptx, .odt, .ods (kiểm tra chữ ký PK\x03\x04 để xử lý đúng cả khi khách đổi nhầm đuôi .doc/.xls)
  if (buffer.length >= 4 && buffer.readUInt32LE(0) === 0x04034b50) {
    const entries = unzipEntries(buffer);
    let text = '';
    let kind = ext.slice(1) || 'zip';
    if (entries.has('word/document.xml')) { text = readDocx(entries); kind = 'docx'; }
    else if (entries.has('xl/workbook.xml') || [...entries.keys()].some((k) => /^xl\/worksheets\//i.test(k))) { text = readXlsx(entries); kind = 'xlsx'; }
    else if ([...entries.keys()].some((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))) { text = readPptx(entries); kind = 'pptx'; }
    else if (entries.has('content.xml')) { text = readOdf(entries); kind = 'odf'; }
    else throw new Error(`File nén "${cleanName}" không phải tài liệu Word, Excel hay PowerPoint hợp lệ.`);
    text = normalizeExtractedText(text);
    if (!text) throw new Error(`File "${cleanName}" không có nội dung chữ hoặc bảng tính đang trống.`);
    return { filename: cleanName, ext, contentType, size: buffer.length, kind, text };
  }

  // 4. File Office 97–2003 nhị phân cũ (OLE2: D0 CF 11 E0 — đọc trực tiếp cả .doc Word cũ và .xls BIFF8 Excel cũ!)
  if (buffer.length >= 8 && buffer.readUInt32BE(0) === 0xd0cf11e0) {
    const streams = readOle2Streams(buffer);
    if (streams) {
      let text = '';
      let kind = ext === '.xls' ? 'xls' : 'doc';
      if (streams.has('Workbook') || streams.has('Book')) {
        text = normalizeExtractedText(readBiff8Xls(streams));
        kind = 'xls';
      } else if (streams.has('WordDocument')) {
        text = normalizeExtractedText(readLegacyDoc(streams));
        kind = 'doc';
      }
      if (text) return { filename: cleanName, ext, contentType, size: buffer.length, kind, text };
    }
    throw new Error(`Không trích xuất được văn bản từ file Office cũ "${cleanName}". Vui lòng mở file và Lưu dưới dạng .docx, .xlsx hoặc .pdf.`);
  }

  // 4b. File Rich Text Format (.rtf — hoặc file .doc thực chất được lưu dạng RTF)
  if (ext === '.rtf' || (buffer.length >= 6 && buffer.subarray(0, 6).toString('ascii') === '{\\rtf1')) {
    const text = normalizeExtractedText(parseRtf(decodeTextBuffer(buffer)));
    if (!text) throw new Error(`File RTF "${cleanName}" không có nội dung văn bản.`);
    return { filename: cleanName, ext, contentType: MIME_BY_EXT['.rtf'], size: buffer.length, kind: 'rtf', text };
  }

  // 5. Các định dạng văn bản: .csv, .tsv, .xls/.doc (HTML/XML xuất từ ERP/web), .html, .json, .txt, .md
  const rawSample = buffer.subarray(0, Math.min(512, buffer.length)).toString('utf8');
  const looksLikeHtmlOrXml = /<(?:!doctype|html|table|tr|td|body|Workbook|\?xml)\b/i.test(rawSample);
  if (!['.csv', '.tsv', '.txt', '.md', '.json', '.html', '.htm', '.xls', '.doc'].includes(ext) && !looksLikeHtmlOrXml && !/^text\/|json|xml|csv/i.test(mimeHint)) {
    throw new Error(`Định dạng "${ext || cleanName}" chưa hỗ trợ. Hãy tải lên file .docx, .doc, .xlsx, .xls, .pptx, .csv, .pdf, .rtf, .txt hoặc .md.`);
  }
  const rawText = decodeTextBuffer(buffer);
  let text = '';
  let kind = ext.slice(1) || 'txt';
  if (ext === '.csv') { text = parseDelimited(rawText, null); kind = 'csv'; }
  else if (ext === '.tsv') { text = parseDelimited(rawText, '\t'); kind = 'tsv'; }
  else if (ext === '.html' || ext === '.htm' || looksLikeHtmlOrXml || ((ext === '.xls' || ext === '.doc') && /<(?:html|table|Workbook|Row|p|div)\b/i.test(rawText))) {
    text = parseHtmlOrXmlSheet(rawText); kind = 'table_html';
  } else if (ext === '.xls') {
    text = parseDelimited(rawText, '\t'); kind = 'tsv';
  } else if (ext === '.json') {
    try {
      const obj = JSON.parse(rawText);
      text = formatJsonReadable(obj);
    } catch { text = rawText; }
    kind = 'json';
  } else {
    text = rawText;
  }

  text = normalizeExtractedText(text);
  if (!text) throw new Error(`File "${cleanName}" không có nội dung văn bản để phân tích.`);
  return { filename: cleanName, ext, contentType, size: buffer.length, kind, text };
}

function formatJsonReadable(val, prefix = '') {
  if (val == null) return '';
  if (typeof val !== 'object') return prefix ? `${prefix}: ${val}` : String(val);
  if (Array.isArray(val)) {
    return val.map((item) => (typeof item === 'object' && item !== null && !Array.isArray(item)
      ? Object.entries(item).filter(([, v]) => v != null && v !== '').map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' | ')
      : formatJsonReadable(item))).filter(Boolean).join('\n');
  }
  return Object.entries(val).map(([k, v]) => formatJsonReadable(v, prefix ? `${prefix} > ${k}` : k)).filter(Boolean).join('\n');
}

function normalizeExtractedText(s) {
  return String(s || '')
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 120000); // giới hạn an toàn 120k ký tự
}
