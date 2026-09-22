const canvas = document.querySelector('canvas') ?? document.body.appendChild(document.createElement('canvas'));
const context = canvas.getContext('2d');
function frame(): void {
  const ratio = window.devicePixelRatio || 1; canvas.width = innerWidth * ratio; canvas.height = innerHeight * ratio;
  canvas.style.width = `${innerWidth}px`; canvas.style.height = `${innerHeight}px`;
  context?.clearRect(0, 0, canvas.width, canvas.height); requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
