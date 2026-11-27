import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Artifact } from '@forge/domain';

export type PutArtifact = { filename: string; bytes: Uint8Array; mediaType: string };

function safeFilename(filename: string): string {
  if (filename !== path.basename(filename) || filename === '.' || filename === '..' || /[\\/\0\r\n]/u.test(filename)) {
    throw new Error('Artifact filename must be a single safe path component');
  }
  if (!filename.trim()) throw new Error('Artifact filename is empty');
  return filename;
}

export class LocalArtifactStore {
  constructor(private readonly root: string) {}

  async put(input: PutArtifact): Promise<Artifact> {
    const filename = safeFilename(input.filename);
    const sha256 = createHash('sha256').update(input.bytes).digest('hex');
    const directory = path.resolve(this.root, sha256.slice(0, 2), sha256);
    await mkdir(directory, { recursive: true });
    const target = path.join(directory, filename);
    const temporary = path.join(directory, `.${randomUUID()}.tmp`);
    try {
      await writeFile(temporary, input.bytes, { flag: 'wx' });
      await rename(temporary, target);
    } finally {
      await rm(temporary, { force: true });
    }
    return { id: sha256, filename, path: target, sha256, mediaType: input.mediaType };
  }

  async read(artifact: Artifact): Promise<Uint8Array> {
    const relative = path.relative(path.resolve(this.root), path.resolve(artifact.path));
    if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) throw new Error('Artifact path is outside the store');
    const bytes = await readFile(artifact.path);
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== artifact.sha256) throw new Error(`Artifact hash mismatch: ${artifact.id}`);
    return bytes;
  }
}
