/**
 * Phase 4e: change the engineer, return a request to AnexSECURE, reallocate it.
 * - Partner desk changes the engineer before the work starts on site, or while
 *   the job is on hold (an engineer on site puts it on hold first).
 * - Partner desk returns a request it cannot serve before the visit begins.
 * - AnexSECURE moves a request to another partner up to the same point.
 * SLA clocks never restart: the customer's promise stays as it was.
 */
import { z } from 'zod';
import { TicketStatus } from './enums';

export const ENGINEER_CHANGEABLE_STATUSES: readonly TicketStatus[] = ['ENGINEER_ASSIGNED', 'ON_THE_WAY', 'ON_HOLD'];
export const RETURNABLE_STATUSES: readonly TicketStatus[] = ['ALLOCATED', 'ENGINEER_ASSIGNED'];
export const REALLOCATABLE_STATUSES: readonly TicketStatus[] = [
  'ALLOCATED',
  'ENGINEER_ASSIGNED',
  'ON_THE_WAY',
  'ON_HOLD',
];

const reason = z.string().trim().min(10, 'Give the reason in a few words (at least 10 characters)').max(500);

export const changeEngineerSchema = z.object({
  engineerId: z.string().uuid('Choose an engineer'),
  reason,
  expectedVersion: z.number().int().min(1).optional(),
});
export type ChangeEngineerInput = z.infer<typeof changeEngineerSchema>;

export const returnToAdminSchema = z.object({
  reason,
  expectedVersion: z.number().int().min(1).optional(),
});
export type ReturnToAdminInput = z.infer<typeof returnToAdminSchema>;

export const reallocateTicketSchema = z.object({
  partnerId: z.string().uuid('Choose a partner'),
  /** Internal: why the request moves (audit + admin timeline). */
  reason,
  /** Optional note the new partner sees. */
  note: z.string().trim().max(500).optional(),
  expectedVersion: z.number().int().min(1).optional(),
});
export type ReallocateTicketInput = z.infer<typeof reallocateTicketSchema>;
