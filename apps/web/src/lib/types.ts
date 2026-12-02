export type Role = 'EMPLOYEE' | 'IT_AGENT' | 'KM' | 'ADMIN';

export type User = {
  id: string;
  name: string;
  email: string;
  role: Role;
  department: string | null;
  title: string | null;
};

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

export type RunStep = {
  id: string;
  phase: string;
  title: string;
  detail: string | null;
  tool: string | null;
  createdAt: string;
};

export type MessageRun = {
  id: string;
  model: string;
  mode: string;
  status: string;
  durationMs: number | null;
  retrievalHits: number;
  toolCallCount: number;
};

export type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  status: string;
  citations: Citation[];
  createdAt: string;
  run: MessageRun | null;
  helpful?: boolean | null;
};

export type ConversationSummary = {
  id: string;
  title: string;
  updatedAt: string;
  preview: string;
  lastRole: string | null;
  ticket: { ticketNo: string; status: string } | null;
  busy: boolean;
};

export type AgentReply = {
  runId: string;
  status: string;
  answer: string;
  mode: string;
  model: string;
  durationMs: number;
  retrievalHits: number;
  toolCalls: { tool: string; ok: boolean; durationMs: number }[];
  citations: Citation[];
  steps: RunStep[];
  suggestDraft: boolean;
};

export type TicketStatus =
  'PENDING' | 'ASSIGNED' | 'PROCESSING' | 'WAITING_USER' | 'RESOLVED' | 'CLOSED';

export type TicketSla =
  'overdue' | 'due_soon' | 'responded' | 'responded_late' | 'within' | 'ended';

export type TicketSummary = {
  id: string;
  ticketNo: string;
  title: string;
  status: TicketStatus;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  category: string;
  requester: string;
  department: string | null;
  assignee: string | null;
  supportTeam: string;
  responseDueAt: string | null;
  sla: TicketSla | null;
  createdAt: string;
  updatedAt: string;
};

export type TicketEvent = {
  id: string;
  eventType: string;
  content: string;
  visibility: string;
  actor: string;
  attachments: { id: string; name: string; sizeBytes: number }[];
  createdAt: string;
};

export type TicketDetail = {
  id: string;
  ticketNo: string;
  title: string;
  description: string;
  category: string;
  priority: TicketSummary['priority'];
  impact: string;
  contact: string;
  status: TicketStatus;
  supportTeam: string;
  sla: TicketSla | null;
  responseDueAt: string | null;
  firstRespondedAt: string | null;
  waitingFor: string | null;
  resolution: string | null;
  canHandle: boolean;
  isRequester: boolean;
  requestType: 'incident' | 'access' | 'installation';
  requestDetails: { target: string; purpose: string } | null;
  approvalStatus: 'pending' | 'approved' | 'rejected' | null;
  createdAt: string;
  updatedAt: string;
  requester: { id: string; name: string; email: string; department: string | null };
  assignee: { id: string; name: string } | null;
  events: TicketEvent[];
};

export type TicketDraft = {
  title: string;
  description: string;
  category: string;
  priority: TicketSummary['priority'];
  impact: string;
  contact: string;
  conversationId?: string;
  citations?: Citation[];
  requestType?: 'incident' | 'access' | 'installation';
  target?: string;
  purpose?: string;
  existingTicket: { id: string; ticketNo: string } | null;
  missing: string[];
};

export type KnowledgeDocument = {
  id: string;
  name: string;
  category: string;
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED' | 'DISABLED';
  mimeType: string;
  sizeBytes: number;
  owner: string;
  createdAt: string;
  departmentScope: string | null;
  indexing: boolean;
  activeVersion: KnowledgeVersion | null;
  latestVersion: KnowledgeVersion | null;
};

export type KnowledgeVersion = {
  id: string;
  version: number;
  status: KnowledgeDocument['status'];
  available: boolean;
  chunkCount: number;
  indexedAt: string | null;
  errorSummary: string | null;
  createdAt: string;
};

export type KnowledgeDetail = {
  id: string;
  name: string;
  category: string;
  status: KnowledgeDocument['status'];
  departmentScope: string | null;
  activeVersionId: string | null;
  versions: KnowledgeVersion[];
};

export type TicketNotification = {
  id: string;
  ticketId: string;
  text: string;
  createdAt: string;
  readAt: string | null;
  ticket: { ticketNo: string };
};

export type RunSummary = {
  id: string;
  conversationId: string;
  user: string;
  input: string;
  model: string;
  mode: string;
  status: string;
  retrievalHits: number;
  toolCallCount: number;
  tokenUsage: number;
  durationMs: number | null;
  createdAt: string;
};

export type RunDetail = RunSummary & {
  output: string | null;
  errorSummary: string | null;
  steps: RunStep[];
  toolCalls: {
    id: string;
    tool: string;
    ok: boolean;
    error: string | null;
    durationMs: number;
    createdAt: string;
  }[];
};

export type HealthCheck = {
  key: string;
  name: string;
  ok: boolean;
  detail: string;
  latencyMs: number;
};

export type HealthResponse = {
  status: 'ok' | 'degraded';
  checkedAt: string;
  services: HealthCheck[];
};

export type CatalogItem = {
  id: string;
  code: string;
  name: string;
  description: string;
  ownerTeam: string;
  slaHours: number;
  keywords: string[];
};

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  PENDING: '待受理',
  ASSIGNED: '已分派',
  PROCESSING: '处理中',
  WAITING_USER: '等待员工',
  RESOLVED: '已解决',
  CLOSED: '已关闭',
};

export const PRIORITY_LABEL: Record<TicketSummary['priority'], string> = {
  LOW: '低',
  MEDIUM: '中',
  HIGH: '高',
  URGENT: '紧急',
};

export const ROLE_LABEL: Record<Role, string> = {
  EMPLOYEE: '员工',
  IT_AGENT: 'IT 支持',
  KM: '知识管理员',
  ADMIN: '管理员',
};
