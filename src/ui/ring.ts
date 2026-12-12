export function buildRingTicks(): void {
  const g = document.getElementById('ring-ticks');
  if (!g) return;

  let svg = '';
  for (let i = 0; i < 60; i++) {
    const angle = i * 6 * (Math.PI / 180);
    const major = i % 5 === 0;
    const r1 = major ? 112 : 114;
    const r2 = 120;
    const x1 = (124 + r1 * Math.cos(angle)).toFixed(1);
    const y1 = (124 + r1 * Math.sin(angle)).toFixed(1);
    const x2 = (124 + r2 * Math.cos(angle)).toFixed(1);
    const y2 = (124 + r2 * Math.sin(angle)).toFixed(1);
    svg += `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="var(--text-3)" stroke-width="${major ? 1.3 : 0.8}" opacity="${major ? 0.65 : 0.3}" stroke-linecap="round" />`;
  }
  g.innerHTML = svg;
}
