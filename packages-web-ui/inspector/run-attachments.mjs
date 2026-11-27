import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { extractDocument, downloadAttachment } from '@forge/document-text';
/** A failed attachment remains visible and never turns into an absent requirement. */
export async function enrichAttachments(document, { signal, artifactDir, onProgress = async () => {}, download = downloadAttachment, extract = extractDocument } = {}) {
  const previous = document.attachmentTexts ?? [];
  document.attachmentTexts = [];
  let textSize = 0;
  for (const [index, attachment] of (document.attachments ?? []).entries()) {
    signal?.throwIfAborted();
    let result = previous.find(p => p.attachmentId === attachment.id && p.status === 'complete');
    try {
      if (index >= 30 || textSize > 500000) throw Error('Attachment count/text budget exceeded');
      if (!result) {
        await onProgress(`Вложение ${index + 1}: ${attachment.name}`);
        if (!attachment.url) throw Error('Attachment has no public URL');
        const bytes = await download(attachment.url, { signal });
        result = { ...await extract(bytes, { name: attachment.name, signal }), attachmentId: attachment.id, url: attachment.url };
        if (artifactDir) {
          await mkdir(artifactDir, { recursive: true });
          await writeFile(join(artifactDir, `${result.sha256}.bin`), bytes);
          await writeFile(join(artifactDir, `${result.sha256}.json`), JSON.stringify(result));
        }
      }
      const added = result.segments.reduce((sum, segment) => sum + segment.text.length, 0);
      if (textSize + added > 500000) throw Error('Attachment text budget exceeded');
      textSize += added;
    } catch (error) {
      signal?.throwIfAborted();
      result = { attachmentId: attachment.id, name: attachment.name, url: attachment.url, status: 'failed', segments: [], issues: [{ message: error.message }] };
    }
    document.attachmentTexts.push(result);
    await onProgress(`Вложение ${index + 1}: ${result.status}`);
  }
}
