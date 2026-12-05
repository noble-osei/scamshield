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

/** Decode one punycode payload (without the `xn--`). Returns null when it is malformed. */
function decodePayload(payload: string): string | null {
  const cut = payload.lastIndexOf('-');
  const output: number[] = [...payload.slice(0, Math.max(cut, 0))].map(
    (c) => c.codePointAt(0) ?? 0,
  );
  if (output.some((c) => c >= 128)) return null;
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
      if (digit < 0) return null;
      i += digit * w;
      const t = k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;
      if (digit < t) break;
      w *= BASE - t;
    }
    const len = output.length + 1;
    bias = adapt(i - oldi, len, oldi === 0);
    n += Math.floor(i / len);
    i %= len;
    if (n > 0x10ffff) return null;
    output.splice(i++, 0, n);
  }
  return String.fromCodePoint(...output);
}

/** `xn--pypal-4ve.com` -> `pаypal.com`. Labels that are not valid punycode are kept as they are. */
export function decodeHost(host: string): string {
  return host
    .split('.')
    .map((label) => {
      if (!label.toLowerCase().startsWith('xn--')) return label;
      return decodePayload(label.slice(4).toLowerCase()) ?? label;
    })
    .join('.');
}
