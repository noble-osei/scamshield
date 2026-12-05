// RFC 3492 decoder, so `xn--` labels can be compared as the letters a person sees. Pure and
// offline; core does not import Node built-ins.
const BASE = 36;
const T_MIN = 1;
const T_MAX = 26;
const SKEW = 38;
const DAMP = 700;
const INITIAL_BIAS = 72;
const INITIAL_N = 128;

function adapt(delta: number, numPoints: number, first: boolean): number {
  let d = first ? Math.floor(delta / DAMP) : delta >> 1;
  d += Math.floor(d / numPoints);
  let k = 0;
  while (d > ((BASE - T_MIN) * T_MAX) >> 1) {
    d = Math.floor(d / (BASE - T_MIN));
    k += BASE;
  }
  return k + Math.floor(((BASE - T_MIN + 1) * d) / (d + SKEW));
}

function digitValue(code: number): number {
  if (code >= 48 && code <= 57) return code - 22; // 0-9 -> 26-35
  if (code >= 65 && code <= 90) return code - 65;
  if (code >= 97 && code <= 122) return code - 97;
  return -1;
}

const MAX_INT = 0x7fffffff;
/** A DNS label is at most 63 characters; anything longer is not decoded. */
const MAX_LABEL = 63;

/**
 * Decode one punycode payload (without the `xn--`). Returns null when it is malformed or too long.
 * Strictly bounded: the input is capped, every step is overflow checked (RFC 3492 §6.2), and each
 * pass of the loops consumes one input character, so crafted input cannot spin or blow up.
 */
function decodePayload(payload: string): string | null {
  if (payload.length === 0 || payload.length > MAX_LABEL) return null;
  const cut = payload.lastIndexOf('-');
  const output: number[] = [];
  for (const ch of payload.slice(0, Math.max(cut, 0))) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 128) return null;
    output.push(code);
  }
  let n = INITIAL_N;
  let i = 0;
  let bias = INITIAL_BIAS;
  let index = cut > 0 ? cut + 1 : 0;
  while (index < payload.length) {
    const oldi = i;
    let w = 1;
    for (let k = BASE; ; k += BASE) {
      if (index >= payload.length) return null;
      const digit = digitValue(payload.charCodeAt(index++));
      if (digit < 0 || digit > Math.floor((MAX_INT - i) / w)) return null;
      i += digit * w;
      const t = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;
      if (digit < t) break;
      if (w > Math.floor(MAX_INT / (BASE - t))) return null;
      w *= BASE - t;
    }
    const len = output.length + 1;
    bias = adapt(i - oldi, len, oldi === 0);
    if (Math.floor(i / len) > MAX_INT - n) return null;
    n += Math.floor(i / len);
    i %= len;
    if (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return null;
    output.splice(i++, 0, n);
  }
  return String.fromCodePoint(...output);
}

/** `xn--pypal-4ve.com` -> `pаypal.com`. Labels that are not valid punycode are kept as they are. */
export function decodeHost(host: string): string {
  if (host.length > 253) return host;
  return host
    .split('.')
    .map((label) => {
      if (!label.toLowerCase().startsWith('xn--')) return label;
      return decodePayload(label.slice(4).toLowerCase()) ?? label;
    })
    .join('.');
}
