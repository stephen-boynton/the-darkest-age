/**
 * Client bootstrap (presentation only). The canvas stays the battle surface;
 * the hand panel is a DOM list rendered from server-provided card metadata
 * through the card-art presentation seam (ticket 05). The WebSocket client
 * that feeds server views into these panels is future presentation
 * infrastructure (see ARCHITECTURE.md — Client / Presentation).
 */
import { createHandElement } from './card-view.js';

const canvas = document.querySelector('canvas') ?? document.body.appendChild(document.createElement('canvas'));
const context = canvas.getContext('2d');
function frame(): void {
  const ratio = window.devicePixelRatio || 1; canvas.width = innerWidth * ratio; canvas.height = innerHeight * ratio;
  canvas.style.width = `${innerWidth}px`; canvas.style.height = `${innerHeight}px`;
  context?.clearRect(0, 0, canvas.width, canvas.height); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// Hand panel: rebuilt from each server view commit; empty until the socket
// client delivers views. Cards render authored art or the defined card-back
// fallback (src/client/card-art.ts / card-view.ts).
const handRegion = document.createElement('section');
handRegion.id = 'hand-panel';
const handList = createHandElement(document, []);
handRegion.append(handList);
document.body.append(handRegion);
