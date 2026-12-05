// Persistent, local-only notices for tracker organisations detected on a page.

import type { DisclosureKind, TrackerCategory } from "../../shared/types";
import { describeField, isDisclosureField } from "../fields";

const ROOT_ID = "tracker-eye-doorbell";
const MAX_VISIBLE = 2;
const FIELD_SELECTOR = "input, textarea, select, [contenteditable='true']";

interface DetectedOrganization {
  name: string;
  category: TrackerCategory;
}

interface CardElements {
  root: HTMLElement;
  category: HTMLElement;
  dataNote: HTMLElement;
}

const CATEGORY_LABELS: Record<TrackerCategory, string> = {
  advertising: "Advertising",
  analytics: "Analytics",
  social: "Social",
  fingerprinting: "Fingerprinting",
  cryptomining: "Cryptomining",
  content: "Content / CDN",
  essential: "Essential",
  unknown: "Unknown",
};

const FIELD_TYPE_LABELS: Record<DisclosureKind, string> = {
  name: "Name",
  email: "Email",
  phone: "Phone",
  address: "Address",
  birthday: "Birthday",
  gender: "Gender",
  password: "Password",
  payment: "Payment details",
  identifier: "Government ID",
  "account-link": "Account connection",
  preferences: "Preferences",
  other: "Other",
};

export class CompanyDoorbell {
  private readonly organizations = new Map<string, TrackerCategory>();
  private readonly announced = new Set<string>();
  private readonly queue: string[] = [];
  private readonly cards = new Map<string, CardElements>();
  private fieldTypes: DisclosureKind[] = [];
  private reportedFieldTypes: DisclosureKind[] = [];
  private host: HTMLElement | null = null;
  private cardList: HTMLElement | null = null;
  private companyList: HTMLElement | null = null;
  private waiting: HTMLElement | null = null;
  private viewButton: HTMLButtonElement | null = null;
  private audio: AudioContext | null = null;
  private audioReady = false;
  private fieldObserver: MutationObserver | null = null;
  private fieldScanTimer = 0;
  private enabled = false;
  private expanded = false;

  constructor() {
    window.addEventListener("pointerdown", this.unlockAudio);
    window.addEventListener("keydown", this.unlockAudio);
  }

  update(
    detectedOrganizations: readonly DetectedOrganization[],
    possibleDataTypes: readonly DisclosureKind[],
    enabled: boolean,
  ): void {
    this.enabled = enabled;
    let dataChanged = false;
    for (const detected of detectedOrganizations) {
      if (this.organizations.get(detected.name) !== detected.category) {
        this.organizations.set(detected.name, detected.category);
        dataChanged = true;
      }
      if (this.announced.has(detected.name)) continue;
      this.announced.add(detected.name);
      if (enabled) this.queue.push(detected.name);
    }

    const reportedFieldTypes = [...new Set(possibleDataTypes)];
    if (!sameTypes(reportedFieldTypes, this.reportedFieldTypes)) {
      this.reportedFieldTypes = reportedFieldTypes;
      dataChanged = true;
    }

    if (!enabled) {
      this.destroy();
      return;
    }

    this.ensureHost();
    if (dataChanged) this.scanPageFieldTypes();
    this.fillSlots();
    if (dataChanged) {
      this.refreshCards();
      if (this.expanded) this.refreshCompanyList();
    }
    this.refreshControls();
  }

  private ensureHost(): void {
    if (this.host?.isConnected) return;

    const host = document.createElement("div");
    host.id = ROOT_ID;
    Object.assign(host.style, {
      position: "fixed",
      inset: "0",
      zIndex: "2147483647",
      pointerEvents: "none",
    });
    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      :host { all: initial; }
      .stack {
        position: fixed;
        right: 14px;
        bottom: 14px;
        width: min(320px, calc(100vw - 28px));
        max-height: 72vh;
        display: flex;
        flex-direction: column;
        gap: 7px;
        font: 13px/1.35 system-ui, sans-serif;
        color: #fff;
        pointer-events: none;
      }
      .cards { display: grid; gap: 6px; }
      .card {
        display: flex;
        align-items: flex-start;
        gap: 9px;
        padding: 9px 10px;
        border: 1px solid rgba(255,255,255,.16);
        border-radius: 10px;
        background: #19142d;
        box-shadow: 0 5px 16px rgba(0,0,0,.22);
        pointer-events: auto;
        animation: arrive 240ms cubic-bezier(.2,.8,.2,1) both;
      }
      .badge {
        display: grid;
        place-items: center;
        width: 32px;
        height: 32px;
        flex: none;
        border-radius: 50%;
        color: white;
        font-weight: 700;
      }
      .message { flex: 1; min-width: 0; overflow-wrap: anywhere; }
      .message small { display: block; color: #d3cede; font-size: 11px; }
      .message .data-note { margin-top: 3px; color: #c3bdd1; }
      button {
        border: 0;
        border-radius: 999px;
        padding: 6px 9px;
        font: inherit;
        font-weight: 600;
        cursor: pointer;
      }
      button:focus-visible { outline: 3px solid white; outline-offset: 2px; }
      .dismiss {
        flex: none;
        border: 1px solid rgba(242,189,75,.55);
        background: transparent;
        color: #f2bd4b;
      }
      .waiting, .company-list {
        border: 1px solid rgba(255,255,255,.12);
        border-radius: 10px;
        background: #28233a;
        box-shadow: 0 5px 16px rgba(0,0,0,.2);
        pointer-events: auto;
      }
      .waiting { padding: 8px 11px; color: #e4dff0; font-size: 12px; }
      .company-list {
        max-height: 35vh;
        overflow: auto;
        padding: 10px;
      }
      .list-note { margin: 0 0 8px; color: #d3cede; font-size: 11px; }
      .company { padding: 7px 0; border-top: 1px solid rgba(255,255,255,.12); }
      .company-name { font-weight: 650; }
      .company-category { color: #d3cede; font-size: 11px; }
      .company-fields { margin-top: 3px; color: #c3bdd1; font-size: 11px; }
      .toggle {
        width: 100%;
        padding: 8px 11px;
        background: #f2bd4b;
        color: #20192e;
        box-shadow: 0 5px 16px rgba(0,0,0,.2);
        pointer-events: auto;
      }
      @keyframes arrive {
        from { opacity: 0; transform: translateX(12px); }
        to { opacity: 1; transform: translateX(0); }
      }
      @media (prefers-reduced-motion: reduce) {
        .card { animation: none; }
      }
    `;

    const stack = document.createElement("div");
    stack.className = "stack";
    stack.setAttribute("role", "region");
    stack.setAttribute("aria-label", "Detected tracker companies");

    const companyList = document.createElement("div");
    companyList.className = "company-list";
    companyList.id = "companies";
    companyList.hidden = true;
    companyList.setAttribute("aria-label", "All detected tracker companies");

    const cardList = document.createElement("div");
    cardList.className = "cards";

    const waiting = document.createElement("div");
    waiting.className = "waiting";
    waiting.hidden = true;

    const viewButton = document.createElement("button");
    viewButton.className = "toggle";
    viewButton.type = "button";
    viewButton.setAttribute("aria-controls", companyList.id);
    viewButton.addEventListener("click", () => {
      this.expanded = !this.expanded;
      this.refreshCompanyList();
      this.refreshControls();
    });

    stack.append(companyList, cardList, waiting, viewButton);
    shadow.append(style, stack);
    document.documentElement.appendChild(host);
    this.host = host;
    this.cardList = cardList;
    this.companyList = companyList;
    this.waiting = waiting;
    this.viewButton = viewButton;
    this.observePageFields();
  }

  private observePageFields(): void {
    this.scanPageFieldTypes();
    if (this.fieldObserver || !document.documentElement) return;
    this.fieldObserver = new MutationObserver(this.onFieldStructureChange);
    this.fieldObserver.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["type", "name", "id", "placeholder", "autocomplete", "aria-label", "contenteditable"],
    });
  }

  private onFieldStructureChange = (): void => {
    window.clearTimeout(this.fieldScanTimer);
    this.fieldScanTimer = window.setTimeout(() => this.scanPageFieldTypes(), 120);
  };

  private scanPageFieldTypes(): void {
    const fieldTypes = new Set(this.reportedFieldTypes);
    for (const element of document.querySelectorAll(FIELD_SELECTOR)) {
      if (element instanceof HTMLElement && isDisclosureField(element)) {
        fieldTypes.add(describeField(element).kind);
      }
    }

    const next = [...fieldTypes];
    if (sameTypes(next, this.fieldTypes)) return;
    this.fieldTypes = next;
    this.refreshCards();
    if (this.expanded) this.refreshCompanyList();
  }

  private showNext(): void {
    if (!this.enabled || !this.cardList || this.cards.size >= MAX_VISIBLE) return;
    const name = this.queue.shift();
    if (!name) return;

    const card = document.createElement("div");
    card.className = "card";
    card.setAttribute("role", "status");

    const badge = document.createElement("span");
    badge.className = "badge";
    badge.style.backgroundColor = colorFor(name);
    badge.textContent = name.trim().charAt(0).toUpperCase() || "?";

    const message = document.createElement("span");
    message.className = "message";
    const title = document.createElement("span");
    title.className = "company-name";
    title.textContent = name;
    const category = document.createElement("small");
    category.className = "company-category";
    const dataNote = document.createElement("small");
    dataNote.className = "data-note";
    message.append(title, category, dataNote);

    const dismiss = document.createElement("button");
    dismiss.className = "dismiss";
    dismiss.type = "button";
    dismiss.textContent = "Dismiss";
    dismiss.setAttribute("aria-label", `Dismiss ${name} notification`);
    dismiss.addEventListener("click", () => this.dismiss(name));

    card.append(badge, message, dismiss);
    this.cardList.appendChild(card);
    const elements = { root: card, category, dataNote };
    this.cards.set(name, elements);
    this.updateCard(name, elements);
    this.playChime(card);
  }

  private fillSlots(): void {
    while (this.queue.length > 0 && this.cards.size < MAX_VISIBLE) this.showNext();
    if (this.waiting) {
      this.waiting.hidden = this.queue.length === 0;
      this.waiting.textContent = `+${this.queue.length} more detected · View all below`;
    }
  }

  private dismiss(name: string): void {
    this.cards.get(name)?.root.remove();
    this.cards.delete(name);
    this.fillSlots();
  }

  private refreshCards(): void {
    for (const [name, elements] of this.cards) this.updateCard(name, elements);
  }

  private updateCard(name: string, elements: CardElements): void {
    elements.category.textContent =
      `${CATEGORY_LABELS[this.organizations.get(name) ?? "unknown"]} tracker · detected`;
    elements.dataNote.textContent = this.fieldTypesText();
  }

  private refreshControls(): void {
    if (!this.viewButton) return;
    this.viewButton.hidden = this.organizations.size === 0;
    this.viewButton.textContent = this.expanded
      ? "Show less"
      : `View all ${this.organizations.size} companies`;
    this.viewButton.setAttribute("aria-expanded", String(this.expanded));
  }

  private refreshCompanyList(): void {
    if (!this.companyList) return;
    this.companyList.hidden = !this.expanded;
    if (!this.expanded) return;

    const note = document.createElement("p");
    note.className = "list-note";
    note.textContent =
      "Possible field types are based on this page's forms; collection by these companies is not confirmed.";
    this.companyList.replaceChildren(note);

    for (const [name, category] of [...this.organizations.entries()].sort(([a], [b]) =>
      a.localeCompare(b),
    )) {
      const row = document.createElement("div");
      row.className = "company";

      const title = document.createElement("div");
      title.className = "company-name";
      title.textContent = name;

      const categoryLabel = document.createElement("div");
      categoryLabel.className = "company-category";
      categoryLabel.textContent = `${CATEGORY_LABELS[category]} tracker`;

      const fields = document.createElement("div");
      fields.className = "company-fields";
      fields.textContent = this.fieldTypesText();

      row.append(title, categoryLabel, fields);
      this.companyList.appendChild(row);
    }
  }

  private fieldTypesText(): string {
    const types = this.fieldTypes.map((kind) => FIELD_TYPE_LABELS[kind]).sort((a, b) =>
      a.localeCompare(b),
    );
    return types.length
      ? `Form may ask for: ${types.join(", ")} · collection not verified`
      : "No recognizable form fields found on this page";
  }

  private unlockAudio = (): void => {
    window.removeEventListener("pointerdown", this.unlockAudio);
    window.removeEventListener("keydown", this.unlockAudio);
    try {
      this.audio = new AudioContext();
      void this.audio
        .resume()
        .then(() => {
          this.audioReady = this.audio?.state === "running";
          if (this.audioReady) {
            for (const elements of this.cards.values()) this.playChime(elements.root);
          }
        })
        .catch((error: unknown) => {
          console.warn("[Tracker Eye] Doorbell audio unavailable", error);
        });
    } catch (error) {
      console.warn("[Tracker Eye] Doorbell audio unavailable", error);
    }
  };

  private playChime(card: HTMLElement): void {
    const audio = this.audio;
    if (!this.audioReady || !audio || audio.state !== "running") return;
    if (!this.enabled || !card.isConnected) return;

    const now = audio.currentTime;
    for (const [offset, frequency] of [[0, 880], [0.16, 1174]] as const) {
      const oscillator = audio.createOscillator();
      const gain = audio.createGain();
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.07, now + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.28);
      oscillator.connect(gain);
      gain.connect(audio.destination);
      oscillator.start(now + offset);
      oscillator.stop(now + offset + 0.3);
    }
  }

  private destroy(): void {
    for (const { root } of this.cards.values()) root.remove();
    this.fieldObserver?.disconnect();
    this.fieldObserver = null;
    window.clearTimeout(this.fieldScanTimer);
    this.fieldScanTimer = 0;
    this.cards.clear();
    this.queue.length = 0;
    this.host?.remove();
    this.host = null;
    this.cardList = null;
    this.companyList = null;
    this.waiting = null;
    this.viewButton = null;
    this.expanded = false;
  }
}

function colorFor(name: string): string {
  let hash = 0;
  for (let index = 0; index < name.length; index++) {
    hash = (hash * 31 + name.charCodeAt(index)) >>> 0;
  }
  return `hsl(${hash % 360} 68% 48%)`;
}

function sameTypes(a: readonly DisclosureKind[], b: readonly DisclosureKind[]): boolean {
  return a.length === b.length && a.every((kind, index) => kind === b[index]);
}
