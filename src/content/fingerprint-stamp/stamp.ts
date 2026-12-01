// Fingerprint stamp — shows that the page is recognising *your browser*.
// -----------------------------------------------------------------------------
// A fingerprint is drawn in the bottom-left corner. It starts as a faint
// outline. Each fingerprinting technique the probe actually catches on this
// page (canvas, WebGL, audio, fonts, enumeration) adds a ring of ridges and a
// plain-language line underneath, so the print "fills in" as the page learns
// more about you. It only shows what the probe really detected.
//
// PRIVACY: this module only receives counts per technique. Nothing typed.

import type { FingerprintEvidence } from "../../shared/types";

type Technique = keyof FingerprintEvidence;

const ORDER: Technique[] = ["canvas", "webgl", "audio", "fonts", "enumeration"];

const PLAIN: Record<Technique, string> = {
  canvas: "drew a hidden picture to tell your computer apart",
  webgl: "asked your graphics card what model it is",
  audio: "played a silent sound to measure your device",
  fonts: "checked which fonts you have installed",
  enumeration: "read your screen size, language and settings",
};

const ROOT_ID = "tracker-eye-fingerprint-stamp";

export class FingerprintStamp {
  private host: HTMLDivElement | null = null;
  private svg: SVGSVGElement | null = null;
  private list: HTMLUListElement | null = null;
  private seen: Record<Technique, number> = {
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
      "position:fixed;left:16px;bottom:16px;z-index:2147483646;pointer-events:none;";
    const shadow = host.attachShadow({ mode: "closed" });
    shadow.innerHTML = `
      <style>
        .card{font:13px/1.35 system-ui,sans-serif;color:#222;background:rgba(255,255,255,.95);
          border:1px solid #ccc;border-radius:12px;padding:10px 12px;width:230px;
          box-shadow:0 4px 16px rgba(0,0,0,.15)}
        .title{font-weight:600;margin:4px 0}
        ul{margin:0;padding-left:16px}
        li{margin:2px 0;animation:in .4s ease-out}
        @keyframes in{from{opacity:0;transform:translateX(-6px)}to{opacity:1}}
        .empty{color:#777}
      </style>
      <div class="card">
        <svg viewBox="-50 -60 100 120" width="70" height="84"></svg>
        <div class="title"></div>
        <ul></ul>
      </div>`;
    this.svg = shadow.querySelector("svg");
    this.list = shadow.querySelector("ul");
    (document.body || document.documentElement).appendChild(host);
    this.host = host;
  }

  private render(): void {
    this.mount();
    const found = ORDER.filter((k) => this.seen[k] > 0);
    const shadow = this.svg!.getRootNode() as ShadowRoot;

    // One ring of ridges per technique caught; a faint outline otherwise.
    let rings = "";
    const total = 10;
    for (let i = 0; i < total; i++) {
      const filled = i < found.length * 2;
      const rx = 8 + i * 4, ry = 10 + i * 5;
      rings += `<ellipse rx="${rx}" ry="${ry}" fill="none" stroke-linecap="round"
        stroke="${filled ? "#b3261e" : "#ddd"}" stroke-width="${filled ? 2.4 : 1.2}"
        stroke-dasharray="${filled ? "none" : "3 4"}"/>`;
    }
    this.svg!.innerHTML = rings;

    const title = shadow.querySelector(".title")!;
    title.textContent =
      found.length === 0
        ? "No fingerprinting seen yet"
        : `This page is taking your fingerprint (${found.length} of 5 ways)`;

    this.list!.innerHTML = "";
    for (const k of found) {
      const li = document.createElement("li");
      li.textContent = PLAIN[k];
      this.list!.appendChild(li);
    }
  }

  destroy(): void {
    this.host?.remove();
    this.host = null;
    this.svg = null;
    this.list = null;
  }
}
