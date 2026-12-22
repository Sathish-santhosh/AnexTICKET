'use client';

import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { connectRealtime, type RealtimeStatus } from '@anexticket/api-client';
import { REALTIME_EVENTS, type CustomerTicketRealtimeEvent } from '@anexticket/shared';
import { customerKeys } from './customer-api';

/**
 * Keeps the customer's request list and details live.
 * Socket payloads only say *what* changed; the data is refetched over REST.
 */
export function useLiveTickets(enabled: boolean, onUpdate?: (event: CustomerTicketRealtimeEvent) => void) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const onUpdateRef = useRef(onUpdate);
  onUpdateRef.current = onUpdate;

  useEffect(() => {
    if (!enabled) return;
    return connectRealtime({
      onStatus: setStatus,
      // Catch up on anything missed while disconnected
      onReady: () => void qc.invalidateQueries({ queryKey: customerKeys.tickets() }),
      events: {
        [REALTIME_EVENTS.customerTicketUpdated]: (payload) => {
          const event = payload as CustomerTicketRealtimeEvent;
          void qc.invalidateQueries({ queryKey: customerKeys.ticket(event.ticketId) });
          void qc.invalidateQueries({ queryKey: ['customer', 'tickets', 'list'] });
          void qc.invalidateQueries({ queryKey: customerKeys.sites() });
          onUpdateRef.current?.(event);
        },
      },
    });
  }, [enabled, qc]);

  return enabled ? status : 'offline';
}
