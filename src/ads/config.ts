/**
 * AdSense publisher id. The script and the ad tag use the `ca-` form.
 * `public/ads.txt` uses the same account without that prefix.
 */
export const ADSENSE_PUBLISHER_ID = 'ca-pub-6828196274457512';

/**
 * AdSense ad unit slot id.
 * TODO: Replace this placeholder once the display unit exists in the AdSense console.
 * The unit has not been created yet. Until this is a numeric slot id, the top
 * banner reserves the space and does not request a creative.
 */
export const AD_SLOT_ID = 'TODO';

export interface AdsEnv {
  VITE_ADS_ENABLED?: string;
  PROD: boolean;
  MODE?: string;
}

/**
 * Ads follow `VITE_ADS_ENABLED` when it is set. Otherwise they are on for a
 * production build and off for the dev server and the test runner.
 */
export function adsEnabledFromEnv(env: AdsEnv): boolean {
  const flag = env.VITE_ADS_ENABLED?.trim().toLowerCase();
  if (flag === '0' || flag === 'false') return false;
  if (flag === '1' || flag === 'true') return true;
  return env.PROD === true && env.MODE !== 'test';
}

export function adsEnabled(): boolean {
  return adsEnabledFromEnv({
    VITE_ADS_ENABLED: import.meta.env.VITE_ADS_ENABLED,
    PROD: import.meta.env.PROD,
    MODE: import.meta.env.MODE,
  });
}

/** A real AdSense unit id is numeric. The TODO placeholder is not. */
export function isAdSlotConfigured(slotId: string): boolean {
  return /^[0-9]{8,}$/.test(slotId);
}

export function adsenseScriptUrl(publisherId: string = ADSENSE_PUBLISHER_ID): string {
  return `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${publisherId}`;
}
