import { create } from 'zustand';

interface AdminUiState {
  sidebarOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  auditActionFilter: string;
  setAuditActionFilter: (action: string) => void;
  partnerPincodeQuery: string;
  setPartnerPincodeQuery: (q: string) => void;
}

/** Lightweight client-only UI state store (Zustand). Server data lives in TanStack Query. */
export const useAdminUiStore = create<AdminUiState>((set) => ({
  sidebarOpen: false,
  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),
  auditActionFilter: '',
  setAuditActionFilter: (auditActionFilter) => set({ auditActionFilter }),
  partnerPincodeQuery: '',
  setPartnerPincodeQuery: (partnerPincodeQuery) => set({ partnerPincodeQuery }),
}));
