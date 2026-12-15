"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { Sidebar } from "@/components/layout/sidebar";
import { Topbar } from "@/components/layout/topbar";
import { DevPreviewBanner } from "@/components/layout/dev-preview-banner";

/** Where the desktop sidebar preference is kept between visits. */
const STORAGE_KEY = "rap.sidebar";
/** Hover intent: a pointer passing over the rail on its way elsewhere should not open it. */
const PEEK_OPEN_MS = 90;
/** Grace period so a pointer that slips off the edge for a moment does not snap it shut. */
const PEEK_CLOSE_MS = 180;

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
}

/**
 * Application chrome for every authenticated portal screen.
 *
 * Desktop: the navigation rests as a 64px icon rail, so the page gets the
 * width. Hovering or tabbing into the rail lets the full panel peek out over
 * the page without moving it; pinning (the panel button, or Cmd/Ctrl+B) keeps
 * it open and gives it real space. The choice is remembered.
 *
 * Pinning changes layout exactly once. The page column is then moved back to
 * where it was with a transform and released, so it glides into place on the
 * compositor instead of reflowing every frame (FLIP).
 *
 * Mobile: an off-canvas drawer.
 */
export function PortalShell({ children }: { children: ReactNode }) {
  const [pinned, setPinned] = useState(false);
  const [peek, setPeek] = useState(false);
  const [ready, setReady] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const spacerRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const lastWidth = useRef<number | null>(null);
  const hovering = useRef(false);
  const suppressPeek = useRef(false);
  // Escape dismisses a focus-opened peek without moving focus; it stays
  // dismissed until focus leaves the rail.
  const focusDismissed = useRef(false);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPeekTimer = () => {
    if (peekTimer.current) clearTimeout(peekTimer.current);
    peekTimer.current = null;
  };

  // Restore the saved preference before the first paint, then allow motion.
  useLayoutEffect(() => {
    if (window.localStorage.getItem(STORAGE_KEY) === "pinned") setPinned(true);
    const frame = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const togglePinned = useCallback(() => {
    setPinned((was) => {
      const next = !was;
      window.localStorage.setItem(STORAGE_KEY, next ? "pinned" : "rail");
      // Unpinning under the pointer must not immediately re-open as a peek.
      if (!next && hovering.current) suppressPeek.current = true;
      return next;
    });
    clearPeekTimer();
    setPeek(false);
  }, []);

  // FLIP the page column when the spacer changes width.
  useLayoutEffect(() => {
    const spacer = spacerRef.current;
    const content = contentRef.current;
    if (!spacer || !content) return;

    const width = spacer.offsetWidth;
    const previous = lastWidth.current;
    lastWidth.current = width;
    if (!ready || previous === null || previous === width || width === 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    content.style.transition = "none";
    content.style.transform = `translate3d(${previous - width}px, 0, 0)`;
    void content.getBoundingClientRect();
    content.style.transition = "transform 340ms var(--ease-drawer)";
    content.style.transform = "";
    const done = () => {
      content.style.transition = "";
      content.removeEventListener("transitionend", done);
    };
    content.addEventListener("transitionend", done);
  }, [pinned, ready]);

  // Cmd/Ctrl+B toggles the pin, except while typing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "b" || !(event.metaKey || event.ctrlKey)) return;
      if (event.altKey || event.shiftKey || isTyping(event.target)) return;
      event.preventDefault();
      togglePinned();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePinned]);

  useEffect(() => clearPeekTimer, []);

  const expanded = pinned || peek;

  return (
    <div className="bg-surface-muted flex h-dvh flex-col overflow-hidden">
      <DevPreviewBanner />

      <div className="flex min-h-0 flex-1">
        {/* Desktop: a spacer that reserves the rail (or pinned) width, holding
            a panel that can grow over the page. */}
        <aside
          ref={spacerRef}
          className="relative z-40 hidden shrink-0 lg:block"
          style={{ width: pinned ? "16rem" : "4rem" }}
          onMouseEnter={() => {
            hovering.current = true;
            if (pinned || suppressPeek.current) return;
            clearPeekTimer();
            peekTimer.current = setTimeout(() => setPeek(true), PEEK_OPEN_MS);
          }}
          onMouseLeave={() => {
            hovering.current = false;
            suppressPeek.current = false;
            clearPeekTimer();
            if (!pinned) peekTimer.current = setTimeout(() => setPeek(false), PEEK_CLOSE_MS);
          }}
          onFocusCapture={() => {
            if (!pinned && !focusDismissed.current) setPeek(true);
          }}
          onBlurCapture={(event) => {
            if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
            focusDismissed.current = false;
            setPeek(false);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && peek && !pinned) {
              clearPeekTimer();
              focusDismissed.current = true;
              setPeek(false);
            }
          }}
        >
          <div
            className="nav-panel border-sidebar-border absolute inset-y-0 left-0 overflow-hidden border-r"
            data-expanded={expanded}
            data-floating={peek && !pinned}
            data-ready={ready || undefined}
          >
            <Sidebar
              expanded={expanded}
              pinned={pinned}
              onTogglePinned={togglePinned}
              onNavigate={() => {
                clearPeekTimer();
                setPeek(false);
              }}
            />
          </div>
        </aside>

        {/* Mobile drawer */}
        {mobileNavOpen ? (
          <div className="fixed inset-0 z-40 lg:hidden">
            <button
              type="button"
              className="drawer-scrim absolute inset-0 cursor-default bg-black/50"
              onClick={() => setMobileNavOpen(false)}
              aria-label="Close navigation"
            />
            <div className="drawer-panel absolute inset-y-0 left-0 w-64 shadow-xl" data-expanded>
              <Sidebar
                expanded
                variant="drawer"
                onNavigate={() => setMobileNavOpen(false)}
              />
            </div>
          </div>
        ) : null}

        <div ref={contentRef} className="flex min-w-0 flex-1 flex-col">
          <Topbar onOpenMobileNav={() => setMobileNavOpen(true)} />
          {/* `relative` makes main the containing block for absolutely
              positioned descendants (every sr-only label). Without it they
              escape main's overflow, stretch the document, and focusing a
              row scrolls the whole page, top bar included, out of view. */}
          <main id="main-content" className="scrollbar-thin relative flex-1 overflow-y-auto">
            <div className="mx-auto max-w-[1600px] p-4 lg:p-6">{children}</div>
          </main>
        </div>
      </div>
    </div>
  );
}
