"use client";

import { useCallback, useRef } from "react";

/**
 * Focus return for a dialog opened from outside its own `DialogTrigger`.
 *
 * Radix only returns focus to a `DialogTrigger`. A controlled dialog opened by
 * a plain button (because more than one button opens it) would otherwise drop
 * focus on `<body>` when it closes, and a keyboard user would start again from
 * the top of the page. Spread the result onto `DialogContent`.
 */
export function useReturnFocus() {
  const opener = useRef<HTMLElement | null>(null);

  const onOpenAutoFocus = useCallback(() => {
    // Runs before Radix moves focus into the dialog, so this is the opener.
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  }, []);

  const onCloseAutoFocus = useCallback((event: Event) => {
    const target = opener.current;
    opener.current = null;
    // An opener that has since left the page (it lived in another dialog) can't
    // take focus; let Radix fall back instead.
    if (target && target.isConnected) {
      event.preventDefault();
      target.focus();
    }
  }, []);

  return { onOpenAutoFocus, onCloseAutoFocus };
}
