import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { z } from 'zod';
import type { Artifact } from '@forge/domain';
import { FileMailTransport, MailRejectedError, PostboxMailTransport, UnknownMailOutcomeError, createMailTransportFromEnv } from './index.js';

test('file outbox sends one MIME file per stable intent and refuses changed content', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'forge-mail-'));
  try {
    const bytes = Buffer.from('xlsx payload');
    const attachmentPath = path.join(directory, 'report.xlsx');
    await writeFile(attachmentPath, bytes);
    const artifact: Artifact = { id: 'report', filename: 'report.xlsx', path: attachmentPath, sha256: createHash('sha256').update(bytes).digest('hex'), mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    const transport = new FileMailTransport(path.join(directory, 'outbox'));
    const message = { intentId: 'report:release-1', to: 'manager@example.test', subject: 'Обзор закупок', text: 'См. вложение.', attachments: [{ artifact }] };
    assert.equal(await transport.lookup(message.intentId), null);
    const first = await transport.send(message);
    assert.equal(first.status, 'filed');
    assert.deepEqual(await transport.send(message), first);
    assert.deepEqual(await transport.lookup(message.intentId), first);
    const outbox = await readdir(path.join(directory, 'outbox'));
    assert.equal(outbox.filter(name => name.endsWith('.eml')).length, 1);
    const mime = await readFile(first.location, 'utf8');
    assert.match(mime, /manager@example\.test/u);
    assert.match(mime, /report\.xlsx/u);
    assert.match(mime, /eGxzeCBwYXlsb2Fk/u);
    await assert.rejects(transport.send({ ...message, text: 'Изменённый текст.' }), /reused with different content/u);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('Postbox signs an attachment request and journals provider acceptance', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'forge-postbox-'));
  try {
    const bytes = Buffer.from('xlsx payload');
    const attachmentPath = path.join(directory, 'report.xlsx');
    await writeFile(attachmentPath, bytes);
    const artifact: Artifact = { id: 'report', filename: 'report.xlsx', path: attachmentPath, sha256: createHash('sha256').update(bytes).digest('hex'), mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    let calls = 0;
    const fakeFetch: typeof fetch = async (input, init) => {
      calls++;
      assert.equal(input, 'https://postbox.cloud.yandex.net/v2/email/outbound-emails');
      assert.equal(init?.method, 'POST');
      const request = z.object({ FromEmailAddress: z.string(), Destination: z.object({ ToAddresses: z.array(z.string()) }), Content: z.object({ Simple: z.object({ Attachments: z.array(z.object({ FileName: z.string(), RawContent: z.string() })) }) }) }).parse(JSON.parse(String(init?.body)));
      assert.equal(request.FromEmailAddress, 'for-softline@example.test');
      assert.deepEqual(request.Destination.ToAddresses, ['manager@example.test']);
      assert.equal(request.Content.Simple.Attachments[0]?.FileName, 'report.xlsx');
      assert.equal(request.Content.Simple.Attachments[0]?.RawContent, bytes.toString('base64'));
      const headers = new Headers(init?.headers);
      assert.match(headers.get('authorization') ?? '', /^AWS4-HMAC-SHA256 Credential=test-id\/20261126\/ru-central1\/ses\/aws4_request/u);
      return new Response(JSON.stringify({ MessageId: 'provider-1' }), { status: 200, headers: { 'content-type': 'application/json' } });
    };
    const transport = new PostboxMailTransport({ accessKeyId: 'test-id', secretAccessKey: 'test-secret', from: 'for-softline@example.test', allowedTo: 'manager@example.test', journalDir: path.join(directory, 'journal'), fetch: fakeFetch, now: () => new Date('2026-11-26T10:00:00Z') });
    const message = { intentId: 'report:one', to: 'manager@example.test', subject: 'Закупки', text: 'См. вложение.', attachments: [{ artifact }] };
    const receipt = await transport.send(message);
    assert.equal(receipt.messageId, 'provider-1');
    assert.deepEqual(await transport.lookup(message.intentId), receipt);
    assert.deepEqual(await transport.send(message), receipt);
    assert.equal(calls, 1);
    await assert.rejects(transport.send({ ...message, intentId: 'wrong-recipient', to: 'other@example.test' }), /MAIL_TO/u);
    assert.equal(calls, 1);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('Postbox leaves ambiguous failure pending and env factory is opt-in', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'forge-postbox-failed-'));
  try {
    assert.ok(createMailTransportFromEnv(directory, {}) instanceof FileMailTransport);
    assert.throws(() => createMailTransportFromEnv(directory, { MAIL_MODE: 'postbox' }), /incomplete/u);
    const configured = createMailTransportFromEnv(directory, { MAIL_MODE: 'postbox', POSTBOX_ACCESS_KEY_ID: 'id', POSTBOX_SECRET_ACCESS_KEY: 'secret', POSTBOX_FROM: 'for-softline@example.test', MAIL_TO: 'manager@example.test' });
    assert.ok(configured instanceof PostboxMailTransport);
    let calls = 0;
    const transport = new PostboxMailTransport({ accessKeyId: 'id', secretAccessKey: 'secret', from: 'for-softline@example.test', allowedTo: 'manager@example.test', journalDir: path.join(directory, 'journal'), fetch: async () => { calls++; throw new Error('sensitive URL and credentials', { cause: { code: 'ENOTFOUND' } }); } });
    const message = { intentId: 'uncertain', to: 'manager@example.test', subject: 'Закупки', text: 'Текст' };
    await assert.rejects(transport.send(message), error => error instanceof UnknownMailOutcomeError && error.diagnostic?.code === 'ENOTFOUND' && !error.message.includes('sensitive'));
    await assert.rejects(transport.send(message), UnknownMailOutcomeError);
    await assert.rejects(transport.lookup(message.intentId), UnknownMailOutcomeError);
    assert.equal(calls, 1);
    const journalName = (await readdir(path.join(directory, 'journal'))).find(name => name.endsWith('.json'));
    assert.ok(journalName);
    const journal = await readFile(path.join(directory, 'journal', journalName), 'utf8');
    assert.match(journal, /ENOTFOUND/u);
    assert.doesNotMatch(journal, /sensitive|secret/u);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('Postbox records definite 4xx rejection with safe provider code and never retries', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'forge-postbox-rejected-'));
  try {
    let calls = 0;
    const transport = new PostboxMailTransport({
      accessKeyId: 'id', secretAccessKey: 'secret', from: 'for-softline@example.test', allowedTo: 'manager@example.test',
      journalDir: path.join(directory, 'journal'),
      fetch: async () => { calls++; return new Response(JSON.stringify({ Code: 'MailFromDomainNotVerifiedException', message: 'sensitive recipient and secret' }), { status: 400, headers: { 'content-type': 'application/json' } }); },
    });
    const message = { intentId: 'rejected', to: 'manager@example.test', subject: 'Закупки', text: 'Текст' };
    await assert.rejects(transport.send(message), error => error instanceof MailRejectedError && error.rejection.httpStatus === 400 && error.rejection.providerCode === 'MailFromDomainNotVerifiedException' && !error.message.includes('sensitive'));
    await assert.rejects(transport.send(message), MailRejectedError);
    await assert.rejects(transport.lookup(message.intentId), MailRejectedError);
    assert.equal(calls, 1);
    const journalName = (await readdir(path.join(directory, 'journal'))).find(name => name.endsWith('.json'));
    assert.ok(journalName);
    const journal = await readFile(path.join(directory, 'journal', journalName), 'utf8');
    assert.match(journal, /"status":"rejected"/u);
    assert.doesNotMatch(journal, /sensitive|recipient and secret/u);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
