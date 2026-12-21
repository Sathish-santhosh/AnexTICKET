import type { Config } from 'tailwindcss';

import anexPreset from '../../packages/config/tailwind/preset';

/**
 * AnexTicket Support Portal — Tailwind config.
 * Colours come from the SHARED preset (packages/config/tailwind/preset.ts) and
 * the shared tokens in packages/config/tailwind/theme.css — same palette as the
 * Operations Console. Change colours there, not here.
 */
const config: Config = {
  presets: [anexPreset],
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        glass: 'var(--shadow-card)',
        royal: '0 10px 26px -10px rgb(var(--accent-fill-rgb) / 0.45), inset 0 1px 0 rgb(255 255 255 / 0.22)',
        soft: 'var(--shadow-card)',
        panel: 'var(--shadow-pop)',
      },
      keyframes: {
        floatSlow: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        floatDelayed: {
          '0%, 100%': { transform: 'translateY(0px)' },
          '50%': { transform: 'translateY(8px)' },
        },
        pulseRing: {
          '0%': { transform: 'scale(0.92)', opacity: '0.75' },
          '70%': { transform: 'scale(1.45)', opacity: '0' },
          '100%': { transform: 'scale(1.45)', opacity: '0' },
        },
        dashFlow: {
          to: { strokeDashoffset: '-36' },
        },
        fadeUp: {
          from: { opacity: '0', transform: 'translateY(10px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        radarSweep: {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(360deg)' },
        },
        orbDrift: {
          '0%, 100%': { transform: 'translate(0px, 0px) scale(1)' },
          '50%': { transform: 'translate(18px, -14px) scale(1.06)' },
        },
      },
      animation: {
        'float-slow': 'floatSlow 6.5s ease-in-out infinite',
        'float-delayed': 'floatDelayed 7.5s ease-in-out infinite',
        'pulse-ring': 'pulseRing 2.6s cubic-bezier(0.215, 0.61, 0.355, 1) infinite',
        'dash-flow': 'dashFlow 2.2s linear infinite',
        'fade-up': 'fadeUp 0.35s ease-out both',
        'radar-sweep': 'radarSweep 14s linear infinite',
        'orb-drift': 'orbDrift 11s ease-in-out infinite',
      },
    },
  },
  plugins: [],
};

export default config;
