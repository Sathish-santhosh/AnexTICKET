/**
 * AnexTicket (AnexGATE / AnexSECURE) Brand Palette — Light Theme 60-30-10 Rule
 *
 * - 60% Neutral Canvas & Crisp Surfaces (White / Soft Ice + Black ink):
 *     Canvas: #F6F8FC · Surface: #FFFFFF · Border: #E2E8F0 · Text: #0F172A
 * - 30% Brand Structure (Deep Royal Navy #0A0A6C + Royal Blue #1D4ED8 / #2563EB):
 *     Primary buttons, active navigation, brand headers, focus rings, links
 * - 10% High-Signal Accents (Coral #E96B56 / Red #DC2626 + Teal #439495 / Green #059669):
 *     Teal/Green: healthy, verified, active, completed, intact
 *     Coral/Red:  critical SLA, firewall, alerts, destructive actions, errors
 */
export const BRAND_COLORS = {
  white: '#FFFFFF',
  canvas: '#F6F8FC',
  surfaceTint: '#EEF2FA',
  black: '#0F172A',
  inkMuted: '#475569',
  navy: {
    deep: '#0A0A6C',
    royal: '#1D4ED8',
    bright: '#2563EB',
    soft: '#DBEAFE',
  },
  coral: {
    primary: '#E96B56',
    soft: '#FDF0EE',
    red: '#DC2626',
    redSoft: '#FEE2E2',
  },
  teal: {
    primary: '#439495',
    soft: '#EBF5F5',
    green: '#059669',
    greenSoft: '#ECFDF5',
  },
} as const;
