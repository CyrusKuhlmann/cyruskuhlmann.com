// The line chart of the first hour of training. hour.json holds one row a minute, averaged
// from the training log: [minute, difficulty, reach success, strike success], in percent.
(async () => {
  const rows = await (await fetch('hour.json')).json();
  const box = document.getElementById('hour');
  const series = [
    { name: 'Difficulty', k: 1, color: 'var(--blue)' },
    { name: 'Strikes', k: 3, color: 'var(--orange)' },
    { name: 'Reaches', k: 2, color: 'var(--green)' },
  ];
  // drawn at the size it is shown, so the labels stay readable on a phone
  const W = Math.max(320, Math.min(640, box.clientWidth));
  const [H, L, R, T, B] = [W < 480 ? 240 : 300, 44, 44, 10, 28];
  const x = (m) => L + ((W - L - R) * m) / 60;
  const y = (v) => H - B - ((H - B - T) * v) / 100;
  const line = (k) => rows.map((r, i) => `${i ? 'L' : 'M'}${x(r[0]).toFixed(1)} ${y(r[k]).toFixed(1)}`).join('');
  const end = rows.at(-1);
  box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" tabindex="0" aria-label="Line chart. Over the first hour the average difficulty of practice tasks rises from 0 to ${Math.round(end[1])} percent, while the share that succeed settles near ${Math.round(end[3])} percent for strikes and ${Math.round(end[2])} percent for reaches.">
    ${[0, 25, 50, 75, 100].map((v) => `<path d="M${L} ${y(v)}H${W - R}" stroke="#d8cfc0"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${v}%</text>`).join('')}
    ${[0, 15, 30, 45, 60].map((m) => `<text x="${x(m)}" y="${H - 6}" text-anchor="middle">${m} min</text>`).join('')}
    <path class="cross" stroke="#6f675c" visibility="hidden"/>
    ${series.map((s) => `<path d="${line(s.k)}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`).join('')}
    ${series.map((s) => `<circle r="5" cx="${x(end[0])}" cy="${y(end[s.k])}" fill="${s.color}" stroke="#f4efe6" stroke-width="2"/><text class="strong" x="${W - R + 10}" y="${y(end[s.k]) + 4}">${Math.round(end[s.k])}%</text>`).join('')}
  </svg><div class="tip" hidden></div>`;

  const svg = box.querySelector('svg');
  const cross = box.querySelector('.cross');
  const tip = box.querySelector('.tip');
  const dots = [...box.querySelectorAll('circle')];
  let at = rows.length - 1;
  function show(i) {
    at = Math.min(rows.length - 1, Math.max(0, i));
    const r = rows[at];
    cross.setAttribute('d', `M${x(r[0])} ${T}V${H - B}`);
    cross.setAttribute('visibility', 'visible');
    dots.forEach((d, n) => { d.setAttribute('cx', x(r[0])); d.setAttribute('cy', y(r[series[n].k])); });
    tip.innerHTML = `<strong>Minute ${r[0]}</strong><br>${series.map((s) => `${s.name} ${Math.round(r[s.k])}%`).join('<br>')}`;
    tip.hidden = false;
    const px = (x(r[0]) / W) * box.clientWidth;
    tip.style.left = px > box.clientWidth / 2 ? `${px - tip.offsetWidth - 12}px` : `${px + 12}px`;
  }
  function hide() {
    tip.hidden = true;
    cross.setAttribute('visibility', 'hidden');
    dots.forEach((d, n) => { d.setAttribute('cx', x(end[0])); d.setAttribute('cy', y(end[series[n].k])); });
  }
  svg.addEventListener('pointermove', (e) => {
    const m = ((((e.clientX - svg.getBoundingClientRect().left) / svg.clientWidth) * W - L) / (W - L - R)) * 60;
    show(Math.round(m) - rows[0][0]);
  });
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', (e) => {
    const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!by) return;
    e.preventDefault();
    show(at + by);
  });

  document.getElementById('hour-table').innerHTML = `<table><thead><tr><th scope="col">Minute</th>${['Difficulty', 'Strikes', 'Reaches'].map((h) => `<th scope="col" class="n">${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><th scope="row">${r[0]}</th>${series.map((s) => `<td class="n">${r[s.k].toFixed(1)}%</td>`).join('')}</tr>`).join('')}</tbody></table>`;
})().catch(console.error);
