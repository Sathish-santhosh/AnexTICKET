'use client';

import React from 'react';
import { Settings } from 'lucide-react';
import { ACCOUNT_SECTIONS, AccountSettingsSections, SettingsNav } from '@/components/account-settings';
import { AdminShell } from '@/components/admin-shell';
import { PartnerPageHeader } from '@/components/partner-desk-ui';

export default function PartnerSettingsPage() {
  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PartnerPageHeader
          icon={Settings}
          title="Settings"
          subtitle="Your sign-in, profile, alerts and display. Company details live in Company Profile."
        />
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
          <SettingsNav sections={ACCOUNT_SECTIONS} />
          <AccountSettingsSections scope="PARTNER" />
        </div>
      </div>
    </AdminShell>
  );
}
