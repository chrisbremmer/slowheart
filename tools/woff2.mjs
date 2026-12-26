// Repacks a TrueType font as WOFF2 with every glyph kept: node tools/woff2.mjs in.ttf out.woff2
// Uses WOFF2's "null transform", so the outlines are stored as they are and only compressed. The old signature table goes, as the format asks.
import fs from 'node:fs'; import zlib from 'node:zlib';
const KNOWN = 'cmap head hhea hmtx maxp name OS/2 post cvt  fpgm glyf loca prep CFF  VORG EBDT EBLC gasp hdmx kern LTSH PCLT VDMX vhea vmtx BASE GDEF GPOS GSUB EBSC JSTF MATH CBDT CBLC COLR CPAL SVG  sbix acnt avar bdat bloc bsln cvar fdsc feat fmtx fvar gvar hsty just lcar mort morx opbd prop trak Zapf Silf Glat Gloc Feat Sill'.match(/.{4}(?: |$)/g).map(t => t.slice(0, 4));
const base128 = n => { const o = [n & 127]; while (n >>>= 7) o.unshift((n & 127) | 128); return Buffer.from(o); };
import { help } from './checks/help.mjs'; help(import.meta.url); if (process.argv.length < 4) { console.error('usage: node tools/woff2.mjs in.ttf out.woff2'); process.exit(2); }
const [from, to] = process.argv.slice(2), f = fs.readFileSync(from), tables = [];
for (let i = 0; i < f.readUInt16BE(4); i++) { const p = 12 + i * 16, tag = f.toString('latin1', p, p + 4), at = f.readUInt32BE(p + 8), data = Buffer.from(f.subarray(at, at + f.readUInt32BE(p + 12))); if (tag !== 'DSIG') tables.push({ tag, data }); }
const head = tables.find(t => t.tag === 'head').data; head.writeUInt16BE(head.readUInt16BE(16) | 1 << 11, 16); // says: compressed without loss
tables.sort((a, b) => a.tag < b.tag ? -1 : 1);
const dir = Buffer.concat(tables.map(({ tag, data }) => { const k = KNOWN.indexOf(tag), version = tag === 'glyf' || tag === 'loca' ? 3 : 0; return Buffer.concat([Buffer.from([(k < 0 ? 63 : k) | version << 6]), k < 0 ? Buffer.from(tag, 'latin1') : Buffer.alloc(0), base128(data.length)]); }));
const raw = Buffer.concat(tables.map(t => t.data));
const body = zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_MODE]: zlib.constants.BROTLI_MODE_FONT, [zlib.constants.BROTLI_PARAM_QUALITY]: 11, [zlib.constants.BROTLI_PARAM_LGWIN]: 22, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } });
const h = Buffer.alloc(48), size = 48 + dir.length + body.length, pad = -size & 3;
h.write('wOF2', 0, 'latin1'); h.writeUInt32BE(f.readUInt32BE(0), 4); h.writeUInt32BE(size + pad, 8); h.writeUInt16BE(tables.length, 12);
h.writeUInt32BE(12 + 16 * tables.length + tables.reduce((n, t) => n + (t.data.length + 3 & ~3), 0), 16); h.writeUInt32BE(body.length, 20); h.writeUInt16BE(1, 24);
fs.writeFileSync(to, Buffer.concat([h, dir, body, Buffer.alloc(pad)])); console.log(to, f.length, '->', size + pad);
