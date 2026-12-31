export type CommsChannel = 'WhatsApp' | 'Email';

export type CommsEventType =
  | 'TASK_ASSIGNED'
  | 'APPROACHING_DEADLINE'
  | 'PENDING_REMINDER'
  | 'OVERDUE'
  | 'AWAITING_APPROVAL'
  | 'COMPLETED'
  | 'REASSIGNED'
  | 'MANUAL_FOLLOWUP'
  | 'ESCALATION';

export const COMMS_EVENT_LABELS: Record<CommsEventType, string> = {
  TASK_ASSIGNED: 'Newly Assigned Task',
  APPROACHING_DEADLINE: 'Approaching Deadline',
  PENDING_REMINDER: 'Pending Task Reminder',
  OVERDUE: 'Overdue Task Alert',
  AWAITING_APPROVAL: 'Awaiting Approval',
  COMPLETED: 'Completed Task',
  REASSIGNED: 'Reassigned Task',
  MANUAL_FOLLOWUP: 'Follow-Up Reminder',
  ESCALATION: 'Management Escalation',
};

export const TASK_DEPARTMENTS = [
  'Merchandising',
  'Purchasing',
  'Fabric',
  'Trims',
  'Stores',
  'Sampling',
  'Cutting',
  'Printing',
  'Embroidery',
  'Sewing',
  'Finishing',
  'Quality',
  'Packing & Dispatch',
  'Accounts',
  'HR',
  'Management',
] as const;

export const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'] as const;

export const TASK_STATUSES = [
  'Pending',
  'In Progress',
  'Awaiting Approval',
  'Completed',
  'Overdue',
] as const;

export interface TaskMessageContext {
  employeeName: string;
  taskName: string;
  department: string;
  description: string;
  priority: string;
  assignedDate: string;
  dueDate: string;
  status?: string;
}

function safe(v: string | undefined | null, fallback = '—'): string {
  const s = String(v ?? '').trim();
  return s || fallback;
}

export function normalizeWhatsAppPhone(raw: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.length === 10) return `91${digits}`; // Default India country code (+91) for Tiruppur mobile numbers
  if (digits.length === 11 && digits.startsWith('0')) return `91${digits.slice(1)}`;
  return digits;
}

export function buildWhatsAppTaskMessage(ctx: TaskMessageContext, eventType: CommsEventType = 'TASK_ASSIGNED'): string {
  const headline =
    eventType === 'OVERDUE'
      ? 'This is an urgent reminder that your assigned task is OVERDUE.'
      : eventType === 'APPROACHING_DEADLINE'
        ? 'This is a reminder that your assigned task is approaching its deadline.'
        : eventType === 'PENDING_REMINDER' || eventType === 'MANUAL_FOLLOWUP'
          ? 'This is a gentle follow-up reminder on your pending task.'
          : eventType === 'AWAITING_APPROVAL'
            ? 'This task is awaiting your review and approval.'
            : eventType === 'COMPLETED'
              ? 'This task has been marked as COMPLETED.'
              : eventType === 'REASSIGNED'
                ? 'A task has been reassigned to you.'
                : eventType === 'ESCALATION'
                  ? 'ESCALATION NOTICE: The following task requires urgent management attention.'
                  : 'A new task has been assigned to you.';

  const closing =
    eventType === 'COMPLETED'
      ? 'Thank you for completing this task in the ERP system.'
      : eventType === 'ESCALATION'
        ? 'Kindly intervene and advise the concerned team member immediately.'
        : eventType === 'AWAITING_APPROVAL'
          ? 'Kindly review and approve the task in the ERP system.'
          : 'Kindly review the task and complete it within the given timeline.\n\nPlease update the task status in the ERP system.';

  return [
    `Dear ${safe(ctx.employeeName, 'Team Member')},`,
    '',
    headline,
    '',
    `Task: ${safe(ctx.taskName)}`,
    `Department: ${safe(ctx.department)}`,
    `Description: ${safe(ctx.description, 'As discussed')}`,
    `Priority: ${safe(ctx.priority, 'Medium')}`,
    `Assigned Date: ${safe(ctx.assignedDate)}`,
    `Target Completion Date: ${safe(ctx.dueDate)}`,
    '',
    closing,
    '',
    'Regards,',
    'Ayngaran Apparels Management.',
  ].join('\n');
}

export function buildEmailTaskSubject(ctx: TaskMessageContext, eventType: CommsEventType = 'TASK_ASSIGNED'): string {
  const prefix =
    eventType === 'OVERDUE'
      ? 'Overdue Task Reminder'
      : eventType === 'APPROACHING_DEADLINE'
        ? 'Task Deadline Approaching'
        : eventType === 'PENDING_REMINDER' || eventType === 'MANUAL_FOLLOWUP'
          ? 'Task Follow-Up Reminder'
          : eventType === 'AWAITING_APPROVAL'
            ? 'Task Awaiting Approval'
            : eventType === 'COMPLETED'
              ? 'Task Completed'
              : eventType === 'REASSIGNED'
                ? 'Task Reassigned'
                : eventType === 'ESCALATION'
                  ? 'ESCALATION – Urgent Task'
                  : 'New Task Assigned';
  return `${prefix} – ${safe(ctx.taskName, 'Task')} – ${safe(ctx.department, 'General')}`;
}

export function buildEmailTaskBody(ctx: TaskMessageContext, eventType: CommsEventType = 'TASK_ASSIGNED'): string {
  const intro =
    eventType === 'OVERDUE'
      ? 'This is an urgent reminder that the following task assigned through the Ayngaran Apparels ERP system is overdue.'
      : eventType === 'APPROACHING_DEADLINE'
        ? 'This is a reminder that the following task assigned through the Ayngaran Apparels ERP system is approaching its target completion date.'
        : eventType === 'PENDING_REMINDER' || eventType === 'MANUAL_FOLLOWUP'
          ? 'This is a follow-up reminder regarding the pending task below in the Ayngaran Apparels ERP system.'
          : eventType === 'AWAITING_APPROVAL'
            ? 'The following task in the Ayngaran Apparels ERP system is awaiting your approval.'
            : eventType === 'COMPLETED'
              ? 'The following task has been completed in the Ayngaran Apparels ERP system.'
              : eventType === 'REASSIGNED'
                ? 'The following task has been reassigned to you through the Ayngaran Apparels ERP system.'
                : eventType === 'ESCALATION'
                  ? 'ESCALATION NOTICE: The following task requires urgent attention from the Department Head / Management.'
                  : 'This is to inform you that a new task has been assigned to you through the Ayngaran Apparels ERP system.';

  const closing =
    eventType === 'COMPLETED'
      ? 'Thank you for updating the status in the ERP system.'
      : eventType === 'ESCALATION'
        ? 'Kindly review this escalation and instruct the concerned employee to close the task at the earliest.'
        : eventType === 'AWAITING_APPROVAL'
          ? 'Kindly review the work and record your approval status in the ERP system.'
          : 'Kindly take the necessary action and complete the task within the specified timeline.\n\nPlease update the progress and completion status in the ERP system.';

  return [
    `Dear ${safe(ctx.employeeName, 'Team Member')},`,
    '',
    intro,
    '',
    'Please find the task details below:',
    '',
    `Task Name: ${safe(ctx.taskName)}`,
    `Department: ${safe(ctx.department)}`,
    `Task Description: ${safe(ctx.description, 'As discussed')}`,
    `Priority: ${safe(ctx.priority, 'Medium')}`,
    `Assigned Date: ${safe(ctx.assignedDate)}`,
    `Target Completion Date: ${safe(ctx.dueDate)}`,
    '',
    closing,
    '',
    'Regards,',
    'Ayngaran Apparels Management.',
  ].join('\n');
}
