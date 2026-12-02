import { Injectable } from '@nestjs/common';
import { ChatOpenAI } from '@langchain/openai';

/** LangChain 模型工厂：DeepSeek 提供 OpenAI 兼容接口。 */
@Injectable()
export class ModelService {
  readonly name = process.env.LLM_MODEL || 'deepseek-chat';
  private readonly base = (process.env.LLM_BASE_URL || 'https://api.deepseek.com').replace(/\/$/, '');

  private lastError?: { message: string; at: number };

  get configured() {
    return Boolean(process.env.LLM_API_KEY && process.env.LLM_API_KEY.trim().length > 10);
  }

  markFailure(message: string) {
    this.lastError = { message: message.slice(0, 160), at: Date.now() };
  }

  markSuccess() {
    this.lastError = undefined;
  }

  /** 仅供状态页展示：最近一次真实调用是否失败。 */
  get recentFailure() {
    if (!this.lastError) return null;
    if (Date.now() - this.lastError.at > 10 * 60 * 1000) return null;
    return this.lastError;
  }

  create(temperature = 0.2): ChatOpenAI {
    if (!this.configured) throw new Error('未配置 LLM_API_KEY，无法调用对话模型');
    return new ChatOpenAI({
      model: this.name,
      apiKey: process.env.LLM_API_KEY,
      temperature,
      maxTokens: 1400,
      maxRetries: 0,
      timeout: Number(process.env.LLM_TIMEOUT_MS || 45000),
      configuration: { baseURL: this.base },
    });
  }
}
