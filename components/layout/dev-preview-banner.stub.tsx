/**
 * Production stand-in for `dev-preview-banner.tsx`.
 *
 * `next.config.ts` aliases the real banner to this one for non-development
 * builds so its markup and copy are absent from the production bundle rather
 * than merely unrendered. Keep the exported surface identical.
 */
export function DevPreviewBanner() {
  return null;
}
