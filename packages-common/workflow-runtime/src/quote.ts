/** Normalization table preserving 1:1 character lengths for typographic-only matching. */
function normalizeTypography(text: string): string {
  return text
    .replace(/[’‘ʼ]/g, "'")
    .replace(/[«»“”„]/g, '"')
    .replace(/[\u00A0\u202F\u2009\u2007]/g, ' ')
    .replace(/[–—−]/g, '-');
}

/**
 * Locate `quote` inside `sourceText`.
 * Accepts exact substring matches or 1:1 typographic differences (curly quotes/apostrophes, NBSP, en/em-dashes),
 * always returning the exact verbatim slice from `sourceText`. Returns `null` for blank or ungrounded quotes.
 */
export function locateGroundedQuote(
  sourceText: string,
  quote: string,
): { quote: string; exact: boolean } | null {
  if (typeof quote !== 'string' || quote.trim().length === 0) {
    return null;
  }
  if (sourceText.includes(quote)) {
    return { quote, exact: true };
  }
  const normalizedQuote = normalizeTypography(quote);
  if (normalizedQuote.trim().length === 0) {
    return null;
  }
  const normalizedSource = normalizeTypography(sourceText);
  const idx = normalizedSource.indexOf(normalizedQuote);
  if (idx < 0) {
    return null;
  }
  return {
    quote: sourceText.slice(idx, idx + normalizedQuote.length),
    exact: false,
  };
}

/**
 * Normalize common currency symbols and abbreviations (e.g. `₽`, `руб.`, `р.`) to ISO-4217 codes.
 */
export function normalizeCurrencyCode(currency: string | null): string | null {
  if (currency === null) return null;
  const trimmed = currency.trim();
  if (!trimmed) return null;
  if (/^(₽|руб\.?|р\.?|rur|rub)$/iu.test(trimmed)) return 'RUB';
  if (/^(\$|usd)$/iu.test(trimmed)) return 'USD';
  if (/^(€|eur)$/iu.test(trimmed)) return 'EUR';
  return trimmed;
}
