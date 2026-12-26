"use client";

import { useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent } from "react";
import { DEFAULT_STAGE, useSwirlStage, type StageConfig, type StageEvents } from "./swirl/use-swirl-stage";
import { LOGO_ROWS } from "./wordmark";
import { startSoundscape, type Soundscape } from "../lib/sound";

const CONTACT_EMAIL = "emil@kupietz.dev";
const GITHUB_URL = "https://github.com/emilkup";
const CONTROL_CLASS =
  "crt-control pointer-events-auto font-mono text-[11px] uppercase tracking-[0.18em] text-[#fff8ef]/82 transition-colors hover:text-[#fff8ef] focus-visible:text-[#fff8ef] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fff8ef]/60 focus-visible:ring-offset-4 focus-visible:ring-offset-transparent";
const ICON_BUTTON_CLASS =
  "crt-control pointer-events-auto font-mono text-[11px] uppercase tracking-[0.18em] text-[#fff8ef]/82 transition-colors hover:text-[#fff8ef] focus-visible:text-[#fff8ef] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#fff8ef]/60 focus-visible:ring-offset-4 focus-visible:ring-offset-transparent";

const FIELD_PHRASES = [
  "emil kupietz",

  "i learn by building what i cannot yet explain",
  "one question tends to become ten",
  "curiosity rarely stays theoretical",
  "i think through making",

  "the unfinished version follows me around",
  "i keep returning to what almost works",
  "sometimes caring looks a lot like overthinking",
  "i would rather understand it than merely finish it",

  "most ideas begin by refusing to leave",
  "i think in versions",
  "i notice when something almost works",
  "some ideas need patience more than certainty",
  "somewhere between planning everything and making it up",

  "the things i make reveal what i pay attention to",
  "clarity is a quiet form of care",
  "precision matters most when it becomes invisible",
  "some details matter because no one should have to notice them",
  "i care more than the finished version shows",

  "sometimes the bug is in the idea",
  "working is not the same as finished",
  "what survives the rewrite was probably the real idea",
  "the interface is where intention becomes visible",
  "every abstraction eventually meets a person",
  "i build for the person who comes next",
  "i care about what happens after launch",

  "some ideas arrive as rhythm before language",
  "timing changes what the same notes mean",
  "not every important signal is loud",
  "somewhere between structure and improvisation",

  "quietly becoming more exact",
];

function buildFieldText() {
  const rows: Array<Array<[phrase: number, column: number]>> = [
    [[2, 12], [0, 111]],
    [[3, 15], [9, 107]],
    [[4, 10], [10, 112]],
    [[1, 14], [11, 107]],

    [[12, 5], [5, 78]],
    [[13, 4], [6, 82]],
    [[14, 3], [7, 79]],
    [[15, 8], [8, 75]],

    [[19, 15], [16, 104]],
    [[22, 18], [17, 110]],
    [[23, 12], [18, 108]],
    [[24, 17], [20, 110]],

    [[21, 5], [26, 88]],
    [[25, 7], [27, 84]],
    [[30, 8], [28, 86]],
    [[29, 82]],
  ];

  return rows.map((fragments) => {
    let row = "";
    for (const [phrase, column] of fragments) {
      row = row.padEnd(Math.max(column, row.length + 8), " ");
      row += FIELD_PHRASES[phrase];
    }
    return row.padEnd(240, " ");
  }).join("\n");
}

const SITE_TEXT = buildFieldText();

const BASE_CONFIG: StageConfig = {
  ...DEFAULT_STAGE,
  rows: LOGO_ROWS,
  text: SITE_TEXT,
  zoom: 0.34,
  bg: "#050507",
  inkStops: ["#7891ff", "#d6e2ff", "#ffdc91", "#fff8ef", "#81d9ff"],
  logoColor: "#fffaf0",
  gradient: true,
  gradientAngle: 0.58,
  gradientFlow: 0.012,
  gradientMode: "axis",
  scanlines: 0.44,
  aberration: 1.25,
  curvature: 0.76,
  trail: true,
  trailStrength: 1.3,
  trailFlare: "#ffdf9a",
  shock: true,
  turbulence: 0.045,
  wavePattern: "flow",
  motionMode: "drift",
  formationMode: "static",
};

// Swirl zoom by viewport width. Kept DENSE on desktop/big monitors — the
// fine-grained chaos filling the whole screen is the point — only easing the
// cell count on phones (lighter) and on true 4K-plus (so it isn't absurd).
function pickZoom(w: number): number {
  if (w < 640) return 0.23;
  if (w >= 2800) return 0.4;
  return 0.34;
}

export function FullscreenSite() {
  const [zoom, setZoom] = useState(() =>
    typeof window !== "undefined" ? pickZoom(window.innerWidth) : 0.34,
  );
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [reducedMotion, setReducedMotion] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const config = useMemo<StageConfig>(() => ({ ...BASE_CONFIG, zoom, reducedMotion }), [zoom, reducedMotion]);
  const cfgRef = useRef<StageConfig>(config);
  cfgRef.current = config;

  const [failed, setFailed] = useState(false);
  const [painted, setPainted] = useState(false);
  const [copied, setCopied] = useState(false);
  const [soundOn, setSoundOn] = useState(false);
  const [clickSignal, setClickSignal] = useState<{ id: number; x: number; y: number } | null>(null);
  const stage = useRef<ReturnType<typeof useSwirlStage> | null>(null);
  const soundscape = useRef<Soundscape | null>(null);
  const prevPt = useRef<{ x: number; y: number } | null>(null);
  const introTimer = useRef<number | null>(null);
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    const syncZoom = () => setZoom(pickZoom(window.innerWidth));
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const syncMotion = () => setReducedMotion(motionQuery.matches);
    syncZoom();
    syncMotion();
    window.addEventListener("resize", syncZoom);
    motionQuery.addEventListener("change", syncMotion);
    return () => {
      window.removeEventListener("resize", syncZoom);
      motionQuery.removeEventListener("change", syncMotion);
      if (introTimer.current !== null) window.clearTimeout(introTimer.current);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      soundscape.current?.stop();
    };
  }, []);

  const eventsRef = useRef<StageEvents>({});
  const events = useMemo<StageEvents>(
    () => ({
      onFirstFrame: () => {
        if (introTimer.current !== null) return;
        introTimer.current = window.setTimeout(() => setPainted(true), 420);
      },
      onVisible: (visible) => {
        if (!visible) soundscape.current?.setMotion(0);
      },
      onPointerDown: () => {
        soundscape.current?.impact(0.9);
      },
    }),
    [soundOn],
  );
  eventsRef.current = events;

  const stageHandle = useSwirlStage(canvasRef, cfgRef, () => setFailed(true), eventsRef);
  stage.current = stageHandle;

  const norm = (e: PointerEvent<HTMLElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
      y: ((e.clientY - rect.top) / rect.height) * 2 - 1,
    };
  };

  // rough normalized box around the name (centred, sits a touch low). Used only
  // to voice the hover differently over the letters vs the open field.
  const overName = (p: { x: number; y: number }) =>
    Math.abs(p.x) < 0.48 && p.y > -0.24 && p.y < 0.3;

  const handleMove = (e: PointerEvent<HTMLElement>) => {
    const p = norm(e);
    stageHandle.current.setPointer(p);
    const prev = prevPt.current;
    const speed = prev ? Math.min(1, Math.hypot(p.x - prev.x, p.y - prev.y) * 6) : 0;
    soundscape.current?.setPointer({ x: p.x, speed, overName: overName(p) });
    prevPt.current = p;
  };

  const handleLeave = () => {
    stageHandle.current.setPointer(null);
    prevPt.current = null;
    soundscape.current?.setNameActive(false);
    soundscape.current?.setMotion(0);
  };

  // Touch has no "hover": a finger only drives the swirl while it's down. When it
  // lifts we must release the pointer so the letters settle (a mouse, by
  // contrast, keeps hovering after a click — so only do this for touch/pen).
  const handleTouchEnd = (e: PointerEvent<HTMLElement>) => {
    if (e.pointerType !== "mouse") handleLeave();
  };

  const handleDown = (e: PointerEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest("button, a")) return;
    const p = norm(e);
    stageHandle.current.setPointer(p);
    stageHandle.current.burst(p.x, p.y, 1);
    setClickSignal({
      id: e.timeStamp,
      x: ((p.x + 1) / 2) * 100,
      y: ((p.y + 1) / 2) * 100,
    });
    eventsRef.current.onPointerDown?.();
  };

  const toggleSound = () => {
    if (soundOn) {
      soundscape.current?.stop();
      soundscape.current = null;
      setSoundOn(false);
      return;
    }
    const next = startSoundscape();
    soundscape.current = next;
    next.activate();
    setSoundOn(true);
  };

  // [ mail ] copies the address (no jarring mail-app launch) and flashes a
  // confirmation. Falls back to a hidden textarea if the Clipboard API is blocked.
  const copyEmail = async (e: ReactMouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setCopied(true);
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setCopied(false), 1600);
    try {
      await navigator.clipboard.writeText(CONTACT_EMAIL);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = CONTACT_EMAIL;
      ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
      } catch {
        /* clipboard unavailable — the address is still shown in the title */
      }
      document.body.removeChild(ta);
    }
  };

  return (
    <main
      className="relative h-[100dvh] min-h-[100svh] touch-none select-none overflow-hidden bg-[#070708] text-[#f8f1e7]"
      onPointerMove={handleMove}
      onPointerLeave={handleLeave}
      onPointerCancel={handleLeave}
      onPointerUp={handleTouchEnd}
      onPointerDownCapture={handleDown}
    >
      {failed ? (
        <div className="flex h-full min-h-[100svh] items-center justify-center px-6 text-center text-sm text-[#a99f93]">
          WebGL2 is required for this site.
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          aria-label="Animated ASCII field resolving into Emil Kupietz"
          className="absolute inset-0 h-full w-full transition-opacity duration-700 ease-[var(--ease-out)] motion-reduce:transition-none"
          style={{ opacity: painted ? 1 : 0 }}
        />
      )}

      {clickSignal && (
        <div
          key={clickSignal.id}
          aria-hidden="true"
          className="click-signal"
          style={{ left: `${clickSignal.x}%`, top: `${clickSignal.y}%` }}
          onAnimationEnd={() => setClickSignal(null)}
        />
      )}

      <nav
        aria-label="Contact links"
        className="edge-contact fixed z-20 flex items-center gap-4"
      >
        <button
          type="button"
          aria-label={copied ? "Email address copied to clipboard" : `Copy email address ${CONTACT_EMAIL}`}
          title={CONTACT_EMAIL}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={copyEmail}
          className={`relative ${CONTROL_CLASS}`}
        >
          {copied ? "[ copied ]" : "[ mail ]"}
        </button>
        <a
          href={GITHUB_URL}
          aria-label="Open Emil Kupietz on GitHub"
          title="GitHub"
          target="_blank"
          rel="noreferrer"
          onPointerDown={(e) => e.stopPropagation()}
          className={`relative ${CONTROL_CLASS}`}
        >
          [ github ]
        </a>
      </nav>

      <button
        type="button"
        aria-label={soundOn ? "Mute sound" : "Unmute sound"}
        aria-pressed={soundOn}
        title={soundOn ? "Mute" : "Unmute"}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={toggleSound}
        className={`edge-sound fixed z-20 ${ICON_BUTTON_CLASS}`}
      >
        {soundOn ? "[ sound on ]" : "[ sound off ]"}
      </button>
    </main>
  );
}
