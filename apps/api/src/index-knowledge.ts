import { PrismaClient } from '@prisma/client';
import { KnowledgeService } from './knowledge';
import { EmbeddingsService } from './embeddings';
import { VectorStore } from './vector-store';
import type { Db } from './db';

/**
 * 命令行索引入口：不启动 HTTP 服务，直接复用同一套业务服务。
 * 用于首次初始化知识库，或在更换向量模型后重建索引。
 */
async function main() {
  const db = new PrismaClient();
  const embeddings = new EmbeddingsService();
  const vectors = new VectorStore(embeddings);
  const knowledge = new KnowledgeService(db as unknown as Db, embeddings, vectors);
  await db.$connect();
  try {
    await knowledge.ensureDirs();
    const results = await knowledge.indexAllPending();
    if (!results.length) console.log('没有待索引的文档。');
    for (const result of results)
      console.log(`${result.ok ? '✓' : '✗'} ${result.name}${result.detail ? `：${result.detail}` : ''}`);
    const failed = results.filter((result) => !result.ok).length;
    if (failed) process.exitCode = 1;
  } finally {
    await vectors.onModuleDestroy();
    await db.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
