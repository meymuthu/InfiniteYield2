// Public pay page (no login): #/p/<token>, opened from a bill's shareable payment link.
import { badge, empty, esc, field, fmtDate, inp, sel, title, toast, usd2 } from '../ui.js';

const api = async (token, opts) => {
  const r = await fetch(`/api/public/pay/${encodeURIComponent(token)}`, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.detail || 'Something went wrong');
  return data;
};

export async function renderPay(root, token) {
  let b;
  try { b = await api(token); } catch (e) { root.innerHTML = `<div class="content" style="margin:60px auto">${empty('$', e.message)}</div>`; return; }
  const open = ['due', 'partial'].includes(b.status);
  root.innerHTML = `<div style="background:var(--surface);border-bottom:1px solid var(--border)"><div class="content" style="margin:0 auto;padding-top:14px;padding-bottom:14px">
      <div class="logo" style="color:var(--text);padding:0"><div class="logo-mark" style="color:#fff">∞</div>InfiniteYield <span class="muted small" style="font-weight:500">· Secure payment</span></div></div></div>
    <div class="content pay-wrap">
      <div class="card"><div class="card-head"><div><h2>${esc(b.description || title(b.kind))}</h2>
          <div class="small muted">Bill #${b.payer_type === 'investor' ? 'I' : ''}${b.bill_id} · ${esc(b.property_name || 'Portfolio')}${b.unit_name ? ' · ' + esc(b.unit_name) : ''}</div></div>
          ${b.overdue ? badge('overdue', 'Overdue') : badge(b.status)}</div>
        <div class="kv card-pad" style="grid-template-columns:repeat(3,1fr)">
          <div><span>Billed to</span><b>${esc(b.payer || '—')}</b></div><div><span>Due</span><b>${fmtDate(b.due_date)}</b></div><div><span>Amount</span><b>${usd2(b.amount)}</b></div>
          <div><span>Paid so far</span><b>${usd2(b.paid)}</b></div><div><span>Balance due</span><b class="${b.balance > 0 && open ? 'neg' : ''}">${b.status === 'void' ? '—' : usd2(b.balance)}</b></div></div></div>
      ${open ? `<form class="card card-pad stack" id="payF" style="gap:12px;margin-top:16px"><h3>Pay this bill</h3>
          <div class="form-grid">${field('Amount', inp('amount', b.balance.toFixed(2), `type="number" step="0.01" min="0.01" max="${b.balance}" required`))}
          ${field('Method', sel('method', [['ach', 'Bank transfer (ACH) · free'], ['card', 'Debit / credit card']], 'ach'))}
          ${field('Your name', inp('name', '', 'placeholder="For the receipt" autocomplete="name"'), 'full')}</div>
          <button class="btn primary" style="justify-content:center">Pay ${usd2(b.balance)}</button>
          <p class="small muted" style="margin:0">Demo mode: the payment is recorded but no money moves.</p></form>`
        : `<div class="card card-pad" style="margin-top:16px">${b.status === 'paid' ? '<h3>✓ This bill is paid in full</h3><p class="muted">Thank you. Nothing more is due.</p>' : '<h3>This bill was cancelled</h3><p class="muted">Nothing is due. Contact your property manager with questions.</p>'}</div>`}
    </div>`;
  const form = root.querySelector('#payF');
  if (!form) return;
  form.amount.oninput = () => { form.querySelector('button').textContent = `Pay ${usd2(Number(form.amount.value) || 0)}`; };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const btn = form.querySelector('button');
    btn.disabled = true;
    try {
      const after = await api(token, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: Number(form.amount.value), method: form.method.value, name: form.name.value.trim() }) });
      toast(`Payment of ${usd2(Number(form.amount.value))} received`);
      renderPay(root, token);
      return after;
    } catch (err) { toast(err.message, true); btn.disabled = false; }
  };
}
