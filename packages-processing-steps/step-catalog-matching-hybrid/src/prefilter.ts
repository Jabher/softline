export type CatalogEntry = { id: string; name: string; vendor?: string; aliases?: readonly string[] };
export type PrefilterOptions = { limit?: number; contextHint?: string };

type AliasRule = {
  canonical: string;
  prefixes?: readonly string[];
  exact?: readonly string[];
  phrases?: readonly string[];
};

const ALIAS_RULES: readonly AliasRule[] = [
  { canonical: 'kaspersk', prefixes: ['касп', 'kaspersk', 'kl4863', 'kl486', 'kl485', 'kl10', 'kesb', 'kes'] },
  { canonical: 'astra', prefixes: ['астр', 'astra', 'орел', 'orel', 'воронеж', 'voronezh', 'смоленск', 'smolensk', 'os2200', 'os2100', 'al17', 'al18'] },
  { canonical: 'usergate', prefixes: ['юзергейт', 'usergate', 'ug'] },
  { canonical: 'cryptopro', prefixes: ['криптопро', 'cryptopro'] },
  { canonical: 'web', exact: ['веб', 'web'] },
  { canonical: 'drweb', prefixes: ['drw'], phrases: ['дрвеб', 'докторвеб', 'drweb', 'doctorweb'] },
  { canonical: 'yandex', prefixes: ['яндекс', 'yandex'] },
  { canonical: 'basealt', prefixes: ['базальт', 'basealt'] },
  { canonical: 'redsoft', prefixes: ['редсофт', 'redsoft', 'редос', 'redos'], phrases: ['редсофт', 'redsoft', 'редос', 'redos'] },
  { canonical: 'consultant', prefixes: ['консультант', 'consultant'] },
  { canonical: 'garant', prefixes: ['гарант', 'garant'] },
  { canonical: 'myoffice', prefixes: ['мойофис', 'myoffice'], phrases: ['мойофис', 'myoffice'] },
  { canonical: 'r7', exact: ['р7', 'r7'], prefixes: ['р7', 'r7'], phrases: ['р7офис', 'r7office'] },
  { canonical: 'cyberprotect', prefixes: ['киберпротект', 'cyberprotect'], phrases: ['киберпротект', 'cyberprotect'] },
  { canonical: 'positive', prefixes: ['позитив', 'positive'] },
  { canonical: 'contentai', prefixes: ['контент', 'contentai'], phrases: ['contentai', 'контентаи'] },
  { canonical: '1c', prefixes: ['1с', '1c'] },
  { canonical: 'office', prefixes: ['офис', 'office'] },
  { canonical: 'linux', prefixes: ['линукс', 'linux'] },
  { canonical: 'windows', prefixes: ['виндовс', 'windows'] },
  { canonical: 'antivirus', prefixes: ['антивирус', 'antivirus'] },
  { canonical: 'monitoring', prefixes: ['мониторинг', 'monitoring'] },
  { canonical: 'security', prefixes: ['секьюрити', 'security'] },
  { canonical: 'server', prefixes: ['сервер', 'server'] },
  { canonical: 'desktop', prefixes: ['десктоп', 'desktop'] },
  { canonical: 'infowatch', prefixes: ['инфовотч', 'infowatch'] },
  { canonical: 'vipnet', prefixes: ['випнет', 'vipnet'] },
  { canonical: 'secretnet', phrases: ['секретнет', 'secretnet'] },
  { canonical: 'dallaslock', phrases: ['далласлок', 'dallaslock'] },
  { canonical: 'bitrix', prefixes: ['битрикс', 'bitrix'] },
  { canonical: 'kontur', prefixes: ['контур', 'kontur'] },
  { canonical: 'microsoft', prefixes: ['микрософт', 'майкрософт', 'microsoft'] },
  { canonical: 'acronis', prefixes: ['акронис', 'acronis'] },
  { canonical: 'nanocad', prefixes: ['нанокад', 'nanocad'] },
  { canonical: 'kompas', prefixes: ['компас', 'kompas'] },
  { canonical: 'autocad', prefixes: ['автокад', 'autocad'] },
  { canonical: 'enterprise', prefixes: ['предприят', 'enterprise'] },
];

const STOPWORDS = new Set([
  'по', 'программа', 'программы', 'программное', 'программного', 'обеспечение', 'обеспечения',
  'лицензия', 'лицензии', 'лицензий', 'система', 'системы', 'средство', 'средства',
  'поставка', 'права', 'право', 'использования', 'использование', 'продление', 'поддержка',
  'поддержки', 'сертификат', 'для', 'на', 'и', 'в', 'с', 'к', 'от', 'или',
  'software', 'license', 'system', 'for', 'and', 'of', 'the', 'with',
]);

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh',
  з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
  п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts',
  ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function normalizeBase(raw: string): string {
  return raw.normalize('NFKC').toLowerCase().replace(/ё/g, 'е');
}

function cyrillicToLatin(text: string): string {
  let out = '';
  for (const ch of text) {
    out += CYRILLIC_TO_LATIN[ch] ?? ch;
  }
  return out;
}

function phoneticLatin(text: string): string {
  return cyrillicToLatin(text)
    .replace(/ph/g, 'f')
    .replace(/kh/g, 'h')
    .replace(/qu/g, 'kv')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/w/g, 'v')
    .replace(/x/g, 'ks')
    .replace(/oo/g, 'u')
    .replace(/ee|ea/g, 'i')
    .replace(/y/g, 'i')
    .replace(/j/g, 'zh')
    .replace(/([a-z])\1+/g, '$1');
}

function addTokenTrigrams(token: string, target: Set<string>): void {
  if (!token) return;
  const padded = `_${token}_`;
  for (let i = 0; i <= padded.length - 3; i++) {
    target.add(padded.slice(i, i + 3));
  }
}

type TextRep = {
  norm: string;
  compact: string;
  words: string[];
  wordsSet: Set<string>;
  identTokens: string[];
  identSet: Set<string>;
  phoneticWords: string[];
  phoneticSet: Set<string>;
  aliases: Set<string>;
  trigrams: Set<string>;
};

function buildTextRep(raw: string): TextRep {
  const base = normalizeBase(raw);
  const words = base.replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(/\s+/).filter(Boolean);
  const uniqueWords = [...new Set(words)];
  const wordsSet = new Set(uniqueWords);
  const norm = words.join(' ');
  const compact = words.join('');

  const rawIdents = base
    .replace(/[^\p{L}\p{N}._-]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .map(t => t.replace(/^[._-]+|[._-]+$/g, ''))
    .filter(t => t.length >= 2 && (/\d/.test(t) || /[._-]/.test(t)));
  const identTokens = [...new Set(rawIdents)];
  const identSet = new Set(identTokens);

  const phoneticWords = [...new Set(uniqueWords.map(phoneticLatin).filter(w => w.length >= 2))];
  const phoneticSet = new Set(phoneticWords);

  const aliases = new Set<string>();
  const joinedPairs: string[] = [];
  for (let i = 0; i < words.length - 1; i++) {
    joinedPairs.push(`${words[i]}${words[i + 1]}`);
  }
  for (const rule of ALIAS_RULES) {
    let matched = false;
    for (const token of uniqueWords) {
      if (rule.exact?.includes(token) || rule.prefixes?.some(p => token.startsWith(p))) {
        matched = true;
        break;
      }
    }
    if (!matched && rule.phrases) {
      for (const phrase of rule.phrases) {
        if (uniqueWords.some(w => w.startsWith(phrase)) || joinedPairs.some(p => p.startsWith(phrase))) {
          matched = true;
          break;
        }
      }
    }
    if (matched) aliases.add(rule.canonical);
  }

  const trigrams = new Set<string>();
  for (const w of uniqueWords) addTokenTrigrams(w, trigrams);
  for (const pw of phoneticWords) addTokenTrigrams(pw, trigrams);
  for (const alias of aliases) addTokenTrigrams(alias, trigrams);

  return { norm, compact, words: uniqueWords, wordsSet, identTokens, identSet, phoneticWords, phoneticSet, aliases, trigrams };
}

function trigramIntersectionSize(a: Set<string>, b: Set<string>): number {
  const [smaller, larger] = a.size <= b.size ? [a, b] : [b, a];
  let count = 0;
  for (const t of smaller) {
    if (larger.has(t)) count++;
  }
  return count;
}

function scoreQuery(query: TextRep, entry: TextRep): number {
  if (!query.norm) return 0;
  let score = 0;

  if (entry.norm === query.norm) score += 100;
  else if (entry.compact === query.compact) score += 90;
  else if (query.compact.length >= 4 && (entry.compact.includes(query.compact) || query.compact.includes(entry.compact))) {
    score += 25;
  }

  for (const qi of query.identTokens) {
    if (entry.identSet.has(qi)) {
      score += /\p{L}/u.test(qi) && /\d/.test(qi) ? 18 : qi.length >= 3 ? 12 : 6;
    } else if (qi.length >= 3 && entry.identTokens.some(ei => ei.startsWith(qi) || qi.startsWith(ei))) {
      score += 10;
    }
  }

  let matchedQueryUnits = 0;
  let totalQueryUnits = 0;
  for (const qw of query.words) {
    const weight = STOPWORDS.has(qw) ? 0.15 : 1;
    totalQueryUnits += weight;
    if (entry.wordsSet.has(qw)) {
      score += 10 * weight;
      matchedQueryUnits += weight;
    } else {
      const qPhonetic = phoneticLatin(qw);
      if (qPhonetic.length >= 2 && entry.phoneticSet.has(qPhonetic)) {
        score += 7 * weight;
        matchedQueryUnits += weight;
      } else if (qw.length >= 4 && entry.words.some(ew => ew.startsWith(qw) || qw.startsWith(ew))) {
        score += 5 * weight;
        matchedQueryUnits += 0.6 * weight;
      }
    }
  }

  let matchedEntryUnits = 0;
  let totalEntryUnits = 0;
  for (const ew of entry.words) {
    const weight = STOPWORDS.has(ew) ? 0.15 : 1;
    totalEntryUnits += weight;
    if (query.wordsSet.has(ew) || (phoneticLatin(ew).length >= 2 && query.phoneticSet.has(phoneticLatin(ew)))) {
      matchedEntryUnits += weight;
    }
  }

  for (const alias of query.aliases) {
    if (entry.aliases.has(alias)) score += 14;
  }

  if (totalQueryUnits > 0) score += (matchedQueryUnits / totalQueryUnits) * 15;
  if (totalEntryUnits > 0) score += (matchedEntryUnits / totalEntryUnits) * 10;

  const triShared = trigramIntersectionSize(query.trigrams, entry.trigrams);
  if (triShared > 0) {
    const dice = (2 * triShared) / (query.trigrams.size + entry.trigrams.size);
    const queryRecall = triShared / query.trigrams.size;
    const entryRecall = triShared / entry.trigrams.size;
    score += dice * 18 + Math.max(queryRecall, entryRecall) * 10;
  }

  return score;
}

function scoreContextHint(hint: TextRep, entry: TextRep): number {
  if (!hint.norm || !entry.words.length) return 0;
  const contentWords = entry.words.filter(w => !STOPWORDS.has(w));
  const basis = contentWords.length > 0 ? contentWords : entry.words;

  let matchedWords = 0;
  for (const ew of basis) {
    if (hint.wordsSet.has(ew) || (phoneticLatin(ew).length >= 2 && hint.phoneticSet.has(phoneticLatin(ew)))) {
      matchedWords++;
    }
  }
  const wordCoverage = matchedWords / basis.length;

  let identMatches = 0;
  for (const ei of entry.identTokens) {
    if (hint.identSet.has(ei)) identMatches++;
  }

  let aliasMatches = 0;
  for (const alias of entry.aliases) {
    if (hint.aliases.has(alias)) aliasMatches++;
  }

  const triShared = trigramIntersectionSize(hint.trigrams, entry.trigrams);
  const entryTriRecall = entry.trigrams.size > 0 ? triShared / entry.trigrams.size : 0;

  return 0.35 * (wordCoverage * 20 + identMatches * 10 + aliasMatches * 12 + entryTriRecall * 12);
}

/** Deterministically narrow a catalog to the top `limit` candidates using RU/EN transliteration, aliases, and trigrams. */
export function prefilterCatalog<T extends CatalogEntry>(
  query: string,
  software: readonly T[],
  options?: PrefilterOptions,
): T[] {
  const limit = options?.limit ?? 40;
  if (limit <= 0 || software.length === 0) return [];
  if (software.length <= limit) {
    return [...software].sort((a, b) => a.id.localeCompare(b.id));
  }

  const queryRep = buildTextRep(query);
  const hintText = options?.contextHint?.trim() ?? '';
  const hintRep = hintText && hintText !== query.trim() ? buildTextRep(hintText) : null;

  const scored = software.map(entry => {
    const entryText = [entry.name, entry.vendor, ...(entry.aliases ?? [])].filter(Boolean).join(' ');
    const entryRep = buildTextRep(entryText);
    const score = scoreQuery(queryRep, entryRep) + (hintRep ? scoreContextHint(hintRep, entryRep) : 0);
    return { entry, score };
  });

  scored.sort((a, b) => {
    const diff = b.score - a.score;
    if (Math.abs(diff) > 1e-12) return diff;
    return a.entry.id.localeCompare(b.entry.id);
  });

  return scored.slice(0, limit).map(s => s.entry);
}
