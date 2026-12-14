import { get, post } from '../api.js';
import { amountInput, badge, empty, esc, field, fmtDate, formData, inp, modal, pct, sel, state, title, toast, usd2 } from '../ui.js';

const KINDS = [['utility', 'Utility'], ['late_fee', 'Late fee'], ['pet_fee', 'Pet fee'], ['parking', 'Parking'], ['repair', 'Tenant-caused repair'], ['deposit', 'Deposit'], ['rent', 'Rent'], ['other', 'Other']];

export function billsTable(charges, { showProperty = true, actions = false } = {}) {
  if (!charges.length) return empty('$', 'No bills here.');
  const role = state.user.role;
  return `<div class="table-wrap"><table><tr><th>Due</th><th>Bill</th>${role !== 'renter' ? '<th>Renter</th>' : ''}${showProperty ? '<th>Property · unit</th>' : ''}
    <th class="r">Amount</th>${state.mode === 'pct' ? '<th class="r">% of rent</th>' : ''}<th class="r">Paid</th><th class="r">Balance</th><th>Status</th>${actions ? '<th></th>' : ''}</tr>
    ${charges.map((c) => `<tr><td>${fmtDate(c.due_date)}</td><td><b>${esc(c.description || title(c.kind))}</b><div class="small muted">${esc(title(c.kind))} · #${c.id}</div></td>
      ${role !== 'renter' ? `<td>${esc(c.renter_name)}</td>` : ''}${showProperty ? `<td>${esc(c.property_name)} · ${esc(c.unit_name)}</td>` : ''}
      <td class="r">${usd2(c.amount)}</td>${state.mode === 'pct' ? `<td class="r">${pct((c.amount / c.lease_rent) * 100)}</td>` : ''}
      <td class="r">${usd2(c.paid)}</td><td class="r ${c.balance > 0 && c.status !== 'void' ? 'neg' : ''}"><b>${c.status === 'void' ? '—' : usd2(c.balance)}</b></td>
      <td>${c.overdue ? badge('overdue', 'Overdue') : badge(c.status)}</td>
      ${actions ? `<td class="r" style="white-space:nowrap">${['due', 'partial'].includes(c.status) && role !== 'investor'
        ? `<button class="btn sm ${role === 'renter' ? 'primary' : ''}" data-pay="${c.id}">${role === 'renter' ? 'Pay' : 'Record payment'}</button>` : ''}
        ${role === 'realtor' && ['due', 'partial'].includes(c.status) ? `<button class="btn ghost sm" data-void="${c.id}">Void</button>` : ''}</td>` : ''}</tr>`).join('')}</table></div>`;
}

export function payModal(cid, balance, done) {
  const renter = state.user.role === 'renter';
  modal({
    title: renter ? 'Make a payment' : 'Record a payment',
    body: `<div class="form-grid">${field('Amount', inp('amount', balance.toFixed(2), `type="number" step="0.01" min="0.01" max="${balance}"`))}
      ${field('Method', sel('method', renter ? [['ach', 'Bank transfer (ACH) · free'], ['card', 'Debit / credit card']] : [['ach', 'ACH'], ['check', 'Check'], ['cash', 'Cash'], ['money_order', 'Money order'], ['card', 'Card']], 'ach'))}
      ${field('Reference / memo', inp('reference', '', 'placeholder="Optional"'), 'full')}</div>
      ${renter ? '<p class="small muted">Demo mode: no money moves. Connect a payment processor (e.g. Stripe) in production.</p>' : ''}`,
    submitLabel: renter ? 'Pay now' : 'Record',
    onSubmit: async (f, close) => { await post(`/charges/${cid}/pay`, formData(f)); close(); toast('Payment recorded'); done?.(); },
  });
}

export async function render(page, tab = 'open') {
  const role = state.user.role;
  const [charges, payments] = await Promise.all([get('/charges'), get('/payments')]);
  const open = charges.filter((c) => ['due', 'partial'].includes(c.status));
  const sum = (a) => a.reduce((s, c) => s + c.balance, 0);
  const shown = { open, overdue: open.filter((c) => c.overdue), paid: charges.filter((c) => c.status === 'paid'), all: charges }[tab] || [];
  page.innerHTML = `<div class="page-head"><div><h1>${role === 'renter' ? 'Pay & bills' : role === 'investor' ? 'Rent roll & bills' : 'Bills & payments'}</h1>
      <p>${role === 'renter' ? 'Your rent, fees and payment history.' : 'Rent, utilities and fees billed to renters, and payments received.'}</p></div>
      ${role === 'realtor' ? '<div class="row"><button class="btn" id="gen">⟳ Bill rent & late fees</button><button class="btn primary" id="newCharge">+ New bill</button></div>' : ''}</div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card stat"><div class="label">Open balance</div><div class="value">${usd2(sum(open))}</div><div class="sub">${open.length} open bills</div></div>
      <div class="card stat"><div class="label">Overdue</div><div class="value ${sum(open.filter((c) => c.overdue)) ? 'neg' : ''}">${usd2(sum(open.filter((c) => c.overdue)))}</div><div class="sub">${open.filter((c) => c.overdue).length} bills past due</div></div>
      <div class="card stat"><div class="label">Paid (last 30 days)</div><div class="value">${usd2(payments.filter((p) => Date.now() - new Date(p.paid_at.replace(' ', 'T')) < 30 * 864e5).reduce((s, p) => s + p.amount, 0))}</div></div>
      <div class="card stat"><div class="label">Payments on record</div><div class="value">${payments.length}</div></div></div>
    <div class="tabs">${[['open', 'Open'], ['overdue', 'Overdue'], ['paid', 'Paid'], ['all', 'All bills'], ['payments', 'Payment history']].map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div class="card">${tab === 'payments' ? paymentsTable(payments) : billsTable(shown, { actions: true })}</div>`;
  const again = () => render(page, tab);
  page.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => render(page, b.dataset.tab)));
  page.querySelectorAll('[data-pay]').forEach((b) => (b.onclick = () => { const c = charges.find((x) => x.id === +b.dataset.pay); payModal(c.id, c.balance, again); }));
  page.querySelectorAll('[data-void]').forEach((b) => (b.onclick = async () => { await post(`/charges/${b.dataset.void}/void`); toast('Bill voided'); again(); }));
  page.querySelector('#gen')?.addEventListener('click', () => modal({
    title: 'Bill rent', body: `${field('Month', inp('month', new Date().toISOString().slice(0, 7), 'type="month"'))}
      <p class="small muted">Creates a rent bill for each active lease (skipping ones already billed) and adds late fees, $ or % of rent per lease, to rent still unpaid after its grace period.</p>`,
    submitLabel: 'Run billing',
    onSubmit: async (f, close) => { const r = await post('/charges/generate', { month: f.month.value }); close(); toast(`${r.rent_bills_created} rent bills, ${r.late_fees_assessed} late fees`); again(); },
  }));
  page.querySelector('#newCharge')?.addEventListener('click', async () => {
    const leases = (await get('/leases')).filter((l) => l.status === 'active');
    modal({
      title: 'New bill',
      body: `<div class="form-grid">${field('Renter / lease', sel('lease_id', leases.map((l) => [l.id, `${l.renter_name} · ${l.property_name} ${l.unit_name} (${usd2(l.rent)}/mo)`]), leases[0]?.id), 'full')}
        ${field('Type', sel('kind', KINDS, 'utility'))}${field('Amount ($, or % of monthly rent)', amountInput('amount', '', 'amount_type', 'usd', 'required'))}
        ${field('Due date', inp('due_date', new Date().toISOString().slice(0, 10), 'type="date"'))}${field('Description', inp('description', '', 'placeholder="Water & sewer, March"'))}</div>`,
      submitLabel: 'Create bill',
      onSubmit: async (f, close) => { await post('/charges', { ...formData(f), lease_id: +f.lease_id.value }); close(); toast('Bill created'); again(); },
    });
  });
}

function paymentsTable(payments) {
  if (!payments.length) return empty('$', 'No payments yet.');
  return `<div class="table-wrap"><table><tr><th>Date</th><th>For</th>${state.user.role !== 'renter' ? '<th>Renter</th><th>Property</th>' : ''}<th>Method</th><th>Reference</th><th class="r">Amount</th></tr>
    ${payments.map((p) => `<tr><td>${fmtDate(p.paid_at)}</td><td>${esc(p.description)}</td>${state.user.role !== 'renter' ? `<td>${esc(p.renter_name)}</td><td>${esc(p.property_name)} · ${esc(p.unit_name)}</td>` : ''}
      <td>${esc(title(p.method))}</td><td class="small muted">${esc(p.reference || '')}</td><td class="r"><b>${usd2(p.amount)}</b></td></tr>`).join('')}</table></div>`;
}
