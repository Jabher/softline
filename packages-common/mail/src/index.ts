import { createHash, createHmac, randomUUID } from 'node:crypto';
import { link, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import type { Artifact, Offer, Procurement } from '@forge/domain';

export type MailMessage = { intentId: string; to: string; subject: string; text: string; attachments?: { artifact: Artifact }[] };
export type MailReceipt = { intentId: string; status: 'filed' | 'accepted'; location: string; messageId: string | null };
export interface MailTransport { send(message: MailMessage): Promise<MailReceipt>; lookup(intentId: string): Promise<MailReceipt | null> }

const diagnosticSchema = z.object({ phase: z.enum(['network', 'http', 'response', 'journal']), code: z.string().nullable(), httpStatus: z.number().int().nullable() });
type SafeDiagnostic = z.infer<typeof diagnosticSchema>;
const rejectionSchema = z.object({ httpStatus: z.number().int(), providerCode: z.string().nullable() });
type Rejection = z.infer<typeof rejectionSchema>;
const journalSchema = z.object({
  fingerprint: z.string(), status: z.enum(['pending', 'sent', 'rejected']),
  receipt: z.object({ intentId: z.string(), status: z.enum(['filed', 'accepted']), location: z.string(), messageId: z.string().nullable() }).nullable(),
  diagnostic: diagnosticSchema.nullable().optional(), rejection: rejectionSchema.nullable().optional(),
});
type Journal = z.infer<typeof journalSchema>;

export class UnknownMailOutcomeError extends Error {
  constructor(intentId: string, readonly diagnostic: SafeDiagnostic | null = null) {
    super(`Mail outcome is unknown for intent ${intentId}${diagnostic ? ` (${diagnostic.phase}${diagnostic.httpStatus === null ? '' : ` HTTP ${diagnostic.httpStatus}`}${diagnostic.code === null ? '' : ` ${diagnostic.code}`})` : ''}; inspect the journal before retrying`);
  }
}

export class MailRejectedError extends Error {
  constructor(intentId: string, readonly rejection: Rejection) {
    super(`Mail intent ${intentId} was rejected: HTTP ${rejection.httpStatus}${rejection.providerCode === null ? '' : ` ${rejection.providerCode}`}`);
  }
}

function safeCode(value: unknown): string | null {
  if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]{0,79}$/u.test(value)) return null;
  return value;
}

function errorCode(error: unknown): string | null {
  if (!(error instanceof Error)) return null;
  if ('cause' in error && error.cause !== null && typeof error.cause === 'object' && 'code' in error.cause) {
    const nested = safeCode(error.cause.code);
    if (nested !== null) return nested;
  }
  if ('code' in error) {
    const own = safeCode(error.code);
    if (own !== null) return own;
  }
  return safeCode(error.name);
}

function intentKey(intentId: string): string {
  if (!intentId.trim()) throw new Error('Mail intent ID is required');
  return createHash('sha256').update(intentId).digest('hex');
}

function fingerprint(message: MailMessage): string {
  return createHash('sha256').update(JSON.stringify({
    intentId: message.intentId, to: message.to, subject: message.subject, text: message.text,
    attachments: message.attachments?.map(({ artifact }) => ({ filename: artifact.filename, sha256: artifact.sha256, mediaType: artifact.mediaType })) ?? [],
  })).digest('hex');
}

async function atomicWrite(target: string, content: string | Uint8Array): Promise<void> {
  const temporary = `${target}.${randomUUID()}.tmp`;
  try { await writeFile(temporary, content, { flag: 'wx' }); await rename(temporary, target); }
  finally { await rm(temporary, { force: true }); }
}

async function readJournal(filename: string): Promise<Journal> {
  const raw: unknown = JSON.parse(await readFile(filename, 'utf8'));
  return journalSchema.parse(raw);
}

async function existingJournal(filename: string): Promise<Journal | null> {
  try { return await readJournal(filename); }
  catch (error) { if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null; throw error; }
}

async function claim(filename: string, value: Journal): Promise<boolean> {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value), { flag: 'wx' });
    try { await link(temporary, filename); return true; }
    catch (error) { if (error instanceof Error && 'code' in error && error.code === 'EEXIST') return false; throw error; }
  } finally { await rm(temporary, { force: true }); }
}

async function attachments(message: MailMessage): Promise<{ filename: string; content: Buffer; contentType: string }[]> {
  const result: { filename: string; content: Buffer; contentType: string }[] = [];
  for (const { artifact } of message.attachments ?? []) {
    const content = await readFile(artifact.path);
    if (createHash('sha256').update(content).digest('hex') !== artifact.sha256) throw new Error(`Attachment hash mismatch: ${artifact.id}`);
    result.push({ filename: artifact.filename, content, contentType: artifact.mediaType });
  }
  return result;
}

function validate(message: MailMessage): void {
  intentKey(message.intentId);
  if (!message.to.trim() || !message.subject.trim() || !message.text.trim()) throw new Error('Recipient, subject and text are required');
}

export class FileMailTransport implements MailTransport {
  constructor(private readonly outboxDir: string, private readonly from = 'Softline Forge <forge@example.invalid>') {}

  async lookup(intentId: string): Promise<MailReceipt | null> {
    const key = intentKey(intentId);
    const journal = path.join(this.outboxDir, `${key}.json`);
    const previous = await existingJournal(journal);
    if (previous === null) return null;
    if (previous.status === 'sent' && previous.receipt) return previous.receipt;
    const eml = path.join(this.outboxDir, `${key}.eml`);
    try {
      await stat(eml);
      const receipt: MailReceipt = { intentId, status: 'filed', location: eml, messageId: null };
      await atomicWrite(journal, JSON.stringify({ fingerprint: previous.fingerprint, status: 'sent', receipt } satisfies Journal));
      return receipt;
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') throw new UnknownMailOutcomeError(intentId);
      throw error;
    }
  }

  async send(message: MailMessage): Promise<MailReceipt> {
    validate(message);
    await mkdir(this.outboxDir, { recursive: true });
    const key = intentKey(message.intentId);
    const journal = path.join(this.outboxDir, `${key}.json`);
    const eml = path.join(this.outboxDir, `${key}.eml`);
    const hash = fingerprint(message);
    const fresh = await claim(journal, { fingerprint: hash, status: 'pending', receipt: null });
    if (!fresh) {
      const previous = await readJournal(journal);
      if (previous.fingerprint !== hash) throw new Error(`Mail intent ${message.intentId} was reused with different content`);
      if (previous.status === 'sent' && previous.receipt) return previous.receipt;
      try {
        await stat(eml);
        const receipt: MailReceipt = { intentId: message.intentId, status: 'filed', location: eml, messageId: null };
        await atomicWrite(journal, JSON.stringify({ fingerprint: hash, status: 'sent', receipt } satisfies Journal));
        return receipt;
      } catch (error) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') throw new UnknownMailOutcomeError(message.intentId);
        throw error;
      }
    }
    const mime = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'unix' });
    const info = await mime.sendMail({ from: this.from, to: message.to, subject: message.subject, text: message.text, attachments: await attachments(message) });
    if (!Buffer.isBuffer(info.message)) throw new Error('MIME generation did not produce a buffer');
    await atomicWrite(eml, info.message);
    const receipt: MailReceipt = { intentId: message.intentId, status: 'filed', location: eml, messageId: info.messageId ?? null };
    await atomicWrite(journal, JSON.stringify({ fingerprint: hash, status: 'sent', receipt } satisfies Journal));
    return receipt;
  }
}

export type SmtpConfiguration = { host: string; port: number; secure: boolean; username: string; password: string; from: string; allowedTo: string; journalDir: string };

export class SmtpMailTransport implements MailTransport {
  constructor(private readonly config: SmtpConfiguration) {
    if (!config.host || !config.from || !config.username || !config.password || !z.email().safeParse(config.allowedTo).success || !Number.isInteger(config.port) || config.port <= 0) throw new Error('Explicit SMTP host, port, credentials, sender and recipient are required');
  }

  async lookup(intentId: string): Promise<MailReceipt | null> {
    const previous = await existingJournal(path.join(this.config.journalDir, `${intentKey(intentId)}.json`));
    if (previous === null) return null;
    if (previous.status === 'sent' && previous.receipt) return previous.receipt;
    if (previous.status === 'rejected' && previous.rejection) throw new MailRejectedError(intentId, previous.rejection);
    throw new UnknownMailOutcomeError(intentId, previous.diagnostic ?? null);
  }

  async send(message: MailMessage): Promise<MailReceipt> {
    validate(message);
    if (message.to.trim().toLowerCase() !== this.config.allowedTo.trim().toLowerCase()) throw new Error('Recipient differs from configured MAIL_TO');
    await mkdir(this.config.journalDir, { recursive: true });
    const journal = path.join(this.config.journalDir, `${intentKey(message.intentId)}.json`);
    const hash = fingerprint(message);
    const fresh = await claim(journal, { fingerprint: hash, status: 'pending', receipt: null });
    if (!fresh) {
      const previous = await readJournal(journal);
      if (previous.fingerprint !== hash) throw new Error(`Mail intent ${message.intentId} was reused with different content`);
      if (previous.status === 'sent' && previous.receipt) return previous.receipt;
      throw new UnknownMailOutcomeError(message.intentId);
    }
    const transport = nodemailer.createTransport({ host: this.config.host, port: this.config.port, secure: this.config.secure, auth: { user: this.config.username, pass: this.config.password } });
    try {
      const info = await transport.sendMail({ from: this.config.from, to: message.to, subject: message.subject, text: message.text, attachments: await attachments(message) });
      const receipt: MailReceipt = { intentId: message.intentId, status: 'accepted', location: this.config.host, messageId: info.messageId ?? null };
      await atomicWrite(journal, JSON.stringify({ fingerprint: hash, status: 'sent', receipt } satisfies Journal));
      return receipt;
    } catch (error) {
      if (error instanceof UnknownMailOutcomeError) throw error;
      const diagnostic: SafeDiagnostic = { phase: 'network', code: errorCode(error), httpStatus: null };
      try {
        await atomicWrite(journal, JSON.stringify({ fingerprint: hash, status: 'pending', receipt: null, diagnostic } satisfies Journal));
      } catch (journalError) {
        throw new UnknownMailOutcomeError(message.intentId, { phase: 'journal', code: errorCode(journalError), httpStatus: null });
      }
      throw new UnknownMailOutcomeError(message.intentId, diagnostic);
    } finally { transport.close(); }
  }
}

export type PostboxConfiguration = {
  accessKeyId: string; secretAccessKey: string; from: string; allowedTo: string; journalDir: string;
  fetch?: typeof globalThis.fetch; now?: () => Date;
};

const postboxEndpoint = 'https://postbox.cloud.yandex.net/v2/email/outbound-emails';
const digest = (value: string): string => createHash('sha256').update(value).digest('hex');
const sign = (key: string | Buffer, value: string): Buffer => createHmac('sha256', key).update(value).digest();

export class PostboxMailTransport implements MailTransport {
  constructor(private readonly config: PostboxConfiguration) {
    if (!config.accessKeyId || !config.secretAccessKey || !z.email().safeParse(config.from).success || !z.email().safeParse(config.allowedTo).success) throw new Error('Postbox configuration is incomplete');
  }

  async lookup(intentId: string): Promise<MailReceipt | null> {
    const previous = await existingJournal(path.join(this.config.journalDir, `${intentKey(intentId)}.json`));
    if (previous === null) return null;
    if (previous.status === 'sent' && previous.receipt) return previous.receipt;
    if (previous.status === 'rejected' && previous.rejection) throw new MailRejectedError(intentId, previous.rejection);
    throw new UnknownMailOutcomeError(intentId, previous.diagnostic ?? null);
  }

  private async unknown(journal: string, hash: string, intentId: string, diagnostic: SafeDiagnostic): Promise<never> {
    try {
      await atomicWrite(journal, JSON.stringify({ fingerprint: hash, status: 'pending', receipt: null, diagnostic } satisfies Journal));
      throw new UnknownMailOutcomeError(intentId, diagnostic);
    } catch (error) {
      if (error instanceof UnknownMailOutcomeError) throw error;
      throw new UnknownMailOutcomeError(intentId, { phase: 'journal', code: errorCode(error), httpStatus: diagnostic.httpStatus });
    }
  }

  async send(message: MailMessage): Promise<MailReceipt> {
    validate(message);
    if (message.to.trim().toLowerCase() !== this.config.allowedTo.trim().toLowerCase()) throw new Error('Recipient differs from configured MAIL_TO');
    await mkdir(this.config.journalDir, { recursive: true });
    const journal = path.join(this.config.journalDir, `${intentKey(message.intentId)}.json`);
    const hash = fingerprint(message);
    const fresh = await claim(journal, { fingerprint: hash, status: 'pending', receipt: null });
    if (!fresh) {
      const previous = await readJournal(journal);
      if (previous.fingerprint !== hash) throw new Error(`Mail intent ${message.intentId} was reused with different content`);
      if (previous.status === 'sent' && previous.receipt) return previous.receipt;
      if (previous.status === 'rejected' && previous.rejection) throw new MailRejectedError(message.intentId, previous.rejection);
      throw new UnknownMailOutcomeError(message.intentId, previous.diagnostic ?? null);
    }
    // Claim precedes the network call; every ambiguous failure stays pending for human reconciliation.
    const verified = await attachments(message);
    const body = JSON.stringify({
      FromEmailAddress: this.config.from,
      Destination: { ToAddresses: [message.to] },
      Content: { Simple: {
        Subject: { Data: message.subject, Charset: 'UTF-8' },
        Body: { Text: { Data: message.text, Charset: 'UTF-8' } },
        Attachments: verified.map(attachment => ({ FileName: attachment.filename, RawContent: attachment.content.toString('base64'), ContentType: attachment.contentType, ContentDisposition: 'ATTACHMENT', ContentTransferEncoding: 'base64' })),
      } },
    });
    const timestamp = (this.config.now?.() ?? new Date()).toISOString().replace(/[:-]|\.\d{3}/gu, '');
    const day = timestamp.slice(0, 8);
    const scope = `${day}/ru-central1/ses/aws4_request`;
    const headers = 'content-type;host;x-amz-date';
    const canonical = `POST\n/v2/email/outbound-emails\n\ncontent-type:application/json\nhost:postbox.cloud.yandex.net\nx-amz-date:${timestamp}\n\n${headers}\n${digest(body)}`;
    const signingKey = sign(sign(sign(sign(`AWS4${this.config.secretAccessKey}`, day), 'ru-central1'), 'ses'), 'aws4_request');
    const signature = sign(signingKey, `AWS4-HMAC-SHA256\n${timestamp}\n${scope}\n${digest(canonical)}`).toString('hex');
    let response: Response;
    try {
      response = await (this.config.fetch ?? globalThis.fetch)(postboxEndpoint, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), body,
        headers: {
          'content-type': 'application/json', 'x-amz-date': timestamp,
          authorization: `AWS4-HMAC-SHA256 Credential=${this.config.accessKeyId}/${scope}, SignedHeaders=${headers}, Signature=${signature}`,
        },
      });
    } catch (error) {
      return this.unknown(journal, hash, message.intentId, { phase: 'network', code: errorCode(error), httpStatus: null });
    }
    if (response.status >= 400 && response.status < 500) {
      let providerCode: string | null = null;
      try {
        const body: unknown = await response.json();
        const parsed = z.object({ Code: z.string() }).safeParse(body);
        if (parsed.success) providerCode = safeCode(parsed.data.Code);
      } catch { await response.body?.cancel().catch(() => {}); }
      const rejection: Rejection = { httpStatus: response.status, providerCode };
      try { await atomicWrite(journal, JSON.stringify({ fingerprint: hash, status: 'rejected', receipt: null, rejection } satisfies Journal)); }
      catch (error) { throw new UnknownMailOutcomeError(message.intentId, { phase: 'journal', code: errorCode(error), httpStatus: response.status }); }
      throw new MailRejectedError(message.intentId, rejection);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return this.unknown(journal, hash, message.intentId, { phase: 'http', code: `HTTP_${response.status}`, httpStatus: response.status });
    }
    let messageId: string;
    try {
      const body: unknown = await response.json();
      messageId = z.object({ MessageId: z.string().min(1) }).parse(body).MessageId;
    } catch (error) {
      return this.unknown(journal, hash, message.intentId, { phase: 'response', code: errorCode(error), httpStatus: response.status });
    }
    const receipt: MailReceipt = { intentId: message.intentId, status: 'accepted', location: 'postbox', messageId };
    try { await atomicWrite(journal, JSON.stringify({ fingerprint: hash, status: 'sent', receipt } satisfies Journal)); }
    catch (error) { throw new UnknownMailOutcomeError(message.intentId, { phase: 'journal', code: errorCode(error), httpStatus: response.status }); }
    return receipt;
  }
}

export function createMailTransportFromEnv(rootDir: string, env: NodeJS.ProcessEnv = process.env): MailTransport {
  const mode = env.MAIL_MODE?.trim() || 'file';
  const journalDir = path.join(rootDir, 'mail-journal');
  if (mode === 'file') return new FileMailTransport(path.join(rootDir, 'outbox'), env.MAIL_FROM || undefined);
  if (mode === 'postbox') return new PostboxMailTransport({
    accessKeyId: env.POSTBOX_ACCESS_KEY_ID ?? '', secretAccessKey: env.POSTBOX_SECRET_ACCESS_KEY ?? '',
    from: env.POSTBOX_FROM ?? '', allowedTo: env.MAIL_TO ?? '', journalDir,
  });
  if (mode === 'smtp') return new SmtpMailTransport({
    host: env.MAIL_SMTP_HOST ?? '', port: Number(env.MAIL_SMTP_PORT ?? ''), secure: env.MAIL_SMTP_SECURE === 'true',
    username: env.MAIL_SMTP_USER ?? '', password: env.MAIL_SMTP_PASSWORD ?? '', from: env.MAIL_FROM ?? '', allowedTo: env.MAIL_TO ?? '', journalDir,
  });
  throw new Error(`Unsupported MAIL_MODE: ${mode}`);
}

export function digestMessage(intentId: string, to: string, artifact: Artifact, reportId: string): MailMessage {
  return { intentId, to, subject: `Обзор закупок ${reportId}`, text: `Обзор собранных закупок: ${reportId}.\nФайл: ${artifact.filename}.\nПокрытие и происхождение указаны на листе «Источники».`, attachments: [{ artifact }] };
}

export function opportunityMessage(intentId: string, to: string, procurement: Procurement, offer: Offer, artifact: Artifact): MailMessage {
  return {
    intentId, to, subject: `Возможность КП: ${procurement.externalId}`,
    text: `Закупка: ${procurement.title}\nID: ${procurement.id}\nURL: ${procurement.url}\nПочему: ${offer.reasons.join('; ') || 'Подобран комплект по подтверждённым требованиям'}\nСтатус комплекта: ${offer.status}.\nПроверьте цены, НДС, сроки, лицензии и весь лот перед отправкой заказчику.\nФайл КП: ${artifact.filename}.`,
    attachments: [{ artifact }],
  };
}
