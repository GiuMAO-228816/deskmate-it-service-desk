import { ticketScope } from './ticket-policy';
import { Injectable } from '@nestjs/common';
import { Role } from '@prisma/client';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { z } from 'zod';
import { Db } from './db';
import type { Actor } from './auth';
import { KnowledgeService, type Citation } from './knowledge';

export type ToolResult<T = unknown> = { ok: boolean; data?: T; error?: string };
export type ToolContext = { user: Actor; runId?: string };
export type Bridge = Awaited<ReturnType<ToolsService['connect']>>;

const MAX_TOOL_MS = 15000;

@Injectable()
export class ToolsService {
  constructor(
    private db: Db,
    private knowledge: KnowledgeService,
  ) {}

  /**
   * 每次任务创建一对进程内 MCP Server/Client，调用结束即关闭。
   * 身份由服务端注入，模型无法通过参数伪造 userId。
   */
  async connect(context: ToolContext) {
    const server = new McpServer({ name: 'deskmate-tools', version: '1.0.0' });

    const register = <T>(
      name: string,
      description: string,
      shape: Record<string, z.ZodType>,
      run: (args: Record<string, unknown>) => Promise<T>,
    ) => {
      server.registerTool(name, { description, inputSchema: shape }, async (args) => {
        try {
          const data = await run(args as Record<string, unknown>);
          return { content: [{ type: 'text' as const, text: JSON.stringify({ ok: true, data }) }] };
        } catch (error) {
          const message = error instanceof Error ? error.message : '工具执行失败';
          return {
            isError: true,
            content: [
              { type: 'text' as const, text: JSON.stringify({ ok: false, error: message }) },
            ],
          };
        }
      });
    };

    const { user } = context;

    register<{ sources: Citation[] }>(
      'knowledge_search',
      '检索企业 IT 知识库与制度文档。返回命中片段的标题、版本、章节、相关度与原文，没有命中时返回空列表。回答制度或操作步骤前必须先调用。',
      { query: z.string().min(1).max(500) },
      async (args) => ({ sources: await this.knowledge.search(String(args.query), 8, user) }),
    );

    register(
      'get_my_profile',
      '查询当前登录员工的姓名、部门、岗位和邮箱。用于确认联系方式和数据范围。',
      {},
      async () => ({
        id: user.id,
        name: user.name,
        email: user.email,
        department: user.department,
        title: user.title,
        role: user.role,
      }),
    );

    register(
      'get_my_tickets',
      '查询当前账号有权查看的 IT 工单列表，包含工单号、标题、状态、优先级与提交时间。',
      { limit: z.number().int().min(1).max(20).optional() },
      async (args) => {
        const limit = Number(args.limit || 10);
        const tickets = await this.db.ticket.findMany({
          where: ticketScope(user),
          orderBy: { createdAt: 'desc' },
          take: limit,
          select: {
            ticketNo: true,
            title: true,
            status: true,
            priority: true,
            category: true,
            createdAt: true,
            updatedAt: true,
          },
        });
        return {
          scope: user.role === Role.IT_AGENT || user.role === Role.ADMIN ? '授权队列' : '仅本人',
          tickets,
        };
      },
    );

    register(
      'get_ticket_status',
      '按工单号查询工单详情与最新处理进展。工单号形如 IT-2026-0148，只能查询当前账号范围内的工单。',
      { ticketNo: z.string().regex(/^IT-\d{4}-\d{4,}$/i, '工单号格式应为 IT-2026-0148') },
      async (args) => {
        const ticketNo = String(args.ticketNo).toUpperCase();
        const ticket = await this.db.ticket.findFirst({
          where: { AND: [{ ticketNo }, ticketScope(user)] },
          include: {
            events: { where: { visibility: 'public' }, orderBy: { createdAt: 'desc' }, take: 5 },
            assignee: { select: { name: true } },
          },
        });
        if (!ticket) throw new Error('未找到该工单，或它不属于当前账号');
        return {
          ticketNo: ticket.ticketNo,
          title: ticket.title,
          status: ticket.status,
          priority: ticket.priority,
          assignee: ticket.assignee?.name || '待分派',
          updatedAt: ticket.updatedAt,
          events: ticket.events.map((event) => ({
            type: event.eventType,
            content: event.content,
            at: event.createdAt,
          })),
        };
      },
    );

    register(
      'get_service_catalog',
      '查询 IT 服务目录，了解某类服务（网络、软件、账号、邮箱、设备）的受理范围、负责团队与承诺响应时间。',
      { keyword: z.string().max(50).optional() },
      async (args) => {
        const keyword = String(args.keyword || '').trim();
        const services = await this.db.serviceCategory.findMany({
          where: keyword
            ? {
                OR: [
                  { name: { contains: keyword } },
                  { description: { contains: keyword } },
                  { keywords: { contains: keyword } },
                ],
              }
            : undefined,
          orderBy: { name: 'asc' },
        });
        return { services };
      },
    );

    const client = new Client({ name: 'deskmate-agent', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);

    return {
      list: () => client.listTools(),
      call: async (name: string, args: Record<string, unknown> = {}): Promise<ToolResult> => {
        const started = Date.now();
        let result: ToolResult;
        try {
          const response = await client.callTool({ name, arguments: args }, undefined, {
            timeout: name === 'knowledge_search' ? 120000 : MAX_TOOL_MS,
          });
          const content = response.content as { type: string; text?: string }[];
          try {
            result = JSON.parse(content.find((item) => item.type === 'text')?.text || '{}');
          } catch {
            result = { ok: false, error: '工具返回内容无法解析' };
          }
          if (response.isError && result.ok !== false)
            result = { ok: false, error: '工具参数不符合约束' };
        } catch (error) {
          result = {
            ok: false,
            error:
              error instanceof Error && /timeout/i.test(error.message)
                ? '工具调用超时'
                : '工具调用失败',
          };
        }
        await this.db.toolCallLog
          .create({
            data: {
              runId: context.runId,
              userId: user.id,
              tool: name,
              args: args as object,
              ok: !!result.ok,
              error: result.error,
              durationMs: Date.now() - started,
            },
          })
          .catch(() => undefined);
        return result;
      },
      close: async () => {
        await client.close().catch(() => undefined);
        await server.close().catch(() => undefined);
      },
    };
  }
}
