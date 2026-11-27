import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { LocalArtifactStore } from './index.js';

test('stores content with hash and rejects unsafe names', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'forge-artifacts-'));
  try {
    const store = new LocalArtifactStore(root);
    const bytes = new TextEncoder().encode('report');
    const artifact = await store.put({ filename: 'report.xlsx', bytes, mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    assert.deepEqual([...await store.read(artifact)], [...bytes]);
    await assert.rejects(store.put({ filename: '../escape', bytes, mediaType: 'text/plain' }));
  } finally { await rm(root, { recursive: true, force: true }); }
});
