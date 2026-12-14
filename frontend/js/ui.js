// Shared UI helpers: escaping, formatting ($ or %), modals, toasts, forms, charts.
export const state = { user: null, mode: 'usd' };

export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const usd = (v, digits = 0) => v == null || isNaN(v) ? '—'
  : (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const usd2 = (v) => usd(v, 2);
export const pct = (v, d = 1) => v == null || isNaN(v) ? '—' : `${Number(v).toFixed(d)}%`;
export const num = (v, d = 2) => v == null || isNaN(v) ? '—' : Number(v).toFixed(d);
export const signClass = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');

/** Show an amount as $ or as % of gross rent, following the user's display mode. */
export function money(amount, rentBase, { digits = 0, forceUsd = false } = {}) {
  if (state.mode === 'pct' && !forceUsd && rentBase) return pct((amount / rentBase) * 100, 1);
  return usd(amount, digits);
}
export const modeLabel = () => (state.mode === 'pct' ? '% of rent' : '$ / month');

export const fmtDate = (d) => {
  if (!d) return '—';
  const dt = new Date(d.length <= 10 ? d + 'T00:00:00' : d.replace(' ', 'T'));
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
};
export const ago = (d) => {
  const dt = new Date(d.replace(' ', 'T') + (d.includes('T') || d.length <= 10 ? '' : 'Z'));
  const s = (Date.now() - dt) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return fmtDate(d);
};
export const title = (s) => String(s || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

const BADGE = {
  paid: 'good', active: 'good', completed: 'good', good: 'good',
  due: 'warn', partial: 'warn', scheduled: 'info', in_progress: 'info', pending: 'warn', prospect: 'info', open: 'warn',
  overdue: 'bad', emergency: 'bad', high: 'bad', bad: 'bad', on_hold: '', void: '', ended: '', cancelled: '', sold: '',
  low: '', normal: '',
};
const ICON = { good: '✓', bad: '!', warn: '•', info: '◷' };
export const badge = (s, label) => {
  const k = BADGE[s] ?? '';
  return `<span class="badge ${k}">${ICON[k] ? `<span aria-hidden="true">${ICON[k]}</span>` : ''}${esc(label ?? title(s))}</span>`;
};

export function toast(msg, err = false) {
  const t = document.createElement('div');
  t.className = 'toast' + (err ? ' err' : '');
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 3200);
}

/** Open a modal. `body` is HTML; onSubmit(form, close) returns a promise. */
export function modal({ title: t, body, submitLabel = 'Save', onSubmit, wide = false, onOpen, cancelLabel = 'Cancel' }) {
  const bg = document.createElement('div');
  bg.className = 'modal-bg';
  bg.innerHTML = `<form class="modal ${wide ? 'wide' : ''}" novalidate>
    <div class="modal-head"><h2>${esc(t)}</h2><button type="button" class="btn ghost sm" data-x aria-label="Close">✕</button></div>
    <div class="modal-body">${body}</div>
    <div class="modal-foot"><button type="button" class="btn" data-x>${cancelLabel}</button>
    ${onSubmit ? `<button class="btn primary" type="submit">${esc(submitLabel)}</button>` : ''}</div></form>`;
  const close = () => bg.remove();
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  bg.querySelectorAll('[data-x]').forEach((b) => (b.onclick = close));
  const form = bg.querySelector('form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try { await onSubmit(form, close); } catch (err) { toast(err.message, true); } finally { btn.disabled = false; }
  };
  document.body.appendChild(bg);
  onOpen?.(form);
  form.querySelector('input,select,textarea')?.focus();
  return { form, close };
}

export function confirmBox(message, label = 'Confirm') {
  return new Promise((resolve) => {
    modal({ title: 'Please confirm', body: `<p>${esc(message)}</p>`, submitLabel: label,
      onSubmit: async (_f, close) => { close(); resolve(true); } });
  });
}

/** Read named form fields into an object; numbers for type=number, booleans for checkboxes. */
export function formData(form) {
  const out = {};
  form.querySelectorAll('[name]').forEach((el) => {
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'number') out[el.name] = el.value === '' ? null : Number(el.value);
    else out[el.name] = el.value.trim();
  });
  return out;
}

export const field = (label, input, cls = '') => `<label class="f ${cls}">${esc(label)}${input}</label>`;
export const inp = (name, value = '', attrs = '') => `<input name="${name}" value="${esc(value ?? '')}" ${attrs}>`;
export const sel = (name, options, value, attrs = '') => `<select name="${name}" ${attrs}>${options.map((o) => {
  const [v, l] = Array.isArray(o) ? o : [o, title(o)];
  return `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(l)}</option>`;
}).join('')}</select>`;
/** Number input with a $ / % unit picker. */
export const amountInput = (name, value, unitName, unit = 'usd', attrs = '') =>
  `<div class="input-unit"><input type="number" step="any" name="${name}" value="${esc(value ?? '')}" ${attrs}>
   ${sel(unitName, [['usd', '$'], ['pct', '%']], unit)}</div>`;

export const empty = (icon, text, action = '') => `<div class="empty"><div class="big">${icon}</div><div>${esc(text)}</div>${action ? `<div style="margin-top:12px">${action}</div>` : ''}</div>`;

const GRADIENTS = ['#0f5c4d,#2bc4a0', '#1b64be,#519ced', '#6a4ce2,#9887ef', '#9a4a12,#f47230', '#0e3d7e,#257de0'];
export const propGradient = (id) => `linear-gradient(135deg, ${GRADIENTS[id % GRADIENTS.length]})`;

/* ------------------------------------------------------------------ charts
   Hand-rolled SVG: recessive grid, thin marks, rounded data ends, hover tooltips.
   series: [{ name, color, values: [number] }], labels: [string] */
function niceTicks(min, max, count = 4) {
  if (min === max) { max = min + 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) || mag * 10;
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}
const shortUsd = (v) => (Math.abs(v) >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : Math.abs(v) >= 1e3 ? `$${(v / 1e3).toFixed(0)}k` : `$${Math.round(v)}`);

function attachTip(wrap, hits, fmt) {
  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  wrap.appendChild(tip);
  wrap.querySelectorAll('[data-hit]').forEach((el) => {
    const i = +el.dataset.hit;
    el.addEventListener('mouseenter', () => {
      tip.innerHTML = fmt(i);
      tip.hidden = false;
      const svg = wrap.querySelector('svg');
      const scale = svg.getBoundingClientRect().width / svg.viewBox.baseVal.width;
      tip.style.left = hits[i].x * scale + 'px';
      tip.style.top = hits[i].y * scale + 'px';
      wrap.querySelectorAll('[data-hl]').forEach((h) => h.setAttribute('opacity', h.dataset.hl == i ? 1 : 0));
    });
    el.addEventListener('mouseleave', () => { tip.hidden = true; wrap.querySelectorAll('[data-hl]').forEach((h) => h.setAttribute('opacity', 0)); });
  });
}

export function barChart(el, { labels, series, height = 220, format = usd, axis = shortUsd }) {
  const W = 640, H = height, L = 52, R = 8, T = 12, B = 26;
  const all = series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(0, ...all));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const y = (v) => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
  const bw = (W - L - R) / labels.length;
  const inner = Math.min(bw * 0.7, 26 * series.length + 2 * (series.length - 1));
  const barW = (inner - 2 * (series.length - 1)) / series.length;
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
  ticks.forEach((t) => { svg += `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="axis-text" x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${axis(t)}</text>`; });
  const hits = [];
  labels.forEach((lab, i) => {
    const cx = L + bw * i + bw / 2;
    svg += `<rect data-hl="${i}" opacity="0" x="${L + bw * i + 2}" y="${T}" width="${bw - 4}" height="${H - T - B}" fill="#f1f3f5"/>`;
    series.forEach((s, j) => {
      const v = s.values[i] ?? 0;
      const x = cx - inner / 2 + j * (barW + 2);
      const top = y(Math.max(v, 0)), bot = y(Math.min(v, 0));
      const h = Math.max(bot - top, v === 0 ? 0 : 1);
      const r = Math.min(4, barW / 2, h);
      // round only the data end (away from the zero baseline)
      const path = v >= 0
        ? `M${x},${bot} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${bot} Z`
        : `M${x},${top} V${bot - r} Q${x},${bot} ${x + r},${bot} H${x + barW - r} Q${x + barW},${bot} ${x + barW},${bot - r} V${top} Z`;
      svg += `<path d="${path}" fill="${s.color}"/>`;
    });
    svg += `<text class="axis-text" x="${cx}" y="${H - 8}" text-anchor="middle">${esc(lab)}</text>`;
    svg += `<rect data-hit="${i}" x="${L + bw * i}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent"/>`;
    hits.push({ x: cx, y: y(Math.max(0, ...series.map((s) => s.values[i] ?? 0))) });
  });
  if (y0 < 0) svg += `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#9aa1ab" stroke-width="1"/>`;
  svg += '</svg>';
  const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  el.innerHTML = `${legend}<div class="chart">${svg}</div>`;
  attachTip(el.querySelector('.chart'), hits, (i) => `<b>${esc(labels[i])}</b><br>${series.map((s) => `<span class="sw" style="background:${s.color}"></span>${esc(s.name)}: ${format(s.values[i])}`).join('<br>')}`);
}

export function lineChart(el, { labels, series, height = 240, format = usd, axis = shortUsd }) {
  const W = 640, H = height, L = 56, R = 70, T = 14, B = 26;
  const all = series.flatMap((s) => s.values);
  const ticks = niceTicks(Math.min(0, ...all), Math.max(...all));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const x = (i) => L + ((W - L - R) * i) / Math.max(1, labels.length - 1);
  const y = (v) => T + (H - T - B) * (1 - (v - y0) / (y1 - y0));
  let svg = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
  ticks.forEach((t) => { svg += `<line class="grid-line" x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}"/><text class="axis-text" x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${axis(t)}</text>`; });
  const step = Math.ceil(labels.length / 10);
  labels.forEach((lab, i) => { if (i % step === 0 || i === labels.length - 1) svg += `<text class="axis-text" x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(lab)}</text>`; });
  const ends = [];
  series.forEach((s) => {
    svg += `<polyline fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" points="${s.values.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>`;
    ends.push({ s, y: y(s.values[s.values.length - 1]) });
  });
  // direct end labels, nudged apart so they don't collide
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 13) ends[i].y = ends[i - 1].y + 13;
  ends.forEach(({ s, y: ly }) => { svg += `<text class="label-text" x="${W - R + 6}" y="${ly + 4}">${esc(s.name)}</text>`; });
  const hits = [];
  labels.forEach((_l, i) => {
    svg += `<g data-hl="${i}" opacity="0"><line x1="${x(i)}" x2="${x(i)}" y1="${T}" y2="${H - B}" stroke="#9aa1ab" stroke-dasharray="3 3"/>
      ${series.map((s) => `<circle cx="${x(i)}" cy="${y(s.values[i])}" r="4.5" fill="${s.color}" stroke="#fff" stroke-width="2"/>`).join('')}</g>`;
    const half = (W - L - R) / Math.max(1, labels.length - 1) / 2;
    svg += `<rect data-hit="${i}" x="${x(i) - half}" y="${T}" width="${half * 2}" height="${H - T - B}" fill="transparent"/>`;
    hits.push({ x: x(i), y: Math.min(...series.map((s) => y(s.values[i]))) });
  });
  svg += '</svg>';
  const legend = series.length > 1 ? `<div class="legend">${series.map((s) => `<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>` : '';
  el.innerHTML = `${legend}<div class="chart">${svg}</div>`;
  attachTip(el.querySelector('.chart'), hits, (i) => `<b>${esc(labels[i])}</b><br>${series.map((s) => `<span class="sw" style="background:${s.color}"></span>${esc(s.name)}: ${format(s.values[i])}`).join('<br>')}`);
}
