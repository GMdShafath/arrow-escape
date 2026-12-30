export function celebrate(): void {
  const canvas = document.createElement('canvas');
  canvas.className = 'confetti';
  document.body.append(canvas);
  const g = canvas.getContext('2d')!;
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  const colours = ['#7c6cff', '#22d3ee', '#f472b6', '#fbbf24', '#34d399'];
  const bits = Array.from({ length: 90 }, (_, i) => ({
    x: canvas.width / 2 + (Math.random() - 0.5) * 80,
    y: canvas.height * 0.32,
    vx: (Math.random() - 0.5) * 11,
    vy: -Math.random() * 12 - 2,
    a: Math.random() * 6,
    colour: colours[i % colours.length],
  }));
  const start = performance.now();
  const frame = (now: number) => {
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (const b of bits) {
      b.vy += 0.32;
      b.vx *= 0.99;
      b.x += b.vx;
      b.y += b.vy;
      b.a += 0.2;
      g.save();
      g.translate(b.x, b.y);
      g.rotate(b.a);
      g.fillStyle = b.colour;
      g.fillRect(-4, -2.5, 8, 5 * Math.abs(Math.cos(b.a)) + 1);
      g.restore();
    }
    if (now - start < 1800) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
}
