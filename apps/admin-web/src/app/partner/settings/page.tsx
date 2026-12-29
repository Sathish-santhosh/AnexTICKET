'use client';

import React from 'react';
import { Building2, Settings } from 'lucide-react';
import { ACCOUNT_SECTIONS, AccountSettingsSections, SettingsNav } from '@/components/account-settings';
import { AdminShell } from '@/components/admin-shell';
import { Banner, PageHeader } from '@/components/list-kit';

export default function PartnerSettingsPage() {
  return (
    <AdminShell scope="PARTNER">
      <div className="space-y-5">
        <PageHeader
          icon={Settings}
          title="Settings"
          subtitle="Your own sign-in, profile, alerts and display. These apply to you only, not to the rest of your team."
          actions={[{ label: 'Company profile', icon: Building2, href: '/partner/profile', hint: 'Company name, GSTIN, contact' }]}
        />
        <Banner kind="info">
          Company details (legal name, GSTIN, address) are on Company Profile. Coverage and documents have their own pages in the sidebar.
        </Banner>
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[220px_minmax(0,1fr)]">
          <SettingsNav sections={ACCOUNT_SECTIONS} />
          <AccountSettingsSections scope="PARTNER" />
        </div>
      </div>
    </AdminShell>
  );
}
