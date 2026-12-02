import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConsistencyLevelEnum, DataType, MilvusClient } from '@zilliz/milvus2-sdk-node';
import { EmbeddingsService } from './embeddings';

export type VectorChunk = {
  id: string;
  document_id: string;
  version: number;
  chunk_index: number;
  category: string;
  source_name: string;
  heading: string;
  text: string;
  vector: number[];
};

export type VectorHit = {
  id: string;
  document_id: string;
  version: number;
  chunk_index: number;
  category: string;
  source_name: string;
  heading: string;
  text: string;
  score: number;
};

/** Milvus 集合的读写封装：只保存切片与向量，业务状态仍以 PostgreSQL 为准。 */
@Injectable()
export class VectorStore implements OnModuleDestroy {
  readonly collection = process.env.MILVUS_COLLECTION || 'deskmate_knowledge_v1';
  private connection?: MilvusClient;
  private ready?: Promise<void>;

  constructor(private embeddings: EmbeddingsService) {}

  private get client() {
    if (!this.connection) {
      this.connection = new MilvusClient({
        address: (process.env.MILVUS_ADDRESS || '127.0.0.1:19541').replace(
          /^localhost:/,
          '127.0.0.1:',
        ),
        token: process.env.MILVUS_TOKEN || undefined,
        timeout: 15000,
        maxRetries: 1,
      });
      void this.connection.connectPromise.catch(() => undefined);
    }
    return this.connection;
  }

  private check(status: { error_code?: string | number; reason?: string; code?: number }) {
    const failed =
      (status.error_code !== undefined &&
        String(status.error_code) !== 'Success' &&
        String(status.error_code) !== '0') ||
      (status.code !== undefined && status.code !== 0);
    if (failed) throw new Error(`Milvus 操作失败：${status.reason || status.error_code}`);
  }

  async ensureCollection() {
    if (!this.ready)
      this.ready = this.initialize().catch(async (error) => {
        this.ready = undefined;
        await this.connection?.closeConnection().catch(() => undefined);
        this.connection = undefined;
        throw error;
      });
    return this.ready;
  }

  private async initialize() {
    const exists = await this.client.hasCollection({ collection_name: this.collection });
    this.check(exists.status);
    if (!exists.value) {
      this.check(
        await this.client.createCollection({
          collection_name: this.collection,
          consistency_level: 'Strong',
          fields: [
            { name: 'id', data_type: DataType.VarChar, is_primary_key: true, max_length: 256 },
            { name: 'document_id', data_type: DataType.VarChar, max_length: 128 },
            { name: 'version', data_type: DataType.Int64 },
            { name: 'chunk_index', data_type: DataType.Int64 },
            { name: 'category', data_type: DataType.VarChar, max_length: 64 },
            { name: 'source_name', data_type: DataType.VarChar, max_length: 256 },
            { name: 'heading', data_type: DataType.VarChar, max_length: 256 },
            { name: 'text', data_type: DataType.VarChar, max_length: 8192 },
            { name: 'vector', data_type: DataType.FloatVector, dim: this.embeddings.dimension },
          ],
        }),
      );
    }
    const schema = await this.client.describeCollection({ collection_name: this.collection });
    this.check(schema.status);
    const field = schema.schema.fields.find((item) => item.name === 'vector');
    const dim = field?.type_params.find((item) => item.key === 'dim')?.value;
    if (Number(dim) !== this.embeddings.dimension)
      throw new Error(
        `Milvus 集合向量维度为 ${dim}，与当前模型维度 ${this.embeddings.dimension} 不一致，请更换 MILVUS_COLLECTION 后重建索引`,
      );
    this.check(
      await this.client.createIndex({
        collection_name: this.collection,
        field_name: 'vector',
        index_type: 'AUTOINDEX',
        metric_type: 'COSINE',
      }),
    );
    this.check(await this.client.loadCollectionSync({ collection_name: this.collection }));
  }

  async upsert(chunks: VectorChunk[]) {
    await this.ensureCollection();
    if (!chunks.length) return;
    this.check(
      (await this.client.upsert({ collection_name: this.collection, data: chunks })).status,
    );
  }

  async removeVersion(documentId: string, version: number) {
    await this.ensureCollection();
    const filter = `document_id == ${JSON.stringify(documentId)} and version == ${version}`;
    this.check(
      (await this.client.deleteEntities({ collection_name: this.collection, expr: filter })).status,
    );
  }

  async removeDocument(documentId: string) {
    await this.ensureCollection();
    const filter = `document_id == ${JSON.stringify(documentId)}`;
    this.check(
      (await this.client.deleteEntities({ collection_name: this.collection, expr: filter })).status,
    );
  }

  async search(vector: number[], limit = 12, filter?: string): Promise<VectorHit[]> {
    await this.ensureCollection();
    const result = await this.client.search({
      collection_name: this.collection,
      data: [vector],
      anns_field: 'vector',
      filter,
      limit,
      metric_type: 'COSINE',
      consistency_level: ConsistencyLevelEnum.Strong,
      output_fields: [
        'id',
        'document_id',
        'version',
        'chunk_index',
        'category',
        'source_name',
        'heading',
        'text',
      ],
    });
    this.check(result.status);
    // Milvus 会把 Int64 字段序列化为字符串，这里统一转成数字，避免下游类型判断出错。
    return (result.results || []).map((hit) => this.normalize(hit as unknown as VectorHit));
  }

  private normalize(hit: VectorHit): VectorHit {
    return {
      ...hit,
      version: Number(hit.version),
      chunk_index: Number(hit.chunk_index),
      score: Number(hit.score),
    };
  }

  async queryByIds(ids: string[]): Promise<VectorHit[]> {
    await this.ensureCollection();
    const unique = [...new Set(ids.filter(Boolean))];
    if (!unique.length) return [];
    const result = await this.client.query({
      collection_name: this.collection,
      filter: `id in [${unique.map((id) => JSON.stringify(id)).join(', ')}]`,
      output_fields: [
        'id',
        'document_id',
        'version',
        'chunk_index',
        'category',
        'source_name',
        'heading',
        'text',
      ],
      limit: unique.length,
      consistency_level: ConsistencyLevelEnum.Strong,
    });
    this.check(result.status);
    return ((result.data || []) as unknown as VectorHit[]).map((hit) => this.normalize(hit));
  }

  async health() {
    try {
      await this.ensureCollection();
      return { ok: true, detail: `集合 ${this.collection} 可用` };
    } catch (error) {
      return { ok: false, detail: error instanceof Error ? error.message : '无法连接 Milvus' };
    }
  }

  async onModuleDestroy() {
    await this.connection?.closeConnection().catch(() => undefined);
  }
}
