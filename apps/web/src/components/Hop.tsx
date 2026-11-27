import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { usePrefs } from "../prefs";
import { CHIPMUNK_URL } from "./Chipmunk";

/*
 * What is loading has the chipmunk on it. Adapted from magpie's skeleton
 * bird (MIT, https://github.com/yetone/magpie — see THIRD_PARTY_NOTICES.md):
 *
 * - A quick load never sees it: the skeleton shows, and the chipmunk only
 *   comes if it is still loading after APPEAR_MS.
 * - It hops from bar to bar; each bar bends under its feet and springs back
 *   (a damped spring), it squashes on landing and stretches in the air.
 *   After the last bar it leaps out of sight and drops in again.
 * - Once it has come, the content waits for three landings (at most
 *   MAX_WAIT_MS) so the show is never cut off mid-hop; then it scampers off
 *   and the content appears.
 * - With reduced motion, or the setting off, there is no chipmunk.
 */

const APPEAR_MS = 450;
const MAX_WAIT_MS = 3000;
const LANDINGS = 3;
const WIDTHS = [1, 0.94, 0.6, 0.82];
const SPOTS = [0.16, 0.44, 0.3, 0.58];
const TOP = 26, GAP = 26;

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function Hop({ ready, children }: { ready: boolean; children: ReactNode }) {
  const { hop } = usePrefs();
  const [phase, setPhase] = useState<"wait" | "show" | "done">(ready ? "done" : "wait");
  const box = useRef<HTMLDivElement>(null);
  const ctl = useRef<{ landings: number; since: number; leave: () => Promise<void> } | null>(null);

  // Not ready yet: after a moment, bring the chipmunk.
  useEffect(() => {
    if (ready || phase !== "wait" || !hop || calm()) return;
    const t = setTimeout(() => setPhase("show"), APPEAR_MS);
    return () => clearTimeout(t);
  }, [ready, phase, hop]);

  // Ready: show at once if it never came, else let it land enough and leave.
  useEffect(() => {
    if (!ready) {
      setPhase((p) => (p === "done" ? "wait" : p));
      return;
    }
    if (phase === "wait") return setPhase("done");
    if (phase !== "show") return;
    let live = true;
    const tick = setInterval(async () => {
      const c = ctl.current;
      if (!c || (c.landings < LANDINGS && performance.now() - c.since < MAX_WAIT_MS)) return;
      clearInterval(tick);
      await c.leave();
      if (live) setPhase("done");
    }, 60);
    return () => { live = false; clearInterval(tick); };
  }, [ready, phase]);

  // Straight bars until the chipmunk comes (or for good, when it never will).
  useLayoutEffect(() => {
    const el = box.current;
    if (phase !== "wait" || !el) return;
    el.querySelectorAll("svg.bars path").forEach((p, i) => {
      const y = TOP + i * GAP;
      p.setAttribute("d", `M5 ${y}L${el.clientWidth * WIDTHS[i]! - 5} ${y}`);
    });
  }, [phase]);

  useLayoutEffect(() => {
    if (phase !== "show" || !box.current) return;
    const stop = animate(box.current, (c) => (ctl.current = c));
    return () => { stop(); ctl.current = null; };
  }, [phase]);

  if (phase === "done") return <>{children}</>;
  return (
    <div className="hop" ref={box} data-chip={phase === "show" ? "" : undefined} aria-busy="true">
      <svg className="bars">{WIDTHS.map((_, i) => <path key={i} />)}</svg>
    </div>
  );
}

type Ctl = { landings: number; since: number; leave: () => Promise<void> };

/** Runs the hopping on `box`; returns a stop function. */
function animate(box: HTMLDivElement, expose: (c: Ctl) => void): () => void {
  const paths = [...box.querySelectorAll<SVGPathElement>("svg.bars path")];
  const critter = document.createElement("div");
  critter.className = "critter";
  critter.innerHTML = `<img src="${CHIPMUNK_URL}" alt="" draggable="false">`;
  box.append(critter);

  const bars = WIDTHS.map((_, i) => ({ y: TOP + i * GAP, d: 0, v: 0, bx: 0, hold: false }));
  let W = box.clientWidth, x = 0, y = 0, face = 1, rot = 0, sx = 1, sy = 1;
  let stopped = false, leaving = false;
  const ctl: Ctl = { landings: 0, since: performance.now(), leave: async () => {} };

  // The chipmunk is placed by its feet: face turns it, rot leans it, sx/sy squash it.
  const put = (o: Partial<{ x: number; y: number; face: number; rot: number; sx: number; sy: number }>) => {
    ({ x = x, y = y, face = face, rot = rot, sx = sx, sy = sy } = o);
    critter.style.transform = `translate(${x}px,${y}px) rotate(${rot * face}deg) scale(${face * sx},${sy})`;
  };
  const draw = () => bars.forEach((b, i) => {
    const h = b.y, d = b.d, x1 = W * WIDTHS[i]! - 5, c = Math.min(x1 - 12, Math.max(17, b.bx));
    paths[i]?.setAttribute("d", `M5 ${h}C${(5 + c) / 2} ${h} ${c - (c - 5) * 0.35} ${h + d} ${c} ${h + d}C${c + (x1 - c) * 0.35} ${h + d} ${(c + x1) / 2} ${h} ${x1} ${h}`);
  });
  const frame = () => new Promise<number>(requestAnimationFrame);
  const tween = (ms: number, fn: (e: number, t: number) => void, ease = (t: number) => t, always = false) =>
    new Promise<void>((ok, no) => {
      const t0 = performance.now();
      const step = (now: number) => {
        if (stopped || (leaving && !always)) return no(new Error("stopped"));
        const t = Math.min(1, (now - t0) / ms);
        fn(ease(t), t);
        t < 1 ? requestAnimationFrame(step) : ok();
      };
      requestAnimationFrame(step);
    });
  const easeIn = (t: number) => t * t * t, easeOut = (t: number) => 1 - (1 - t) ** 3;
  const air = (on: boolean) => (on ? critter.setAttribute("data-air", "") : critter.removeAttribute("data-air"));

  // Each bar is a damped spring, let go of when the chipmunk leaves it.
  (async () => {
    let last = performance.now();
    while (!stopped) {
      const now = await frame(), dt = Math.min(0.032, (now - last) / 1000);
      last = now;
      for (const b of bars) if (!b.hold) { b.v += (-625 * b.d - 6 * b.v) * dt; b.d += b.v * dt; }
      draw();
    }
  })();

  (async () => {
    for (;;) {
      W = box.clientWidth;
      paths.forEach((p) => p.removeAttribute("data-lit"));
      const x0 = SPOTS[0]! * W;
      air(true);
      await tween(320, (e, t) => put({ x: x0 - 26 + 26 * t, y: -34 + (bars[0]!.y + 29) * e, face: 1, rot: 0, sx: 1 - 0.05 * t, sy: 1 + 0.08 * t }), easeIn);
      for (let i = 0; i < bars.length; i++) {
        const b = bars[i]!, top = b.y - 5, deep = i === bars.length - 1 ? 15 : 10;
        air(false);
        b.hold = true;
        b.bx = x;
        paths[i]?.setAttribute("data-lit", "");
        await tween(140, (e) => { put({ y: top + deep * e, sx: 1 + 0.16 * e, sy: 1 - 0.2 * e }); b.d = y - top; }, easeOut);
        await tween(90, (e) => { put({ y: top + deep * (1 - e), sx: 1.16 - 0.16 * e, sy: 0.8 + 0.3 * e }); b.d = y - top; }, easeIn);
        b.hold = false;
        b.v = -deep * 14;
        ctl.landings++;
        const xa = x, ya = y;
        air(true);
        if (i + 1 < bars.length) {
          const xb = SPOTS[i + 1]! * W, yb = bars[i + 1]!.y - 5;
          put({ face: xb > xa ? 1 : -1 });
          await tween(340, (_, t) => put({ x: xa + (xb - xa) * t, y: ya + (yb - ya) * t - 64 * t * (1 - t), sx: 1 - 0.06 * Math.sin(Math.PI * t), sy: 1 + 0.12 * Math.sin(Math.PI * t), rot: (t - 0.5) * 22 }));
        } else {
          // The last bar flings it up and away; it drops in again from the left.
          await tween(520, (e) => put({ x: xa + 80 * e, y: ya - (ya + 70) * e, face: 1, rot: -14, sx: 1, sy: 1 }), easeOut);
          await tween(240, () => {});
        }
      }
    }
  })().catch(() => {});

  ctl.leave = () => {
    leaving = true;
    const xa = x, ya = y;
    air(true);
    return tween(420, (e) => put({ x: xa + (W + 60 - xa) * e, y: ya - 50 * Math.sin(Math.PI * e) - 20 * e, face: 1, rot: -10, sx: 1, sy: 1 }), easeIn, true)
      .then(() => tween(120, () => {}, undefined, true))
      .catch(() => {});
  };
  expose(ctl);
  draw();

  return () => {
    stopped = true;
    critter.remove();
  };
}
