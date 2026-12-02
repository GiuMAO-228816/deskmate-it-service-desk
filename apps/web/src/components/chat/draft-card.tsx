'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { api, newRequestId } from '@/src/lib/api';
import { CitationGroup, MarkdownText } from './message';
import type { TicketDraft } from '@/src/lib/types';

const CATEGORIES = ['网络与 VPN', '软件与桌面', '账号与权限', '邮箱与协作', '设备与资产', '其他'];
const PRIORITIES: { value: TicketDraft['priority']; label: string }[] = [
  { value: 'LOW', label: '低' },
  { value: 'MEDIUM', label: '中' },
  { value: 'HIGH', label: '高' },
  { value: 'URGENT', label: '紧急' },
];

export function DraftCard({
  draft,
  onClose,
  onCreated,
}: {
  draft: TicketDraft;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [values, setValues] = useState(draft);
  const manual = !draft.conversationId;
  const [editing, setEditing] = useState(
    manual || draft.requestType === 'access' || draft.requestType === 'installation',
  );
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<{ ticketNo: string; id: string } | null>(null);
  const idempotencyKey = useRef(newRequestId());
  const requestType = values.requestType || 'incident';
  const needsDetails =
    requestType !== 'incident' && (!values.target?.trim() || !values.purpose?.trim());
  const ready =
    values.title.trim().length >= 4 &&
    values.description.trim().length >= 10 &&
    values.impact.trim().length >= 2 &&
    Boolean(values.contact.trim()) &&
    !needsDetails;

  if (draft.existingTicket && !created) {
    return (
      <div className="mt-3 rounded-xl border border-brand-line bg-white p-4">
        <p className="text-[12px] font-bold">这个会话已经提交过工单</p>
        <p className="mt-1 text-[11.5px] text-muted">
          工单号 {draft.existingTicket.ticketNo}，无需重复提交。
        </p>
        <Link
          href={`/tickets/${draft.existingTicket.id}`}
          className="mt-3 inline-block text-[11.5px] font-bold text-brand hover:underline"
        >
          查看工单详情 →
        </Link>
      </div>
    );
  }

  async function submit() {
    setSubmitting(true);
    setError('');
    try {
      const result = await api<{ ticket: { id: string; ticketNo: string } }>('/tickets', {
        method: 'POST',
        body: JSON.stringify({
          title: values.title,
          description: values.description,
          category: values.category,
          priority: values.priority,
          impact: values.impact,
          contact: values.contact,
          conversationId: values.conversationId,
          requestType: values.requestType,
          target: values.target,
          purpose: values.purpose,
          confirmed: true,
          idempotencyKey: idempotencyKey.current,
        }),
      });
      setCreated(result.ticket);
      onCreated();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '提交失败');
    } finally {
      setSubmitting(false);
    }
  }

  if (created) {
    return (
      <div className="mt-3 rounded-xl border border-success-line bg-success-soft p-4">
        <p className="text-[12px] font-bold text-success">工单已提交：{created.ticketNo}</p>
        <p className="mt-1 text-[11.5px] text-[#4c7a66]">
          IT 支持人员会在服务承诺时效内受理，你可以随时在「工单」页面查看进展。
        </p>
        <Link
          href={`/tickets/${created.id}`}
          className="mt-3 inline-block text-[11.5px] font-bold text-success hover:underline"
        >
          查看工单详情 →
        </Link>
      </div>
    );
  }

  return (
    <div className="mt-3 rounded-xl border border-brand-line bg-white p-4">
      <div className="flex items-center justify-between">
        <p className="text-[12px] font-bold">
          {manual ? '填写服务工单' : '工单草稿 · 请确认后提交'}
        </p>
        <span className="rounded-full bg-[#f1f4f9] px-2.5 py-1 text-[10px] text-muted">
          草稿状态 · 尚未创建
        </span>
      </div>

      {editing ? (
        <div className="mt-4 space-y-3">
          <label className="block text-[10.5px] text-muted">
            标题
            <input
              value={values.title}
              maxLength={60}
              onChange={(event) => setValues({ ...values, title: event.target.value })}
              className="focus-ring mt-1 h-9 w-full rounded-lg border border-line px-3 text-[12px] text-ink"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-[10.5px] text-muted">
              类别
              <select
                value={values.category}
                disabled={requestType !== 'incident'}
                onChange={(event) => setValues({ ...values, category: event.target.value })}
                className="focus-ring mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-[12px] text-ink"
              >
                {CATEGORIES.map((category) => (
                  <option key={category}>{category}</option>
                ))}
              </select>
            </label>
            <label className="block text-[10.5px] text-muted">
              优先级
              <select
                value={values.priority}
                onChange={(event) =>
                  setValues({ ...values, priority: event.target.value as TicketDraft['priority'] })
                }
                className="focus-ring mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-[12px] text-ink"
              >
                {PRIORITIES.map((priority) => (
                  <option key={priority.value} value={priority.value}>
                    {priority.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-[10.5px] text-muted">
              影响范围
              <input
                value={values.impact}
                onChange={(event) => setValues({ ...values, impact: event.target.value })}
                className="focus-ring mt-1 h-9 w-full rounded-lg border border-line px-3 text-[12px] text-ink"
              />
            </label>
            <label className="block text-[10.5px] text-muted">
              联系方式
              <input
                value={values.contact}
                onChange={(event) => setValues({ ...values, contact: event.target.value })}
                className="focus-ring mt-1 h-9 w-full rounded-lg border border-line px-3 text-[12px] text-ink"
              />
            </label>
          </div>
          {values.category === '账号与权限' || values.category === '软件与桌面' ? (
            <label className="block text-[10.5px] text-muted">
              请求类型
              <select
                value={requestType}
                onChange={(event) =>
                  setValues({
                    ...values,
                    requestType: event.target.value as TicketDraft['requestType'],
                  })
                }
                className="focus-ring mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-[12px] text-ink"
              >
                <option value="incident">故障或咨询</option>
                {values.category === '账号与权限' ? (
                  <option value="access">申请权限</option>
                ) : (
                  <option value="installation">申请软件安装</option>
                )}
              </select>
            </label>
          ) : null}
          {requestType !== 'incident' ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-[10.5px] text-muted">
                {values.requestType === 'access' ? '系统及申请权限' : '软件名称与版本'}
                <input
                  maxLength={100}
                  value={values.target ?? ''}
                  onChange={(event) => setValues({ ...values, target: event.target.value })}
                  className="focus-ring mt-1 h-9 w-full rounded-lg border border-line px-3 text-[12px] text-ink"
                />
              </label>
              <label className="block text-[10.5px] text-muted">
                业务用途
                <input
                  maxLength={500}
                  value={values.purpose ?? ''}
                  onChange={(event) => setValues({ ...values, purpose: event.target.value })}
                  className="focus-ring mt-1 h-9 w-full rounded-lg border border-line px-3 text-[12px] text-ink"
                />
              </label>
            </div>
          ) : null}
          <label className="block text-[10.5px] text-muted">
            问题描述
            <textarea
              value={values.description}
              onChange={(event) => setValues({ ...values, description: event.target.value })}
              rows={5}
              maxLength={2000}
              className="focus-ring mt-1 w-full rounded-lg border border-line px-3 py-2 text-[12px] leading-5 text-ink"
            />
          </label>
        </div>
      ) : (
        <div className="mt-4 space-y-2.5 text-[12px]">
          <div className="flex gap-2">
            <span className="w-[52px] shrink-0 text-[10.5px] text-muted">标题</span>
            <span className="flex-1 font-bold">{values.title}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex gap-2">
              <span className="w-[52px] shrink-0 text-[10.5px] text-muted">类别</span>
              <span>{values.category}</span>
            </div>
            <div className="flex gap-2">
              <span className="w-[52px] shrink-0 text-[10.5px] text-muted">优先级</span>
              <span className={values.priority === 'HIGH' ? 'font-bold text-warn' : ''}>
                {PRIORITIES.find((item) => item.value === values.priority)?.label}
              </span>
            </div>
            <div className="flex gap-2">
              <span className="w-[52px] shrink-0 text-[10.5px] text-muted">影响范围</span>
              <span>{values.impact}</span>
            </div>
            <div className="flex gap-2">
              <span className="w-[52px] shrink-0 text-[10.5px] text-muted">联系方式</span>
              <span>{values.contact}</span>
            </div>
          </div>
          <div className="flex gap-2">
            <span className="w-[52px] shrink-0 text-[10.5px] text-muted">关联会话</span>
            <span>当前对话</span>
          </div>
          <div className="rounded-lg bg-[#f8fafc] px-3 py-2 text-[11px] leading-5 text-[#4a5568]">
            <MarkdownText content={values.description} />
          </div>
        </div>
      )}

      {draft.citations?.length ? (
        <div className="mt-3">
          <CitationGroup citations={draft.citations} />
        </div>
      ) : null}
      <div className="mt-3 border-t border-[#eef1f6] pt-3">
        <p className="text-[10.5px] text-success">
          {!ready
            ? '请填写标题和问题描述，按需补齐申请字段。'
            : requestType === 'access'
              ? '确认提交后，管理员会审核所申请的权限。'
              : '提交后由 IT 支持受理，可在「工单」中跟进。'}
        </p>
        {error ? <p className="mt-1 text-[10.5px] text-danger">{error}</p> : null}
        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={submit}
            disabled={submitting || !ready}
            className="h-9 rounded-lg bg-brand px-4 text-[12px] font-bold text-white transition hover:bg-[#2749cc] disabled:opacity-60"
          >
            {submitting ? '提交中…' : '确认提交工单'}
          </button>
          {!manual ? (
            <button
              type="button"
              onClick={() => setEditing((value) => !value)}
              className="h-9 rounded-lg border border-brand-line px-4 text-[12px]"
            >
              {editing ? '完成编辑' : '继续编辑'}
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-brand-line px-3 text-[12px] text-muted"
          >
            取消
          </button>
        </div>
      </div>
    </div>
  );
}
