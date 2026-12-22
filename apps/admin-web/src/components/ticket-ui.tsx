'use client';

import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { Priority, ProductLine, TicketStatus } from '@anexticket/shared';

/** Admin wording for service-request status / priority (internal view; customers see softer labels). */

export const PRODUCT_LABEL: Record<ProductLine, string> = {
  CCTV: 'CCTV & Surveillance',
  ROUTER: 'Routers & Networking',
  FIREWALL: 'Firewalls & Security',
  OT_SHIELD: 'OT Shield & ICS',
};

const STATUS_CHIP: Record<TicketStatus, string> = {
  CREATED: 'chip-red',
  ADMIN_TRIAGE: 'chip-navy',
  ALLOCATED: 'chip-navy',
  ENGINEER_ASSIGNED: 'chip-teal',
  ON_THE_WAY: 'chip-teal',
  REACHED: 'chip-teal',
  IN_PROGRESS: 'chip-teal',
  ON_HOLD: 'chip-org',
  PENDING_CONFIRMATION: 'chip-org',
  COMPLETED: 'chip-teal',
  CLOSED: 'bg-canvas-muted text-ink-500',
  CANCELLED: 'bg-canvas-muted text-ink-500',
  REOPENED: 'chip-red',
};

const STATUS_LABEL: Record<TicketStatus, string> = {
  CREATED: 'New',
  ADMIN_TRIAGE: 'In triage',
  ALLOCATED: 'Allocated',
  ENGINEER_ASSIGNED: 'Engineer assigned',
  ON_THE_WAY: 'On the way',
  REACHED: 'On site',
  IN_PROGRESS: 'In progress',
  ON_HOLD: 'On hold',
  PENDING_CONFIRMATION: 'Awaiting confirmation',
  COMPLETED: 'Completed',
  CLOSED: 'Closed',
  CANCELLED: 'Cancelled',
  REOPENED: 'Reopened',
};

export function statusLabel(status: TicketStatus): string {
  return STATUS_LABEL[status];
}

/** label overrides the admin wording (e.g. partner desk labels). */
export function StatusBadge({ status, label }: { status: TicketStatus; label?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${STATUS_CHIP[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      {label ?? STATUS_LABEL[status]}
    </span>
  );
}

const PRIORITY_CHIP: Record<Priority, string> = {
  CRITICAL: 'bg-brandRed text-white',
  HIGH: 'chip-org',
  NORMAL: 'chip-navy',
  LOW: 'bg-canvas-muted text-ink-500',
};

export function PriorityBadge({ priority }: { priority: Priority }) {
  return (
    <span
      className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold ${PRIORITY_CHIP[priority]}`}
    >
      {priority === 'CRITICAL' && <AlertTriangle className="h-3 w-3" aria-hidden="true" />}
      {priority.charAt(0) + priority.slice(1).toLowerCase()}
    </span>
  );
}

export function formatAge(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  if (h < 48) return `${h}h ${minutes % 60}m`;
  return `${Math.floor(h / 24)}d`;
}
