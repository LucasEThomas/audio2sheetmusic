import { isAdSlotConfigured } from './config';

/** localStorage key for the footer ad choice. */
export const CONSENT_STORAGE_KEY = 'audio2sheet.ad-consent';

export type ConsentChoice = 'accepted' | 'rejected';

export interface ConsentStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface RegionSignals {
  timeZone?: string;
  languages?: readonly string[];
}

export interface AdLoadPlan {
  /** When false, leave the slot empty and do not request an ad. */
  load: boolean;
  /**
   * When true, set `requestNonPersonalizedAds` before the ad request.
   * Reject takes this path.
   */
  requestNonPersonalizedAds: boolean;
}

export interface AdRequest {
  requestNonPersonalizedAds?: 1;
}

const CONSENT_REGIONS = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU',
  'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
  'IS', 'LI', 'NO',
  'GB', 'UK',
  'AX', 'GI', 'GF', 'GP', 'MQ', 'RE', 'YT', 'MF', 'BL', 'PM',
]);

/** Languages that are a strong EU/EEA/UK signal when the tag has no region. */
const CONSENT_LANGUAGES = new Set([
  'bg', 'ca', 'cs', 'cy', 'da', 'de', 'el', 'et', 'eu', 'fi', 'fy', 'ga', 'gd', 'gl',
  'hr', 'hu', 'is', 'it', 'lb', 'lt', 'lv', 'mt', 'nb', 'nl', 'nn', 'no', 'pl', 'ro',
  'sk', 'sl', 'sv',
]);

const CONSENT_TIMEZONES = new Set([
  'Europe/Amsterdam',
  'Europe/Athens',
  'Europe/Belfast',
  'Europe/Berlin',
  'Europe/Bratislava',
  'Europe/Brussels',
  'Europe/Bucharest',
  'Europe/Budapest',
  'Europe/Busingen',
  'Europe/Copenhagen',
  'Europe/Dublin',
  'Europe/Gibraltar',
  'Europe/Guernsey',
  'Europe/Helsinki',
  'Europe/Isle_of_Man',
  'Europe/Jersey',
  'Europe/Lisbon',
  'Europe/Ljubljana',
  'Europe/London',
  'Europe/Luxembourg',
  'Europe/Madrid',
  'Europe/Malta',
  'Europe/Mariehamn',
  'Europe/Nicosia',
  'Europe/Oslo',
  'Europe/Paris',
  'Europe/Prague',
  'Europe/Riga',
  'Europe/Rome',
  'Europe/Sofia',
  'Europe/Stockholm',
  'Europe/Tallinn',
  'Europe/Vaduz',
  'Europe/Vienna',
  'Europe/Vilnius',
  'Europe/Warsaw',
  'Europe/Zagreb',
  'Atlantic/Azores',
  'Atlantic/Canary',
  'Atlantic/Madeira',
  'Atlantic/Reykjavik',
  'Arctic/Longyearbyen',
  'Africa/Ceuta',
  'Asia/Nicosia',
  'America/Cayenne',
  'America/Guadeloupe',
  'America/Marigot',
  'America/Martinique',
  'America/Miquelon',
  'America/St_Barthelemy',
  'Indian/Mayotte',
  'Indian/Reunion',
]);

export function readConsent(storage: ConsentStorage): ConsentChoice | null {
  try {
    const value = storage.getItem(CONSENT_STORAGE_KEY);
    if (value === 'accepted' || value === 'rejected') return value;
    return null;
  } catch {
    return null;
  }
}

export function writeConsent(storage: ConsentStorage, choice: ConsentChoice): void {
  try {
    storage.setItem(CONSENT_STORAGE_KEY, choice);
  } catch {
    /* Private mode can reject storage. The choice still applies for this visit. */
  }
}

/**
 * EU/EEA/UK visitors need a choice before a personalized ad.
 * Timezone is checked first, then language tags (`en-GB`, bare `de`, not bare `en`).
 */
export function needsConsent(signals: RegionSignals): boolean {
  const zone = signals.timeZone?.trim();
  if (zone && CONSENT_TIMEZONES.has(zone)) return true;
  for (const language of signals.languages ?? []) {
    if (languageImpliesConsent(language)) return true;
  }
  return false;
}

export function adLoadPlan(input: { choice: ConsentChoice | null; needsConsent: boolean }): AdLoadPlan {
  if (input.choice === 'rejected') return { load: true, requestNonPersonalizedAds: true };
  if (input.choice === 'accepted') return { load: true, requestNonPersonalizedAds: false };
  if (input.needsConsent) return { load: false, requestNonPersonalizedAds: false };
  return { load: true, requestNonPersonalizedAds: false };
}

/** Push payload for the single display slot. Reject sets `requestNonPersonalizedAds`. */
export function adRequest(plan: AdLoadPlan): AdRequest {
  if (plan.requestNonPersonalizedAds) return { requestNonPersonalizedAds: 1 };
  return {};
}

export function shouldShowAdSlot(plan: AdLoadPlan, enabled = true): boolean {
  return enabled && plan.load;
}

export function shouldLoadAdScript(plan: AdLoadPlan, slotId: string, enabled = true): boolean {
  return enabled && plan.load && isAdSlotConfigured(slotId);
}

function languageImpliesConsent(tag: string): boolean {
  const parts = tag.trim().replace(/_/g, '-').split('-').filter(Boolean);
  if (parts.length === 0) return false;
  const language = parts[0]?.toLowerCase() ?? '';
  let sawRegion = false;
  for (const part of parts.slice(1)) {
    if (/^[A-Za-z]{2}$/.test(part)) {
      sawRegion = true;
      if (CONSENT_REGIONS.has(part.toUpperCase())) return true;
    }
  }
  return !sawRegion && CONSENT_LANGUAGES.has(language);
}
