import { createReadStream } from 'node:fs';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { Readable } from 'node:stream';
import { randomUUID } from 'node:crypto';
import type {
  MultipartListing,
  ObjectHead,
  PutOptions,
  UploadedPart,
  VideoObjectStore,
} from './video-object-store';

/**
 * حاوية على القرص المحلي — **للاختبارات وأداة التحقّق المحلية فقط**.
 *
 * تنفّذ العقد نفسه فيعمل عامل الترميز ومشغّل HLS عليها بلا مفاتيح CranL.
 * `presignGet` يعيد رابطاً على خادم ملفات محلي يمرّره المختبِر؛ لا توقيع
 * فيه، ونجاحها لا يُثبت شيئاً عن سلوك CranL الحقيقي.
 */
export class FsVideoStore implements VideoObjectStore {
  readonly isConfigured = true;
  private readonly multipart = new Map<string, { key: string; parts: Map<number, Buffer> }>();
  readonly contentTypes = new Map<string, string>();

  constructor(
    private readonly root: string,
    private readonly publicBaseUrl = 'http://127.0.0.1:0',
  ) {}

  private path(key: string): string {
    if (key.includes('..')) throw new Error('مفتاح غير صالح');
    return join(this.root, ...key.split('/'));
  }

  async ping(): Promise<void> {
    await mkdir(this.root, { recursive: true });
  }

  async createMultipart(key: string): Promise<string> {
    const id = randomUUID();
    this.multipart.set(id, { key, parts: new Map() });
    return id;
  }

  async presignPart(_key: string, uploadId: string, partNumber: number): Promise<string> {
    return `${this.publicBaseUrl}/__parts/${uploadId}/${partNumber}`;
  }

  /** يحاكي وصول جزءٍ رفعه المتصفّح. */
  receivePart(uploadId: string, partNumber: number, body: Buffer): void {
    const upload = this.multipart.get(uploadId);
    if (!upload) throw new Error('NoSuchUpload');
    upload.parts.set(partNumber, body);
  }

  async listParts(_key: string, uploadId: string): Promise<UploadedPart[]> {
    const upload = this.multipart.get(uploadId);
    if (!upload) return [];
    return [...upload.parts.entries()]
      .map(([partNumber, body]) => ({ partNumber, size: body.length, etag: `"${partNumber}"` }))
      .sort((a, b) => a.partNumber - b.partNumber);
  }

  async completeMultipart(key: string, uploadId: string, parts: UploadedPart[]): Promise<void> {
    const upload = this.multipart.get(uploadId);
    if (!upload) throw new Error('NoSuchUpload');
    const body = Buffer.concat(parts.map((part) => upload.parts.get(part.partNumber)!));
    await this.put(key, body, { contentType: 'application/octet-stream' });
    this.multipart.delete(uploadId);
  }

  async abortMultipart(_key: string, uploadId: string): Promise<void> {
    this.multipart.delete(uploadId);
  }

  async listMultipartUploads(prefix: string): Promise<MultipartListing[]> {
    return [...this.multipart.entries()]
      .filter(([, upload]) => upload.key.startsWith(prefix))
      .map(([uploadId, upload]) => ({ key: upload.key, uploadId, initiated: null }));
  }

  async head(key: string): Promise<ObjectHead | null> {
    try {
      const info = await stat(this.path(key));
      return { contentLength: info.size, contentType: this.contentTypes.get(key) ?? null };
    } catch {
      return null;
    }
  }

  async readRange(key: string, start: number, end: number): Promise<Buffer> {
    const body = await readFile(this.path(key));
    return body.subarray(start, end + 1);
  }

  readText(key: string): Promise<string> {
    return readFile(this.path(key), 'utf8');
  }

  async readStream(key: string): Promise<Readable> {
    await stat(this.path(key));
    return createReadStream(this.path(key));
  }

  async put(key: string, body: Buffer | Readable, options: PutOptions): Promise<void> {
    const file = this.path(key);
    await mkdir(dirname(file), { recursive: true });
    const data = Buffer.isBuffer(body) ? body : Buffer.concat(await body.toArray());
    await writeFile(file, data);
    this.contentTypes.set(key, options.contentType);
  }

  async presignGet(key: string, ttlSeconds: number): Promise<string> {
    return `${this.publicBaseUrl}/${key}?ttl=${ttlSeconds}`;
  }

  async presignPut(key: string, contentType: string): Promise<string> {
    return `${this.publicBaseUrl}/__put/${key}?type=${encodeURIComponent(contentType)}`;
  }

  async listChildPrefixes(prefix: string): Promise<string[]> {
    const children = new Set<string>();
    for (const key of await this.keys(prefix)) {
      const rest = key.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash > 0) children.add(`${prefix}${rest.slice(0, slash + 1)}`);
    }
    return [...children];
  }

  async deletePrefix(prefix: string): Promise<number> {
    const files = await this.keys(prefix);
    await rm(this.path(prefix.replace(/\/+$/, '')), { recursive: true, force: true });
    return files.length;
  }

  async prefixSize(prefix: string): Promise<number> {
    let total = 0;
    for (const key of await this.keys(prefix)) total += (await stat(this.path(key))).size;
    return total;
  }

  async keys(prefix: string): Promise<string[]> {
    try {
      const entries = await readdir(this.root, { withFileTypes: true, recursive: true });
      return entries
        .filter((entry) => entry.isFile())
        .map((entry) => relative(this.root, join(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter((key) => key.startsWith(prefix));
    } catch {
      return [];
    }
  }
}
