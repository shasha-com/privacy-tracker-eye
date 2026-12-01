// Fingerprint trail — you leave fingerprints wherever your mouse goes.
// -----------------------------------------------------------------------------
// Browser fingerprinting reads your device (graphics card, fonts, screen,
// audio…) to recognise you without cookies, and session-replay tools record
// every mouse movement and click. You never see either. On a page that does
// this, every move of your mouse now leaves a greasy fingertip print behind,
// as if the page were dusting for prints. A small tag next to the cursor says
// what was taken and who is on the page, and a panel in the corner sums it up.
//
// HONEST:
//  • Prints only appear if the probe really caught fingerprinting on this page,
//    or a known session-replay company (Hotjar, Clarity, …) really loaded.
//  • The techniques listed are the ones the probe detected; the companies are
//    the tracker organisations the extension detected on this page.
//  • The probe cannot tell WHICH company ran a fingerprinting call, so the tag
//    says "trackers here", never "Google read your graphics card".
//  • "Can replay your mouse" is only claimed for session-replay vendors that
//    actually loaded on the page.
// PRIVACY: only technique counts, company names and resource URLs are used.
// Nothing typed is read; the mouse position never leaves this page.

import type { FingerprintEvidence } from "../../shared/types";

type Technique = keyof FingerprintEvidence;

const ORDER: Technique[] = ["canvas", "webgl", "audio", "fonts", "enumeration"];

const PLAIN: Record<Technique, string> = {
  canvas: "Drew a hidden picture of your device",
  webgl: "Read your graphics card model",
  audio: "Measured your sound chip",
  fonts: "Listed your installed fonts",
  enumeration: "Read your screen, language & settings",
};

const ICON: Record<Technique, string> = {
  canvas: "🎨",
  webgl: "🖥️",
  audio: "🔊",
  fonts: "🔤",
  enumeration: "📏",
};

/** Session-replay vendors: they record mouse movements, scrolls and clicks. */
const REPLAY_VENDORS: Record<string, string> = {
  "hotjar.com": "Hotjar",
  "hotjar.io": "Hotjar",
  "clarity.ms": "Microsoft Clarity",
  "fullstory.com": "FullStory",
  "mouseflow.com": "Mouseflow",
};

/** Mouse travel (px) between two prints. */
const STEP_PX = 120;
/** Prints alive at once; older ones are removed. */
const MAX_PRINTS = 40;
/** How long a print stays before it has faded away (ms). */
const PRINT_LIFE_MS = 9000;

const ROOT_ID = "tracker-eye-fingerprint-trail";

/** One fingertip print as SVG: whorl ridges with gaps, slightly irregular. */
function fingerprintSvg(): string {
  let ridges = "";
  for (let i = 0; i < 11; i++) {
    const rx = 4 + i * 3.4;
    const ry = 6 + i * 4.3;
    const len = 2 * Math.PI * Math.sqrt((rx * rx + ry * ry) / 2);
    const gap = 4 + Math.random() * 14;
    const dash = len * (0.55 + Math.random() * 0.4);
    ridges += `<ellipse rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="none"
      stroke="currentColor" stroke-width="${(1.6 + Math.random()).toFixed(2)}"
      stroke-dasharray="${dash.toFixed(0)} ${gap.toFixed(0)}"
      stroke-dashoffset="${(Math.random() * len).toFixed(0)}"/>`;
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
  private tag: HTMLDivElement | null = null;
  private panel: HTMLDivElement | null = null;

  private seen: Record<Technique, number> = {
    canvas: 0, webgl: 0, audio: 0, fonts: 0, enumeration: 0,
  };
  private organizations: string[] = [];
  private replay = new Set<string>();
  private enabled = false;

  private lastX = -1;
  private lastY = -1;
  private travelled = 0;
  private factIndex = 0;
  private tagTimer: number | undefined;
  private printCount = 0;

  constructor() {
    this.watchResources();
  }

  /** Add one batch of evidence from the probe (counts are deltas). */
  addEvidence(evidence: Partial<FingerprintEvidence>): void {
    for (const k of ORDER) this.seen[k] += evidence[k] ?? 0;
    if (this.enabled) this.renderPanel();
  }

  /** Tracker organisations the extension detected on this page, heaviest first. */
  setOrganizations(orgs: string[]): void {
    if (orgs.join("|") === this.organizations.join("|")) return;
    this.organizations = orgs;
    if (this.enabled) this.renderPanel();
  }

  setEnabled(on: boolean): void {
    if (on === this.enabled) return;
    this.enabled = on;
    if (on) {
      window.addEventListener("mousemove", this.onMove, { passive: true });
      this.renderPanel();
    } else {
      window.removeEventListener("mousemove", this.onMove);
      this.destroy();
    }
  }

  // --- detection helpers ---------------------------------------------------

  private found(): Technique[] {
    return ORDER.filter((k) => this.seen[k] > 0);
  }

  /** Is there anything real to show on this page? */
  private active(): boolean {
    return this.found().length > 0 || this.replay.size > 0;
  }

  /** Spot session-replay vendors among the resources this page loaded. */
  private watchResources(): void {
    const check = (url: string) => {
      let hostname: string;
      try {
        hostname = new URL(url).hostname;
      } catch {
        return;
      }
      for (const [domain, name] of Object.entries(REPLAY_VENDORS)) {
        if ((hostname === domain || hostname.endsWith("." + domain)) && !this.replay.has(name)) {
          this.replay.add(name);
          if (this.enabled) this.renderPanel();
        }
      }
    };
    try {
      for (const e of performance.getEntriesByType("resource")) check(e.name);
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) check(e.name);
      }).observe({ type: "resource", buffered: true });
    } catch {
      /* best-effort */
    }
  }

  /** Short facts shown in the cursor tag, in rotation. */
  private facts(): string[] {
    const out: string[] = [];
    for (const name of this.replay) out.push(`🖱️ ${name} can replay these mouse movements`);
    for (const k of this.found()) out.push(`${ICON[k]} ${PLAIN[k]}`);
    return out;
  }

  // --- DOM -------------------------------------------------------------------

  private mount(): void {
    if (this.host) return;
    const host = document.createElement("div");
    host.id = ROOT_ID;
    host.style.cssText = "position:fixed;inset:0;z-index:2147483645;pointer-events:none;";
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `
      <style>
        :host{all:initial}
        .layer{position:absolute;inset:0;overflow:hidden}
        .print{position:absolute;width:46px;height:56px;margin:-28px 0 0 -23px;
          color:rgba(70,55,45,.6);mix-blend-mode:multiply;
          animation:press .5s ease-out forwards, fade ${PRINT_LIFE_MS}ms ease-in forwards}
        @keyframes press{0%{transform:var(--t) scale(1.4);opacity:0}
          60%{transform:var(--t) scale(.95);opacity:.8}100%{transform:var(--t) scale(1)}}
        @keyframes fade{0%,60%{opacity:.7}100%{opacity:0}}
        .tag{position:absolute;max-width:260px;padding:6px 10px;border-radius:10px;
          font:12px/1.35 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f4f1ee;
          background:rgba(28,24,22,.9);box-shadow:0 6px 18px rgba(0,0,0,.25);
          opacity:0;transform:translateY(4px);transition:opacity .25s,transform .25s}
        .tag.on{opacity:1;transform:none}
        .tag small{display:block;color:#c9bfb8;font-size:11px;margin-top:2px}
        .panel{position:absolute;left:16px;bottom:16px;width:290px;
          font:13px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#f4f1ee;
          background:rgba(28,24,22,.9);backdrop-filter:blur(8px);
          border:1px solid rgba(255,255,255,.08);border-radius:14px;padding:12px 14px;
          box-shadow:0 10px 30px rgba(0,0,0,.25);animation:rise .5s cubic-bezier(.2,.8,.2,1)}
        .panel:empty{display:none}
        @keyframes rise{from{opacity:0;transform:translateY(12px)}to{opacity:1}}
        .head{display:flex;gap:10px;align-items:center;margin-bottom:8px}
        .badge{flex:none;width:34px;height:34px;border-radius:50%;background:#b3261e;
          display:grid;place-items:center;font-size:18px}
        .title{font-weight:650;font-size:14px}
        .sub{font-size:11.5px;color:#c9bfb8}
        .label{font-size:10.5px;letter-spacing:.06em;text-transform:uppercase;
          color:#a89c94;margin:9px 0 4px}
        ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:5px}
        li{font-size:11.5px;background:rgba(255,255,255,.09);border-radius:99px;padding:3px 9px}
        li.warn{background:rgba(179,38,30,.55)}
        .tip{margin-top:9px;padding-top:8px;border-top:1px solid rgba(255,255,255,.1);
          font-size:11.5px;color:#c9bfb8}
        .tip b{color:#f4f1ee}
      </style>
      <div class="layer"></div>
      <div class="tag"></div>
      <div class="panel"></div>`;
    this.layer = shadow.querySelector(".layer");
    this.tag = shadow.querySelector(".tag");
    this.panel = shadow.querySelector(".panel");
    (document.body || document.documentElement).appendChild(host);
    this.host = host;
  }

  // --- mouse trail -----------------------------------------------------------

  private onMove = (e: MouseEvent): void => {
    if (!this.enabled || !this.active()) return;
    if (this.lastX >= 0) {
      this.travelled += Math.hypot(e.clientX - this.lastX, e.clientY - this.lastY);
    }
    const dx = e.clientX - this.lastX;
    const dy = e.clientY - this.lastY;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    if (this.travelled < STEP_PX) {
      this.moveTag(e.clientX, e.clientY);
      return;
    }
    this.travelled = 0;
    // The print leans the way the hand is moving.
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    this.press(e.clientX, e.clientY, angle);
    this.showFact(e.clientX, e.clientY);
  };

  private press(x: number, y: number, angle: number): void {
    this.mount();
    const div = document.createElement("div");
    div.className = "print";
    div.style.left = `${x}px`;
    div.style.top = `${y}px`;
    div.style.setProperty("--t", `rotate(${Math.round(angle)}deg)`);
    div.innerHTML = fingerprintSvg();
    this.layer!.appendChild(div);
    window.setTimeout(() => div.remove(), PRINT_LIFE_MS);
    while (this.layer!.childElementCount > MAX_PRINTS) this.layer!.firstElementChild?.remove();
    this.printCount++;
  }

  private showFact(x: number, y: number): void {
    const facts = this.facts();
    if (facts.length === 0 || !this.tag) return;
    const fact = facts[this.factIndex++ % facts.length];
    const who = this.organizations.slice(0, 4).join(" · ");
    this.tag.textContent = fact;
    if (who) {
      const small = document.createElement("small");
      small.textContent = `Trackers on this page: ${who}`;
      this.tag.appendChild(small);
    }
    this.tag.classList.add("on");
    this.moveTag(x, y);
    window.clearTimeout(this.tagTimer);
    this.tagTimer = window.setTimeout(() => this.tag?.classList.remove("on"), 1800);
  }

  private moveTag(x: number, y: number): void {
    if (!this.tag) return;
    const w = this.tag.offsetWidth || 220;
    const left = x + 22 + w > window.innerWidth ? x - w - 22 : x + 22;
    this.tag.style.left = `${Math.max(8, left)}px`;
    this.tag.style.top = `${Math.max(8, y + 18)}px`;
  }

  // --- summary panel ---------------------------------------------------------

  private renderPanel(): void {
    if (!this.active()) {
      if (this.panel) this.panel.textContent = "";
      return;
    }
    this.mount();
    const found = this.found();
    const reads = ORDER.reduce((sum, k) => sum + this.seen[k], 0);
    const p = this.panel!;
    p.innerHTML = `
      <div class="head">
        <div class="badge">☝</div>
        <div><div class="title">This page is taking your fingerprints</div>
          <div class="sub"></div></div>
      </div>
      <div class="label data">What it read about you</div><ul class="data"></ul>
      <div class="label who">Companies on this page</div><ul class="who"></ul>
      <div class="tip"><b>Move your mouse</b> to see the prints you leave.
        <b>What you can do:</b> turn on your browser's strict tracking protection —
        it blocks known fingerprinting and session-replay scripts.</div>`;
    p.querySelector(".sub")!.textContent =
      found.length > 0
        ? `Your device was read ${reads} time${reads === 1 ? "" : "s"}, ${found.length} of 5 ways`
        : "Your mouse movements can be recorded";

    const data = p.querySelector("ul.data")!;
    for (const name of this.replay) this.chip(data, `🖱️ Mouse moves & clicks (${name})`, true);
    for (const k of found) this.chip(data, `${ICON[k]} ${PLAIN[k]}`, false);

    const who = p.querySelector("ul.who")!;
    if (this.organizations.length === 0) {
      p.querySelector(".label.who")!.remove();
      who.remove();
    } else {
      for (const org of this.organizations) this.chip(who, org, false);
    }
  }

  private chip(ul: Element, text: string, warn: boolean): void {
    const li = document.createElement("li");
    li.textContent = text;
    if (warn) li.className = "warn";
    ul.appendChild(li);
  }

  destroy(): void {
    window.clearTimeout(this.tagTimer);
    this.host?.remove();
    this.host = null;
    this.layer = null;
    this.tag = null;
    this.panel = null;
    this.lastX = this.lastY = -1;
    this.travelled = 0;
  }
}
