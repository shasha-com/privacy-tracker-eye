// Fingerprint smudges — the page leaves its fingerprints on *your screen*.
// -----------------------------------------------------------------------------
// Browser fingerprinting reads your device (graphics card, fonts, screen,
// audio…) to recognise you without cookies. You never see it happen. This idea
// makes it physical: every time the probe catches the page reading your
// device, a greasy fingertip smudge is pressed onto the screen, as if someone
// had been touching your monitor. The more the page reads, the dirtier the
// screen gets. A small caption in the corner says what the smudges are.
//
// HONEST: smudges appear only for fingerprinting the probe really detected on
// this page; their number grows with how often each technique was used. Their
// *positions* are decorative — fingerprinting has no place on the page.
// PRIVACY: this module only receives counts per technique. Nothing typed.

import type { FingerprintEvidence } from "../../shared/types";

type Technique = keyof FingerprintEvidence;

const ORDER: Technique[] = ["canvas", "webgl", "audio", "fonts", "enumeration"];

const PLAIN: Record<Technique, string> = {
  canvas: "Drew a hidden picture",
  webgl: "Asked your graphics card",
  audio: "Measured your sound chip",
  fonts: "Listed your fonts",
  enumeration: "Read your screen & settings",
};

const ICON: Record<Technique, string> = {
  canvas: "🎨",
  webgl: "🖥️",
  audio: "🔊",
  fonts: "🔤",
  enumeration: "📏",
};

/** At most this many smudges per technique, so the page stays readable. */
const MAX_PER_TECHNIQUE = 5;

const ROOT_ID = "tracker-eye-fingerprint-smudges";

/** Small deterministic random generator, so smudges don't jump on re-render. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    // mulberry32: well-spread even for neighbouring seeds.
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** One fingertip print as SVG: whorl ridges with gaps, slightly irregular. */
function fingerprintSvg(rand: () => number): string {
  let ridges = "";
  for (let i = 0; i < 11; i++) {
    const rx = 4 + i * 3.4;
    const ry = 6 + i * 4.3;
    const len = 2 * Math.PI * Math.sqrt((rx * rx + ry * ry) / 2);
    const gap = 4 + rand() * 14;
    const dash = len * (0.55 + rand() * 0.4);
    ridges += `<ellipse rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="none"
      stroke="currentColor" stroke-width="${(1.6 + rand()).toFixed(2)}"
      stroke-dasharray="${dash.toFixed(0)} ${gap.toFixed(0)}"
      stroke-dashoffset="${(rand() * len).toFixed(0)}"/>`;
  }
  return `<svg viewBox="-45 -55 90 110" width="100%" height="100%">
    <defs>
      <filter id="smudge"><feGaussianBlur stdDeviation="0.7"/></filter>
      <radialGradient id="oil"><stop offset="0" stop-color="currentColor" stop-opacity=".18"/>
        <stop offset="1" stop-color="currentColor" stop-opacity="0"/></radialGradient>
    </defs>
    <ellipse rx="44" ry="54" fill="url(#oil)"/>
    <g filter="url(#smudge)">${ridges}</g></svg>`;
}

export class FingerprintStamp {
  private host: HTMLDivElement | null = null;
  private layer: HTMLDivElement | null = null;
  private caption: HTMLDivElement | null = null;
  private seen: Record<Technique, number> = {
    canvas: 0, webgl: 0, audio: 0, fonts: 0, enumeration: 0,
  };
  /** How many smudges of each technique are already on screen. */
  private shown: Record<Technique, number> = {
    canvas: 0, webgl: 0, audio: 0, fonts: 0, enumeration: 0,
  };
  private enabled = false;

  /** Add one batch of evidence from the probe (counts are deltas). */
  addEvidence(evidence: Partial<FingerprintEvidence>): void {
    for (const k of ORDER) this.seen[k] += evidence[k] ?? 0;
    if (this.enabled) this.render();
  }

  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    if (on) this.render();
    else this.destroy();
  }

  private mount(): void {
    if (this.host) return;
    const host = document.createElement("div");
    host.id = ROOT_ID;
    host.style.cssText =
      "position:fixed;inset:0;z-index:2147483645;pointer-events:none;";
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `
      <style>
        .layer{position:absolute;inset:0;overflow:hidden}
        .print{position:absolute;width:70px;height:86px;color:rgba(70,55,45,.55);
          mix-blend-mode:multiply;opacity:0;
          animation:press .9s ease-out forwards}
        @keyframes press{
          0%{opacity:0;transform:var(--t) scale(1.35)}
          35%{opacity:.75;transform:var(--t) scale(.95)}
          100%{opacity:var(--o);transform:var(--t) scale(1)}}
        .caption{position:absolute;left:16px;bottom:16px;width:280px;
          font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f4f1ee;
          background:rgba(28,24,22,.88);backdrop-filter:blur(8px);
          border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:12px 14px;
          box-shadow:0 10px 30px rgba(0,0,0,.25);
          animation:rise .5s cubic-bezier(.2,.8,.2,1)}
        .caption:empty{display:none}
        @keyframes rise{from{opacity:0;transform:translateY(12px)}to{opacity:1}}
        .head{display:flex;gap:10px;align-items:center;margin-bottom:8px}
        .badge{flex:none;width:34px;height:34px;border-radius:50%;
          background:#b3261e;display:grid;place-items:center;font-size:18px}
        .count{font-weight:650;font-size:14px}
        .sub{font-size:11.5px;color:#c9bfb8}
        ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:5px}
        li{font-size:11.5px;background:rgba(255,255,255,.09);border-radius:99px;
          padding:3px 9px;animation:rise .4s ease-out}
        .tip{margin-top:9px;padding-top:8px;border-top:1px solid rgba(255,255,255,.1);
          font-size:11.5px;color:#c9bfb8}
        .tip b{color:#f4f1ee}
      </style>
      <div class="layer"></div>
      <div class="caption"></div>`;
    this.layer = shadow.querySelector(".layer");
    this.caption = shadow.querySelector(".caption");
    (document.body || document.documentElement).appendChild(host);
    this.host = host;
  }

  /** Smudges wanted for a technique: grows with use, 1 → MAX_PER_TECHNIQUE. */
  private wanted(k: Technique): number {
    const n = this.seen[k];
    if (n <= 0) return 0;
    return Math.min(MAX_PER_TECHNIQUE, 1 + Math.floor(Math.log2(n + 1)));
  }

  private render(): void {
    this.mount();
    ORDER.forEach((k, ti) => {
      while (this.shown[k] < this.wanted(k)) {
        this.press(ti * 100 + this.shown[k]);
        this.shown[k]++;
      }
    });

    const found = ORDER.filter((k) => this.seen[k] > 0);
    const cap = this.caption!;
    if (found.length === 0) {
      cap.textContent = "";
      return;
    }
    const prints = ORDER.reduce((sum, k) => sum + this.shown[k], 0);
    const reads = ORDER.reduce((sum, k) => sum + this.seen[k], 0);
    cap.innerHTML = `
      <div class="head">
        <div class="badge">☝</div>
        <div>
          <div class="count"></div>
          <div class="sub"></div>
        </div>
      </div>
      <ul></ul>
      <div class="tip"><b>What you can do:</b> turn on your browser's strict tracking
        protection — it blocks known fingerprinting scripts.</div>`;
    cap.querySelector(".count")!.textContent =
      `${prints} fingerprint${prints === 1 ? "" : "s"} on your screen`;
    cap.querySelector(".sub")!.textContent =
      `This page read your device ${reads} time${reads === 1 ? "" : "s"}, ${found.length} of 5 ways:`;
    const ul = cap.querySelector("ul")!;
    for (const k of found) {
      const li = document.createElement("li");
      li.textContent = `${ICON[k]} ${PLAIN[k]}`;
      ul.appendChild(li);
    }
  }

  /** Press one smudge onto the screen at a stable pseudo-random spot. */
  private press(seed: number): void {
    const rand = seeded(seed * 7919 + 17);
    const div = document.createElement("div");
    div.className = "print";
    div.style.left = `${(4 + rand() * 88).toFixed(1)}%`;
    div.style.top = `${(6 + rand() * 80).toFixed(1)}%`;
    const angle = Math.round(rand() * 80 - 40);
    const size = 0.8 + rand() * 0.6;
    div.style.setProperty("--t", `rotate(${angle}deg) scale(${size.toFixed(2)})`);
    div.style.setProperty("--o", (0.35 + rand() * 0.3).toFixed(2));
    div.style.animationDelay = `${Math.round(rand() * 400)}ms`;
    div.innerHTML = fingerprintSvg(rand);
    this.layer!.appendChild(div);
  }

  destroy(): void {
    this.host?.remove();
    this.host = null;
    this.layer = null;
    this.caption = null;
    this.shown = { canvas: 0, webgl: 0, audio: 0, fonts: 0, enumeration: 0 };
  }
}
