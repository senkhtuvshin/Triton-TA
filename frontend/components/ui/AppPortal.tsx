"use client";
import { useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

/**
 * Renders children at the app's root element instead of where they are used.
 * Pop-ups opened from the menu drawer need this: the drawer slides with a CSS
 * transform, and `position: fixed` inside a transformed element is confined
 * to that element instead of the screen. The root (not <body>) is used so the
 * fonts and colours defined there still apply.
 */
export default function AppPortal({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  useEffect(() => setTarget(document.getElementById("app-root") ?? document.body), []);
  return target ? createPortal(children, target) : null;
}
