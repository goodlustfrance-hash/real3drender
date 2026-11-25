"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/** Only mounted in the public website. Native touch/keyboard scrolling and editor zoom
 * remain intact. One ticker, removed on unmount; reduced-motion changes are live. */
export function SmoothScroll() {
  const pathname = usePathname();
  useEffect(() => {
    let disposed = false;
    let cleanup = () => {};
    Promise.all([import("gsap"), import("gsap/ScrollTrigger"), import("lenis")])
      .then(([{ gsap }, { ScrollTrigger }, { default: Lenis }]) => {
        if (disposed) return;
        gsap.registerPlugin(ScrollTrigger);
        const media = gsap.matchMedia();
        media.add(
          "(min-width: 1024px) and (pointer: fine) and (prefers-reduced-motion: no-preference)",
          () => {
            const lenis = new Lenis({
              duration: 0.9,
              smoothWheel: true,
              syncTouch: false,
              anchors: true,
              prevent: (node) =>
                Boolean(node.closest('[data-lenis-prevent], [role="dialog"]')),
            });
            const tick = (seconds) => lenis.raf(seconds * 1000);
            lenis.on("scroll", ScrollTrigger.update);
            gsap.ticker.add(tick);
            return () => {
              gsap.ticker.remove(tick);
              lenis.destroy();
            };
          },
        );
        cleanup = () => media.revert();
      })
      .catch(() => {
        /* Native scrolling is the fully functional fallback. */
      });
    return () => {
      disposed = true;
      cleanup();
    };
  }, [pathname]);
  return null;
}
