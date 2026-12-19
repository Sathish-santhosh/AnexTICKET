/**
 * AnexTicket (AnexGATE / AnexSECURE) Brand Palette — Soft Enterprise Light (60-30-10 Rule)
 *
 * Designed for low glare and comfortable multi-hour operations use:
 * - 60% Layered Neutral Canvas (Cool Pearl + Muted Rail + Soft Elevated Cards):
 *     Canvas: #EDF1F7 · Chrome/Rail: #E5EAF2 · Card: #F9FAFC · Border: #D7DFEA · Ink: #1B2434
 * - 30% Brand Structure (Deep Royal Navy #0A0A6C + Refined Royal Blue #2146B8):
 *     Primary buttons, active navigation, brand headers, focus rings
 * - 10% High-Signal Accents (Coral #E96B56 / Red #DC2626 + Teal #439495 / Green #059669):
 *     Teal/Green: healthy, verified, active, completed, intact
 *     Coral/Red:  critical SLA, firewall, alerts, destructive actions, errors
 */
export const BRAND_COLORS = {
  canvas: '#EDF1F7',
  chrome: '#E5EAF2',
  surface: '#F9FAFC',
  surfaceElevated: '#FFFFFF',
  surfaceWell: '#F2F5FA',
  border: '#D7DFEA',
  ink: '#1B2434',
  inkBody: '#3B475C',
  inkMuted: '#64748B',
  navy: {
    deep: '#0A0A6C',
    refined: '#14147A',
    royal: '#1E42B8',
    bright: '#2A59D1',
    soft: '#E6EBFA',
  },
  coral: {
    primary: '#E96B56',
    soft: '#FBECE9',
    red: '#C92A2A',
    redSoft: '#FDECEC',
  },
  teal: {
    primary: '#439495',
    soft: '#E4F1F1',
    green: '#0A7E5C',
    greenSoft: '#E3F4EE',
  },
} as const;
