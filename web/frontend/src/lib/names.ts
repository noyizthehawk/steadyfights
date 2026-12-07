/** Fold a fighter's name the way the backend's normalize_name does, so a
 *  scraped card name with accents ("Benoît Saint Denis") matches the model's
 *  ufcstats spelling ("Benoit Saint Denis"). NFKD strips most accents; the map
 *  covers letters that don't decompose (ł, ø, đ...). The backend is the real
 *  authority; this only decides whether to offer the button. */
const SPECIAL: Record<string, string> = { ł: "l", ø: "o", đ: "d", ð: "d", ß: "ss", æ: "ae", œ: "oe", ı: "i", þ: "th" };

export function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[łøđðßæœıþ]/g, (ch) => SPECIAL[ch] ?? ch)
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}
