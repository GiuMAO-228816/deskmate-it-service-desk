import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { DocumentStatus, Prisma } from '@prisma/client';
import type { Actor } from './auth';
import { Db } from './db';
import { EmbeddingsService } from './embeddings';
import { VectorStore, type VectorChunk, type VectorHit } from './vector-store';

export type Citation = {
  documentId: string;
  chunkId: string;
  title: string;
  version: number;
  chunkIndex: number;
  heading: string;
  score: number;
  text: string;
  category: string;
};

type ParsedChunk = { heading: string; text: string };

const MAX_CHARS = Number(process.env.CHUNK_MAX_CHARS || 600);
const OVERLAP = Number(process.env.CHUNK_OVERLAP || 90);

export function chunkText(text: string): ParsedChunk[] {
  const normalized = text.replace(/\r\n/g, '\n').replace(/\t/g, '  ');
  const lines = normalized.split('\n');
  const chunks: ParsedChunk[] = [];
  let heading = '';
  let buffer = '';

  const flush = () => {
    const body = buffer.trim();
    buffer = '';
    if (!body) return;
    if (body.length <= MAX_CHARS) {
      chunks.push({ heading, text: body });
      return;
    }
    let start = 0;
    while (start < body.length) {
      const slice = body.slice(start, start + MAX_CHARS).trim();
      if (slice) chunks.push({ heading, text: slice });
      start += MAX_CHARS - OVERLAP;
    }
  };

  for (const line of lines) {
    const headingMatch = /^#{1,6}\s+(.*)$/.exec(line);
    if (headingMatch) {
      flush();
      heading = headingMatch[1].trim().slice(0, 120);
      continue;
    }
    if (!line.trim()) {
      if (buffer.length >= MAX_CHARS * 0.5) flush();
      continue;
    }
    buffer += `${line}\n`;
    if (buffer.length >= MAX_CHARS) flush();
  }
  flush();
  return chunks;
}

type PdfParser = (buffer: Buffer) => Promise<{ text: string; numpages: number }>;
// pdf-parse 没有官方类型声明，这里显式收窄为实际用到的签名。
const pdfParse = require('pdf-parse') as PdfParser;

@Injectable()
export class KnowledgeService {
  private readonly logger = new Logger(KnowledgeService.name);
  private readonly uploadDir = path.resolve(process.env.UPLOAD_DIR || 'data/uploads');
  private readonly storageDir = path.resolve(process.env.KNOWLEDGE_DIR || 'data/knowledge');
  private readonly minScore = Number(process.env.KNOWLEDGE_MIN_SCORE || 0.42);

  constructor(
    private db: Db,
    private embeddings: EmbeddingsService,
    private vectors: VectorStore,
  ) {}

  async stats(user?: Actor) {
    if (user) {
      const ready = await this.db.knowledgeDocument.count({
        where: {
          status: 'READY',
          activeVersionId: { not: null },
          OR: [
            { departmentScope: null },
            ...(user.department ? [{ departmentScope: user.department }] : []),
          ],
        },
      });
      return { ready, processing: 0, failed: 0, total: ready, lastIndexedAt: null };
    }
    const [stats] = await this.db.$queryRaw<
      {
        ready: number;
        processing: number;
        failed: number;
        total: number;
        lastIndexedAt: Date | null;
      }[]
    >`
      WITH latest AS (
        SELECT DISTINCT ON ("documentId") "documentId", id, status, available
        FROM "KnowledgeVersion" ORDER BY "documentId", version DESC
      )
      SELECT
        COUNT(*) FILTER (WHERE d.status = 'READY')::int AS ready,
        COUNT(*) FILTER (WHERE d."indexingUntil" > NOW() OR (
          v.status = 'READY' AND v.available AND d."activeVersionId" IS DISTINCT FROM v.id
        ))::int AS processing,
        COUNT(*) FILTER (WHERE d.status = 'FAILED' OR v.status = 'FAILED')::int AS failed,
        COUNT(*)::int AS total,
        (SELECT MAX("indexedAt") FROM "KnowledgeVersion" WHERE available) AS "lastIndexedAt"
      FROM "KnowledgeDocument" d LEFT JOIN latest v ON d.id = v."documentId"
    `;
    return stats;
  }

  async list() {
    const documents = await this.db.knowledgeDocument.findMany({
      orderBy: { createdAt: 'desc' },
      include: { versions: { orderBy: { version: 'desc' } }, owner: { select: { name: true } } },
    });
    return documents.map((doc) => ({
      id: doc.id,
      name: doc.name,
      category: doc.category,
      status: doc.status,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      owner: doc.owner.name,
      createdAt: doc.createdAt,
      departmentScope: doc.departmentScope,
      indexing: !!doc.indexingUntil && doc.indexingUntil > new Date(),
      activeVersion: this.versionSummary(
        doc.versions.find((version) => version.id === doc.activeVersionId),
      ),
      latestVersion: this.versionSummary(doc.versions[0]),
    }));
  }

  private versionSummary(version?: {
    id: string;
    version: number;
    status: DocumentStatus;
    indexedAt: Date | null;
    chunkCount: number;
    available: boolean;
    errorSummary: string | null;
    createdAt: Date;
  }) {
    if (!version) return null;
    const { id, status, indexedAt, chunkCount, available, errorSummary, createdAt } = version;
    return {
      id,
      version: version.version,
      status,
      indexedAt,
      chunkCount,
      available,
      errorSummary,
      createdAt,
    };
  }

  async document(documentId: string) {
    const doc = await this.db.knowledgeDocument.findUnique({
      where: { id: documentId },
      select: {
        id: true,
        name: true,
        status: true,
        category: true,
        departmentScope: true,
        activeVersionId: true,
        versions: { orderBy: { version: 'desc' } },
      },
    });
    if (!doc) throw new NotFoundException('文档不存在');
    return { ...doc, versions: doc.versions.map((version) => this.versionSummary(version)) };
  }

  async departments() {
    const users = await this.db.user.findMany({
      where: { status: 'active', department: { not: null } },
      select: { department: true },
      distinct: ['department'],
      orderBy: { department: 'asc' },
    });
    return users.flatMap(({ department }) => (department ? [department] : []));
  }

  private async storeFile(file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('请选择要上传的文档');
    const limit = Number(process.env.MAX_UPLOAD_BYTES || 10 * 1024 * 1024);
    if (!file.size || file.size > limit) throw new BadRequestException('文件为空或超过大小限制');
    const extension = path.extname(file.originalname).toLowerCase();
    if (!['.md', '.txt', '.pdf'].includes(extension))
      throw new BadRequestException('仅支持 PDF、Markdown、TXT');
    await fs.mkdir(this.uploadDir, { recursive: true });
    const filePath = path.join(this.uploadDir, randomUUID() + extension);
    await fs.writeFile(filePath, file.buffer);
    return filePath;
  }

  async saveUpload(
    file: Express.Multer.File,
    ownerId: string,
    category: string,
    departmentScope?: string,
  ) {
    if (departmentScope && !(await this.departments()).includes(departmentScope))
      throw new BadRequestException('所选部门不存在');
    const filePath = await this.storeFile(file);
    const document = await this.db.knowledgeDocument
      .create({
        data: {
          name: file.originalname,
          filePath,
          mimeType: file.mimetype || 'application/octet-stream',
          sizeBytes: file.size,
          category: category || '通用',
          ownerId,
          departmentScope: departmentScope || null,
        },
      })
      .catch(async (error: unknown) => {
        await fs.unlink(filePath).catch(() => undefined);
        throw error;
      });
    return this.indexDocument(document.id, { publish: false });
  }

  async uploadVersion(documentId: string, file: Express.Multer.File) {
    const filePath = await this.storeFile(file);
    try {
      return await this.indexDocument(documentId, { filePath, publish: false });
    } catch (error) {
      await fs.unlink(filePath).catch(() => undefined);
      throw error;
    }
  }

  async indexDocument(documentId: string, options: { filePath?: string; publish?: boolean } = {}) {
    const lease = new Date(Date.now() + 60 * 60 * 1000);
    const { document, version } = await this.db.$transaction(async (tx) => {
      const claimed = await tx.knowledgeDocument.updateMany({
        where: {
          id: documentId,
          OR: [{ indexingUntil: null }, { indexingUntil: { lte: new Date() } }],
        },
        data: { indexingUntil: lease },
      });
      const document = await tx.knowledgeDocument.findUnique({ where: { id: documentId } });
      if (!document) throw new NotFoundException('文档不存在');
      if (!claimed.count) throw new ConflictException('该文档正在构建索引，请稍后再试');
      await tx.knowledgeVersion.updateMany({
        where: { documentId, status: 'PROCESSING' },
        data: { status: 'FAILED', errorSummary: '上次构建未完成，请重试' },
      });
      const last = await tx.knowledgeVersion.findFirst({
        where: { documentId },
        orderBy: { version: 'desc' },
      });
      const version = await tx.knowledgeVersion.create({
        data: {
          documentId,
          version: (last?.version || 0) + 1,
          checksum: '',
          status: 'PROCESSING',
          filePath: options.filePath || document.filePath,
        },
      });
      if (!document.activeVersionId && document.status !== 'DISABLED') {
        await tx.knowledgeDocument.update({
          where: { id: documentId },
          data: { status: 'PROCESSING' },
        });
      }
      return { document, version };
    });
    try {
      const text = await this.parse(version.filePath!);
      const chunks = chunkText(text).filter((chunk) => chunk.text.length >= 30);
      if (!chunks.length) throw new Error('未解析到有效正文，请检查文件内容');
      const vectors = await this.embeddings.embedMany(chunks.map((chunk) => chunk.text));
      const payload: VectorChunk[] = chunks.map((chunk, index) => ({
        id: `${documentId}-v${version.version}-${index}`,
        document_id: documentId,
        version: version.version,
        chunk_index: index,
        category: document.category.slice(0, 60),
        source_name: document.name.slice(0, 250),
        heading: (chunk.heading || '').slice(0, 250),
        text: chunk.text,
        vector: vectors[index],
      }));
      await this.vectors.upsert(payload);
      const checksum = createHash('sha1').update(text).digest('hex');
      await this.db.$transaction(async (tx) => {
        const publish = options.publish !== false && document.status !== 'DISABLED';
        const finished = await tx.knowledgeDocument.updateMany({
          where: { id: documentId, indexingUntil: lease },
          data: {
            indexingUntil: null,
            ...(publish
              ? { status: 'READY', activeVersionId: version.id, filePath: version.filePath! }
              : document.activeVersionId || document.status === 'DISABLED'
                ? {}
                : { status: 'PENDING' }),
          },
        });
        if (!finished.count) throw new ConflictException('本次索引任务已失效，请重试');
        await tx.knowledgeChunkRef.createMany({
          data: payload.map((chunk) => ({
            versionId: version.id,
            milvusId: chunk.id,
            chunkIndex: chunk.chunk_index,
            textHash: createHash('sha1').update(chunk.text).digest('hex'),
            heading: chunk.heading || null,
          })),
        });
        await tx.knowledgeVersion.update({
          where: { id: version.id },
          data: {
            status: DocumentStatus.READY,
            checksum,
            available: true,
            chunkCount: payload.length,
            indexedAt: new Date(),
            errorSummary: null,
          },
        });
      });
      this.logger.log(`索引完成：${document.name} v${version.version}（${payload.length} 个片段）`);
    } catch (error) {
      const message = error instanceof Error ? error.message : '索引失败';
      await this.vectors.removeVersion(documentId, version.version).catch(() => undefined);
      await this.db.$transaction([
        this.db.knowledgeVersion.updateMany({
          where: { id: version.id, status: 'PROCESSING' },
          data: { status: 'FAILED', errorSummary: message.slice(0, 500) },
        }),
        this.db.knowledgeDocument.updateMany({
          where: { id: documentId, indexingUntil: lease },
          data: {
            indexingUntil: null,
            ...(!document.activeVersionId && document.status !== 'DISABLED'
              ? { status: 'FAILED' }
              : {}),
          },
        }),
      ]);
      throw new BadRequestException(`文档索引失败：${message}`);
    }
    return this.document(documentId);
  }

  async toggle(documentId: string, active: boolean) {
    const document = await this.db.knowledgeDocument.findUnique({ where: { id: documentId } });
    if (!document) throw new NotFoundException('文档不存在');
    if (active && !document.activeVersionId)
      throw new BadRequestException('该文档还没有生效版本，请先发布已验证的索引');
    const updated = await this.db.knowledgeDocument.updateMany({
      where: {
        id: documentId,
        OR: [{ indexingUntil: null }, { indexingUntil: { lte: new Date() } }],
      },
      data: { status: active ? 'READY' : 'DISABLED' },
    });
    if (!updated.count) throw new ConflictException('索引正在构建，请稍后再试');
    return this.document(documentId);
  }

  async publish(documentId: string, versionId: string) {
    const version = await this.availableVersion(documentId, versionId);
    const updated = await this.db.knowledgeDocument.updateMany({
      where: {
        id: documentId,
        OR: [{ indexingUntil: null }, { indexingUntil: { lte: new Date() } }],
      },
      data: {
        status: 'READY',
        activeVersionId: versionId,
        filePath: version.filePath || undefined,
      },
    });
    if (!updated.count) throw new ConflictException('索引正在构建，请稍后再试');
    return this.document(documentId);
  }

  private async availableVersion(documentId: string, versionId: string) {
    const version = await this.db.knowledgeVersion.findFirst({
      where: { id: versionId, documentId, status: 'READY', available: true },
      include: { document: { select: { name: true } } },
    });
    if (!version) throw new NotFoundException('该版本无可用索引');
    return version;
  }

  async chunks(documentId: string, versionId: string, offset: number) {
    const version = await this.availableVersion(documentId, versionId);
    const refs = await this.db.knowledgeChunkRef.findMany({
      where: { versionId },
      orderBy: { chunkIndex: 'asc' },
      skip: offset,
      take: 10,
    });
    const hits = new Map(
      (await this.vectors.queryByIds(refs.map((ref) => ref.milvusId))).map((hit) => [hit.id, hit]),
    );
    return {
      total: version.chunkCount,
      items: refs.map((ref) => ({
        index: ref.chunkIndex + 1,
        heading: ref.heading,
        text: hits.get(ref.milvusId)?.text || null,
      })),
    };
  }

  async remove(documentId: string) {
    const document = await this.db.knowledgeDocument.findUnique({
      where: { id: documentId },
      include: { versions: { select: { filePath: true } } },
    });
    if (!document) throw new NotFoundException('文档不存在');
    const deleted = await this.db.knowledgeDocument.deleteMany({
      where: {
        id: documentId,
        OR: [{ indexingUntil: null }, { indexingUntil: { lte: new Date() } }],
      },
    });
    if (!deleted.count) throw new ConflictException('索引正在构建，请稍后再试');
    await this.vectors
      .removeDocument(documentId)
      .catch(() => this.logger.warn(`待清理的向量文档：${documentId}`));
    const files = new Set([
      document.filePath,
      ...document.versions.flatMap(({ filePath }) => (filePath ? [filePath] : [])),
    ]);
    await Promise.all(
      [...files]
        .filter((file) => path.dirname(file) === this.uploadDir)
        .map((file) => fs.unlink(file).catch(() => undefined)),
    );
    return { ok: true };
  }

  async search(query: string, limit = 8, user?: Actor): Promise<Citation[]> {
    return this.searchActive(query, limit, {
      OR: [
        { departmentScope: null },
        ...(user?.department ? [{ departmentScope: user.department }] : []),
      ],
    });
  }

  async testSearch(
    query: string,
    documentId?: string,
    versionId?: string,
    department?: string,
  ): Promise<Citation[]> {
    if (documentId && versionId) {
      const version = await this.availableVersion(documentId, versionId);
      const hits = await this.vectors.search(
        await this.embeddings.embed(query),
        8,
        this.vectorFilter(documentId, version.version),
      );
      return hits.map((hit) => this.citation(hit, version.document.name));
    }
    return this.searchActive(
      query,
      8,
      {
        OR: [{ departmentScope: null }, ...(department ? [{ departmentScope: department }] : [])],
      },
      false,
    );
  }

  private vectorFilter(documentId: string, version: number) {
    return `(document_id == ${JSON.stringify(documentId)} and version == ${version})`;
  }

  private citation(hit: VectorHit, title: string): Citation {
    return {
      documentId: hit.document_id,
      chunkId: hit.id,
      title,
      version: hit.version,
      chunkIndex: hit.chunk_index + 1,
      heading: hit.heading || '',
      score: Number(hit.score.toFixed(4)),
      text: hit.text,
      category: hit.category,
    };
  }

  private async searchActive(
    query: string,
    limit: number,
    scope: Prisma.KnowledgeDocumentWhereInput,
    applyThreshold = true,
  ) {
    const where: Prisma.KnowledgeDocumentWhereInput = {
      ...scope,
      status: 'READY',
      activeVersionId: { not: null },
    };
    const documents = await this.db.knowledgeDocument.findMany({
      where,
      select: { id: true, name: true, activeVersionId: true },
    });
    if (!documents.length) return [];
    const versions = await this.db.knowledgeVersion.findMany({
      where: {
        id: { in: documents.flatMap((doc) => (doc.activeVersionId ? [doc.activeVersionId] : [])) },
        available: true,
      },
      select: { id: true, documentId: true, version: true },
    });
    if (!versions.length) return [];
    const vector = await this.embeddings.embed(query);
    const hits: VectorHit[] = [];
    for (let index = 0; index < versions.length; index += 50) {
      const filter = versions
        .slice(index, index + 50)
        .map((version) => this.vectorFilter(version.documentId, version.version))
        .join(' or ');
      hits.push(...(await this.vectors.search(vector, limit, filter)));
    }
    const current = await this.db.knowledgeDocument.findMany({
      where: { ...where, id: { in: [...new Set(hits.map((hit) => hit.document_id))] } },
      select: { id: true, name: true, activeVersionId: true },
    });
    const byId = new Map(current.map((doc) => [doc.id, doc]));
    const versionIds = new Map(
      versions.map((version) => [`${version.documentId}:${version.version}`, version.id]),
    );
    return hits
      .sort((a, b) => b.score - a.score)
      .flatMap((hit) => {
        const doc = byId.get(hit.document_id);
        const active = versionIds.get(`${hit.document_id}:${hit.version}`);
        if (
          !doc ||
          !active ||
          active !== doc.activeVersionId ||
          (applyThreshold && hit.score < this.minScore)
        )
          return [];
        return [this.citation(hit, doc.name)];
      })
      .slice(0, limit);
  }

  async indexAllPending() {
    const documents = await this.db.knowledgeDocument.findMany({
      where: {
        status: { in: [DocumentStatus.PENDING, DocumentStatus.FAILED] },
        versions: { none: { status: 'READY', available: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    const results: { name: string; ok: boolean; detail?: string }[] = [];
    for (const doc of documents) {
      try {
        await this.indexDocument(doc.id);
        results.push({ name: doc.name, ok: true });
      } catch (error) {
        results.push({
          name: doc.name,
          ok: false,
          detail: error instanceof Error ? error.message : '索引失败',
        });
      }
    }
    return results;
  }

  private async parse(filePath: string) {
    const extension = path.extname(filePath).toLowerCase();
    const buffer = await fs.readFile(filePath);
    if (extension === '.pdf') {
      const parsed = await pdfParse(buffer);
      return parsed.text;
    }
    return buffer.toString('utf8');
  }

  ensureDirs() {
    return fs.mkdir(this.storageDir, { recursive: true });
  }
}
