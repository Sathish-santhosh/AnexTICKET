import { create } from 'zustand';

export type NavLayoutMode = 'sidebar' | 'dock';

interface AdminUiState {
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  sidebarCollapsed: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebarCollapsed: () => void;
  navLayout: NavLayoutMode;
  setNavLayout: (mode: NavLayoutMode) => void;
  auditActionFilter: string;
  setAuditActionFilter: (action: string) => void;
  partnerPincodeQuery: string;
  setPartnerPincodeQuery: (q: string) => void;
}

/** Lightweight client-only UI state store (Zustand). Server data lives in TanStack Query. */
export const useAdminUiStore = create<AdminUiState>((set) => ({
  sidebarOpen: false,
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  sidebarCollapsed: false,
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  toggleSidebarCollapsed: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
  navLayout: 'sidebar',
  setNavLayout: (navLayout) => set({ navLayout }),
  auditActionFilter: '',
  setAuditActionFilter: (auditActionFilter) => set({ auditActionFilter }),
  partnerPincodeQuery: '',
  setPartnerPincodeQuery: (partnerPincodeQuery) => set({ partnerPincodeQuery }),
}));
