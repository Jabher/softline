/** Keep full item descriptions together; evidence excerpts are not the document. */
export function procurementSourceText(source: {
  title: string;
  attachmentTexts?: { name: string; status: string; segments: { id: string; location: string; text: string }[] }[];
  items?: { name: string; quantity: number | null; unit: string | null }[];
  features?: { featureId: string; value: unknown; evidence?: { quote: string }[] }[];
}): string {
  const features = source.features ?? [];
  const context = features.find(feature => feature.featureId === 'items.source-context');
  const itemText = typeof context?.value === 'string' ? context.value
    : (source.items ?? []).map((item, index) => `Позиция ${index + 1}: ${item.name}. Количество: ${item.quantity ?? 'не указано'} ${item.unit ?? ''}`).join('\n');
  const metadata = features.filter(feature => !feature.featureId.startsWith('items.'));
  return [source.title, itemText,
    ...new Set(metadata.flatMap(feature => (feature.evidence ?? []).map(e => e.quote)).filter(Boolean)),
    // Legacy snapshots have no full source context; retain their item evidence.
    ...(typeof context?.value === 'string' ? [] : [...new Set(features.filter(feature => feature.featureId.startsWith('items.')).flatMap(feature => (feature.evidence ?? []).map(e => e.quote)).filter(Boolean))]),
    ...(source.attachmentTexts ?? []).flatMap(file => [
      `Приложение: ${file.name}. Состояние извлечения: ${file.status}.`,
      ...file.segments.map(segment => `[Источник ${segment.id}: ${segment.location}]\n${segment.text}`),
    ]),
  ].filter(Boolean).join('\n');
}
