/**
 * Production stand-in for `dev-preview-entry.tsx`.
 *
 * `next.config.ts` aliases the real entry point to this one for non-development
 * builds, so the authentication shortcut and its copy are absent from the
 * production bundle rather than merely unrendered. Keep the exported surface
 * identical.
 */
export function DevPreviewEntry() {
  return null;
}
