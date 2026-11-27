const ruPlural = new Intl.PluralRules("ru-RU");

export function pluralRu(n, one, few, many) {
  const rule = ruPlural.select(Math.abs(n));
  if (rule === "one") return `${n} ${one}`;
  if (rule === "few") return `${n} ${few}`;
  return `${n} ${many}`;
}

const CATEGORY_LABELS = {
  "endpoint-security": "Защита конечных устройств",
  "operating-system": "Операционная система",
  database: "СУБД",
  backup: "Резервное копирование",
  "network-security": "Межсетевой экран",
  dlp: "Защита от утечек (DLP)",
  cryptography: "Криптографическое ПО",
  "document-recognition": "Распознавание документов",
};

function cleanStr(v) {
  return typeof v === "string" && v.trim() ? v.trim() : null;
}

export function splitReasonStrings(reasons) {
  const list = Array.isArray(reasons) ? reasons : reasons ? [reasons] : [];
  const out = [];
  const seen = new Set();
  for (const raw of list) {
    if (typeof raw !== "string") continue;
    for (const part of raw.split(/\s*;\s*/)) {
      const s = part.trim();
      if (!s || seen.has(s)) continue;
      seen.add(s);
      out.push(s);
    }
  }
  return out;
}

function productFeature(product, featureId) {
  const feats = Array.isArray(product?.features) ? product.features : [];
  const found = feats.find((f) => f && f.featureId === featureId);
  return found && found.status === "known" ? found.value : undefined;
}

function formatCompactReasons(items, maxVisible) {
  if (!items.length) return null;
  if (items.length <= maxVisible) return items.join(", ");
  return `${items.slice(0, maxVisible).join(", ")} +${items.length - maxVisible}`;
}

function findPositionLine(position, lines, positionsCount) {
  const posNum = position?.number;
  if (posNum != null) {
    const bySuffix = lines.find(
      (l) => typeof l?.itemId === "string" && l.itemId.endsWith(`:position:${posNum}`),
    );
    if (bySuffix) return bySuffix;
  }
  const matchIds = new Set(
    (position?.identity?.matches ?? [])
      .map((m) => (typeof m?.id === "string" ? m.id : null))
      .filter(Boolean),
  );
  if (matchIds.size > 0) {
    const byFamily = lines.find((l) => {
      const fid = productFeature(l?.product, "softline.familyId");
      return (
        (typeof fid === "string" && matchIds.has(fid)) ||
        (typeof l?.product?.id === "string" && matchIds.has(l.product.id))
      );
    });
    if (byFamily) return byFamily;
  }
  if (positionsCount === 1 && lines.length === 1) {
    return lines[0];
  }
  return null;
}

function classifyPosition(p, idx, lines, positionsCount, procItems) {
  const posNum = p?.number ?? idx + 1;
  const line = findPositionLine(p, lines, positionsCount);
  const idName = cleanStr(p?.identity?.name?.value);
  const firstMatchName = cleanStr(p?.identity?.matches?.[0]?.name);
  const categoryName = cleanStr(p?.category);
  const lineProductName = cleanStr(line?.product?.name);
  const itemFallbackName = cleanStr(procItems[posNum - 1]?.name);
  const matchCount = Array.isArray(p?.identity?.matches) ? p.identity.matches.length : 0;
  const unresolvedCount = Array.isArray(p?.identity?.unresolved)
    ? p.identity.unresolved.length
    : 0;

  let kind;
  let label;
  if (
    p?.route === "named-product" ||
    idName != null ||
    (matchCount > 0 && p?.route !== "capability-based")
  ) {
    kind = "product";
    label =
      idName ??
      firstMatchName ??
      lineProductName ??
      itemFallbackName ??
      "Конкретное ПО";
  } else if (categoryName != null) {
    kind = "category";
    label = CATEGORY_LABELS[categoryName] ?? categoryName;
  } else if (p?.status === "outside-catalog") {
    kind = "outside";
    label = "Вне каталога";
  } else {
    kind = "unknown";
    label = lineProductName ?? itemFallbackName ?? "Не определено";
  }

  const isPlaceholder = Boolean(productFeature(line?.product, "softline.isPlaceholder"));
  const isVendorFallback = Boolean(
    productFeature(line?.product, "softline.isVendorFallback"),
  );

  let tone;
  let matchLabel;
  if (kind === "product") {
    if (
      (line && !isPlaceholder && !isVendorFallback) ||
      (p?.status === "matched" && (matchCount > 0 || (line && !isVendorFallback)))
    ) {
      tone = "green";
      matchLabel = "Есть в каталоге";
    } else if (
      (line && (isVendorFallback || isPlaceholder)) ||
      matchCount > 0 ||
      unresolvedCount > 0
    ) {
      tone = "yellow";
      matchLabel = "Есть семейство, нет конкретного SKU";
    } else {
      tone = "red";
      matchLabel = "Нет в каталоге";
    }
  } else if (kind === "category") {
    if (p?.status === "outside-catalog" || p?.status === "failed") {
      tone = "red";
      matchLabel = "Нет подходящего в каталоге";
    } else if (
      p?.status === "matched" ||
      (line && !isPlaceholder && !isVendorFallback)
    ) {
      tone = "green";
      matchLabel = "Есть подходящее ПО";
    } else if (
      line ||
      matchCount > 0 ||
      unresolvedCount > 0 ||
      p?.status === "needs-review"
    ) {
      tone = "yellow";
      matchLabel = "Есть возможно подходящее ПО";
    } else {
      tone = "red";
      matchLabel = "Нет подходящего в каталоге";
    }
  } else if (kind === "outside") {
    tone = "red";
    matchLabel = "Вне каталога Softline";
  } else {
    if (line && !isPlaceholder && !isVendorFallback) {
      tone = "green";
      matchLabel = "Есть в каталоге";
    } else if (line) {
      tone = "yellow";
      matchLabel = "Есть возможно подходящее ПО";
    } else {
      tone = "red";
      matchLabel = "Не определено";
    }
  }

  return {
    number: posNum,
    kind,
    label,
    tone,
    matchLabel,
    matchedName: lineProductName ?? firstMatchName ?? null,
  };
}

export function isCatalogLine(line) {
  const prod = line?.product;
  if (!prod) return false;
  if (prod.licenseKind === "manual") return false;
  if (typeof prod.id === "string" && prod.id.startsWith("manual:")) return false;
  return true;
}

export function humanizeJobError(raw) {
  const s = cleanStr(raw);
  if (!s) return null;
  if (/429|rate.?limit|too many requests/i.test(s)) {
    return "Превышен лимит запросов к LLM (HTTP 429) — повторите разбор";
  }
  if (/exceeds\s+\d+\s+positions|large-card/i.test(s)) {
    return "Слишком много позиций (> 200) — требуется отдельный разбор";
  }
  if (/unrecognized card markup|access challenge|captcha|\b403\b|blocked/i.test(s)) {
    return "Площадка не отдала карточку (защита от ботов или нестандартная разметка)";
  }
  if (/quote absent from source|value needs evidence/i.test(s)) {
    return "Модель не подтвердила вывод цитатой — повторите разбор";
  }
  if (/^\s*[\[{].*"code"\s*:\s*"invalid_type"|zod|invalid_type|expected.*received/is.test(s)) {
    return "Некорректный формат ответа модели — повторите разбор";
  }
  if (/timeout|timed out|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT|aborted/i.test(s)) {
    return "Таймаут при загрузке карточки или ответе модели";
  }
  if (/ECONNRESET|ECONNREFUSED|ENOTFOUND|fetch failed/i.test(s)) {
    return "Сетевой сбой при обращении к площадке или модели";
  }
  if (/invalid api key|unauthorized|\b401\b|\b402\b|insufficient/i.test(s)) {
    return "Ошибка авторизации или баланса LLM-ключа";
  }
  if (/[А-Яа-яЁё]/.test(s) && s.length <= 180) {
    return s;
  }
  return "Ошибка разбора карточки (подробности в «Отладке»)";
}

export function computeSoftwareSummary(job, eff = {}) {
  const emptyCounts = { green: 0, yellow: 0, red: 0 };
  if (job?.status === "queued" || job?.status === "analyzing") {
    return {
      kind: "none",
      tone: "muted",
      label: "—",
      detail: "Идёт разбор позиций",
      count: 0,
      counts: emptyCounts,
      items: [],
    };
  }
  if (job?.result?.preFiltered === true || job?.result?.disposition === "excluded") {
    return {
      kind: "none",
      tone: "muted",
      label: "—",
      detail: "Отсеяна до подбора ПО",
      count: 0,
      counts: emptyCounts,
      items: [],
    };
  }

  const positions = Array.isArray(job?.result?.positions) ? job.result.positions : [];
  const allLines = Array.isArray(eff.offer?.lines) ? eff.offer.lines : [];
  const lines = allLines.filter(isCatalogLine);
  const procItems = Array.isArray(eff.procurement?.items) ? eff.procurement.items : [];

  let items = positions.map((p, idx) =>
    classifyPosition(p, idx, lines, positions.length, procItems),
  );

  if (positions.length === 0 && lines.length > 0) {
    items = lines.map((l, idx) => {
      const isVendorFallback = Boolean(
        productFeature(l?.product, "softline.isVendorFallback"),
      );
      const tone = isVendorFallback ? "yellow" : "green";
      return {
        number: idx + 1,
        kind: "product",
        label: cleanStr(l?.product?.name) ?? cleanStr(l?.product?.sku) ?? "Позиция ПО",
        tone,
        matchLabel:
          tone === "yellow"
            ? "Есть семейство, нет конкретного SKU"
            : "Есть в каталоге",
        matchedName: cleanStr(l?.product?.name) ?? null,
      };
    });
  }

  if (items.length === 0) {
    const detail =
      eff.procurement?.isSoftware === false
        ? "Закупка не относится к ПО"
        : eff.eligibility?.kind === "rejected"
          ? "Отсеяна до подбора ПО"
          : "Позиции ПО не выделены";
    return {
      kind: "none",
      tone: "muted",
      label: "—",
      detail,
      count: 0,
      counts: emptyCounts,
      items: [],
    };
  }

  const counts = {
    green: items.filter((i) => i.tone === "green").length,
    yellow: items.filter((i) => i.tone === "yellow").length,
    red: items.filter((i) => i.tone === "red").length,
  };

  if (items.length === 1) {
    const only = items[0];
    if (
      only.kind === "outside" &&
      eff.procurement?.isSoftware === false &&
      eff.eligibility?.kind === "rejected"
    ) {
      return {
        kind: "none",
        tone: "muted",
        label: "—",
        detail: "Не относится к ПО",
        count: 0,
        counts: emptyCounts,
        items,
      };
    }
    return {
      kind: only.kind,
      tone: only.tone,
      label: only.label,
      detail: only.matchLabel,
      count: 1,
      counts,
      items,
    };
  }

  const label = pluralRu(items.length, "позиция", "позиции", "позиций");
  let tone;
  let detail;
  if (counts.green === items.length) {
    tone = "green";
    detail = `Все ${label} есть в каталоге`;
  } else if (counts.red === items.length) {
    tone = "red";
    detail = "Ни одной позиции нет в каталоге";
  } else {
    tone = "yellow";
    const parts = [];
    if (counts.green > 0) parts.push(`${counts.green} в каталоге`);
    if (counts.yellow > 0) parts.push(`${counts.yellow} семейство`);
    if (counts.red > 0) parts.push(`${counts.red} нет`);
    detail = parts.join(" · ");
  }

  return {
    kind: "multi",
    tone,
    label,
    detail,
    count: items.length,
    counts,
    items,
  };
}

const REJECTION_PATTERNS = [
  {
    pattern: /приём закрыт/i,
    code: "closed",
    label: "Уже закрыто",
    lower: "уже закрыто",
  },
  {
    pattern: /срок подачи истёк/i,
    code: "expired",
    label: "Срок истёк",
    lower: "срок истёк",
  },
  {
    pattern: /нмц.*(превышает|предел|1\s*млн)/i,
    code: "over-1m",
    label: "НМЦ > 1 млн ₽",
    lower: "НМЦ > 1 млн ₽",
  },
  {
    pattern: /только\s+мсп.*не\s+выполнен/i,
    code: "msp-only",
    label: "Только МСП",
    lower: "только МСП",
  },
  {
    pattern: /предквалификация|включение в реестр/i,
    code: "pko",
    label: "ПКО (реестр)",
    lower: "ПКО (реестр)",
  },
  {
    pattern: /упрощённая подача кп.*не\s+выполнен/i,
    code: "not-simplified",
    label: "Не упрощённое КП",
    lower: "не упрощённое КП",
  },
  {
    pattern: /программное обеспечение.*не\s+выполнен/i,
    code: "not-software",
    label: "Не ПО",
    lower: "не ПО",
  },
  {
    pattern: /валюта не rub/i,
    code: "non-rub",
    label: "Не в рублях",
    lower: "не в рублях",
  },
];

const CLARIFY_PATTERNS = [
  { pattern: /только\s+мсп.*неизвестн/i, label: "не МСП" },
  { pattern: /упрощённая подача кп.*неизвестн/i, label: "тип КП" },
  { pattern: /программное обеспечение.*неизвестн/i, label: "ПО ли это" },
  { pattern: /нмц или валюта неизвестн/i, label: "НМЦ" },
  { pattern: /статус приёма неизвестен/i, label: "открыт ли приём" },
  { pattern: /срок подачи неизвестен/i, label: "срок подачи" },
];

function formatProcedureMethod(job, eff = {}) {
  const feats = [
    ...(Array.isArray(eff.procurement?.features) ? eff.procurement.features : []),
    ...(Array.isArray(job?.document?.features) ? job.document.features : []),
  ];
  const feat = feats.find((f) => f && f.featureId === "procedure.method");
  const raw =
    feat && feat.status === "known" ? cleanStr(feat.value) : null;
  if (!raw) return null;
  const hasUpper = /[A-ZА-ЯЁ]/.test(raw);
  const hasLower = /[a-zа-яё]/.test(raw);
  if (hasUpper && !hasLower) {
    const lower = raw.toLowerCase();
    return lower.charAt(0).toUpperCase() + lower.slice(1);
  }
  return raw;
}

export function computeDealStatusSummary(job, eff = {}, softwareSummary = null) {
  const status = job?.status;
  if (status === "error") {
    const detail = humanizeJobError(job?.error);
    return {
      code: "error",
      tone: "destructive",
      icon: "x-circle",
      label: "Сбой чтения",
      detail,
      fullText: detail ? `Сбой чтения: ${detail}` : "Сбой чтения",
      reasons: detail ? [detail] : [],
    };
  }
  if (status === "queued") {
    return {
      code: "queued",
      tone: "info",
      icon: "clock",
      label: "В очереди",
      detail: null,
      fullText: "В очереди на разбор",
      reasons: [],
    };
  }
  if (status === "analyzing") {
    const detail = cleanStr(job?.stage);
    return {
      code: "analyzing",
      tone: "info",
      icon: "clock",
      label: "Разбирается",
      detail,
      fullText: detail ? `Разбирается: ${detail}` : "Разбирается",
      reasons: [],
    };
  }
  if (status === "cancelled") {
    return {
      code: "cancelled",
      tone: "muted",
      icon: "clock",
      label: "Остановлена",
      detail: null,
      fullText: "Остановлена пользователем",
      reasons: [],
    };
  }
  if (status === "interrupted") {
    return {
      code: "interrupted",
      tone: "muted",
      icon: "clock",
      label: "Прервана",
      detail: null,
      fullText: "Прервана перезапуском",
      reasons: [],
    };
  }

  const sw = softwareSummary ?? computeSoftwareSummary(job, eff);
  const elig = eff.eligibility ?? null;
  const riskFlags = Array.isArray(eff.riskFlags) ? eff.riskFlags : [];

  if (elig?.kind === "rejected") {
    const rawReasons = splitReasonStrings(elig.reasons);
    const procMethod = formatProcedureMethod(job, eff);
    const matched = [];
    for (const r of REJECTION_PATTERNS) {
      if (rawReasons.some((text) => r.pattern.test(text))) {
        matched.push(r);
      }
    }
    const hasCustomComment =
      Boolean(elig.overridden) &&
      matched.length === 0 &&
      rawReasons.length > 0;

    if (matched.length === 1 && !hasCustomComment) {
      const only = matched[0];
      if (only.code === "not-simplified" && procMethod) {
        return {
          code: `rejected:${only.code}`,
          tone: "destructive",
          icon: "x-circle",
          label: only.label,
          detail: procMethod,
          fullText: `${only.label}: ${procMethod}`,
          reasons: [`${only.label} (${procMethod})`],
        };
      }
      return {
        code: `rejected:${only.code}`,
        tone: "destructive",
        icon: "x-circle",
        label: only.label,
        detail: null,
        fullText: only.label,
        reasons: [only.label],
      };
    }
    if (matched.length > 1) {
      const labels = matched.map((r) =>
        r.code === "not-simplified" && procMethod ? `${r.label} (${procMethod})` : r.label,
      );
      const compactParts = matched.map((r, i) => (i === 0 ? r.label : r.lower));
      const detail = formatCompactReasons(compactParts, 2);
      return {
        code: "rejected:multi",
        tone: "destructive",
        icon: "x-circle",
        label: "Не подходит",
        detail,
        fullText: `Не подходит: ${labels.join("; ")}`,
        reasons: labels,
      };
    }
    const fallbackDetail = rawReasons[0] ?? null;
    return {
      code: "rejected:other",
      tone: "destructive",
      icon: "x-circle",
      label: "Не подходит",
      detail: fallbackDetail,
      fullText: rawReasons.length ? `Не подходит: ${rawReasons.join("; ")}` : "Не подходит",
      reasons: rawReasons,
    };
  }

  if (elig?.kind === "needs-review") {
    const rawReasons = splitReasonStrings(elig.reasons);
    const clarifyItems = [];
    const seen = new Set();
    const pushItem = (s) => {
      if (!s || seen.has(s)) return;
      seen.add(s);
      clarifyItems.push(s);
    };

    const allOutside =
      sw.kind === "outside" ||
      (Array.isArray(sw.items) &&
        sw.items.length > 0 &&
        sw.items.every((i) => i.kind === "outside"));

    if (allOutside) {
      pushItem("вне каталога");
    }

    for (const c of CLARIFY_PATTERNS) {
      if (allOutside && c.label === "ПО ли это") continue;
      if (rawReasons.some((text) => c.pattern.test(text))) {
        pushItem(c.label);
      }
    }
    if (riskFlags.includes("unread-attachments")) {
      pushItem("вложения");
    }

    if (clarifyItems.length === 0) {
      if (elig.overridden && rawReasons.length > 0) {
        pushItem(rawReasons[0]);
      } else if (sw.tone === "yellow") {
        pushItem("редакцию / SKU");
      } else if (sw.tone === "red") {
        pushItem("подбор ПО");
      } else {
        pushItem("условия и ТЗ");
      }
    }

    const detail = formatCompactReasons(clarifyItems, 3);
    return {
      code: "clarify",
      tone: "mark",
      icon: "triangle-alert",
      label: "Уточнить",
      detail,
      fullText: `Надо уточнить: ${clarifyItems.join(", ")}`,
      reasons: clarifyItems,
    };
  }

  if (elig?.kind === "eligible") {
    const effectiveOfferLines = (eff.offer?.lines ?? []).filter(
      (l) => isCatalogLine(l) || l?.totalKopecks != null,
    );
    const offerLinesCount = effectiveOfferLines.length;
    const offerReady = eff.offer?.status === "ready";
    const hasUnread = riskFlags.includes("unread-attachments");

    if (sw.tone === "green" || (offerLinesCount > 0 && sw.tone === "none")) {
      if (offerReady) {
        const detail = hasUnread ? "проверить вложения" : null;
        return {
          code: "ready",
          tone: "success",
          icon: "circle-check",
          label: "Готова к КП",
          detail,
          fullText: detail ? `Готова к КП (${detail})` : "Готова к КП",
          reasons: detail ? [detail] : [],
        };
      }
      if (offerLinesCount > 0) {
        return {
          code: "ready-draft",
          tone: "success",
          icon: "circle-check",
          label: "Готова к КП",
          detail: "уточнить цены",
          fullText: "Готова к КП: уточнить цены",
          reasons: ["уточнить цены"],
        };
      }
      return {
        code: "eligible",
        tone: "success",
        icon: "circle-check",
        label: "Подходит",
        detail: null,
        fullText: "Подходит",
        reasons: [],
      };
    }

    if (sw.tone === "yellow") {
      const detail = sw.kind === "multi" ? "часть позиций без SKU" : "уточнить SKU";
      return {
        code: "eligible-partial",
        tone: "warning",
        icon: "triangle-alert",
        label: "Подходит",
        detail,
        fullText: `Подходит, но надо ${detail}`,
        reasons: [detail],
      };
    }

    if (sw.tone === "red") {
      return {
        code: "eligible-no-catalog",
        tone: "warning",
        icon: "triangle-alert",
        label: "Подходит",
        detail: "нет в каталоге",
        fullText: "Подходит по условиям, но нет в каталоге Softline",
        reasons: ["нет в каталоге"],
      };
    }

    return {
      code: "eligible-no-positions",
      tone: "success",
      icon: "circle-check",
      label: "Подходит",
      detail: "проверить ТЗ",
      fullText: "Подходит по условиям · проверить ТЗ",
      reasons: ["проверить ТЗ"],
    };
  }

  if (job?.needsReview) {
    return {
      code: "clarify:other",
      tone: "mark",
      icon: "triangle-alert",
      label: "Уточнить",
      detail: "условия и ТЗ",
      fullText: "Надо уточнить: условия и ТЗ",
      reasons: ["условия и ТЗ"],
    };
  }

  return {
    code: "done",
    tone: "muted",
    icon: "circle-check",
    label: "Разобрана",
    detail: null,
    fullText: "Разобрана",
    reasons: [],
  };
}
