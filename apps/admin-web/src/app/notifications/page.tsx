'use client';

import { AdminShell } from '@/components/admin-shell';
import { NotificationsCenter } from '@/components/notifications-center';

export default function AdminNotificationsPage() {
  return (
    <AdminShell>
      <NotificationsCenter />
    </AdminShell>
  );
}
