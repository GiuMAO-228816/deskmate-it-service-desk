import { Controller, Get, Query, Req } from '@nestjs/common';
import { actor, type AuthedRequest } from './auth';
import { Db } from './db';
import { EmbeddingsService } from './embeddings';
import { ModelService } from './model';
import { VectorStore } from './vector-store';

type Check = { key: string; name: string; ok: boolean; detail: string; latencyMs: number };

@Controller('health')
export class HealthController {
  constructor(
    private db: Db,
    private embeddings: EmbeddingsService,
    private vectors: VectorStore,
    private models: ModelService,
  ) {}

  private async timed(
    key: string,
    name: string,
    run: () => Promise<{ ok: boolean; detail: string }>,
  ) {
    const started = Date.now();
    try {
      const result = await run();
      return { key, name, ...result, latencyMs: Date.now() - started } satisfies Check;
    } catch (error) {
      return {
        key,
        name,
        ok: false,
        detail: error instanceof Error ? error.message : '检查失败',
        latencyMs: Date.now() - started,
      } satisfies Check;
    }
  }

  @Get()
  async health(@Req() req: AuthedRequest, @Query('probe') probe?: string) {
    if (actor(req).role === 'EMPLOYEE') {
      const [vector, embedding] = await Promise.all([
        this.vectors.health(),
        this.embeddings.health(),
      ]);
      const ok = vector.ok && embedding.ok;
      return {
        status: ok ? 'ok' : 'degraded',
        checkedAt: new Date().toISOString(),
        services: [
          {
            key: 'ollama',
            name: '知识检索',
            ok,
            detail: ok ? '知识检索可用' : '知识检索暂不可用',
            latencyMs: 0,
          },
        ],
      };
    }
    const services: Check[] = [];
    services.push(
      await this.timed('postgres', 'PostgreSQL', async () => {
        await this.db.$queryRaw`SELECT 1`;
        return { ok: true, detail: '业务数据连接正常' };
      }),
    );
    services.push(
      await this.timed('milvus', 'Milvus', async () => {
        const result = await this.vectors.health();
        return { ok: result.ok, detail: result.detail };
      }),
    );
    services.push(
      await this.timed('ollama', `Ollama · ${this.embeddings.model}`, async () => {
        const result = await this.embeddings.health();
        return { ok: result.ok, detail: result.detail };
      }),
    );

    if (!this.models.configured) {
      services.push({
        key: 'llm',
        name: `DeepSeek · ${this.models.name}`,
        ok: false,
        detail: '未配置 LLM_API_KEY，问答将使用本地知识库模式',
        latencyMs: 0,
      });
    } else if (probe === '1') {
      services.push(
        await this.timed('llm', `DeepSeek · ${this.models.name}`, async () => {
          const response = await fetch(
            `${process.env.LLM_BASE_URL?.replace(/\/$/, '') || 'https://api.deepseek.com'}/chat/completions`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${process.env.LLM_API_KEY}`,
              },
              body: JSON.stringify({
                model: this.models.name,
                messages: [{ role: 'user', content: 'ping' }],
                max_tokens: 1,
              }),
              signal: AbortSignal.timeout(10000),
            },
          );
          if (response.ok) return { ok: true, detail: '对话模型连通' };
          const body = await response.text();
          let message = `HTTP ${response.status}`;
          try {
            message =
              (JSON.parse(body) as { error?: { message?: string } }).error?.message || message;
          } catch {
            /* 保留状态码 */
          }
          return { ok: false, detail: `密钥或接口不可用：${message.slice(0, 80)}` };
        }),
      );
    } else {
      const failure = this.models.recentFailure;
      services.push({
        key: 'llm',
        name: `DeepSeek · ${this.models.name}`,
        ok: !failure,
        detail: failure
          ? `最近一次调用失败，问答已降级为本地知识库模式：${failure.message}`
          : '已配置密钥，未做实时探测',
        latencyMs: 0,
      });
    }

    const degraded = services.some((service) => !service.ok);
    return {
      status: degraded ? 'degraded' : 'ok',
      checkedAt: new Date().toISOString(),
      services,
    };
  }
}
