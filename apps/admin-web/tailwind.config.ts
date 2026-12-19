import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        canvas: {
          DEFAULT: '#EDF1F7',
          muted: '#E5EAF2',
          well: '#F2F5FA',
          card: '#FAFBFE',
        },
        line: {
          DEFAULT: '#D7DFEA',
          soft: '#E3E8F0',
        },
        navy: {
          950: '#07074A',
          900: '#0A0A6C',
          800: '#16167D',
          100: '#E2E6F7',
          50: '#EEF0FA',
        },
        royal: {
          800: '#1A3A9E',
          700: '#1E42B8',
          600: '#2A59D1',
          500: '#3D6BE0',
          100: '#DCE5FB',
          50: '#EEF2FC',
        },
        coral: {
          600: '#CF5844',
          500: '#E96B56',
          100: '#F8DDD7',
          50: '#FBECE9',
        },
        tealBrand: {
          700: '#2E6B6C',
          600: '#397F80',
          500: '#439495',
          100: '#D3E8E8',
          50: '#E8F3F3',
        },
        signalRed: {
          700: '#A52424',
          600: '#C92A2A',
          500: '#E03131',
          50: '#FBECEC',
        },
        signalGreen: {
          700: '#086A4D',
          600: '#0A7E5C',
          500: '#129B72',
          50: '#E5F4EE',
        },
        ink: {
          950: '#151D2C',
          900: '#1F293B',
          700: '#3C485E',
          500: '#627086',
        },
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'monospace'],
      },
      boxShadow: {
        glass: '0 10px 28px -12px rgba(15, 23, 42, 0.10), 0 2px 6px -2px rgba(15, 23, 42, 0.04)',
        royal: '0 8px 20px -8px rgba(10, 10, 108, 0.34)',
        soft: '0 2px 12px -4px rgba(15, 23, 42, 0.07), 0 1px 2px rgba(15, 23, 42, 0.03)',
        panel: '0 16px 40px -18px rgba(10, 10, 108, 0.14), 0 2px 8px -2px rgba(15, 23, 42, 0.05)',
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
