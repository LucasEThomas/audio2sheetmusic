import { AD_SLOT_ID, ADSENSE_PUBLISHER_ID, adsEnabled, adsenseScriptUrl } from './config';
import {
  adLoadPlan,
  adRequest,
  needsConsent,
  readConsent,
  shouldLoadAdScript,
  shouldShowAdSlot,
  writeConsent,
  type AdRequest,
  type ConsentChoice,
  type ConsentStorage,
  type RegionSignals,
} from './consent';

type AdQueue = Array<AdRequest> & { requestNonPersonalizedAds?: number };

const memory = new Map<string, string>();
const memoryStore: ConsentStorage = {
  getItem: (key) => memory.get(key) ?? null,
  setItem: (key, value) => {
    memory.set(key, value);
  },
};

let mounted = false;
let quietReached = false;
let preferencesOpen = false;

/**
 * Shows the top banner and the choice under it. The AdSense script is a
 * separate async request, started only after transcription has gone idle,
 * and only when `AD_SLOT_ID` is a real unit. One display slot, no Auto ads.
 */
export function mountAds(): void {
  if (mounted || !adsEnabled()) return;
  if (new URLSearchParams(location.search).get('eval') === '1') return;
  mounted = true;
  wire();
  paint();
  whenTranscriptionIdle(() => {
    quietReached = true;
    paint();
    loadScriptIfNeeded();
  });
}

function wire(): void {
  const preferences = document.getElementById('ad-preferences');
  if (preferences) {
    preferences.hidden = false;
    preferences.addEventListener('click', () => {
      preferencesOpen = true;
      paint();
      document.getElementById('consent')?.scrollIntoView({ block: 'nearest' });
    });
  }
  document.getElementById('consent-accept')?.addEventListener('click', () => choose('accepted'));
  document.getElementById('consent-reject')?.addEventListener('click', () => choose('rejected'));
}

function choose(choice: ConsentChoice): void {
  const previous = readConsent(storage());
  writeConsent(storage(), choice);
  preferencesOpen = false;
  const script = document.querySelector('script[data-a2s-ads]');
  if (script && previous !== choice) {
    location.reload();
    return;
  }
  paint();
  if (quietReached) loadScriptIfNeeded();
}

function paint(): void {
  const signals = detectSignals();
  const choice = readConsent(storage());
  const plan = adLoadPlan({ choice, needsConsent: needsConsent(signals) });
  const panel = document.getElementById('consent');
  const slot = document.getElementById('ad-slot');
  const asking = needsConsent(signals) && choice == null;
  if (panel) panel.hidden = !(asking || preferencesOpen);
  if (slot) slot.hidden = !shouldShowAdSlot(plan);
}

function loadScriptIfNeeded(): void {
  try {
    const plan = adLoadPlan({
      choice: readConsent(storage()),
      needsConsent: needsConsent(detectSignals()),
    });
    if (!shouldLoadAdScript(plan, AD_SLOT_ID)) return;
    const frame = document.getElementById('ad-frame');
    if (!frame || frame.querySelector('.adsbygoogle')) return;

    const ins = document.createElement('ins');
    ins.className = 'adsbygoogle';
    ins.setAttribute('data-ad-client', ADSENSE_PUBLISHER_ID);
    ins.setAttribute('data-ad-slot', AD_SLOT_ID);
    ins.setAttribute('data-ad-format', 'horizontal');
    ins.style.display = 'block';
    ins.style.width = '100%';
    ins.style.height = '100%';
    if (plan.requestNonPersonalizedAds) ins.setAttribute('data-npa', '1');
    frame.replaceChildren(ins);

    const queue = adQueue();
    if (plan.requestNonPersonalizedAds) queue.requestNonPersonalizedAds = 1;
    queue.push(adRequest(plan));

    if (document.querySelector('script[data-a2s-ads]')) return;
    const script = document.createElement('script');
    script.async = true;
    script.src = adsenseScriptUrl();
    script.crossOrigin = 'anonymous';
    script.setAttribute('data-a2s-ads', '1');
    document.head.append(script);
  } catch {
    /* Ads are optional. A failure here must not affect transcription. */
  }
}

function adQueue(): AdQueue {
  const win = window as Window & { adsbygoogle?: AdQueue };
  if (!win.adsbygoogle) win.adsbygoogle = [];
  return win.adsbygoogle;
}

function storage(): ConsentStorage {
  try {
    const store = localStorage;
    store.getItem('audio2sheet.ad-consent');
    return store;
  } catch {
    return memoryStore;
  }
}

function detectSignals(): RegionSignals {
  let timeZone: string | undefined;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timeZone = undefined;
  }
  const languages: string[] = [];
  try {
    if (navigator.languages.length > 0) languages.push(...navigator.languages);
    else if (navigator.language) languages.push(navigator.language);
  } catch {
    /* Some embeds hide navigator. Timezone still applies. */
  }
  return { timeZone, languages };
}

function whenTranscriptionIdle(run: () => void): void {
  if (!document.body) {
    window.setTimeout(run, 0);
    return;
  }
  let settled = false;
  let sawBusy = document.body.getAttribute('aria-busy') === 'true';
  let observer: MutationObserver | null = null;
  let grace = 0;
  let cap = 0;

  const finish = () => {
    if (settled) return;
    settled = true;
    observer?.disconnect();
    window.clearTimeout(grace);
    window.clearTimeout(cap);
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(run, { timeout: 4000 });
    else window.setTimeout(run, 0);
  };

  observer = new MutationObserver(() => {
    const busy = document.body.getAttribute('aria-busy') === 'true';
    if (busy) {
      sawBusy = true;
      return;
    }
    if (sawBusy) finish();
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ['aria-busy'] });

  grace = window.setTimeout(() => {
    if (!sawBusy && document.body.getAttribute('aria-busy') !== 'true') finish();
  }, 5000);
  cap = window.setTimeout(finish, 5 * 60 * 1000);
}
