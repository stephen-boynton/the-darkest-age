/**
 * The DOM lobby (variant C of the approved look prototype): one persistent
 * split screen with a top bar holding the name chip, a left rail with the
 * Room list and a "New room" button per mode, and a main area with the seat
 * strip, the class gallery above the deck-override gallery, and a sticky footer. A separate overlay covers
 * whatever shows (lobby or battle) while connecting or reconnecting.
 *
 * Pure rendering of the lobby flow's projected view: every decision lives in
 * `lobby-flow.ts`; clicks leave through the injected actions. Player-supplied
 * text (display names) is only ever set as text, never parsed as HTML.
 * Not unit-tested beyond the client bootstrap smoke test.
 */
import type { RoomStateMsg } from '../net/protocol.js';
import type { GalleryClass, LobbyView } from './lobby-flow.js';
import { MODE_LABELS } from './lobby-flow.js';

export interface LobbyActions {
  saveName(name: string): void;
  createRoom(mode: RoomStateMsg['mode']): void;
  joinRoom(roomId: string): void;
  leave(): void;
  setReady(ready: boolean): void;
  start(): void;
  pickSeat(seat: number): void;
  pickClass(classId: string): void;
  pickDeck(deckId: string): void;
  addEnemy(): void;
  removeEnemy(seat: number): void;
  dismissResult(): void;
  dismissNotice(): void;
}

export interface LobbyDom {
  /** Draws the view; `showLobby` is false while the battle stage shows instead. */
  render(view: LobbyView, showLobby: boolean): void;
}

const NAME_MAX_LENGTH = 32;

const CSS = `
.lobby { position: fixed; inset: 0; display: grid; grid-template-columns: 280px 1fr; grid-template-rows: 52px 1fr; background: #0b0b10; color: #eee; font: 14px sans-serif; }
.lobby[hidden] { display: none; }
.lobby .top { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; padding: 0 18px; border-bottom: 1px solid #2a2a36; background: #111118; }
.lobby .brand { color: #d8b24a; font-weight: bold; letter-spacing: .12em; text-transform: uppercase; }
.lobby .chip { display: flex; gap: 8px; align-items: center; background: #1c1c24; border: 1px solid #3a3a4a; border-radius: 999px; padding: 4px 6px 4px 14px; }
.lobby .chip.empty { border-color: #d8b24a; box-shadow: 0 0 0 3px rgba(216,178,74,.18); }
.lobby .chip .label { color: #888; }
.lobby .chip input { background: transparent; border: 0; color: #eee; font: inherit; width: 160px; outline: none; }
.lobby .inert { pointer-events: none; opacity: .5; }
.lobby .rail { border-right: 1px solid #2a2a36; overflow: auto; padding: 12px; background: #0f0f15; }
.lobby .rail h3 { font-size: 11px; letter-spacing: .12em; color: #888; text-transform: uppercase; margin: 14px 4px 8px; }
.lobby .room { padding: 10px 12px; border-radius: 8px; border: 1px solid transparent; margin-bottom: 4px; }
.lobby .room.joinable { cursor: pointer; }
.lobby .room.joinable:hover { background: #16161d; }
.lobby .room.current { border-color: #d8b24a; background: #16161d; }
.lobby .room.off { opacity: .45; }
.lobby .room .l1 { display: flex; justify-content: space-between; font-weight: bold; }
.lobby .room .l2 { color: #888; font-size: 12px; margin-top: 3px; }
.lobby .pips span { display: inline-block; width: 8px; height: 8px; border-radius: 50%; margin-left: 3px; background: #333; }
.lobby .pips span.on { background: #d8b24a; }
.lobby .modes { display: grid; gap: 6px; }
.lobby .empty-rail { color: #666; padding: 4px; }
.lobby button { background: #2c2c3c; color: #eee; border: 1px solid #3a3a4a; border-radius: 6px; padding: 8px 14px; font: inherit; cursor: pointer; }
.lobby button:hover:not(:disabled) { background: #3c3c50; }
.lobby button:disabled { opacity: .4; cursor: default; }
.lobby button.gold { background: #d8b24a; color: #111; border-color: #d8b24a; font-weight: bold; }
.lobby .main { overflow: auto; padding: 18px 24px 110px; position: relative; }
.lobby .empty-main { height: 100%; display: grid; place-items: center; color: #666; text-align: center; }
.lobby .empty-main .sigil { font-size: 40px; }
.lobby .room-title { margin: 0 0 12px; font-size: 18px; }
.lobby .seats { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 18px; }
.lobby .s { padding: 8px 12px; border-radius: 8px; background: #16161d; border: 1px solid #2a2a36; min-width: 150px; }
.lobby .s.selectable { cursor: pointer; }
.lobby .s.sel { border-color: #d8b24a; }
.lobby .s .n { font-weight: bold; }
.lobby .s .n .muted, .lobby .muted { color: #888; font-weight: normal; }
.lobby .s .d { color: #aaa; font-size: 12px; }
.lobby .s .r { float: right; font-size: 12px; margin-left: 8px; }
.lobby .s .r.on { color: #7ad97a; }
.lobby .s .r.off { color: #666; }
.lobby .s .away { color: #c0392b; font-size: 12px; }
.lobby .s .x { float: right; margin-left: 8px; padding: 0 6px; line-height: 18px; font-size: 12px; }
.lobby .s.add { display: grid; place-items: center; color: #aaa; border-style: dashed; cursor: pointer; }
.lobby .s.add:hover { color: #eee; border-color: #6a6a84; }
.lobby .ctx { color: #888; margin: 0 0 10px; }
.lobby .gallery { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
.lobby .deck { background: linear-gradient(160deg, #1d1d28, #121218); border: 2px solid #2a2a36; border-radius: 12px; padding: 16px; cursor: pointer; min-height: 150px; display: flex; flex-direction: column; }
.lobby .deck:hover { border-color: #6a6a84; }
.lobby .deck.picked { border-color: #d8b24a; box-shadow: 0 0 20px rgba(216,178,74,.25); }
.lobby .deck .t { font-size: 18px; font-weight: bold; }
.lobby .deck .ds { color: #aaa; margin: 8px 0 12px; flex: 1; }
.lobby .deck .trait { color: #d8c48a; font-size: 13px; margin: -4px 0 12px; }
.lobby .deck .trait b { color: #e6c35c; }
.lobby .deck .meta { display: flex; gap: 6px; font-size: 11px; }
.lobby .deck .meta span { background: #2a2a36; border-radius: 4px; padding: 2px 6px; color: #ccc; }
.lobby .deck .meta span.default { background: #3a321a; color: #d8b24a; }
.lobby .gallery + .ctx { margin-top: 22px; }
.lobby .class { min-height: 0; }
.lobby .class .art { height: 150px; border-radius: 8px; margin-bottom: 12px; overflow: hidden; background: #0b0b10; }
.lobby .class .art img { width: 100%; height: 100%; object-fit: cover; display: block; }
.lobby .class .art .ph { width: 100%; height: 100%; display: grid; place-items: center; font-size: 56px; font-weight: bold; color: rgba(255,255,255,.85); letter-spacing: .04em; }
.lobby .class .meta span.type { text-transform: capitalize; }
.lobby .class .stats { display: flex; flex-wrap: wrap; gap: 6px; font-size: 12px; margin-top: 8px; color: #ccc; }
.lobby .bar { position: fixed; left: 280px; right: 0; bottom: 0; display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 24px 28px; background: linear-gradient(transparent, #0b0b10 30%); }
.lobby .bar .right { display: flex; gap: 10px; align-items: center; }
.lobby .toast { background: #3a1c1c; border: 1px solid #c0392b; color: #f3c1bb; border-radius: 6px; padding: 8px 12px; }
.lobby .result, .lobby .notice { display: flex; align-items: center; gap: 16px; padding: 14px 18px; border-radius: 10px; margin-bottom: 18px; background: #16161d; border-left: 5px solid #d8b24a; }
.lobby .result.win { border-color: #27ae60; }
.lobby .result.loss { border-color: #c0392b; }
.lobby .result.abandoned { border-color: #888; }
.lobby .result b { font-size: 22px; }
.lobby .result .grow, .lobby .notice .grow { flex: 1; color: #aaa; }
.lobby-overlay { position: fixed; inset: 0; z-index: 10; display: grid; place-items: center; background: rgba(0,0,0,.65); color: #eee; font: 16px sans-serif; text-align: center; }
.lobby-overlay[hidden] { display: none; }
.lobby-overlay .box { max-width: 520px; padding: 24px 28px; border-radius: 12px; background: #16161d; border: 1px solid #d8b24a; }
.lobby-overlay .msg { font-size: 22px; font-weight: bold; color: #d8b24a; }
.lobby-overlay .diag { margin-top: 12px; color: #aaa; font-size: 14px; }
`;

/** Creates an element with an optional class and text. */
function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, onClick: (event: MouseEvent) => void, className?: string): HTMLButtonElement {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

/**
 * A class card's large image, or its placeholder: a tinted panel with the
 * class's initials. A missing image shows the placeholder without a request;
 * one that fails to load swaps to it once.
 */
function classArt(klass: GalleryClass): HTMLElement {
  const art = el('div', 'art');
  const placeholder = (): HTMLElement => {
    const ph = el('div', 'ph', klass.placeholder.initials);
    ph.style.background = klass.placeholder.tint;
    return ph;
  };
  if (klass.largeImageUrl === null) {
    art.append(placeholder());
    return art;
  }
  const img = el('img');
  img.alt = klass.name;
  img.addEventListener('error', () => art.replaceChildren(placeholder()), { once: true });
  img.src = klass.largeImageUrl;
  art.append(img);
  return art;
}

export function createLobbyDom(parent: HTMLElement, actions: LobbyActions): LobbyDom {
  const style = el('style');
  style.textContent = CSS;
  const root = el('div', 'lobby');
  root.id = 'lobby';
  const overlay = el('div', 'lobby-overlay');
  overlay.id = 'connection-overlay';
  overlay.hidden = true;
  parent.append(style, root, overlay);

  // The top bar and its name chip are built once, so a live room list push
  // never replaces the input a player is typing into.
  const top = el('div', 'top');
  const chip = el('form', 'chip');
  const nameInput = el('input');
  nameInput.name = 'display-name';
  nameInput.maxLength = NAME_MAX_LENGTH;
  nameInput.placeholder = 'Enter a display name';
  nameInput.setAttribute('aria-label', 'Display name');
  const saveButton = el('button', undefined, 'Save');
  chip.append(el('span', 'label', 'Name'), nameInput, saveButton);
  chip.addEventListener('submit', event => {
    event.preventDefault();
    const name = nameInput.value.trim();
    if (name) actions.saveName(name);
  });
  top.append(el('span', 'brand', 'The Darkest Age'), chip);
  const rail = el('div', 'rail');
  const main = el('div', 'main');
  root.append(top, rail, main);

  function render(view: LobbyView, showLobby: boolean): void {
    root.hidden = !showLobby;
    renderChip(view);
    renderRail(view);
    renderMain(view);
    renderOverlay(view);
  }

  function renderChip(view: LobbyView): void {
    chip.classList.toggle('empty', view.nameChip.highlighted);
    // Never overwrite what the player is typing.
    if (document.activeElement !== nameInput) nameInput.value = view.nameChip.value;
    nameInput.readOnly = !view.nameChip.editable;
    saveButton.disabled = !view.nameChip.editable;
    saveButton.textContent = view.nameChip.highlighted ? 'Go' : 'Save';
  }

  function renderRail(view: LobbyView): void {
    rail.replaceChildren();
    rail.classList.toggle('inert', view.inert);
    rail.append(el('h3', undefined, 'Rooms'));
    if (view.rail.rooms.length === 0) rail.append(el('div', 'empty-rail', 'No rooms yet.'));
    for (const room of view.rail.rooms) {
      const entry = el('div', ['room', room.current ? 'current' : '', room.joinable ? 'joinable' : '', !room.joinable && !room.current ? 'off' : ''].filter(Boolean).join(' '));
      const l1 = el('div', 'l1');
      const pips = el('span', 'pips');
      for (const on of room.pips) pips.append(el('span', on ? 'on' : ''));
      l1.append(el('span', undefined, room.hostName), pips);
      entry.append(l1, el('div', 'l2', room.inBattle ? `${room.modeLabel} · in battle` : room.modeLabel));
      if (room.joinable) entry.addEventListener('click', () => actions.joinRoom(room.roomId));
      rail.append(entry);
    }
    rail.append(el('h3', undefined, 'New room'));
    const modes = el('div', 'modes');
    for (const mode of ['pve', 'coop', 'pvp'] as const) {
      const create = button(`+ ${MODE_LABELS[mode]}`, () => actions.createRoom(mode));
      create.disabled = !view.rail.canCreate;
      modes.append(create);
    }
    rail.append(modes);
  }

  function renderMain(view: LobbyView): void {
    main.replaceChildren();
    main.classList.toggle('inert', view.inert);
    if (view.notice) {
      const notice = el('div', 'notice');
      notice.append(el('span', 'grow', view.notice), button('Dismiss', actions.dismissNotice));
      main.append(notice);
    }
    if (view.seats.length === 0) {
      const empty = el('div', 'empty-main');
      const text = el('div');
      text.append(el('div', 'sigil', '⚔'), document.createTextNode(view.screen === 'naming' ? 'Enter a display name to begin.' : 'Pick a room on the left, or start a new one.'));
      empty.append(text);
      main.append(empty);
      // A refused create or join still explains itself while browsing.
      if (view.toast) {
        const bar = el('div', 'bar');
        bar.append(el('span'), el('span', 'toast', view.toast));
        main.append(bar);
      }
      return;
    }
    if (view.resultStrip) {
      const strip = el('div', `result ${view.resultStrip.tone}`);
      strip.append(el('b', undefined, view.resultStrip.outcome), el('span', 'grow', view.resultStrip.detail), button('Dismiss', actions.dismissResult));
      main.append(strip);
    }
    if (view.roomTitle) main.append(el('h2', 'room-title', view.roomTitle));
    const seats = el('div', 'seats');
    for (const seat of view.seats) {
      const chipNode = el('div', ['s', seat.selected ? 'sel' : '', seat.selectable ? 'selectable' : ''].filter(Boolean).join(' '));
      if (seat.removable) {
        const remove = button('✕', event => {
          // The chip's own click would point the gallery at a seat being removed.
          event.stopPropagation();
          actions.removeEnemy(seat.index);
        }, 'x');
        remove.title = 'Remove this enemy';
        chipNode.append(remove);
      }
      if (seat.ready !== null) chipNode.append(el('span', `r ${seat.ready ? 'on' : 'off'}`, seat.ready ? '● ready' : '○'));
      const name = el('div', 'n');
      if (seat.open) name.append(el('span', 'muted', 'Open'));
      else name.append(document.createTextNode(seat.label));
      if (seat.isAi) name.append(el('span', 'muted', ' (AI)'));
      if (seat.isYou) name.append(el('span', 'muted', ' (you)'));
      if (seat.isHost) name.append(document.createTextNode(' ♛'));
      chipNode.append(name, el('div', 'd', seat.deckName === null ? seat.className : `${seat.className} · ${seat.deckName}`));
      if (!seat.connected) chipNode.append(el('div', 'away', 'disconnected'));
      if (seat.selectable) chipNode.addEventListener('click', () => actions.pickSeat(seat.index));
      seats.append(chipNode);
    }
    if (view.addEnemy.visible) {
      const add = el('div', 's add', '+ Add enemy');
      add.addEventListener('click', actions.addEnemy);
      seats.append(add);
    }
    main.append(seats);
    if (view.gallery) {
      main.append(el('p', 'ctx', view.gallery.heading));
      const classGallery = el('div', 'gallery');
      for (const klass of view.gallery.classes) {
        const card = el('div', `deck class${klass.picked ? ' picked' : ''}`);
        const meta = el('div', 'meta');
        meta.append(el('span', 'type', klass.classType));
        const stats = el('div', 'stats');
        for (const stat of klass.stats) stats.append(el('span', undefined, stat));
        card.append(classArt(klass), el('div', 't', klass.name), el('div', 'ds', klass.description));
        if (klass.trait) {
          const trait = el('div', 'trait');
          trait.append(el('b', undefined, klass.trait.name), document.createTextNode(` — ${klass.trait.text}`));
          card.append(trait);
        }
        card.append(meta, stats);
        card.addEventListener('click', () => actions.pickClass(klass.id));
        classGallery.append(card);
      }
      main.append(classGallery, el('p', 'ctx', view.gallery.deckHeading));
      const gallery = el('div', 'gallery');
      for (const deck of view.gallery.decks) {
        const card = el('div', `deck${deck.picked ? ' picked' : ''}`);
        const meta = el('div', 'meta');
        meta.append(el('span', undefined, `${deck.cardCount} cards`));
        if (deck.isDefault) meta.append(el('span', 'default', 'class default'));
        card.append(el('div', 't', deck.name), el('div', 'ds', deck.description), meta);
        card.addEventListener('click', () => actions.pickDeck(deck.id));
        gallery.append(card);
      }
      main.append(gallery);
    }
    const bar = el('div', 'bar');
    const right = el('div', 'right');
    if (view.toast) right.append(el('span', 'toast', view.toast));
    if (view.readyButton) {
      const ready = view.readyButton.ready;
      right.append(button(view.readyButton.label, () => actions.setReady(!ready), ready ? undefined : 'gold'));
    }
    if (view.start.visible) {
      const start = button('Start ▶', actions.start, 'gold');
      start.disabled = !view.start.enabled;
      right.append(start);
    }
    bar.append(button('Leave', actions.leave), right);
    main.append(bar);
  }

  function renderOverlay(view: LobbyView): void {
    overlay.hidden = view.overlay === null;
    if (!view.overlay) return;
    const box = el('div', 'box');
    box.append(el('div', 'msg', view.overlay.message));
    if (view.overlay.diagnostic) box.append(el('div', 'diag', view.overlay.diagnostic));
    overlay.replaceChildren(box);
  }

  return { render };
}
