/**
 * URL of a file shipped with this site.
 * `base` is Vite's `import.meta.env.BASE_URL` (`./` for GitHub Pages project sites).
 * The result stays on the page's origin so the model is never loaded from a CDN.
 */
export function localAssetUrl(base: string, pageHref: string, assetPath: string): string {
  const prefix = base === '' || base === './' ? './' : base.endsWith('/') ? base : `${base}/`;
  const clean = assetPath.replace(/^\/+/, '');
  return new URL(`${prefix}${clean}`, pageHref).href;
}
