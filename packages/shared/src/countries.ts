import { CountryCode, getCountries, getCountryCallingCode } from 'libphonenumber-js';

export interface CountryDialOption {
  iso2: string;
  name: string;
  dialCode: string; // includes leading '+'
}

const regionDisplay =
  typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function'
    ? new Intl.DisplayNames(['en'], { type: 'region' })
    : null;

function resolveCountryName(iso2: string): string {
  try {
    return regionDisplay?.of(iso2) ?? iso2;
  } catch {
    return iso2;
  }
}

function buildCountries(): CountryDialOption[] {
  const list: CountryDialOption[] = getCountries().map((iso2: CountryCode) => ({
    iso2,
    name: resolveCountryName(iso2),
    dialCode: `+${getCountryCallingCode(iso2)}`,
  }));

  list.sort((a, b) => {
    if (a.iso2 === 'IN') return -1;
    if (b.iso2 === 'IN') return 1;
    return a.name.localeCompare(b.name);
  });

  return list;
}

export const COUNTRIES: readonly CountryDialOption[] = buildCountries();

export const DEFAULT_COUNTRY: CountryDialOption =
  COUNTRIES.find((c) => c.iso2 === 'IN') ?? { iso2: 'IN', name: 'India', dialCode: '+91' };

const SORTED_BY_DIAL_LENGTH = [...COUNTRIES].sort((a, b) => {
  if (b.dialCode.length !== a.dialCode.length) {
    return b.dialCode.length - a.dialCode.length;
  }
  if (a.iso2 === 'IN') return -1;
  if (b.iso2 === 'IN') return 1;
  if (a.iso2 === 'US') return -1;
  if (b.iso2 === 'US') return 1;
  return a.name.localeCompare(b.name);
});

export function findCountryByIso(iso2: string): CountryDialOption {
  return COUNTRIES.find((c) => c.iso2 === iso2.toUpperCase()) ?? DEFAULT_COUNTRY;
}

export function parseE164ToCountryAndNational(raw: string): {
  country: CountryDialOption;
  nationalNumber: string;
} {
  const cleaned = raw.trim().replace(/[\s()-]/g, '');
  if (!cleaned) {
    return { country: DEFAULT_COUNTRY, nationalNumber: '' };
  }
  if (cleaned.startsWith('+')) {
    const matched = SORTED_BY_DIAL_LENGTH.find((c) => cleaned.startsWith(c.dialCode));
    if (matched) {
      return {
        country: matched,
        nationalNumber: cleaned.slice(matched.dialCode.length).replace(/\D/g, ''),
      };
    }
  }
  return {
    country: DEFAULT_COUNTRY,
    nationalNumber: cleaned.replace(/\D/g, ''),
  };
}
