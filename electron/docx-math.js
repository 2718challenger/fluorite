/* Word(.docx) 에 수식 개체 넣기
 *  화면 쪽에서 수식 자리마다 ⟦M번호⟧ 를 남기고 OMML 을 따로 보낸다.
 *  html-to-docx 가 만든 docx(zip)를 풀어 word/document.xml 의 자리표시를 <m:oMath> 로 바꾸고 다시 묶는다.
 *  수식만 있는 문단은 가운데 정렬된 블록 수식(m:oMathPara)이 된다. */
'use strict';
const zlib = require('zlib');

/* ---------- zip 읽기·쓰기 (저장 방식 0 · 8 만) ---------- */
function unzip(buf) {
  // 중앙 디렉터리 끝 찾기
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('docx 를 읽지 못했습니다 (zip 끝 없음)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('docx 를 읽지 못했습니다 (목록)');
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    const lnlen = buf.readUInt16LE(local + 26), lxlen = buf.readUInt16LE(local + 28);
    const raw = buf.slice(local + 30 + lnlen + lxlen, local + 30 + lnlen + lxlen + csize);
    out.push({ name, data: method === 8 ? zlib.inflateRawSync(raw) : Buffer.from(raw) });
    p += 46 + nlen + xlen + clen;
  }
  return out;
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function zip(entries) {
  const parts = [], dir = [];
  let off = 0;
  for (const ent of entries) {
    const name = Buffer.from(ent.name, 'utf8');
    const isDir = ent.name.endsWith('/');
    const data = ent.data || Buffer.alloc(0);
    const comp = isDir || !data.length ? data : zlib.deflateRawSync(data);
    const method = isDir || !data.length ? 0 : 8;
    const crc = crc32(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(method, 8);
    head.writeUInt16LE(0, 10); head.writeUInt16LE(0x21, 12); head.writeUInt32LE(crc, 14);
    head.writeUInt32LE(comp.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(name.length, 26); head.writeUInt16LE(0, 28);
    parts.push(head, name, comp);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(method, 10);
    c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(crc, 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(data.length, 24);
    c.writeUInt16LE(name.length, 28); c.writeUInt32LE(isDir ? 0x10 : 0, 38); c.writeUInt32LE(off, 42);
    dir.push(c, name);
    off += 30 + name.length + comp.length;
  }
  const dirBuf = Buffer.concat(dir);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dirBuf.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat(parts.concat([dirBuf, end]));
}

/* ---------- document.xml 고치기 ---------- */
const MARK = /⟦M(\d+)⟧/;
const MARK_G = /⟦M(\d+)⟧/g;
function injectXml(xml, math) {
  let used = 0;
  // 1) 수식 하나만 든 문단 → 블록 수식
  xml = xml.replace(/<w:p>((?:(?!<\/w:p>)[\s\S])*?)<\/w:p>/g, (p, inner) => {
    const texts = inner.match(/<w:t[^>]*>[\s\S]*?<\/w:t>/g) || [];
    const joined = texts.map((t) => t.replace(/<[^>]+>/g, '')).join('').trim();
    const m = /^⟦M(\d+)⟧$/.exec(joined);
    if (!m || !math[+m[1]]) return p;
    const pPr = (/<w:pPr>[\s\S]*?<\/w:pPr>/.exec(inner) || [''])[0];
    used++;
    const om = math[+m[1]].replace(/^<m:oMathPara>|<\/m:oMathPara>$/g, '');
    return '<w:p>' + pPr + '<m:oMathPara>' + om + '</m:oMathPara></w:p>';
  });
  // 2) 글 사이의 수식 → 글 조각을 나눠 그 사이에 m:oMath
  xml = xml.replace(/<w:r>((?:(?!<\/w:r>)[\s\S])*?)<\/w:r>/g, (r, inner) => {
    if (!MARK.test(inner)) return r;
    const rPr = (/<w:rPr\/>|<w:rPr>[\s\S]*?<\/w:rPr>/.exec(inner) || [''])[0];
    const tm = /<w:t[^>]*>([\s\S]*?)<\/w:t>/.exec(inner);
    if (!tm) return r;
    let out = '', last = 0, mm;
    MARK_G.lastIndex = 0;
    while ((mm = MARK_G.exec(tm[1]))) {
      const before = tm[1].slice(last, mm.index);
      if (before) out += '<w:r>' + rPr + '<w:t xml:space="preserve">' + before + '</w:t></w:r>';
      const om = math[+mm[1]];
      out += om ? om.replace(/^<m:oMathPara>|<\/m:oMathPara>$/g, '') : '<w:r>' + rPr + '<w:t xml:space="preserve">' + mm[0] + '</w:t></w:r>';
      if (om) used++;
      last = mm.index + mm[0].length;
    }
    const after = tm[1].slice(last);
    if (after) out += '<w:r>' + rPr + '<w:t xml:space="preserve">' + after + '</w:t></w:r>';
    return out;
  });
  if (used && !/xmlns:m=/.test(xml.slice(0, 2000))) {
    xml = xml.replace(/<w:document\b/, '<w:document xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"');
  }
  return { xml, used };
}

/** docx Buffer + OMML 목록 → 수식이 들어간 docx Buffer */
function injectMath(buf, math) {
  if (!math || !math.length) return buf;
  const entries = unzip(buf);
  const doc = entries.find((x) => x.name === 'word/document.xml');
  if (!doc) return buf;
  const r = injectXml(doc.data.toString('utf8'), math);
  doc.data = Buffer.from(r.xml, 'utf8');
  return zip(entries);
}

module.exports = { injectMath, injectXml, unzip, zip };
