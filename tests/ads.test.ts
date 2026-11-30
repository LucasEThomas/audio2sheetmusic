import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  AD_SLOT_ID,
  ADSENSE_PUBLISHER_ID,
  adsEnabled,
  adsEnabledFromEnv,
  adsenseScriptUrl,
  isAdSlotConfigured,
} from '../src/ads/config';
import {
  CONSENT_STORAGE_KEY,
  adLoadPlan,
  adRequest,
  needsConsent,
  readConsent,
  shouldLoadAdScript,
  shouldShowAdSlot,
  writeConsent,
  type ConsentStorage,
} from '../src/ads/consent';

describe('ad flag', () => {
  it('is on for production and off for dev, tests, and an explicit disable', () => {
    expect(adsEnabledFromEnv({ PROD: true, MODE: 'production' })).toBe(true);
    expect(adsEnabledFromEnv({ PROD: false, MODE: 'development' })).toBe(false);
    expect(adsEnabledFromEnv({ PROD: true, MODE: 'test' })).toBe(false);
    expect(adsEnabledFromEnv({ PROD: true, MODE: 'production', VITE_ADS_ENABLED: 'false' })).toBe(false);
    expect(adsEnabledFromEnv({ PROD: true, MODE: 'production', VITE_ADS_ENABLED: '0' })).toBe(false);
    expect(adsEnabledFromEnv({ PROD: false, MODE: 'development', VITE_ADS_ENABLED: 'true' })).toBe(true);
    expect(adsEnabledFromEnv({ PROD: false, MODE: 'test', VITE_ADS_ENABLED: '1' })).toBe(true);
    expect(adsEnabledFromEnv({ PROD: true, MODE: 'production', VITE_ADS_ENABLED: '  TRUE  ' })).toBe(true);
    expect(adsEnabled()).toBe(false);
  });

  it('keeps the ad unit id as a TODO placeholder and does not treat it as a real slot', () => {
    expect(AD_SLOT_ID).toBe('TODO');
    expect(isAdSlotConfigured(AD_SLOT_ID)).toBe(false);
    expect(isAdSlotConfigured('1234567890')).toBe(true);
    expect(ADSENSE_PUBLISHER_ID).toBe('ca-pub-6828196274457512');
    expect(adsenseScriptUrl()).toBe(
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6828196274457512',
    );
  });

  it('reserves a top banner and does not ship a blocking or auto ad tag', () => {
    const html = readFileSync('index.html', 'utf8');
    const css = readFileSync('src/styles.css', 'utf8');
    const main = readFileSync('src/main.ts', 'utf8');
    const headerAt = html.indexOf('<header');
    const slotAt = html.indexOf('id="ad-slot"');
    const consentAt = html.indexOf('id="consent"');
    const controlsAt = html.indexOf('aria-label="Audio source"');
    const footerAt = html.indexOf('<footer');
    const prefsAt = html.indexOf('id="ad-preferences"');
    expect(headerAt).toBeGreaterThan(-1);
    expect(slotAt).toBeGreaterThan(headerAt);
    expect(consentAt).toBeGreaterThan(slotAt);
    expect(controlsAt).toBeGreaterThan(consentAt);
    expect(footerAt).toBeGreaterThan(controlsAt);
    expect(prefsAt).toBeGreaterThan(footerAt);
    expect(html.slice(footerAt)).not.toContain('id="ad-slot"');
    expect(html).toContain('>Accept<');
    expect(html).toContain('>Reject<');
    expect(html).toContain('Ad preferences');
    expect(html).toContain('id="privacy"');
    expect(html.toLowerCase()).toContain('adsense');
    expect(html).not.toContain('pagead2.googlesyndication.com');
    expect(html).not.toContain('enable_page_level_ads');
    const frame = css.match(/\.ad-frame\s*\{[^}]+\}/)?.[0] ?? '';
    const slot = css.match(/\.ad-slot\s*\{[^}]+\}/)?.[0] ?? '';
    expect(frame).toContain('height: 90px');
    expect(frame).toContain('min-height: 90px');
    expect(frame).not.toMatch(/fixed|sticky/);
    expect(slot).not.toMatch(/fixed|sticky/);
    expect(css).toMatch(/\.ad-frame\s*\{\s*height:\s*50px;\s*min-height:\s*50px;\s*\}/);
    expect(main).toMatch(/\n\s+scheduleAds\(\);\n\s+await loadSample\(\);/);
    expect(main).not.toContain("await import('./ads/mount')");
  });

  it('ships ads.txt and keeps ads out of the workers and the model loader', () => {
    const adsTxt = readFileSync('public/ads.txt', 'utf8').trim();
    expect(adsTxt).toBe('google.com, pub-6828196274457512, DIRECT, f08c47fec0942fa0');
    const adSource = readFileSync('src/ads/mount.ts', 'utf8') + readFileSync('src/ads/consent.ts', 'utf8');
    expect(adSource).not.toContain('enable_page_level_ads');
    expect(adSource).toContain('requestNonPersonalizedAds');
    for (const file of [
      'src/transcribe/worker.ts',
      'src/transcribe/client.ts',
      'src/spectrogram/worker.ts',
      'src/spectrogram/workerClient.ts',
    ]) {
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/adsbygoogle|googlesyndication|AD_SLOT_ID|ca-pub-/);
    }
  });
});

describe('ad consent', () => {
  it('stores accept and reject, and ignores anything else', () => {
    const storage = memoryStorage();
    expect(readConsent(storage)).toBeNull();
    writeConsent(storage, 'accepted');
    expect(storage.getItem(CONSENT_STORAGE_KEY)).toBe('accepted');
    expect(readConsent(storage)).toBe('accepted');
    writeConsent(storage, 'rejected');
    expect(readConsent(storage)).toBe('rejected');
    storage.setItem(CONSENT_STORAGE_KEY, 'maybe');
    expect(readConsent(storage)).toBeNull();
  });

  it('survives a storage implementation that throws', () => {
    const broken: ConsentStorage = {
      getItem() {
        throw new Error('denied');
      },
      setItem() {
        throw new Error('denied');
      },
    };
    expect(readConsent(broken)).toBeNull();
    expect(() => writeConsent(broken, 'accepted')).not.toThrow();
  });

  it('asks the EU, EEA, and UK by timezone or language, and leaves other visitors alone', () => {
    expect(needsConsent({ timeZone: 'Europe/Berlin', languages: ['en-US'] })).toBe(true);
    expect(needsConsent({ timeZone: 'Europe/London' })).toBe(true);
    expect(needsConsent({ timeZone: 'Atlantic/Reykjavik' })).toBe(true);
    expect(needsConsent({ timeZone: 'Europe/Vaduz' })).toBe(true);
    expect(needsConsent({ timeZone: 'America/New_York', languages: ['en-US'] })).toBe(false);
    expect(needsConsent({ timeZone: 'Europe/Zurich', languages: ['de-CH'] })).toBe(false);
    expect(needsConsent({ timeZone: 'Etc/UTC', languages: ['en'] })).toBe(false);
    expect(needsConsent({ languages: ['en-GB'] })).toBe(true);
    expect(needsConsent({ languages: ['de'] })).toBe(true);
    expect(needsConsent({ languages: ['fr-FR'] })).toBe(true);
    expect(needsConsent({ languages: ['pt-PT', 'en-US'] })).toBe(true);
    expect(needsConsent({ languages: ['en'] })).toBe(false);
    expect(needsConsent({ languages: ['fr'] })).toBe(false);
    expect(needsConsent({ languages: ['pt-BR'] })).toBe(false);
    expect(needsConsent({ languages: ['es-MX'] })).toBe(false);
    expect(needsConsent({})).toBe(false);
  });

  it('waits for a choice in a consent region, and requests non-personalized ads on reject', () => {
    const waiting = adLoadPlan({ choice: null, needsConsent: true });
    expect(waiting).toEqual({ load: false, requestNonPersonalizedAds: false });
    expect(shouldShowAdSlot(waiting)).toBe(false);
    expect(shouldLoadAdScript(waiting, AD_SLOT_ID)).toBe(false);

    const rejected = adLoadPlan({ choice: 'rejected', needsConsent: true });
    expect(rejected).toEqual({ load: true, requestNonPersonalizedAds: true });
    expect(adRequest(rejected)).toEqual({ requestNonPersonalizedAds: 1 });
    expect(shouldShowAdSlot(rejected)).toBe(true);
    expect(shouldLoadAdScript(rejected, AD_SLOT_ID)).toBe(false);
    expect(shouldLoadAdScript(rejected, '1234567890')).toBe(true);

    const accepted = adLoadPlan({ choice: 'accepted', needsConsent: true });
    expect(accepted).toEqual({ load: true, requestNonPersonalizedAds: false });
    expect(adRequest(accepted)).toEqual({});

    const elsewhere = adLoadPlan({ choice: null, needsConsent: false });
    expect(elsewhere).toEqual({ load: true, requestNonPersonalizedAds: false });
    expect(shouldShowAdSlot(elsewhere, false)).toBe(false);
    expect(shouldLoadAdScript(elsewhere, '1234567890', false)).toBe(false);
  });
});

function memoryStorage(): ConsentStorage {
  const values = new Map<string, string>();
  return {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, value);
    },
  };
}
