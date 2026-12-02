import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

// Uses local demo accounts. Creates labelled demo tickets and removes its temporary knowledge document.
const root = 'http://localhost:3311/api/v1';
const password = process.env.SEED_PASSWORD || 'DeskMate2026!';
const tag = randomUUID().slice(0, 8);

async function request(path, { cookie = '', method = 'GET', body, expected } = {}) {
  const headers = new Headers(cookie ? { Cookie: cookie } : undefined);
  if (body && !(body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(body);
  }
  const response = await fetch(root + path, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(120000),
  });
  const text = await response.text();
  if (expected) assert.equal(response.status, expected, `${method} ${path}: ${text}`);
  else assert.ok(response.ok, `${method} ${path}: ${response.status} ${text}`);
  return {
    data: response.headers.get('content-type')?.includes('json') && text ? JSON.parse(text) : text,
    cookie: response.headers.get('set-cookie')?.split(';', 1)[0],
  };
}

async function login(email) {
  const session = await request('/auth/login', { method: 'POST', body: { email, password } });
  assert.ok(session.cookie);
  return async (path, options) =>
    (await request(path, { ...options, cookie: session.cookie })).data;
}

const [employee, other, support, network, admin] = await Promise.all([
  login('lin.employee@example.com'),
  login('chen.employee@example.com'),
  login('zhou.it@example.com'),
  login('li.it@example.com'),
  login('admin@example.com'),
]);

const base = {
  title: `验收 ${tag} VPN 证书问题`,
  description: '验收记录：员工报障后补充日志，并由 IT 处理。',
  category: '网络与 VPN',
  priority: 'HIGH',
  impact: '仅本人',
  contact: 'lin.employee@example.com',
  confirmed: true,
  idempotencyKey: randomUUID(),
};
const create = (body) => employee('/tickets', { method: 'POST', body });
const duplicates = await Promise.all(Array.from({ length: 4 }, () => create(base)));
assert.equal(new Set(duplicates.map((item) => item.ticket.id)).size, 1);
assert.equal(duplicates.filter((item) => !item.duplicated).length, 1);
const ticket = duplicates[0].ticket;
assert.ok(ticket.responseDueAt);
assert.equal(ticket.supportTeam, '网络与基础设施组');
const path = `/tickets/${ticket.id}`;

const second = await create({
  ...base,
  idempotencyKey: randomUUID(),
  title: `验收 ${tag} 权限申请`,
  category: '账号与权限',
  requestType: 'access',
  target: '测试财务系统只读',
  purpose: '验收权限审批流程',
});
assert.notEqual(second.ticket.ticketNo, ticket.ticketNo);
assert.equal(second.ticket.approvalStatus, 'pending');
await other(path, { expected: 404 });
await network(`/tickets/${second.ticket.id}`, { expected: 404 });
assert.ok((await support('/tickets?queue=unassigned')).items.some((row) => row.id === ticket.id));
assert.ok(
  (await admin('/tickets?queue=approval')).items.some((row) => row.id === second.ticket.id),
);

const supportUser = (await support('/auth/me')).user;
await support(path + '/assign', { method: 'PATCH', body: { assigneeId: supportUser.id } });
const internalFile = new FormData();
internalFile.set('content', '验收用内部备注');
internalFile.set('visibility', 'internal');
internalFile.set('file', new Blob(['internal-test']), 'internal.txt');
const withInternal = await support(path + '/events', { method: 'POST', body: internalFile });
const internalAttachment = withInternal.events.at(-1).attachments[0];
assert.equal(withInternal.firstRespondedAt, null);
assert.equal(
  (await employee(path)).events.some((event) => event.visibility === 'internal'),
  false,
);
await employee(path + `/attachments/${internalAttachment.id}`, { expected: 404 });

await support(path + '/status', {
  method: 'PATCH',
  body: { status: 'WAITING_USER' },
  expected: 400,
});
const waiting = await support(path + '/status', {
  method: 'PATCH',
  body: { status: 'WAITING_USER', note: '请补充客户端日志和错误码。' },
});
assert.ok(waiting.firstRespondedAt);
assert.equal(waiting.waitingFor, '请补充客户端日志和错误码。');
const inbox = await employee('/tickets/notifications');
const unread = inbox.find((row) => row.ticketId === ticket.id && !row.readAt);
assert.ok(unread);
await employee(`/tickets/notifications/${unread.id}`, { method: 'PATCH' });
assert.ok((await employee('/tickets/notifications')).find((row) => row.id === unread.id).readAt);

const reply = new FormData();
reply.set('content', '已补充客户端日志与错误提示。');
reply.set('file', new Blob(['demo-vpn-log']), 'vpn-log.txt');
const replied = await employee(path + '/events', { method: 'POST', body: reply });
assert.equal(replied.status, 'PROCESSING');
assert.equal(replied.waitingFor, null);
const publicAttachment = replied.events.at(-1).attachments[0];
assert.equal(await network(path + `/attachments/${publicAttachment.id}`), 'demo-vpn-log');

await support(path + '/status', { method: 'PATCH', body: { status: 'RESOLVED' }, expected: 400 });
await support(path + '/status', {
  method: 'PATCH',
  body: { status: 'RESOLVED', note: '已重发证书并验证网络连接。' },
});
const closed = await employee(path + '/employee-action', {
  method: 'POST',
  body: { action: 'close' },
});
assert.equal(closed.status, 'CLOSED');
await employee(path + '/events', {
  method: 'POST',
  body: { content: '关闭后追加' },
  expected: 400,
});
const reopened = await employee(path + '/employee-action', {
  method: 'POST',
  body: { action: 'reopen', reason: '换网后证书问题再次出现。' },
});
assert.equal(reopened.status, 'PROCESSING');

const access = `/tickets/${second.ticket.id}`;
await support(access + '/approval', {
  method: 'POST',
  body: { approved: true, reason: '用于验收' },
  expected: 403,
});
const approved = await admin(access + '/approval', {
  method: 'POST',
  body: { approved: true, reason: '已核验验收申请用途。' },
});
assert.equal(approved.approvalStatus, 'approved');
await employee('/runs', { expected: 403 });
await employee('/knowledge/documents', { expected: 403 });
assert.deepEqual(
  (await employee('/health')).services.map((item) => item.name),
  ['知识检索'],
);
console.log('PASS 工单幂等、队列、权限、附件、通知、审批和重开');

function docFile(revision) {
  const form = new FormData();
  form.set(
    'file',
    new Blob(
      [
        `# 星环演习服务 ${tag}\n\n星环演习专用接入凭据轮换规程，先进入星环演习控制台，在凭据模块生成临时令牌。此为自动验收使用的文档第 ${revision} 版。`,
      ],
      { type: 'text/markdown' },
    ),
    `deskmate-smoke-${tag}.md`,
  );
  return form;
}

const initial = docFile(1);
initial.set('department', '市场部');
initial.set('category', '通用');
let doc;
try {
  doc = await admin('/knowledge/documents', { method: 'POST', body: initial });
  const id = doc.id;
  const docPath = `/knowledge/documents/${id}`;
  const v1 = doc.versions[0];
  assert.equal(doc.activeVersionId, null);
  assert.ok(v1.available);
  const preview = await admin(docPath + `/versions/${v1.id}/chunks`);
  assert.match(preview.items[0].text, /第 1 版/);
  const q = encodeURIComponent(`星环演习服务 ${tag} 接入凭据轮换 ${tag}`);
  const trial = await admin(`/knowledge/test-search?q=${q}&documentId=${id}&versionId=${v1.id}`);
  assert.ok(trial.citations.some((hit) => hit.documentId === id && hit.version === 1));
  const live = `/knowledge/search?q=${q}`;
  assert.ok(!(await employee(live)).citations.some((hit) => hit.documentId === id));
  await admin(docPath + `/versions/${v1.id}/publish`, { method: 'PATCH' });
  assert.ok(
    (await employee(live)).citations.some((hit) => hit.documentId === id && hit.version === 1),
  );
  assert.ok(!(await other(live)).citations.some((hit) => hit.documentId === id));
  const revised = await admin(docPath + '/versions', { method: 'POST', body: docFile(2) });
  const v2 = revised.versions[0];
  assert.equal(revised.activeVersionId, v1.id);
  assert.ok(
    (await employee(live)).citations.some((hit) => hit.documentId === id && hit.version === 1),
  );
  await admin(docPath + `/versions/${v2.id}/publish`, { method: 'PATCH' });
  assert.ok(
    (await employee(live)).citations.some((hit) => hit.documentId === id && hit.version === 2),
  );
  await admin(docPath + `/versions/${v1.id}/publish`, { method: 'PATCH' });
  assert.ok(
    (await employee(live)).citations.some((hit) => hit.documentId === id && hit.version === 1),
  );
  console.log('PASS 真实向量检索、片段预览、部门隔离、候选版本发布和回滚');
} finally {
  const id =
    doc?.id ??
    (await admin('/knowledge/documents')).find((item) => item.name === `deskmate-smoke-${tag}.md`)
      ?.id;
  if (id) await admin(`/knowledge/documents/${id}`, { method: 'DELETE' });
}

const conv = await employee('/conversations', {
  method: 'POST',
  body: { title: `验收 ${tag} 问答` },
});
try {
  const reply = await employee(`/conversations/${conv.id}/messages`, {
    method: 'POST',
    body: { content: 'VPN 提示证书已过期，如何同步新的工作证书？', requestId: randomUUID() },
  });
  assert.ok(reply.citations.length > 0);
  assert.equal(reply.steps, undefined);
  const chat = await employee(`/conversations/${conv.id}`);
  const message = chat.messages.find((item) => item.role === 'assistant');
  const draft = await employee('/tickets/draft', {
    method: 'POST',
    body: { conversationId: conv.id, messageId: message.id },
  });
  assert.deepEqual(draft.citations, message.citations);
  await employee(`/conversations/${conv.id}/messages/${message.id}/feedback`, {
    method: 'PUT',
    body: { helpful: true },
  });
  assert.equal(
    (await employee(`/conversations/${conv.id}`)).messages.find((item) => item.id === message.id)
      .helpful,
    true,
  );
  console.log('PASS 真实 Agent 问答、同轮引用沿用和回答反馈');
} finally {
  await employee(`/conversations/${conv.id}`, { method: 'DELETE' });
}

console.log(`验收工单：${ticket.ticketNo}、${second.ticket.ticketNo}`);
