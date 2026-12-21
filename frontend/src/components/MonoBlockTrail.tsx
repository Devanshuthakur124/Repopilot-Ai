import React, { useEffect, useRef } from 'react';

interface MonoBlockTrailProps {
  cellSize?: number;
  className?: string;
}

interface ActiveCell {
  alpha: number;
  accent: boolean;
}

/**
 * Interactive Minimal Mono grid of solid #171717 black blocks that snap in under
 * the cursor (with optional click ripple) and smoothly decay back to the paper canvas.
 */
export const MonoBlockTrail: React.FC<MonoBlockTrailProps> = ({
  cellSize = 48,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    if (!parent) return;

    const prefersReduced =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let rafId = 0;
    let lastTime = performance.now();
    let lastGridX: number | null = null;
    let lastGridY: number | null = null;

    const cells = new Map<string, ActiveCell>();

    const resize = () => {
      const rect = parent.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const activateCell = (gx: number, gy: number, strength = 1, accent = false) => {
      if (gx < 0 || gy < 0 || gx * cellSize > width || gy * cellSize > height) return;
      const key = `${gx},${gy}`;
      const existing = cells.get(key);
      if (!existing || strength > existing.alpha) {
        cells.set(key, { alpha: strength, accent: accent || Boolean(existing?.accent && strength < 0.9) });
      }
    };

    const activateLine = (x0: number, y0: number, x1: number, y1: number) => {
      const dx = Math.abs(x1 - x0);
      const dy = Math.abs(y1 - y0);
      const steps = Math.max(dx, dy, 1);
      for (let i = 0; i <= steps; i++) {
        const gx = Math.round(x0 + ((x1 - x0) * i) / steps);
        const gy = Math.round(y0 + ((y1 - y0) * i) / steps);
        activateCell(gx, gy, 1);
        // Subtle geometric diagonal/cardinal trail flicker for richer feel
        if (i === steps) {
          activateCell(gx + 1, gy, 0.22);
          activateCell(gx, gy + 1, 0.18);
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = parent.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) {
        lastGridX = null;
        lastGridY = null;
        return;
      }
      const gx = Math.floor(x / cellSize);
      const gy = Math.floor(y / cellSize);
      if (lastGridX !== null && lastGridY !== null) {
        if (gx !== lastGridX || gy !== lastGridY) {
          activateLine(lastGridX, lastGridY, gx, gy);
        } else {
          activateCell(gx, gy, 1);
        }
      } else {
        activateCell(gx, gy, 1);
      }
      lastGridX = gx;
      lastGridY = gy;
    };

    const onPointerDown = (e: PointerEvent) => {
      const rect = parent.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      if (x < 0 || y < 0 || x > rect.width || y > rect.height) return;
      const gx = Math.floor(x / cellSize);
      const gy = Math.floor(y / cellSize);
      activateCell(gx, gy, 1, true);
      // Crisp plus-shaped architectural ripple
      activateCell(gx + 1, gy, 0.9);
      activateCell(gx - 1, gy, 0.9);
      activateCell(gx, gy + 1, 0.9);
      activateCell(gx, gy - 1, 0.9);
      activateCell(gx + 1, gy + 1, 0.45);
      activateCell(gx - 1, gy - 1, 0.45);
      activateCell(gx + 1, gy - 1, 0.45);
      activateCell(gx - 1, gy + 1, 0.45);
    };

    const onPointerLeave = () => {
      lastGridX = null;
      lastGridY = null;
    };

    const draw = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      ctx.clearRect(0, 0, width, height);

      const decay = dt * 1.35; // Smooth ~0.75s decay back to off-white grid
      const inset = 1;

      cells.forEach((cell, key) => {
        const nextAlpha = cell.alpha - decay;
        if (nextAlpha <= 0.01) {
          cells.delete(key);
          return;
        }
        cell.alpha = nextAlpha;

        const [gxStr, gyStr] = key.split(',');
        const px = Number(gxStr) * cellSize;
        const py = Number(gyStr) * cellSize;

        // Crisp cubic ease-out so blocks stay bold then release smoothly
        const eased = 1 - Math.pow(1 - Math.min(1, cell.alpha), 2.2);

        ctx.fillStyle = cell.accent && cell.alpha > 0.72
          ? `rgba(200, 241, 105, ${Math.min(1, eased)})`
          : `rgba(23, 23, 23, ${eased * 0.94})`;
        ctx.fillRect(px + inset, py + inset, cellSize - inset * 2, cellSize - inset * 2);
      });

      rafId = requestAnimationFrame(draw);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(parent);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('pointerleave', onPointerLeave);
    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [cellSize]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 ${className}`}
    />
  );
};
