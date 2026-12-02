import { BadGatewayException, Injectable } from '@nestjs/common';

type OllamaEmbedResponse = { embeddings?: number[][]; embedding?: number[] };

/**
 * Ollama 向量服务。文档片段与用户查询必须使用同一个模型、同一维度，
 * 否则 Milvus 集合无法比较相似度。
 */
@Injectable()
export class EmbeddingsService {
  readonly model = process.env.EMBEDDING_MODEL || 'bge-m3';
  readonly dimension = Number(process.env.EMBEDDING_DIMENSION || 1024);
  private readonly base = (process.env.EMBEDDING_BASE_URL || 'http://localhost:11441').replace(
    /\/$/,
    '',
  );

  async embedMany(texts: string[]): Promise<number[][]> {
    if (!texts.length) return [];
    const output: number[][] = [];
    for (let i = 0; i < texts.length; i += 16) {
      const batch = texts.slice(i, i + 16);
      const vectors = await this.request(batch);
      if (vectors.length !== batch.length)
        throw new BadGatewayException('向量服务返回数量与输入不一致');
      output.push(...vectors);
    }
    return output;
  }

  async embed(text: string): Promise<number[]> {
    const [vector] = await this.embedMany([text]);
    return vector;
  }

  private async request(batch: string[]): Promise<number[][]> {
    let response: Response;
    try {
      response = await fetch(`${this.base}/api/embed`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model: this.model, input: batch }),
        signal: AbortSignal.timeout(120000),
      });
    } catch {
      throw new BadGatewayException(
        `嵌入服务不可用（${this.base}），请确认 Ollama 已启动并已拉取 ${this.model}`,
      );
    }
    if (!response.ok)
      throw new BadGatewayException(`嵌入服务返回 ${response.status}，请检查 Ollama 日志`);
    const data = (await response.json()) as OllamaEmbedResponse;
    const vectors = data.embeddings || (data.embedding ? [data.embedding] : []);
    for (const vector of vectors) {
      if (!Array.isArray(vector) || vector.length !== this.dimension)
        throw new BadGatewayException(
          `向量维度与配置不一致：期望 ${this.dimension}，实际 ${vector?.length ?? 0}`,
        );
    }
    return vectors;
  }

  async health() {
    try {
      const response = await fetch(`${this.base}/api/tags`, { signal: AbortSignal.timeout(4000) });
      if (!response.ok) return { ok: false, detail: `HTTP ${response.status}` };
      const data = (await response.json()) as { models?: { name: string }[] };
      const found = data.models?.some((m) => m.name.startsWith(this.model));
      return {
        ok: !!found,
        detail: found ? `${this.model} 已就绪` : `未找到 ${this.model}，请执行模型拉取`,
      };
    } catch {
      return { ok: false, detail: '无法连接 Ollama' };
    }
  }
}
