import { useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

const LEFT_EDGE_PX = 40;
const MIN_SWIPE_X = 72;

function isInsideHorizontalScrollerOrControl(target) {
  let el = target;
  while (el && el !== document.body) {
    if (el.dataset && el.dataset.noSwipe !== undefined) return true;
    const tag = el.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'CANVAS') {
      return true;
    }
    const style = window.getComputedStyle(el);
    const overflowX = style.overflowX;
    if (
      (overflowX === 'auto' || overflowX === 'scroll') &&
      el.scrollWidth > el.clientWidth + 6
    ) {
      return true;
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * Enables Instagram/WhatsApp-style horizontal swipe navigation between portal pages
 * on mobile (< 1024px) while reserving the extreme-left edge (<= 40px) strictly
 * for opening the navigation sidebar drawer.
 */
export function useSwipePageNav(routes = [], { disabled = false } = {}) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const touchRef = useRef(null);

  useEffect(() => {
    if (disabled || !Array.isArray(routes) || routes.length < 2) return;

    const currentIndex = routes.indexOf(pathname);
    if (currentIndex === -1) return;

    const onTouchStart = (e) => {
      if (window.innerWidth >= 1024 || e.touches.length !== 1) return;
      const t = e.touches[0];
      if (!t || t.clientX <= LEFT_EDGE_PX) return; // Reserved for sidebar edge swipe
      if (isInsideHorizontalScrollerOrControl(e.target)) return;

      touchRef.current = {
        x: t.clientX,
        y: t.clientY,
        time: Date.now(),
        cancelled: false,
      };
    };

    const onTouchMove = (e) => {
      const state = touchRef.current;
      if (!state || state.cancelled) return;
      const t = e.touches[0];
      if (!t) return;
      const dx = t.clientX - state.x;
      const dy = t.clientY - state.y;
      if (Math.abs(dy) > 28 && Math.abs(dy) > Math.abs(dx) * 0.9) {
        state.cancelled = true;
      }
    };

    const onTouchEnd = (e) => {
      const state = touchRef.current;
      touchRef.current = null;
      if (!state || state.cancelled) return;
      const t = e.changedTouches?.[0];
      if (!t) return;

      const dx = t.clientX - state.x;
      const dy = t.clientY - state.y;
      const elapsed = Date.now() - state.time;
      if (elapsed > 600) return;
      if (Math.abs(dx) < MIN_SWIPE_X || Math.abs(dx) < Math.abs(dy) * 1.5) return;

      if (dx < 0 && currentIndex < routes.length - 1) {
        // Swiped left -> go to next page
        navigate(routes[currentIndex + 1]);
      } else if (dx > 0 && currentIndex > 0) {
        // Swiped right -> go to previous page
        navigate(routes[currentIndex - 1]);
      }
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
    };
  }, [disabled, navigate, pathname, routes]);
}
