import React from 'react';
import { AlertTriangle, Eye, Loader2, Pencil, Trash2, X } from 'lucide-react';

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-slate-200">
      <div className="min-w-0">
        <h1 className="font-display text-xl font-semibold text-[#0F223D] tracking-tight">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-1 text-sm text-slate-500 max-w-2xl">{subtitle}</p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      )}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  subtext,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  subtext?: string;
  tone?: 'default' | 'teal' | 'amber' | 'rose' | 'navy';
}) {
  const valueClass =
    tone === 'teal'
      ? 'text-[#0F766E]'
      : tone === 'amber'
        ? 'text-amber-700'
        : tone === 'rose'
          ? 'text-rose-700'
          : tone === 'navy'
            ? 'text-[#0F223D]'
            : 'text-slate-900';
  return (
    <div className="bg-white border border-slate-200 rounded-lg px-4 py-3.5">
      <div className="text-xs font-medium text-slate-500 truncate">{label}</div>
      <div className={`mt-1.5 font-mono text-xl font-semibold tabular-nums ${valueClass}`}>
        {value}
      </div>
      {subtext && (
        <div className="mt-1 text-xs text-slate-500 truncate">{subtext}</div>
      )}
    </div>
  );
}

export function StatusText({ status }: { status: string }) {
  const norm = status.toLowerCase();
  let color = 'text-slate-600';
  if (
    ['approved', 'pass', 'paid', 'dispatched', 'delivered', 'ready', 'active', 'present', 'shipped', 'posted', 'verified', 'closed cap', 'completed'].some(
      (k) => norm.includes(k),
    )
  ) {
    color = 'text-emerald-700';
  } else if (
    ['pending', 'submitted', 'in progress', 'partial', 'packing', 'quotation', 'requisition', 'conditional', 'half day', 'in transit', 'sewing', 'cutting', 'finishing', 'sampling', 'draft', 'issued', 'enquiry', 'confirmed', 'review'].some(
      (k) => norm.includes(k),
    )
  ) {
    color = 'text-amber-700';
  } else if (
    ['rejected', 'fail', 'overdue', 'open cap', 'cancelled', 'absent', 'unpaid'].some((k) =>
      norm.includes(k),
    )
  ) {
    color = 'text-rose-700';
  }
  return <span className={`text-xs font-semibold whitespace-nowrap ${color}`}>{status}</span>;
}

export function Modal({
  open,
  title,
  onClose,
  children,
  maxWidth = 'max-w-2xl',
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
      role="dialog"
      aria-modal="true"
    >
      <div
        className={`w-full ${maxWidth} bg-white border border-slate-200 rounded-lg shadow-xl max-h-[90vh] flex flex-col`}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-[#0F223D]">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

export function FormField({
  label,
  required,
  children,
  className = '',
}: {
  label: string;
  required?: boolean;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="block text-xs font-medium text-slate-600 mb-1">
        {label}
        {required && <span className="text-rose-600 ml-0.5">*</span>}
      </span>
      {children}
    </label>
  );
}

export const inputClass =
  'w-full h-9 px-3 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/25 focus:border-[#0D9488]';

export const selectClass =
  'w-full h-9 px-2.5 text-sm bg-white border border-slate-300 rounded-md text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/25 focus:border-[#0D9488]';

export const textareaClass =
  'w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-md text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0D9488]/25 focus:border-[#0D9488]';

export const btnPrimary =
  'inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-[#0F223D] hover:bg-[#173054] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50';

export const btnTeal =
  'inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-[#0F766E] hover:bg-[#0D9488] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50';

export const btnSecondary =
  'inline-flex items-center justify-center gap-1.5 h-9 px-3.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50';

export const btnDanger =
  'inline-flex items-center justify-center gap-1.5 h-9 px-4 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50';

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="py-12 px-4 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50/50">
      <div className="text-sm font-semibold text-slate-700">{title}</div>
      <div className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">{description}</div>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function RowActionButtons({
  label,
  onView,
  onEdit,
  onDelete,
  extra,
}: {
  label: string;
  onView?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="inline-flex items-center justify-end gap-1.5 whitespace-nowrap">
      {extra}
      {onView && (
        <button
          type="button"
          onClick={onView}
          title={`View ${label}`}
          aria-label={`View ${label}`}
          className="p-1.5 rounded-md border border-slate-200 text-[#0F766E] hover:bg-teal-50 hover:border-teal-300 transition-colors cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5" />
        </button>
      )}
      {onEdit && (
        <button
          type="button"
          onClick={onEdit}
          title={`Edit ${label}`}
          aria-label={`Edit ${label}`}
          className="p-1.5 rounded-md border border-slate-200 text-[#0F223D] hover:bg-slate-100 hover:border-slate-300 transition-colors cursor-pointer"
        >
          <Pencil className="w-3.5 h-3.5" />
        </button>
      )}
      {onDelete && (
        <button
          type="button"
          onClick={onDelete}
          title={`Delete ${label}`}
          aria-label={`Delete ${label}`}
          className="p-1.5 rounded-md border border-slate-200 text-rose-600 hover:bg-rose-50 hover:border-rose-300 transition-colors cursor-pointer"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function ConfirmDeleteModal({
  open,
  title,
  entityLabel,
  hint,
  linkedWarning,
  forceButtonLabel,
  buttonLabel = 'Delete',
  busy = false,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  entityLabel: React.ReactNode;
  hint?: string;
  linkedWarning?: string;
  forceButtonLabel?: string;
  buttonLabel?: string;
  busy?: boolean;
  onClose: () => void;
  onConfirm: (force: boolean) => void;
}) {
  return (
    <Modal open={open} title={title} onClose={onClose} maxWidth="max-w-md">
      <div className="space-y-4">
        <p className="text-sm text-slate-600">
          Are you sure you want to permanently delete {entityLabel}?
        </p>
        {linkedWarning ? (
          <div className="flex items-start gap-2.5 p-3 rounded-md bg-amber-50 border border-amber-200 text-xs text-amber-900">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">Linked records detected</p>
              <p>{linkedWarning}</p>
            </div>
          </div>
        ) : (
          hint && <p className="text-xs text-slate-500">{hint}</p>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button type="button" disabled={busy} onClick={onClose} className={btnSecondary}>
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(Boolean(linkedWarning))}
            className={btnDanger}
          >
            {busy ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Deleting...
              </>
            ) : (
              <>
                <Trash2 className="w-3.5 h-3.5" />
                {linkedWarning ? (forceButtonLabel || 'Delete with linked records') : buttonLabel}
              </>
            )}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function DetailGrid({
  items,
  columns = 'sm:grid-cols-2',
}: {
  items: Array<{ label: string; value: React.ReactNode; mono?: boolean; span?: boolean }>;
  columns?: string;
}) {
  return (
    <dl className={`grid ${columns} gap-x-5 gap-y-3.5 text-sm`}>
      {items.map((item) => (
        <div key={item.label} className={item.span ? 'sm:col-span-2' : ''}>
          <dt className="text-xs font-medium text-slate-500">{item.label}</dt>
          <dd className={`mt-0.5 text-slate-900 break-words ${item.mono ? 'font-mono tabular-nums text-xs' : ''}`}>
            {item.value === null || item.value === undefined || item.value === '' ? '—' : item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

