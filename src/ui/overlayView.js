import {
  DRAW_MS,
  FADE_MS,
  HIGHLIGHT_COLOR,
  HIGHLIGHT_OUTER_COLOR,
  HIGHLIGHT_PADDING,
  HIGHLIGHT_STROKE_WIDTH,
  HOLD_MS,
} from '../core/highlightConfig.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function createStrokeRect(x, y, w, h, radius, { stroke, strokeWidth }) {
  const rect = document.createElementNS(SVG_NS, 'rect');
  rect.setAttribute('x', String(x));
  rect.setAttribute('y', String(y));
  rect.setAttribute('width', String(w));
  rect.setAttribute('height', String(h));
  rect.setAttribute('rx', String(radius));
  rect.setAttribute('ry', String(radius));
  rect.setAttribute('fill', 'none');
  rect.setAttribute('stroke', stroke);
  rect.setAttribute('stroke-width', String(strokeWidth));
  rect.setAttribute('stroke-linecap', 'round');
  rect.setAttribute('stroke-linejoin', 'round');
  return rect;
}

export function createOverlayRenderer(mountEl) {
  let generation = 0;
  let holdTimer = null;
  let activeAnimations = [];

  function cancelCurrent() {
    generation += 1;
    if (holdTimer !== null) {
      clearTimeout(holdTimer);
      holdTimer = null;
    }
    for (const anim of activeAnimations) {
      try {
        anim.cancel();
      } catch {
        // Ignore already-finished animations.
      }
    }
    activeAnimations = [];
    mountEl.replaceChildren();
  }

  function flash(box) {
    if (!Array.isArray(box) || box.length !== 4) {
      return;
    }

    cancelCurrent();
    const currentGen = generation;

    const [ymin, xmin, ymax, xmax] = box;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!vw || !vh) {
      return;
    }

    const rawX = (xmin / 1000) * vw;
    const rawY = (ymin / 1000) * vh;
    const rawW = Math.max(1, ((xmax - xmin) / 1000) * vw);
    const rawH = Math.max(1, ((ymax - ymin) / 1000) * vh);

    const pad = HIGHLIGHT_PADDING;
    const x = Math.max(0, rawX - pad);
    const y = Math.max(0, rawY - pad);
    const w = Math.min(vw - x, rawW + pad * 2);
    const h = Math.min(vh - y, rawH + pad * 2);
    const radius = Math.min(12, w / 4, h / 4);

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'highlight-overlay-svg');
    svg.setAttribute('width', String(vw));
    svg.setAttribute('height', String(vh));
    svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);

    const outerRect = createStrokeRect(x, y, w, h, radius, {
      stroke: HIGHLIGHT_OUTER_COLOR,
      strokeWidth: HIGHLIGHT_STROKE_WIDTH + 4,
    });
    const innerRect = createStrokeRect(x, y, w, h, radius, {
      stroke: HIGHLIGHT_COLOR,
      strokeWidth: HIGHLIGHT_STROKE_WIDTH,
    });

    svg.append(outerRect, innerRect);
    mountEl.appendChild(svg);

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    let holdDelayMs = DRAW_MS + HOLD_MS;

    if (reducedMotion) {
      const fadeInDuration = Math.min(250, DRAW_MS);
      const fadeIn = svg.animate(
        [{ opacity: 0 }, { opacity: 1 }],
        { duration: fadeInDuration, easing: 'ease-out', fill: 'forwards' }
      );
      activeAnimations.push(fadeIn);
      holdDelayMs = fadeInDuration + HOLD_MS;
    } else {
      for (const rect of [outerRect, innerRect]) {
        const perimeter = rect.getTotalLength();
        rect.style.strokeDasharray = String(perimeter);
        rect.style.strokeDashoffset = String(perimeter);

        const traceAnim = rect.animate(
          [{ strokeDashoffset: perimeter }, { strokeDashoffset: 0 }],
          { duration: DRAW_MS, easing: 'ease-out', fill: 'forwards' }
        );
        activeAnimations.push(traceAnim);
      }
    }

    holdTimer = setTimeout(() => {
      holdTimer = null;
      if (currentGen !== generation) {
        return;
      }

      const fadeOut = svg.animate(
        [{ opacity: 1 }, { opacity: 0 }],
        { duration: FADE_MS, easing: 'ease-in', fill: 'forwards' }
      );
      activeAnimations.push(fadeOut);

      void fadeOut.finished.then(
        () => {
          if (currentGen === generation) {
            svg.remove();
            activeAnimations = [];
          }
        },
        () => {
          // Cancelled by a newer flash() call.
        }
      );
    }, holdDelayMs);
  }

  return {
    flash,
    destroy: cancelCurrent,
  };
}
