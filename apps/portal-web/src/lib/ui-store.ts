'use client';

import { create } from 'zustand';

interface PortalUiState {
  pincodeQuery: string;
  setPincodeQuery: (query: string) => void;
}

/** Lightweight client-only UI state store (Zustand). */
export const usePortalUiStore = create<PortalUiState>((set) => ({
  pincodeQuery: '600040',
  setPincodeQuery: (pincodeQuery) => set({ pincodeQuery }),
}));
