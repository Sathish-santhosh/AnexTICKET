/**
 * AnexTicket shared Tailwind preset (colours) — used by admin-web and portal-web:
 *
 *   import anexPreset from '../../packages/config/tailwind/preset';
 *   const config: Config = { presets: [anexPreset], ... };
 *
 * Colour VALUES live in ./theme.css (light + dim-navy dark). This file only maps
 * class names onto those tokens, so both apps share one palette.
 *
 * Text and fills are split on purpose: `text-navy-900` resolves to the readable
 * `--navy-ink`, while `bg-royal-700` resolves to `--accent-fill` (white text on it
 * stays >= 4.5:1). Bars, dots and tints use the palette colours as-is.
 */
const v = (token: string) => `rgb(var(--${token}-rgb) / <alpha-value>)`;

/** navy / sapphire / royal are one scale (portal used "sapphire", admin "navy"/"royal"). */
const navyScale = {
  950: v('navy-d'),
  900: v('navy'),
  800: v('navy'),
  700: v('navy-m'),
  600: v('navy-m'),
  500: v('navy-m'),
  300: v('navy-100'),
  200: v('navy-100'),
  100: v('navy-100'),
  50: v('navy-50'),
};
const redScale = { 700: v('red-d'), 600: v('red'), 500: v('red'), 100: v('red-50'), 50: v('red-50') };
const tealScale = { DEFAULT: v('teal'), 700: v('teal'), 600: v('teal'), 500: v('teal'), 100: v('teal-50'), 50: v('teal-50') };
const orangeScale = {
  700: v('orange'),
  600: v('orange'),
  500: v('orange'),
  100: v('orange-50'),
  50: v('orange-50'),
};

export const anexColors = {
  canvas: { DEFAULT: v('bg'), muted: v('soft'), well: v('soft'), card: v('card') },
  line: { DEFAULT: v('line'), soft: v('line') },
  ink: { 950: v('ink'), 900: v('ink'), 700: v('mute'), 500: v('mute'), 400: v('faint'), 300: v('faint') },
  navy: navyScale,
  sapphire: navyScale,
  royal: navyScale,
  brandRed: { DEFAULT: v('red'), dark: v('red-d'), 50: v('red-50') },
  signalRed: redScale,
  tealBrand: tealScale,
  signalGreen: tealScale,
  coral: orangeScale,
  brandOrange: { DEFAULT: v('orange'), 50: v('orange-50') },
  /** Hero card surface (navy in light, dim navy in dark) */
  hero: v('hero'),
  /** Header + sidebar surface (card colour, per the theme mockup) */
  chrome: v('chrome'),
  /** Modal / drawer backdrop — navy tint, never black */
  scrim: v('scrim'),
};

/** `text-*` overrides: brand colours as TEXT use the AA-checked ink tokens. */
const navyText = { 950: v('navy-ink'), 900: v('navy-ink'), 800: v('navy-ink') };
export const anexText = {
  navy: navyText,
  sapphire: navyText,
  royal: navyText,
  brandRed: { DEFAULT: v('red-ink'), dark: v('red-ink') },
  signalRed: { 700: v('red-ink'), 600: v('red-ink'), 500: v('red-ink') },
  tealBrand: { DEFAULT: v('teal-ink'), 700: v('teal-ink'), 600: v('teal-ink'), 500: v('teal-ink') },
  signalGreen: { 700: v('teal-ink'), 600: v('teal-ink'), 500: v('teal-ink') },
  coral: { 700: v('orange-ink'), 600: v('orange-ink'), 500: v('orange-ink') },
  brandOrange: { DEFAULT: v('orange-ink') },
};

/** `bg-*` overrides: solid fills that carry white text keep >= 4.5:1 contrast. */
const navyFill = { 700: v('accent-fill'), 600: v('accent-fill'), 500: v('accent-fill') };
export const anexFill = {
  navy: navyFill,
  sapphire: navyFill,
  royal: navyFill,
  brandRed: { DEFAULT: v('red-fill') },
  signalRed: { 600: v('red-fill'), 500: v('red-fill') },
  tealBrand: { 700: v('teal-fill-d'), 600: v('teal-fill') },
  signalGreen: { 700: v('teal-fill-d'), 600: v('teal-fill') },
};

/** Gradient stops behind white text (buttons, hero tiles). */
const anexGradient = {
  navy: { 900: v('navy'), ...navyFill },
  sapphire: { 900: v('navy'), ...navyFill },
  royal: { 900: v('navy'), ...navyFill },
  tealBrand: { 700: v('teal-fill-d'), 600: v('teal-fill'), 500: v('teal-fill') },
};

const anexPreset = {
  theme: {
    extend: {
      colors: anexColors,
      textColor: anexText,
      backgroundColor: anexFill,
      gradientColorStops: anexGradient,
    },
  },
};

export default anexPreset;
