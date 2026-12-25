import presets from "virtual:presets";
import { Deck, ensureIconsForFaces, type Key, type Profile } from "./deck.ts";
import { os } from "./device.ts";
import { connect, newRoom } from "./link.ts";
import { CLOSED, type ToPage, type ToPhone } from "./protocol.ts";
import {
  countWireKeys,
  decodeWireDeck,
  encodeWireDeck,
  formatWireAction,
  presetToWireDeck,
  safeHexColor,
  wireDeckToPortableJson,
  type PresetFile,
  type WireDeck,
  type WireKey,
} from "./share.ts";

const locale: "en" | "ko" = navigator.language.toLowerCase().startsWith("ko") ? "ko" : "en";
document.documentElement.lang = locale;

const copy =
  locale === "ko"
    ? {
        allDecks: "← 모든 프리셋",
        openApp: "OpenStreamDeck에서 열기",
        downloadFile: ".osdprofile 다운로드",
        getApp: "앱 무료 다운로드",
        tryPhoneTitle: "내 폰에서 바로 눌러보기",
        tryPhoneDesc: "앱 설치 없이 카메라로 QR을 스캔하면 이 덱이 내 폰 화면에 바로 뜹니다.",
        phoneLinked: "폰이 연결되었어요. 폰에서 키를 눌러 보세요.",
        phoneLost: "폰 연결이 끊겼어요. QR을 다시 스캔해 주세요.",
        phoneExpired: "코드가 만료되었어요.",
        phoneRenew: "새 코드 보기",
        pressHint: "키를 눌러 어떤 동작인지 확인해 보세요.",
        folderHint: "폴더를 열었어요.",
        back: "뒤로",
        invalidTitle: "공유 링크를 읽을 수 없어요",
        invalidDesc: "링크가 잘렸거나 올바르지 않은 형식입니다.",
        keysMeta: (cols: number, rows: number, count: number) => `${cols} × ${rows} · 키 ${count}개`,
        homeHref: "/ko#download",
        installNote: "앱이 아직 없나요?",
      }
    : {
        allDecks: "← All decks",
        openApp: "Open in OpenStreamDeck",
        downloadFile: "Download .osdprofile",
        getApp: "Download free",
        tryPhoneTitle: "Try it on your phone",
        tryPhoneDesc: "Scan with your camera to hold this deck on your phone — nothing to install.",
        phoneLinked: "Phone connected. Press any key on your phone.",
        phoneLost: "Phone disconnected. Scan the code to connect again.",
        phoneExpired: "This code expired.",
        phoneRenew: "Show a new code",
        pressHint: "Click any key to inspect its action.",
        folderHint: "Opened folder.",
        back: "Back",
        invalidTitle: "Couldn't read that deck link",
        invalidDesc: "The link may be truncated or malformed.",
        keysMeta: (cols: number, rows: number, count: number) => `${cols} × ${rows} · ${count} keys`,
        homeHref: "/#download",
        installNote: "Need the app?",
      };

const root = document.querySelector<HTMLElement>("#viewer-root");
if (root) {
  const mode = root.dataset.mode;
  const slug = root.dataset.slug;
  if (mode === "preset" && slug) {
    const preset = presets.find((p) => p.slug === slug);
    if (preset) mountPresetViewer(root, preset);
  } else if (mode === "share") {
    mountShareViewer(root);
  }
}

function wireKeysToDeckKeys(keys: WireKey[], grid: { columns: number; rows: number }): (Key | null)[] {
  const cells = grid.columns * grid.rows;
  const bySlot = new Map<number, WireKey>();
  for (const k of keys) bySlot.set(k.s, k);
  return Array.from({ length: cells }, (_, slot) => {
    const item = bySlot.get(slot);
    if (!item) return null;
    const folder = item.f ? wireKeysToDeckKeys(item.f[0] ?? [], grid).filter((k): k is Key => k !== null) : undefined;
    return {
      title: item.t ?? "",
      icon: item.i,
      emoji: item.e,
      color: safeHexColor(item.c),
      effect: folder ? copy.folderHint : formatWireAction(item.act, locale),
      folder,
    };
  });
}

function mountPresetViewer(container: HTMLElement, preset: PresetFile) {
  let platform: "macos" | "windows" = os === "windows" ? "windows" : "macos";
  const render = () => {
    const wire = presetToWireDeck(preset, locale, platform);
    const summary = locale === "ko" ? (preset.summary.ko ?? preset.summary.en) : preset.summary.en;
    mountInteractiveDeck(container, {
      wire,
      summary,
      deepLink: `openstreamdeck://preset/${preset.slug}`,
      filename: `${preset.slug}.osdprofile`,
      platformToggle: {
        current: platform,
        onChange: (next) => {
          platform = next;
          render();
        },
      },
    });
  };
  render();
}

function mountShareViewer(container: HTMLElement) {
  const params = new URLSearchParams(location.search);
  const raw = params.get("d") || location.hash.replace(/^#(?:d=)?/, "");
  const wire = raw ? decodeWireDeck(raw) : null;
  if (!wire) {
    container.innerHTML = `<div class="decks-hero"><h1>${escapeHtml(copy.invalidTitle)}</h1><p>${escapeHtml(copy.invalidDesc)}</p></div><a class="btn-primary" href="/decks">${escapeHtml(copy.allDecks)}</a>`;
    return;
  }
  const encoded = params.get("d") || encodeWireDeck(wire);
  const slug =
    wire.n
      .toLowerCase()
      .replace(/[^a-z0-9가-힣_-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "deck";
  mountInteractiveDeck(container, {
    wire,
    summary: "",
    deepLink: `openstreamdeck://import?d=${encodeURIComponent(encoded)}`,
    filename: `${slug}.osdprofile`,
  });
}

let activeRelay: ReturnType<typeof connect<ToPage, ToPhone>> | undefined;

function mountInteractiveDeck(
  container: HTMLElement,
  options: {
    wire: WireDeck;
    summary: string;
    deepLink: string;
    filename: string;
    platformToggle?: { current: "macos" | "windows"; onChange: (next: "macos" | "windows") => void };
  },
) {
  activeRelay?.close();
  activeRelay = undefined;

  const { wire, summary, deepLink, filename, platformToggle } = options;
  const [columns, rows] = wire.g;
  const grid = { columns, rows };
  const total = countWireKeys(wire);

  container.innerHTML = `
    <a class="viewer-back" href="/decks">${escapeHtml(copy.allDecks)}</a>
    <div class="viewer-layout">
      <div>
        <div class="viewer-title-row">
          <h1>${escapeHtml(wire.n)}</h1>
          <span class="viewer-meta">${escapeHtml(copy.keysMeta(columns, rows, total))}</span>
        </div>
        ${summary ? `<p class="viewer-summary">${escapeHtml(summary)}</p>` : ""}
        ${
          platformToggle
            ? `<div class="os-switch" role="group" aria-label="Platform" style="margin-bottom:16px">
                <button type="button" data-os="macos" aria-pressed="${platformToggle.current === "macos"}">Mac</button>
                <button type="button" data-os="windows" aria-pressed="${platformToggle.current === "windows"}">Windows</button>
              </div>`
            : ""
        }
        <div class="viewer-slab"><div class="deck" id="viewer-deck"></div></div>
        <p class="viewer-said" id="viewer-said" role="status">${escapeHtml(copy.pressHint)}</p>
      </div>
      <div class="viewer-actions">
        <div class="action-card">
          <a class="btn-primary" href="${escapeHtml(deepLink)}">${escapeHtml(copy.openApp)}</a>
          <div class="secondary-links">
            <span>${escapeHtml(copy.installNote)}</span>
            <a href="${copy.homeHref}">${escapeHtml(copy.getApp)}</a>
            <span>·</span>
            <button type="button" id="download-osd">${escapeHtml(copy.downloadFile)}</button>
          </div>
        </div>
        <div class="action-card">
          <h2>${escapeHtml(copy.tryPhoneTitle)}</h2>
          <p>${escapeHtml(copy.tryPhoneDesc)}</p>
          <div class="qr-box" id="viewer-qr"></div>
          <p class="qr-note" id="viewer-qr-note" role="status"></p>
        </div>
      </div>
    </div>
  `;

  if (platformToggle) {
    container.querySelectorAll<HTMLButtonElement>("[data-os]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = btn.dataset.os === "windows" ? "windows" : "macos";
        if (next !== platformToggle.current) platformToggle.onChange(next);
      });
    });
  }

  container.querySelector<HTMLButtonElement>("#download-osd")?.addEventListener("click", () => {
    const json = wireDeckToPortableJson(wire);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });

  const deckEl = container.querySelector<HTMLElement>("#viewer-deck")!;
  const saidEl = container.querySelector<HTMLElement>("#viewer-said")!;
  const qrBox = container.querySelector<HTMLElement>("#viewer-qr")!;
  const qrNote = container.querySelector<HTMLElement>("#viewer-qr-note")!;

  let linked = false;
  const shareToPhone = () => {
    if (linked && activeRelay) {
      activeRelay.send({ type: "deck", grid: deck.profile.grid, faces: deck.faces });
    }
  };

  const deck = new Deck(deckEl, copy.back, {
    press(key) {
      saidEl.textContent = key.effect ? `${key.title} — ${key.effect}` : key.title;
    },
    change: shareToPhone,
  });

  const profile: Profile = { grid, keys: wireKeysToDeckKeys(wire.pages[0] ?? [], grid) };
  deck.show(profile);
  void ensureIconsForFaces(deck.faces).then((loaded) => {
    if (loaded) {
      deck.show({ grid, keys: wireKeysToDeckKeys(wire.pages[0] ?? [], grid) });
    }
  });

  const showQr = async (url: string) => {
    const mod = await import("qrcode-generator").catch(() => null);
    if (!mod) return;
    const qr = mod.default(0, "M");
    qr.addData(url);
    qr.make();
    qrBox.innerHTML = qr.createSvgTag({ scalable: true, margin: 0 });
  };

  const startRelay = () => {
    activeRelay?.close();
    const room = newRoom();
    const phoneUrl = `${location.origin}/deck#${room}`;
    qrNote.textContent = "";
    activeRelay = connect<ToPage, ToPhone>(room, "page", {
      message(msg) {
        if (msg.type === "press") return deck.tap(msg.index);
        linked = msg.type === "joined";
        if (linked) {
          qrNote.textContent = copy.phoneLinked;
          shareToPhone();
        } else {
          qrNote.textContent = copy.phoneLost;
          void showQr(phoneUrl);
        }
      },
      drop() {
        linked = false;
      },
      end(code) {
        linked = false;
        if (code === CLOSED.expired) {
          qrBox.replaceChildren(Object.assign(document.createElement("p"), { textContent: copy.phoneExpired }));
          const renew = Object.assign(document.createElement("button"), { type: "button", className: "btn-primary", textContent: copy.phoneRenew });
          renew.addEventListener("click", startRelay);
          qrBox.append(renew);
        }
      },
    });
    void showQr(phoneUrl);
  };

  startRelay();
}

function escapeHtml(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}
