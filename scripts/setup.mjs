import { copyFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';

const apiDir = resolve('apps/api');
const envPath = resolve(apiDir, '.env');
const examplePath = resolve(apiDir, '.env.example');

if (!existsSync(envPath)) {
  copyFileSync(examplePath, envPath);
  console.log('已从 .env.example 生成 apps/api/.env，请填写 LLM_API_KEY 后重启 API。');
} else {
  console.log('apps/api/.env 已存在，跳过创建。');
}

console.log(`
后续步骤：
  1. pnpm infra:up            启动 PostgreSQL / Milvus / Ollama
  2. pnpm infra:embedding     拉取 bge-m3 向量模型（首次需要下载）
  3. pnpm db:generate         生成 Prisma Client
  4. pnpm db:migrate          创建表结构
  5. pnpm db:seed             写入演示账号、知识文档与工单
  6. pnpm knowledge:index     解析知识文档并写入 Milvus
  7. pnpm dev                 同时启动 API(3311) 与 Web(5191)
`);
