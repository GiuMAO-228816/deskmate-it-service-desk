import { PrismaClient, Role, RunStatus, TicketPriority, TicketStatus } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { firstResponseDeadline } from '../src/ticket-policy';

const prisma = new PrismaClient();
const PASSWORD = process.env.SEED_PASSWORD || 'DeskMate2026!';

async function main() {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  const [lin, chen, zhou, , admin] = await Promise.all([
    prisma.user.upsert({
      where: { email: 'lin.employee@example.com' },
      update: {},
      create: {
        name: '林同学',
        email: 'lin.employee@example.com',
        passwordHash,
        role: Role.EMPLOYEE,
        department: '市场部',
        title: '市场专员',
      },
    }),
    prisma.user.upsert({
      where: { email: 'chen.employee@example.com' },
      update: {},
      create: {
        name: '陈同学',
        email: 'chen.employee@example.com',
        passwordHash,
        role: Role.EMPLOYEE,
        department: '研发部',
        title: '前端工程师',
      },
    }),
    prisma.user.upsert({
      where: { email: 'zhou.it@example.com' },
      update: {},
      create: {
        name: '周工',
        email: 'zhou.it@example.com',
        passwordHash,
        role: Role.IT_AGENT,
        department: 'IT 支持中心',
        title: '桌面支持工程师',
      },
    }),
    prisma.user.upsert({
      where: { email: 'wang.km@example.com' },
      update: {},
      create: {
        name: '王老师',
        email: 'wang.km@example.com',
        passwordHash,
        role: Role.KM,
        department: 'IT 支持中心',
        title: '知识管理员',
      },
    }),
    prisma.user.upsert({
      where: { email: 'admin@example.com' },
      update: {},
      create: {
        name: '管理员',
        email: 'admin@example.com',
        passwordHash,
        role: Role.ADMIN,
        department: 'IT 支持中心',
        title: '系统管理员',
      },
    }),
  ]);

  // 仅作为转派对象出现在下拉中，登录页不提供快捷入口。
  await Promise.all([
    prisma.user.upsert({
      where: { email: 'li.it@example.com' },
      update: {},
      create: {
        name: '李工',
        email: 'li.it@example.com',
        passwordHash,
        role: Role.IT_AGENT,
        department: '网络与基础设施组',
        title: '网络工程师',
      },
    }),
    prisma.user.upsert({
      where: { email: 'zhao.it@example.com' },
      update: {},
      create: {
        name: '赵工',
        email: 'zhao.it@example.com',
        passwordHash,
        role: Role.IT_AGENT,
        department: 'IT 支持中心',
        title: '桌面支持工程师',
      },
    }),
    prisma.user.upsert({
      where: { email: 'sun.it@example.com' },
      update: {},
      create: {
        name: '孙工',
        email: 'sun.it@example.com',
        passwordHash,
        role: Role.IT_AGENT,
        department: '系统与账号组',
        title: '系统工程师',
      },
    }),
  ]);

  const categories = [
    {
      code: 'network-vpn',
      name: '网络与 VPN',
      description: '办公网络、无线网络、VPN 连接与证书同步',
      keywords: 'vpn,网络,证书,无线,连接,远程',
      ownerTeam: '网络与基础设施组',
      slaHours: 4,
    },
    {
      code: 'software',
      name: '软件与桌面',
      description: '标准软件安装、软件报错与桌面环境问题',
      keywords: '软件,安装,错误码,桌面,浏览器',
      ownerTeam: '桌面支持组',
      slaHours: 4,
    },
    {
      code: 'account',
      name: '账号与权限',
      description: '账号开通、权限申请、密码重置与锁定',
      keywords: '账号,权限,密码,登录,开通',
      ownerTeam: '身份与权限组',
      slaHours: 8,
    },
    {
      code: 'email',
      name: '邮箱与协作',
      description: '邮箱收发、客户端同步、共享邮箱与日历',
      keywords: '邮箱,邮件,outlook,日历,同步',
      ownerTeam: '协作平台组',
      slaHours: 4,
    },
    {
      code: 'device',
      name: '设备与资产',
      description: '办公电脑、显示器、打印机与外设',
      keywords: '设备,电脑,打印机,外设,资产',
      ownerTeam: '资产管理组',
      slaHours: 8,
    },
  ];
  for (const category of categories)
    await prisma.serviceCategory.upsert({
      where: { code: category.code },
      update: category,
      create: category,
    });

  const knowledgeDir = path.resolve(process.env.KNOWLEDGE_DIR || 'data/knowledge');
  const documents = [
    { file: 'vpn-certificate-guide.md', name: 'VPN 证书更新指引', category: '网络与 VPN' },
    {
      file: 'software-install-guide.md',
      name: '软件安装申请与常见错误码处理',
      category: '软件与桌面',
    },
    { file: 'account-permission-guide.md', name: '账号与权限申请规范', category: '账号与权限' },
    { file: 'email-sync-guide.md', name: '邮箱客户端同步故障排查', category: '邮箱与协作' },
    { file: 'it-service-catalog.md', name: 'IT 服务目录与响应时效', category: '服务目录' },
    { file: 'device-asset-guide.md', name: '办公设备与资产使用规范', category: '设备与资产' },
  ];
  for (const document of documents) {
    const filePath = path.join(knowledgeDir, document.file);
    if (!existsSync(filePath)) {
      console.warn(`跳过缺失的知识文件：${filePath}`);
      continue;
    }
    const existing = await prisma.knowledgeDocument.findFirst({ where: { name: document.name } });
    if (!existing)
      await prisma.knowledgeDocument.create({
        data: {
          name: document.name,
          filePath,
          mimeType: 'text/markdown',
          sizeBytes: 0,
          category: document.category,
          ownerId: admin.id,
          status: 'PENDING',
        },
      });
  }

  const ticketSeeds = [
    {
      id: 'ticket-2026-0148',
      ticketNo: 'IT-2026-0148',
      requesterId: lin.id,
      assigneeId: zhou.id,
      title: 'VPN 证书过期，影响客户演示',
      description:
        '员工描述：VPN 提示证书已过期，今天要做客户演示，我该怎么处理？\n\n已建议：先连接公司网络，再到设备管理同步工作证书后重连 VPN。',
      category: '网络与 VPN',
      priority: TicketPriority.HIGH,
      impact: '仅本人（影响客户演示）',
      contact: 'lin.employee@example.com',
      status: TicketStatus.PROCESSING,
      events: [
        {
          actorId: lin.id,
          eventType: 'created',
          content: '员工确认后提交工单。',
          visibility: 'public',
        },
        {
          actorId: zhou.id,
          eventType: 'status',
          content: '已接单，正在核查设备证书状态。',
          visibility: 'public',
        },
        {
          actorId: zhou.id,
          eventType: 'comment',
          content: '已确认证书同步失败是设备注册过期导致，正在重新下发。',
          visibility: 'internal',
        },
      ],
    },
    {
      id: 'ticket-2026-0139',
      ticketNo: 'IT-2026-0139',
      requesterId: lin.id,
      assigneeId: zhou.id,
      title: '软件安装申请：设计工具 Sketch',
      description: '员工描述：需要安装 Sketch 用于活动物料设计，已获得部门负责人确认。',
      category: '软件与桌面',
      priority: TicketPriority.MEDIUM,
      impact: '仅本人',
      contact: 'lin.employee@example.com',
      status: TicketStatus.CLOSED,
      events: [
        {
          actorId: lin.id,
          eventType: 'created',
          content: '员工确认后提交工单。',
          visibility: 'public',
        },
        {
          actorId: zhou.id,
          eventType: 'status',
          content: '审核通过并完成安装。',
          visibility: 'public',
        },
        {
          actorId: zhou.id,
          eventType: 'status',
          content: '员工确认可用，工单关闭。',
          visibility: 'public',
        },
      ],
    },
    {
      id: 'ticket-2026-0152',
      ticketNo: 'IT-2026-0152',
      requesterId: chen.id,
      title: '软件安装失败：错误码 1603',
      description: '员工描述：安装开发工具时提示 1603，已尝试重新下载安装包。',
      category: '软件与桌面',
      priority: TicketPriority.MEDIUM,
      impact: '仅本人',
      contact: 'chen.employee@example.com',
      status: TicketStatus.PENDING,
      events: [
        {
          actorId: chen.id,
          eventType: 'created',
          content: '员工提交工单，等待受理。',
          visibility: 'public',
        },
      ],
    },
    {
      id: 'ticket-2026-0153',
      ticketNo: 'IT-2026-0153',
      requesterId: chen.id,
      assigneeId: zhou.id,
      title: '财务系统权限申请',
      description: '员工描述：需要查看项目成本报表，申请财务系统只读权限。',
      category: '账号与权限',
      priority: TicketPriority.MEDIUM,
      impact: '仅本人',
      contact: 'chen.employee@example.com',
      status: TicketStatus.WAITING_USER,
      events: [
        {
          actorId: chen.id,
          eventType: 'created',
          content: '员工提交权限申请。',
          visibility: 'public',
        },
        {
          actorId: zhou.id,
          eventType: 'status',
          content: '等待员工补充申请用途与主管审批截图。',
          visibility: 'public',
        },
      ],
    },
  ];

  for (const seed of ticketSeeds) {
    const createdAt = new Date(Date.now() - 20 * 3_600_000);
    const service = await prisma.serviceCategory.findFirst({ where: { name: seed.category } });
    const firstResponse = seed.events.find(
      (event) => event.actorId === zhou.id && event.visibility === 'public',
    );
    await prisma.ticket.upsert({
      where: { ticketNo: seed.ticketNo },
      update: {},
      create: {
        id: seed.id,
        ticketNo: seed.ticketNo,
        requesterId: seed.requesterId,
        assigneeId: seed.assigneeId,
        title: seed.title,
        description: seed.description,
        category: seed.category,
        priority: seed.priority,
        impact: seed.impact,
        contact: seed.contact,
        status: seed.status,
        createdAt,
        supportTeam: service?.ownerTeam,
        responseDueAt: firstResponseDeadline(createdAt, service?.slaHours || 8),
        firstRespondedAt: firstResponse ? new Date(createdAt.getTime() + 3_600_000) : null,
        waitingFor: seed.status === 'WAITING_USER' ? seed.events.at(-1)?.content : null,
        resolution: seed.status === 'CLOSED' ? firstResponse?.content : null,
        events: {
          create: seed.events.map((event, index) => ({
            ...event,
            createdAt: new Date(createdAt.getTime() + index * 3_600_000),
          })),
        },
      },
    });
  }

  const conversations = [
    {
      id: 'conv-demo-vpn',
      title: 'VPN 证书过期',
      userId: lin.id,
      messages: [
        {
          role: 'user',
          content: 'VPN 提示证书已过期，今天要做客户演示，我该怎么处理？',
          createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2),
        },
        {
          role: 'assistant',
          content:
            '根据《VPN 证书更新指引》v1 的「标准处理步骤」：\n\n1. 确认设备已接入公司办公网络。\n2. 打开「设备管理」→「工作证书」→ 同步证书。\n3. 等待 30 秒后重新连接 VPN。\n\n如果同步连续失败三次，不要再重复尝试，直接提交工单并附上客户端日志。',
          createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2 + 30000),
        },
      ],
    },
    {
      id: 'conv-demo-software',
      title: '软件安装错误码 1603',
      userId: lin.id,
      messages: [
        {
          role: 'user',
          content: '安装设计工具时提示错误码 1603，重新下载安装包也没用。',
          createdAt: new Date(Date.now() - 1000 * 60 * 60 * 26),
        },
        {
          role: 'assistant',
          content:
            '错误码 1603 通常与旧版本残留或权限有关。建议先卸载旧版本、清理临时目录，再用软件中心重新安装；仍然失败时把 MSI 日志随工单一并提交。',
          createdAt: new Date(Date.now() - 1000 * 60 * 60 * 26 + 20000),
        },
      ],
    },
    {
      id: 'conv-demo-email',
      title: '邮箱客户端无法同步',
      userId: lin.id,
      messages: [
        {
          role: 'user',
          content: 'Outlook 一直显示正在同步，收不到新邮件。',
          createdAt: new Date(Date.now() - 1000 * 60 * 60 * 50),
        },
        {
          role: 'assistant',
          content:
            '请先确认网页版邮箱可以正常收发；然后在客户端执行「发送/接收全部文件夹」。如果外网访问，需要先连接 VPN。仍不同步时重建本地缓存索引。',
          createdAt: new Date(Date.now() - 1000 * 60 * 60 * 50 + 25000),
        },
      ],
    },
  ];

  for (const conversation of conversations) {
    await prisma.conversation.upsert({
      where: { id: conversation.id },
      update: {},
      create: {
        id: conversation.id,
        userId: conversation.userId,
        title: conversation.title,
        createdAt: conversation.messages[0].createdAt,
        updatedAt: conversation.messages[conversation.messages.length - 1].createdAt,
        messages: { create: conversation.messages },
      },
    });
  }

  const runs = [
    {
      id: 'run-demo-1',
      userId: lin.id,
      conversationId: 'conv-demo-vpn',
      requestId: '1f9a3c42-0001-4a11-9d11-000000000001',
      input: 'VPN 提示证书已过期，今天要做客户演示，我该怎么处理？',
      output: '已检索《VPN 证书更新指引》并给出排查步骤。',
      model: 'deepseek-chat',
      mode: 'llm',
      status: RunStatus.COMPLETED,
      retrievalHits: 2,
      toolCallCount: 2,
      tokenUsage: 860,
      durationMs: 2400,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 2),
      finishedAt: new Date(Date.now() - 1000 * 60 * 60 * 2 + 2400),
    },
    {
      id: 'run-demo-2',
      userId: lin.id,
      conversationId: 'conv-demo-software',
      requestId: '1f9a3c42-0002-4a11-9d11-000000000002',
      input: '安装设计工具时提示错误码 1603。',
      output: '已检索软件安装指引并给出处理步骤。',
      model: 'deepseek-chat',
      mode: 'llm',
      status: RunStatus.COMPLETED,
      retrievalHits: 1,
      toolCallCount: 1,
      tokenUsage: 520,
      durationMs: 1800,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 26),
      finishedAt: new Date(Date.now() - 1000 * 60 * 60 * 26 + 1800),
    },
    {
      id: 'run-demo-3',
      userId: chen.id,
      conversationId: 'conv-demo-email',
      requestId: '1f9a3c42-0003-4a11-9d11-000000000003',
      input: 'Outlook 一直显示正在同步，收不到新邮件。',
      output: '工具调用超时已降级，保留检索引用。',
      model: 'deepseek-chat',
      mode: 'fallback',
      status: RunStatus.COMPLETED,
      retrievalHits: 1,
      toolCallCount: 1,
      tokenUsage: 0,
      durationMs: 5200,
      createdAt: new Date(Date.now() - 1000 * 60 * 60 * 50),
      finishedAt: new Date(Date.now() - 1000 * 60 * 60 * 50 + 5200),
    },
  ];
  for (const run of runs) {
    await prisma.agentRun.upsert({
      where: { userId_requestId: { userId: run.userId, requestId: run.requestId } },
      update: {},
      create: {
        ...run,
        steps: {
          create: [
            {
              phase: 'plan',
              title: '理解问题并制定处理计划',
              detail: '检索知识 → 核对来源 → 组织回答',
            },
            { phase: 'route', title: 'LangChain Agent 启动', detail: '模型 deepseek-chat' },
            { phase: 'tool', title: '已执行 · knowledge_search', tool: 'knowledge_search' },
            { phase: 'check', title: '结果核验', detail: '引用内部资料，未执行写操作' },
          ],
        },
      },
    });
  }

  console.log(`种子数据完成：8 个账号（密码 ${PASSWORD}）、4 个工单、3 个演示会话、6 篇知识文档`);
  console.log(`账号：${[lin.email, zhou.email, admin.email].join(' / ')}（另含 3 名 IT 转派人员）`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
