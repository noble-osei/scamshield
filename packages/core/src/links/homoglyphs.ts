/**
 * Letters that look like Latin ones. Cyrillic and Greek lookalikes first (as seen in IDN homograph
 * attacks), then the digit and letter pairs scammers type by hand (`paypa1`, `rnicrosoft`).
 */
const LOOKALIKE_LETTERS: Readonly<Record<string, string>> = {
  // Cyrillic
  а: 'a',
  в: 'b',
  с: 'c',
  ԁ: 'd',
  е: 'e',
  һ: 'h',
  і: 'i',
  ј: 'j',
  к: 'k',
  ӏ: 'l',
  м: 'm',
  н: 'h',
  о: 'o',
  р: 'p',
  ԛ: 'q',
  ѕ: 's',
  т: 't',
  ѵ: 'v',
  ԝ: 'w',
  х: 'x',
  у: 'y',
  // Greek
  α: 'a',
  β: 'b',
  γ: 'y',
  ε: 'e',
  ι: 'i',
  κ: 'k',
  ν: 'v',
  ο: 'o',
  ρ: 'p',
  τ: 't',
  υ: 'u',
  χ: 'x',
  ω: 'w',
};

const DIGITS: Readonly<Record<string, string>> = { '0': 'o', '1': 'l', '3': 'e', '5': 's' };

/** Lower-case, map lookalike letters and digits to Latin, then `rn` to `m` and `vv` to `w`. */
export function foldHomoglyphs(input: string): string {
  let out = '';
  for (const ch of input.normalize('NFKC').toLowerCase()) {
    out += LOOKALIKE_LETTERS[ch] ?? DIGITS[ch] ?? ch;
  }
  return out.replaceAll('rn', 'm').replaceAll('vv', 'w');
}
