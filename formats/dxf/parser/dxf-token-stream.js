import {BINARY_DXF_SIGNATURE,binaryGroupType,binaryValue} from '../dxf-binary-tags.js';
import { dxfVersionNumber } from '../native-units.js';
/** Lossless byte-backed token views. Values are decoded lazily; source bytes never normalize. */
class DxfToken {
  constructor(stream, code, line, start, codeEnd, valueStart, valueEnd, end, binaryLexeme=null) {
    Object.assign(this, { stream, code, line, start, codeEnd, valueStart, valueEnd, end, binaryLexeme });
    Object.freeze(this);
  }
  get value() { return this.binaryLexeme ?? this.stream.decodeSpan(this.valueStart, this.valueEnd); }
  get rawCode() { return this.stream.binary ? String(this.code) : this.stream.decodeSpan(this.start, this.codeEnd); }
  get span() { return { start: this.start, end: this.end }; }
  get codeSpan() { return { start: this.start, end: this.codeEnd }; }
  get valueSpan() { return { start: this.valueStart, end: this.valueEnd }; }
}

const CODEPAGES = {
  ANSI_1250: 'windows-1250', ANSI_1251: 'windows-1251', ANSI_1252: 'windows-1252',
  ANSI_1253: 'windows-1253', ANSI_1254: 'windows-1254', ANSI_1255: 'windows-1255',
  ANSI_1256: 'windows-1256', ANSI_1257: 'windows-1257', ANSI_1258: 'windows-1258',
  ANSI_932: 'shift_jis', ANSI_936: 'gbk', ANSI_949: 'euc-kr', ANSI_950: 'big5',
  DOS866: 'ibm866', UTF_8: 'utf-8', UTF8: 'utf-8',
};

export class DxfTokenStream {
  #bytes;
  #decoder = new TextDecoder('utf-8', { fatal: true });
  #reportedDecodeOffsets = new Set();
  constructor(input) {
    this.inputKind = typeof input === 'string' ? 'text' : 'bytes';
    if (typeof input === 'string') this.#bytes = new TextEncoder().encode(input);
    else if (input instanceof ArrayBuffer) this.#bytes = new Uint8Array(input.slice(0));
    else if (input instanceof Uint8Array) this.#bytes = new Uint8Array(input);
    else throw new TypeError('DXF input must be a string, Uint8Array or ArrayBuffer');
    this.tokens = [];
    this.diagnostics = [];
    this.cursor = 0;
    this.encoding = 'utf-8';
    this.declaredCodepage = null;
    this.acadVersion = null;
    this.newline = null;
    const signature = BINARY_DXF_SIGNATURE;
    this.binary = this.#bytes.length >= signature.length && [...signature].every((c, i) => this.#bytes[i] === c.charCodeAt(0));
    this.binaryCodeWidth=null;
    if(this.binary)this._tokenizeBinary(signature.length);
    else this._tokenize();
    this._encoding();
  }
  get originalBytes() { return this.#bytes.slice(); }
  get byteLength() { return this.#bytes.length; }
  get text() { return this.binary?this.tokens.map(t=>t.code+'\n'+t.value+'\n').join(''):this.decodeSpan(0, this.#bytes.length); }
  byteSlice(start = 0, end = this.#bytes.length) { return this.#bytes.slice(start, end); }
  decodeSpan(start, end) {
    try { return this.#decoder.decode(this.#bytes.subarray(start, end)); }
    catch {
      if (!this.#reportedDecodeOffsets.has(start)) {
        this.#reportedDecodeOffsets.add(start);
        this.diagnostics.push({ code: 'DECODE_ERROR', severity: 'error', offset: start, encoding: this.encoding });
      }
      return new TextDecoder(this.encoding).decode(this.#bytes.subarray(start, end));
    }
  }
  _tokenizeBinary(offset) {
    // The canonical first tag is 0/SECTION (or 0/EOF). Its code width is distinguishable
    // before reading the header, including headerless R12 files.
    this.binaryCodeWidth=this.#bytes[offset+1]===0?2:1;
    const width=this.binaryCodeWidth,bytes=this.#bytes;
    let at=offset;
    while(at<bytes.length){
      const start=at;
      try{
        let code=bytes[at++];
        if(width===2){if(at>=bytes.length)throw Error('Truncated group code');code+=bytes[at++]*256;}
        else if(code===255){if(at+2>bytes.length)throw Error('Truncated extended group code');code=bytes[at]+bytes[at+1]*256;at+=2;}
        if(code>1071)throw Error('Invalid binary DXF group code '+code);
        const v=binaryValue(bytes,at,binaryGroupType(code));
        this.tokens.push(new DxfToken(this,code,this.tokens.length+1,start,at,at,v.valueEnd,v.end,v.value));
        at=v.end;
      }catch(err){this.diagnostics.push({code:'INVALID_BINARY_TAG',severity:'error',offset:start,message:err.message});break;}
    }
  }
  _tokenize() {
    const lines = [];
    let start = this.#bytes[0] === 239 && this.#bytes[1] === 187 && this.#bytes[2] === 191 ? 3 : 0;
    this.bomLength = start;
    let line = 1;
    while (start < this.#bytes.length) {
      let end = start;
      while (end < this.#bytes.length && this.#bytes[end] !== 10 && this.#bytes[end] !== 13) end++;
      let next = end;
      if (next < this.#bytes.length) {
        const newline = this.#bytes[next] === 13 && this.#bytes[next + 1] === 10 ? '\r\n' : this.#bytes[next] === 13 ? '\r' : '\n';
        next += newline.length;
        if (this.newline === null) this.newline = newline;
        else if (this.newline !== newline) this.newline = 'mixed';
      }
      lines.push({ start, end, next, line: line++ });
      start = next;
    }
    const ascii = new TextDecoder('utf-8');
    let eof = false;
    for (let i = 0; i < lines.length; i += 2) {
      const a = lines[i], b = lines[i + 1];
      if (eof && lines.slice(i).every(l => /^[\s]*$/.test(ascii.decode(this.#bytes.subarray(l.start, l.end))))) break;
      if (!b) {
        this.diagnostics.push({ code: 'MISSING_GROUP_VALUE', severity: 'error', line: a.line, offset: a.start });
        break;
      }
      const lexeme = ascii.decode(this.#bytes.subarray(a.start, a.end)).trim();
      const parsed = /^-?[0-9]+$/.test(lexeme) ? Number(lexeme) : NaN;
      const code = Number.isInteger(parsed) && parsed >= -5 && parsed <= 1071 ? parsed : null;
      if (code === null) this.diagnostics.push({ code: 'INVALID_GROUP_CODE', severity: 'error', line: a.line, offset: a.start });
      const token = new DxfToken(this, code, a.line, a.start, a.end, b.start, b.end, b.next);
      this.tokens.push(token);
      eof ||= code === 0 && ascii.decode(this.#bytes.subarray(b.start, b.end)).trim().toUpperCase() === 'EOF';
    }
  }
  _encoding() {
    for (let i = 0; i + 1 < this.tokens.length; i++) {
      const t = this.tokens[i], next = this.tokens[i + 1];
      if(t.code!==9)continue;
      const ascii=new TextDecoder('utf-8');
      const key=ascii.decode(this.#bytes.subarray(t.valueStart,t.valueEnd)).trim();
      if(key==='$ACADVER')this.acadVersion=ascii.decode(this.#bytes.subarray(next.valueStart,next.valueEnd)).trim();
      if(key==='$DWGCODEPAGE')this.declaredCodepage=ascii.decode(this.#bytes.subarray(next.valueStart,next.valueEnd)).trim();
    }
    const ver = dxfVersionNumber(this.acadVersion);
    if (this.inputKind === 'text' || this.bomLength || (ver !== null && ver >= 1021)) return;
    const label = this.declaredCodepage ? CODEPAGES[this.declaredCodepage.toUpperCase()] : this.binary ? 'windows-1252' : 'utf-8';
    try {
      if (!label) throw new RangeError('Unsupported codepage');
      this.#decoder = new TextDecoder(label, { fatal: true });
      this.encoding = label;
    } catch {
      this.diagnostics.push({ code: 'UNSUPPORTED_CODEPAGE', severity: 'error', codepage: this.declaredCodepage });
    }
  }
  substream(start, end) {
    const child = new DxfTokenStream(new Uint8Array());
    child.#bytes = this.#bytes;
    child.#decoder = this.#decoder;
    child.tokens = this.tokens.slice(start, end);
    child.diagnostics = this.diagnostics;
    child.encoding = this.encoding;
    child.binary=this.binary;child.binaryCodeWidth=this.binaryCodeWidth;child.acadVersion=this.acadVersion;
    return child;
  }
  get length() { return this.tokens.length; }
  hasNext() { return this.cursor < this.tokens.length; }
  next() { return this.hasNext() ? this.tokens[this.cursor++] : null; }
  peek(offset = 0) { return this.tokens[this.cursor + offset] || null; }
  rewind(count = 1) { this.cursor = Math.max(0, this.cursor - count); }
  seek(position) { this.cursor = Math.max(0, Math.min(this.tokens.length, position)); }
  tell() { return this.cursor; }
}
