'use client';

import { AdminShell } from '@/components/admin-shell';
import { NotificationsCenter } from '@/components/notifications-center';

export default function PartnerNotificationsPage() {
  return (
    <AdminShell scope="PARTNER">
      <NotificationsCenter />
    </AdminShell>
  );
}
