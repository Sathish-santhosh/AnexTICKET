import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        navy: {
          950: '#07074A',
          900: '#0A0A6C',
          800: '#11118A',
          100: '#E5E7FA',
          50: '#F2F3FC',
        },
        royal: {
          800: '#1E40AF',
          700: '#1D4ED8',
          600: '#2563EB',
          500: '#3B82F6',
          100: '#DBEAFE',
          50: '#EFF6FF',
        },
        coral: {
          600: '#D45743',
          500: '#E96B56',
          100: '#FCE5E0',
          50: '#FDF3F1',
        },
        tealBrand: {
          700: '#2F7374',
          600: '#3A8283',
          500: '#439495',
          100: '#D9ECEC',
          50: '#EEF7F7',
        },
        signalRed: {
          700: '#B91C1C',
          600: '#DC2626',
          500: '#EF4444',
          50: '#FEF2F2',
        },
        signalGreen: {
          700: '#047857',
          600: '#059669',
          500: '#10B981',
          50: '#ECFDF5',
        },
        ink: {
          950: '#0B0F19',
          900: '#111827',
          700: '#334155',
          500: '#64748B',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        glass: '0 10px 32px -12px rgba(10, 10, 108, 0.14), inset 0 1px 0 rgba(255, 255, 255, 0.9)',
        soft: '0 8px 28px -12px rgba(15, 23, 42, 0.1)',
        royal: '0 10px 26px -8px rgba(10, 10, 108, 0.35)',
      },
    },
  },
  plugins: [],
};

export default config;
