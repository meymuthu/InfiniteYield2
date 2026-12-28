import { del, get, patch, post } from '../api.js';
import { amountInput, badge, confirmBox, empty, esc, field, fmtDate, formData, inp, modal, money, pct, propGradient, sel, signClass, state, title, toast, usd, usd2 } from '../ui.js';
import { newRequestModal } from './maintenance.js';
import { docsCard } from './vault.js';

const TYPES = [['single_family', 'Single family'], ['duplex', 'Duplex'], ['multi_family', 'Multi-family'], ['condo', 'Condo'], ['townhouse', 'Townhouse']];
const isRealtor = () => state.user.role === 'realtor';

function propertyForm(p = {}, investors = [], communities = []) {
  return `<div class="form-grid">
    ${field('Name', inp('name', p.name, 'required placeholder="Maple Duplex"'), 'full')}
    ${field('Street address', inp('address', p.address, 'required'), 'full')}
    ${field('City', inp('city', p.city, 'required'))}${field('State', inp('state', p.state, 'required maxlength="2" placeholder="OH"'))}
    ${field('ZIP', inp('zip', p.zip))}${field('Type', sel('property_type', TYPES, p.property_type || 'single_family'))}
    ${field('Status', sel('status', ['prospect', 'active', 'sold'], p.status || 'active'))}
    ${field('Assigned investor', sel('investor_id', [['', 'Unassigned'], ...investors.map((i) => [i.id, `${i.name} (${i.kind === 'llc' ? 'LLC' : 'Individual'})`])], p.investor_id))}
    ${field('Purchase price', inp('purchase_price', p.purchase_price, 'type="number" step="any"'))}${field('Purchase date', inp('purchase_date', p.purchase_date, 'type="date"'))}
    ${field('Current value', inp('current_value', p.current_value, 'type="number" step="any"'))}${field('Loan balance', inp('loan_balance', p.loan_balance, 'type="number" step="any"'))}
    ${field('Mortgage payment / mo', inp('mortgage_payment', p.mortgage_payment, 'type="number" step="any"'))}${field('Year built', inp('year_built', p.year_built, 'type="number"'))}
    ${field('Square feet', inp('sqft', p.sqft, 'type="number"'))}
    ${field('Community', sel('community_id', [['', 'None'], ...communities.map((c) => [c.id, c.name])], p.community_id))}
    ${field('Notes', `<textarea name="notes">${esc(p.notes || '')}</textarea>`, 'full')}</div>`;
}

const clean = (d) => { Object.keys(d).forEach((k) => { if (d[k] === '') d[k] = null; }); if (d.investor_id) d.investor_id = +d.investor_id; if (d.community_id) d.community_id = +d.community_id; return d; };

async function addPropertyModal() {
  const [investors, communities] = await Promise.all([get('/investors'), get('/communities')]);
  modal({
    title: 'Add property', wide: true,
    body: propertyForm({}, investors, communities) + `<h3 style="margin:18px 0 10px">First unit</h3><div class="form-grid">
      ${field('Beds', inp('beds', 3, 'type="number" step="any"'))}${field('Baths', inp('baths', 2, 'type="number" step="any"'))}
      ${field('Market rent / mo', inp('market_rent', '', 'type="number" step="any"'))}</div>
      <p class="small muted">Add more units for multi-family after saving. Default expenses (tax, insurance, management…) can be added on the Expenses tab.</p>`,
    submitLabel: 'Add property',
    onSubmit: async (f, close) => {
      const p = await post('/properties', clean(formData(f)));
      close(); location.hash = `#/properties/${p.id}`;
    },
  });
}

export async function renderList(page) {
  const props = await get('/properties');
  if (state.user.role === 'renter') { location.hash = '#/lease'; return; }
  const investors = [...new Map(props.filter((p) => p.investor_id).map((p) => [p.investor_id, p.investor_name])).entries()];
  let filter = { status: '', investor: '', q: '' };
  const draw = () => {
    const shown = props.filter((p) => (!filter.status || p.status === filter.status)
      && (!filter.investor || String(p.investor_id || 'none') === filter.investor)
      && (!filter.q || `${p.name} ${p.address} ${p.city}`.toLowerCase().includes(filter.q.toLowerCase())));
    page.querySelector('#cards').innerHTML = shown.length ? shown.map(card).join('') : empty('⌂', 'No properties match.');
    page.querySelectorAll('[data-pid]').forEach((c) => (c.onclick = () => (location.hash = `#/properties/${c.dataset.pid}`)));
  };
  page.innerHTML = `<div class="page-head"><div><h1>${isRealtor() ? 'Properties' : 'My properties'}</h1><p>${props.length} properties · ${props.reduce((s, p) => s + p.statement.units, 0)} units</p></div>
      ${isRealtor() ? '<button class="btn primary" id="addProp">+ Add property</button>' : ''}</div>
    <div class="row" style="margin-bottom:16px">
      <input id="q" placeholder="Search name, address, city" style="max-width:280px">
      <select id="fs" style="width:auto"><option value="">All statuses</option><option value="active">Active</option><option value="prospect">Prospect</option><option value="sold">Sold</option></select>
      ${isRealtor() ? `<select id="fi" style="width:auto"><option value="">All investors</option><option value="none">Unassigned</option>${investors.map(([id, n]) => `<option value="${id}">${esc(n)}</option>`).join('')}</select>` : ''}
    </div><div class="grid g3" id="cards"></div>`;
  page.querySelector('#q').oninput = (e) => { filter.q = e.target.value; draw(); };
  page.querySelector('#fs').onchange = (e) => { filter.status = e.target.value; draw(); };
  page.querySelector('#fi')?.addEventListener('change', (e) => { filter.investor = e.target.value; draw(); });
  page.querySelector('#addProp')?.addEventListener('click', addPropertyModal);
  draw();
}

function card(p) {
  const s = p.statement;
  return `<div class="card prop-card" data-pid="${p.id}" tabindex="0">
    <div class="prop-img" style="background:${propGradient(p.id)}"><span class="type">${esc(title(p.property_type))}</span><span class="st">${badge(p.status)}</span></div>
    <div class="prop-body"><div><h3>${esc(p.name)}</h3><div class="small muted">${esc(p.address)}, ${esc(p.city)}, ${esc(p.state)}</div></div>
      <div class="kv"><div><span>Rent / mo</span><b>${usd(s.scheduled_rent)}</b></div>
        <div><span>Cash flow</span><b class="${signClass(s.cash_flow)}">${money(s.cash_flow, s.scheduled_rent)}</b></div>
        <div><span>Occupancy</span><b>${s.occupied}/${s.units}</b></div></div>
      <div class="row small"><span class="muted">${p.investor_name ? `◆ ${esc(p.investor_name)}` : '<span class="badge warn">• Unassigned</span>'}</span><span class="spacer"></span>
        ${p.maintenance_open ? `<span class="badge warn">⚒ ${p.maintenance_open} open</span>` : ''}</div></div></div>`;
}

/* ------------------------------------------------------------------ detail */
export async function renderDetail(page, id, tab = 'overview') {
  const p = await get(`/properties/${id}`);
  if (state.user.role === 'renter') { location.hash = '#/lease'; return; }
  const s = p.statement;
  const tabs = [['overview', 'Overview'], ['units', `Units & leases (${p.units.length})`], ['expenses', `Expenses (${p.expenses.length})`],
    ['utilities', 'Utilities'], ['bills', 'Rent roll'], ['maintenance', `Maintenance${p.maintenance_open ? ` (${p.maintenance_open})` : ''}`], ['documents', 'Documents'], ['ownership', 'Ownership']];
  page.innerHTML = `<div class="page-head"><div><div class="small muted"><a href="#/properties">Properties</a> /</div>
      <div class="row"><h1>${esc(p.name)}</h1>${badge(p.status)}</div><p>${esc(p.address)}, ${esc(p.city)}, ${esc(p.state)} ${esc(p.zip || '')} · ${esc(title(p.property_type))}${p.year_built ? ` · built ${p.year_built}` : ''}${p.sqft ? ` · ${p.sqft.toLocaleString()} sq ft` : ''}${p.community_id ? ` · <a href="#/communities/${p.community_id}">▣ ${esc(p.community_name)}</a>` : ''}</p></div>
      <div class="row">${isRealtor() ? '<button class="btn" id="editP">Edit</button><button class="btn danger" id="delP">Delete</button>' : ''}<button class="btn primary" id="newReq">⚒ Work order</button></div></div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card stat"><div class="label">Scheduled rent / mo</div><div class="value">${usd(s.scheduled_rent)}</div><div class="sub">Market ${usd(s.market_rent)} · ${pct(s.occupancy_pct, 0)} occupied</div></div>
      <div class="card stat"><div class="label">Net operating income</div><div class="value">${money(s.noi, s.scheduled_rent)}</div><div class="sub">Cap rate ${pct(s.cap_rate, 2)}</div></div>
      <div class="card stat"><div class="label">Cash flow / mo</div><div class="value ${signClass(s.cash_flow)}">${money(s.cash_flow, s.scheduled_rent)}</div><div class="sub">After ${usd(s.debt_service)} mortgage</div></div>
      <div class="card stat"><div class="label">Equity</div><div class="value">${usd(s.equity)}</div><div class="sub">Value ${usd(p.current_value)} · loan ${usd(p.loan_balance)}</div></div></div>
    <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="tabBody"></div>`;
  page.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => renderDetail(page, id, b.dataset.tab)));
  page.querySelector('#newReq').onclick = () => newRequestModal(p);
  page.querySelector('#editP')?.addEventListener('click', async () => {
    const [investors, communities] = await Promise.all([get('/investors'), get('/communities')]);
    modal({ title: 'Edit property', wide: true, body: propertyForm(p, investors, communities),
      onSubmit: async (f, close) => { await patch(`/properties/${p.id}`, clean(formData(f))); close(); toast('Saved'); renderDetail(page, id, tab); } });
  });
  page.querySelector('#delP')?.addEventListener('click', async () => {
    if (await confirmBox(`Delete ${p.name} with its units, leases, bills and history? This cannot be undone.`, 'Delete property')) {
      await del(`/properties/${p.id}`); location.hash = '#/properties';
    }
  });
  const body = page.querySelector('#tabBody');
  const rerender = (t = tab) => renderDetail(page, id, t);
  await ({ overview, units: unitsTab, expenses: expensesTab, utilities: utilitiesTab, bills: billsTab, maintenance: maintTab, documents: documentsTab, ownership: ownershipTab }[tab])(body, p, rerender);
}

function overview(el, p) {
  const s = p.statement;
  const rent = s.scheduled_rent;
  const row = (label, amt, strong, neg) => `<tr class="${strong ? 'total' : ''}"><td>${label}</td>
    <td class="r ${state.mode === 'usd' ? '' : 'muted'}">${neg ? (amt ? '−' : '') + usd2(Math.abs(amt)) : usd2(amt)}</td>
    <td class="r ${state.mode === 'pct' ? '' : 'muted'}">${rent ? pct((amt / rent) * 100) : '—'}</td></tr>`;
  el.innerHTML = `<div class="grid g2">
    <div class="card"><div class="card-head"><h3>Monthly operating statement</h3><span class="small muted">Active leases & recurring expenses</span></div>
      <div class="table-wrap"><table><tr><th>Line</th><th class="r">$ / month</th><th class="r">% of rent</th></tr>
      ${row('Scheduled rent', rent)}
      ${s.lines.map((l) => row(`${esc(l.category)} <span class="small muted">${l.value_type === 'pct' ? `${l.value}% of ${l.pct_basis === 'value' ? 'value/yr' : 'rent'}` : `${usd(l.value)}/${l.frequency === 'annual' ? 'yr' : 'mo'}`}</span>`, l.monthly, false, true)).join('')}
      ${row('Net operating income', s.noi, true)}${row('Mortgage', s.debt_service, false, true)}${row('Cash flow', s.cash_flow, true)}</table></div></div>
    <div class="stack">
      <div class="card"><div class="card-head"><h3>Units</h3></div><div class="table-wrap"><table><tr><th>Unit</th><th>Renter</th><th class="r">Rent</th><th>Lease ends</th></tr>
        ${p.units.map((u) => `<tr><td><b>${esc(u.name)}</b><div class="small muted">${u.beds} bd · ${u.baths} ba</div></td>
          <td>${u.lease ? esc(u.lease.renter_name) : badge('overdue', 'Vacant')}</td><td class="r">${u.lease ? usd(u.lease.rent) : `<span class="muted">${usd(u.market_rent)} mkt</span>`}</td>
          <td>${u.lease ? fmtDate(u.lease.end_date) : '—'}</td></tr>`).join('')}</table></div></div>
      <div class="card card-pad"><h3>Owner</h3><div style="margin-top:8px">${p.investor ? `<a href="#/investors/${p.investor.id}"><b>${esc(p.investor.name)}</b></a> · ${p.investor.kind === 'llc' ? 'LLC' : 'Individual'}
        <div class="small muted">${p.investor.members.map((m) => `${esc(m.name)} ${pct(m.ownership_pct, 0)}`).join(' · ')}</div>` : '<span class="muted">Not assigned to an investor yet.</span>'}</div>
        ${p.notes ? `<h3 style="margin-top:14px">Notes</h3><p class="muted" style="margin:6px 0 0">${esc(p.notes)}</p>` : ''}
        <div class="small muted" style="margin-top:12px">Purchased ${fmtDate(p.purchase_date)} for ${usd(p.purchase_price)} · one-time costs to date ${usd(p.one_time_expenses_total)}</div></div>
    </div></div>`;
}

function unitsTab(el, p, rerender) {
  el.innerHTML = `<div class="card"><div class="card-head"><h3>Units</h3>${isRealtor() ? '<button class="btn sm" id="addUnit">+ Add unit</button>' : ''}</div>
    <div class="table-wrap"><table><tr><th>Unit</th><th>Beds / baths</th><th class="r">Sq ft</th><th class="r">Market rent</th><th>Lease</th><th class="r">Lease rent</th><th></th></tr>
    ${p.units.map((u) => `<tr><td><b>${esc(u.name)}</b></td><td>${u.beds} / ${u.baths}</td><td class="r">${u.sqft ?? '—'}</td><td class="r">${usd(u.market_rent)}</td>
      <td>${u.lease ? `${esc(u.lease.renter_name)}<div class="small muted">${fmtDate(u.lease.start_date)} – ${fmtDate(u.lease.end_date)}</div>` : badge('overdue', 'Vacant')}</td>
      <td class="r">${u.lease ? usd(u.lease.rent) : '—'}</td>
      <td class="r">${isRealtor() ? (u.lease ? '' : `<button class="btn sm primary" data-lease="${u.id}">+ Lease</button>`) + ` <button class="btn ghost sm" data-editu="${u.id}">Edit</button>` : ''}</td></tr>`).join('')}</table></div></div>
    <div class="card" style="margin-top:16px"><div class="card-head"><h3>Lease history</h3></div><div class="table-wrap"><table>
      <tr><th>Renter</th><th>Unit</th><th>Term</th><th class="r">Rent</th><th class="r">Deposit</th><th>Late fee</th><th>Status</th></tr>
      ${p.leases.map((l) => `<tr><td><b>${esc(l.renter_name)}</b><div class="small muted">${esc(l.renter_email)}${l.renter_phone ? ' · ' + esc(l.renter_phone) : ''}</div></td><td>${esc(l.unit_name)}</td>
        <td>${fmtDate(l.start_date)} – ${fmtDate(l.end_date)}</td><td class="r">${usd(l.rent)}</td><td class="r">${usd(l.deposit)}</td>
        <td>${l.late_fee_value ? (l.late_fee_type === 'pct' ? `${l.late_fee_value}% of rent` : usd(l.late_fee_value)) + ` after ${l.grace_days}d` : 'None'}</td><td>${badge(l.status)}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No leases yet.</td></tr>'}
    </table></div></div>`;
  el.querySelector('#addUnit')?.addEventListener('click', () => unitModal(p.id, null, rerender));
  el.querySelectorAll('[data-editu]').forEach((b) => (b.onclick = () => unitModal(p.id, p.units.find((u) => u.id === +b.dataset.editu), rerender)));
  el.querySelectorAll('[data-lease]').forEach((b) => (b.onclick = () => leaseModal(p.units.find((u) => u.id === +b.dataset.lease), () => rerender('units'))));
}

function unitModal(pid, u, rerender) {
  modal({
    title: u ? `Edit ${u.name}` : 'Add unit',
    body: `<div class="form-grid">${field('Name', inp('name', u?.name, 'required placeholder="Unit 2B"'))}${field('Market rent / mo', inp('market_rent', u?.market_rent, 'type="number" step="any"'))}
      ${field('Beds', inp('beds', u?.beds ?? 2, 'type="number" step="any"'))}${field('Baths', inp('baths', u?.baths ?? 1, 'type="number" step="any"'))}
      ${field('Sq ft', inp('sqft', u?.sqft, 'type="number"'))}</div>`,
    onSubmit: async (f, close) => {
      const d = formData(f);
      if (u) await patch(`/units/${u.id}`, d); else await post(`/properties/${pid}/units`, d);
      close(); rerender('units');
    },
  });
}

export async function leaseModal(unit, done) {
  const renters = await get('/users?role=renter');
  const today = new Date().toISOString().slice(0, 10);
  const yr = new Date(); yr.setFullYear(yr.getFullYear() + 1); yr.setDate(yr.getDate() - 1);
  modal({
    title: `New lease · ${unit.name}`, wide: true,
    body: `<div class="form-grid">
      ${field('Renter', sel('renter_id', [['new', '+ New renter account'], ...renters.map((r) => [r.id, `${r.name} (${r.email})`])], 'new'), 'full')}
      <div class="full form-grid" id="newRenter" style="grid-column:1/-1">
        ${field('Renter name', inp('r_name'))}${field('Renter email', inp('r_email', '', 'type="email"'))}
        ${field('Phone', inp('r_phone'))}${field('Temporary password', inp('r_password', 'welcome123'))}</div>
      ${field('Start', inp('start_date', today, 'type="date" required'))}${field('End', inp('end_date', yr.toISOString().slice(0, 10), 'type="date" required'))}
      ${field('Monthly rent', inp('rent', unit.market_rent, 'type="number" step="any" required'))}${field('Security deposit', inp('deposit', unit.market_rent, 'type="number" step="any"'))}
      ${field('Rent due day', inp('due_day', 1, 'type="number" min="1" max="28"'))}${field('Grace period (days)', inp('grace_days', 5, 'type="number" min="0"'))}
      ${field('Late fee ($ or % of rent)', amountInput('late_fee_value', 50, 'late_fee_type', 'usd'))}
      <label class="check" style="align-self:end"><input type="checkbox" name="bill_deposit" checked> Bill the deposit now</label></div>`,
    submitLabel: 'Create lease',
    onOpen: (f) => { const t = () => (f.querySelector('#newRenter').hidden = f.renter_id.value !== 'new'); f.renter_id.onchange = t; t(); },
    onSubmit: async (f, close) => {
      const d = formData(f);
      const body = { unit_id: unit.id, start_date: d.start_date, end_date: d.end_date, rent: d.rent, deposit: d.deposit, due_day: d.due_day,
        grace_days: d.grace_days, late_fee_type: d.late_fee_type, late_fee_value: d.late_fee_value || 0, bill_deposit: d.bill_deposit };
      if (d.renter_id === 'new') body.renter = { name: d.r_name, email: d.r_email, phone: d.r_phone, password: d.r_password };
      else body.renter_id = +d.renter_id;
      await post('/leases', body);
      close(); toast('Lease created'); done?.();
    },
  });
}

function expensesTab(el, p, rerender) {
  const rent = p.statement.scheduled_rent;
  const recurring = p.expenses.filter((e) => e.frequency !== 'one_time');
  const oneTime = p.expenses.filter((e) => e.frequency === 'one_time');
  const calc = Object.fromEntries(p.statement.lines.map((l) => [l.id, l]));
  const canEdit = state.user.role !== 'renter';
  el.innerHTML = `<div class="card"><div class="card-head"><div><h3>Recurring expenses</h3><div class="small muted">Entered as $ or %, shown as ${state.mode === 'pct' ? '% of rent' : '$ per month'} (toggle at top)</div></div>
      ${canEdit ? '<div class="row"><button class="btn sm" id="defaults">+ Typical set</button><button class="btn sm primary" id="addExp">+ Add expense</button></div>' : ''}</div>
    <div class="table-wrap"><table><tr><th>Category</th><th>Entered as</th><th class="r">$ / month</th><th class="r">% of rent</th><th>Added by</th><th></th></tr>
    ${recurring.map((e) => { const c = calc[e.id] || {}; return `<tr><td><b>${esc(e.category)}</b>${e.description ? `<div class="small muted">${esc(e.description)}</div>` : ''}</td>
      <td>${e.value_type === 'pct' ? `<span class="badge info">%</span> ${e.value}% of ${e.pct_basis === 'value' ? 'property value / yr' : 'rent'}` : `<span class="badge">$</span> ${usd2(e.value)} / ${e.frequency === 'annual' ? 'year' : 'month'}`}</td>
      <td class="r ${state.mode === 'usd' ? '' : 'muted'}">${usd2(c.monthly)}</td><td class="r ${state.mode === 'pct' ? '' : 'muted'}">${c.pct_of_rent == null ? '—' : pct(c.pct_of_rent)}</td>
      <td class="small muted">${esc(e.created_by_name || '')}</td>
      <td class="r">${canEdit ? `<button class="btn ghost sm" data-edit="${e.id}">Edit</button><button class="btn ghost sm danger" data-del="${e.id}" aria-label="Delete">✕</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">No recurring expenses yet.</td></tr>'}
    <tr class="total"><td colspan="2">Total operating expenses</td><td class="r">${usd2(p.statement.operating_expenses)}</td><td class="r">${pct(p.statement.operating_expenses_pct)}</td><td colspan="2"></td></tr></table></div></div>
    <div class="card" style="margin-top:16px"><div class="card-head"><h3>One-time costs</h3><span class="small muted">Repairs, capex and completed work orders</span></div>
    <div class="table-wrap"><table><tr><th>Date</th><th>Category</th><th>Description</th><th>Vendor</th><th class="r">Amount</th><th class="r">Months of rent</th><th></th></tr>
    ${oneTime.map((e) => `<tr><td>${fmtDate(e.expense_date)}</td><td>${esc(e.category)}</td><td>${esc(e.description || '')}${e.maintenance_id ? ` <a class="small" href="#/maintenance/${e.maintenance_id}">#${e.maintenance_id}</a>` : ''}</td>
      <td>${esc(e.vendor || '')}</td><td class="r">${usd2(e.value)}</td><td class="r">${rent ? (e.value / rent).toFixed(2) : '—'}</td>
      <td class="r">${canEdit ? `<button class="btn ghost sm danger" data-del="${e.id}" aria-label="Delete">✕</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">None recorded.</td></tr>'}
    <tr class="total"><td colspan="4">Total</td><td class="r">${usd2(p.one_time_expenses_total)}</td><td colspan="2"></td></tr></table></div></div>`;
  el.querySelector('#addExp')?.addEventListener('click', () => expenseModal(p.id, null, () => rerender('expenses')));
  el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => expenseModal(p.id, p.expenses.find((e) => e.id === +b.dataset.edit), () => rerender('expenses'))));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { await del(`/expenses/${b.dataset.del}`); rerender('expenses'); }));
  el.querySelector('#defaults')?.addEventListener('click', async () => {
    const have = new Set(recurring.map((e) => e.category));
    const typical = [['Property tax', 'pct', 1.2, 'value', 'annual'], ['Insurance', 'usd', 1500, 'rent', 'annual'], ['Property management', 'pct', 8, 'rent', 'monthly'],
      ['Repairs & maintenance', 'pct', 5, 'rent', 'monthly'], ['Capital expenditures', 'pct', 5, 'rent', 'monthly']].filter(([c]) => !have.has(c));
    for (const [category, value_type, value, pct_basis, frequency] of typical) await post(`/properties/${p.id}/expenses`, { category, value_type, value, pct_basis, frequency });
    toast(typical.length ? `Added ${typical.length} typical lines. Adjust them to this property.` : 'Typical lines already present');
    rerender('expenses');
  });
}

function expenseModal(pid, e, done) {
  const cats = ['Property tax', 'Insurance', 'Property management', 'Repairs & maintenance', 'Capital expenditures', 'HOA', 'Water & sewer', 'Electric', 'Gas', 'Trash', 'Lawn & snow', 'Pest control', 'Leasing fee', 'Legal & professional', 'Other'];
  modal({
    title: e ? 'Edit expense' : 'Add expense',
    body: `<div class="form-grid">
      ${field('Category', `<input name="category" list="cats" value="${esc(e?.category || '')}" required><datalist id="cats">${cats.map((c) => `<option>${c}</option>`).join('')}</datalist>`)}
      ${field('Frequency', sel('frequency', [['monthly', 'Monthly'], ['annual', 'Annual'], ['one_time', 'One-time cost']], e?.frequency || 'monthly'))}
      ${field('Amount ($ or %)', amountInput('value', e?.value, 'value_type', e?.value_type || 'usd', 'required'))}
      ${field('If %, percent of', sel('pct_basis', [['rent', 'Gross rent'], ['value', 'Property value (per year)']], e?.pct_basis || 'rent'))}
      ${field('Date', inp('expense_date', e?.expense_date || new Date().toISOString().slice(0, 10), 'type="date"'))}${field('Vendor', inp('vendor', e?.vendor))}
      ${field('Description', inp('description', e?.description), 'full')}</div>
      <p class="small muted">Examples: management <b>8%</b> of rent · tax <b>1.2%</b> of value per year · insurance <b>$1,500</b> annual · HOA <b>$45</b> monthly.</p>`,
    onSubmit: async (f, close) => {
      const d = formData(f);
      if (e) await patch(`/expenses/${e.id}`, d); else await post(`/properties/${pid}/expenses`, d);
      close(); done();
    },
  });
}

/* ------------------------------------------------------------------ utilities */
const UTIL_TYPES = [['electric', 'Electric'], ['gas', 'Gas'], ['water', 'Water'], ['sewer', 'Sewer'], ['trash', 'Trash'], ['recycling', 'Recycling'],
  ['internet', 'Internet'], ['cable_tv', 'Cable / TV'], ['propane', 'Propane'], ['heating_oil', 'Heating oil'], ['solar', 'Solar'], ['security', 'Security / alarm'], ['other', 'Other']];
const UTIL_ICON = { electric: '⚡', gas: '🔥', water: '💧', sewer: '≈', trash: '🗑', recycling: '♻', internet: '⌁', cable_tv: '▭', propane: '🔥', heating_oil: '🛢', solar: '☀', security: '🔒', other: '•' };
const PAYS = { owner: ['info', 'Owner pays'], renter: ['good', 'Renter pays'], split: ['warn', 'Split'] };
const utilLabel = (t) => (UTIL_TYPES.find(([k]) => k === t) || [t, title(t)])[1];

export function utilitiesTable(list, { actions = false, showAccount = true } = {}) {
  if (!list.length) return empty('⚡', 'No utilities on file.');
  return `<div class="table-wrap"><table><tr><th>Utility</th><th>Provider</th><th>Serves</th><th>Who pays</th>${showAccount ? '<th>Account #</th>' : ''}<th class="r">Avg / month</th><th>Contact</th>${actions ? '<th></th>' : ''}</tr>
    ${list.map((u) => `<tr><td><b>${UTIL_ICON[u.utility_type] || '•'} ${esc(utilLabel(u.utility_type))}</b>${u.notes ? `<div class="small muted">${esc(u.notes)}</div>` : ''}</td>
      <td>${esc(u.provider || '—')}</td><td>${u.unit_name ? esc(u.unit_name) : '<span class="muted">Whole property</span>'}</td>
      <td>${badge(PAYS[u.responsibility][0], PAYS[u.responsibility][1])}</td>${showAccount ? `<td class="small">${esc(u.account_number || '—')}</td>` : ''}
      <td class="r">${u.avg_monthly != null ? usd(u.avg_monthly) : '—'}</td>
      <td class="small">${[u.phone && esc(u.phone), u.website && `<a href="${esc(/^https?:/i.test(u.website) ? u.website : 'https://' + u.website)}" target="_blank" rel="noopener">Website ↗</a>`].filter(Boolean).join('<br>') || '—'}</td>
      ${actions ? `<td class="r" style="white-space:nowrap"><button class="btn ghost sm" data-editut="${u.id}">Edit</button><button class="btn ghost sm danger" data-delut="${u.id}" aria-label="Delete">✕</button></td>` : ''}</tr>`).join('')}</table></div>`;
}

async function utilitiesTab(el, p, rerender) {
  const list = await get(`/properties/${p.id}/utilities`);
  const canEdit = state.user.role !== 'renter';
  const owner = list.filter((u) => u.responsibility !== 'renter').reduce((s, u) => s + (u.avg_monthly || 0) * (u.responsibility === 'split' ? 0.5 : 1), 0);
  const tracked = new Set(p.expenses.filter((e) => e.frequency !== 'one_time').map((e) => e.category.toLowerCase()));
  el.innerHTML = `<div class="grid g3" style="margin-bottom:16px">
      <div class="card stat"><div class="label">Utility accounts</div><div class="value">${list.length}</div><div class="sub">${list.filter((u) => u.responsibility === 'renter').length} paid by renters</div></div>
      <div class="card stat"><div class="label">Owner-paid, avg / mo</div><div class="value">${usd(owner)}</div><div class="sub">Split accounts counted at 50%</div></div>
      <div class="card stat"><div class="label">In expenses?</div><div class="value" style="font-size:15px;line-height:1.5">${['water', 'electric', 'gas', 'trash'].filter((t) => list.some((u) => u.utility_type === t && u.responsibility !== 'renter'))
        .map((t) => `${utilLabel(t)} ${[...tracked].some((c) => c.includes(t)) ? '<span class="pos">✓</span>' : '<span class="muted">— not in Expenses</span>'}`).join('<br>') || '<span class="muted small">No owner-paid utilities</span>'}</div></div></div>
    <div class="card"><div class="card-head"><div><h3>Utilities</h3><div class="small muted">Providers, account numbers and who pays each service</div></div>
      ${canEdit ? '<button class="btn sm primary" id="addUt">+ Add utility</button>' : ''}</div>${utilitiesTable(list, { actions: canEdit })}</div>`;
  const again = () => rerender('utilities');
  el.querySelector('#addUt')?.addEventListener('click', () => utilityModal(p, null, again));
  el.querySelectorAll('[data-editut]').forEach((b) => (b.onclick = () => utilityModal(p, list.find((u) => u.id === +b.dataset.editut), again)));
  el.querySelectorAll('[data-delut]').forEach((b) => (b.onclick = async () => {
    if (await confirmBox('Remove this utility account?', 'Remove')) { await del(`/utilities/${b.dataset.delut}`); again(); }
  }));
}

function utilityModal(p, u, done) {
  modal({
    title: u ? `Edit ${utilLabel(u.utility_type)}` : 'Add utility', wide: true,
    body: `<div class="form-grid">
      ${field('Utility', sel('utility_type', UTIL_TYPES, u?.utility_type || 'electric'))}${field('Provider', inp('provider', u?.provider, 'placeholder="e.g. AEP Ohio"'))}
      ${field('Serves', sel('unit_id', [['', 'Whole property'], ...p.units.map((x) => [x.id, x.name])], u?.unit_id ?? ''))}
      ${field('Who pays', sel('responsibility', [['owner', 'Owner pays'], ['renter', 'Renter pays'], ['split', 'Split (owner & renter)']], u?.responsibility || 'owner'))}
      ${field('Account number', inp('account_number', u?.account_number, 'autocomplete="off"'))}${field('Average per month ($)', inp('avg_monthly', u?.avg_monthly, 'type="number" step="any" min="0"'))}
      ${field('Provider phone', inp('phone', u?.phone))}${field('Website', inp('website', u?.website, 'placeholder="aep.com"'))}
      ${field('Notes', inp('notes', u?.notes, 'placeholder="Meter location, shut-off, transfer instructions…"'), 'full')}</div>
      <p class="small muted">Renters see the services for their unit and who pays. Account numbers and costs of owner-paid services stay hidden from them.</p>`,
    onSubmit: async (f, close) => {
      const d = formData(f);
      d.unit_id = d.unit_id ? +d.unit_id : null;
      if (u) await patch(`/utilities/${u.id}`, d); else await post(`/properties/${p.id}/utilities`, d);
      close(); toast('Saved'); done();
    },
  });
}

async function documentsTab(el, p) {
  await docsCard(el, { property_id: p.id }, { title: `Documents for ${p.name}` });
}

async function billsTab(el, p) {
  const charges = await get(`/charges?property_id=${p.id}`);
  const { billsTable } = await import('./bills.js');
  el.innerHTML = `<div class="card">${billsTable(charges, { showProperty: false })}</div>`;
}

async function maintTab(el, p) {
  const list = (await get('/maintenance')).filter((m) => m.property_id === p.id);
  const { maintTable } = await import('./maintenance.js');
  el.innerHTML = `<div class="card">${maintTable(list, false)}</div>`;
}

async function ownershipTab(el, p, rerender) {
  const inv = p.investor;
  el.innerHTML = `<div class="grid g2"><div class="card"><div class="card-head"><h3>Owning investor</h3>${isRealtor() ? '<button class="btn sm" id="assign">Change</button>' : ''}</div>
    ${inv ? `<div class="card-pad"><a href="#/investors/${inv.id}"><h2>${esc(inv.name)}</h2></a><div class="muted">${inv.kind === 'llc' ? 'LLC' : 'Individual investor'}${inv.tax_id_masked ? ` · ${inv.tax_id_type} ${esc(inv.tax_id_masked)}` : ''}</div></div>
      <div class="table-wrap"><table><tr><th>Member</th><th class="r">Ownership</th><th class="r">Share of cash flow / mo</th></tr>
      ${inv.members.map((m) => `<tr><td><b>${esc(m.name)}</b><div class="small muted">${esc(m.title || '')} ${esc(m.email)}</div></td><td class="r">${pct(m.ownership_pct, 1)}</td>
        <td class="r ${signClass(m.monthly_share)}">${money(m.monthly_share, p.statement.scheduled_rent, { digits: 2 })}</td></tr>`).join('')}</table></div>`
      : empty('◆', 'This property is not assigned to an investor.')}</div>
    <div class="card card-pad"><h3>How access works</h3><ul class="muted" style="padding-left:18px;line-height:1.7">
      <li>Realtors see and manage every property.</li><li>Every user of the assigned investor (an individual, or each LLC member) sees this property, its financials and work orders.</li>
      <li>Renters see only their own lease, bills and requests.</li></ul></div></div>`;
  el.querySelector('#assign')?.addEventListener('click', async () => {
    const investors = await get('/investors');
    modal({ title: 'Assign investor', body: field('Investor', sel('investor_id', [['', 'Unassigned'], ...investors.map((i) => [i.id, `${i.name} (${i.kind === 'llc' ? 'LLC' : 'Individual'})`])], p.investor_id)),
      onSubmit: async (f, close) => { await patch(`/properties/${p.id}`, { investor_id: f.investor_id.value ? +f.investor_id.value : null }); close(); toast('Assignment updated'); rerender('ownership'); } });
  });
}

/* ------------------------------------------------------------------ renter: my lease */
export async function renderLease(page) {
  const leases = await get('/leases');
  const l = leases.find((x) => x.status === 'active') || leases[0];
  if (!l) { page.innerHTML = empty('▤', 'No lease on file. Contact your property manager.'); return; }
  const p = await get(`/properties/${l.property_id}`);
  page.innerHTML = `<div class="page-head"><div><h1>My lease</h1><p>${esc(p.name)} · ${esc(l.unit_name)}</p></div></div>
    <div class="grid g2"><div class="card"><div class="prop-img" style="background:${propGradient(p.id)};height:140px;border-radius:10px 10px 0 0"><span class="type">${esc(title(p.property_type))}</span></div>
      <div class="card-pad"><h2>${esc(p.address)}</h2><div class="muted">${esc(p.city)}, ${esc(p.state)} ${esc(p.zip || '')} · ${esc(l.unit_name)}</div>
      ${p.units.map((u) => `<div class="kv" style="margin-top:14px"><div><span>Bedrooms</span><b>${u.beds}</b></div><div><span>Bathrooms</span><b>${u.baths}</b></div><div><span>Sq ft</span><b>${u.sqft ?? '—'}</b></div></div>`).join('')}</div></div>
    <div class="card"><div class="card-head"><h3>Lease terms</h3>${badge(l.status)}</div><div class="table-wrap"><table>
      <tr><td>Term</td><td class="r">${fmtDate(l.start_date)} – ${fmtDate(l.end_date)}</td></tr>
      <tr><td>Monthly rent</td><td class="r"><b>${usd2(l.rent)}</b></td></tr><tr><td>Due</td><td class="r">Day ${l.due_day} of each month</td></tr>
      <tr><td>Grace period</td><td class="r">${l.grace_days} days</td></tr>
      <tr><td>Late fee</td><td class="r">${l.late_fee_value ? (l.late_fee_type === 'pct' ? `${l.late_fee_value}% of rent (${usd2(l.rent * l.late_fee_value / 100)})` : usd2(l.late_fee_value)) : 'None'}</td></tr>
      <tr><td>Security deposit</td><td class="r">${usd2(l.deposit)}</td></tr></table></div></div></div>
    <div class="card" style="margin-top:16px"><div class="card-head"><div><h3>Utilities</h3><div class="small muted">Who to call to set up or transfer service</div></div></div><div id="utl"></div></div>
    <div id="docs" style="margin-top:16px"></div>`;
  const [utils] = await Promise.all([get(`/properties/${p.id}/utilities`), docsCard(page.querySelector('#docs'), { property_id: p.id }, { title: 'Shared documents', canUpload: false })]);
  page.querySelector('#utl').innerHTML = utilitiesTable(utils, { showAccount: false });
}
