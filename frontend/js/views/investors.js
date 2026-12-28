import { del, get, patch } from '../api.js';
import { post } from '../api.js';
import { bindInvestorBills, investorBillModal, investorBillsTable } from './bills.js';
import { docsCard } from './vault.js';
import { badge, confirmBox, empty, esc, field, inp, modal, money, pct, sel, signClass, state, toast, usd, usd2 } from '../ui.js';

const isRealtor = () => state.user.role === 'realtor';

function memberRow(m = {}, i, existingUsers) {
  return `<div class="exp-row" style="grid-template-columns:1.3fr 1.5fr 120px 1fr 28px" data-m="${i}">
    ${m.id ? `<div><b>${esc(m.name)}</b><div class="small muted">${esc(m.email)}</div><input type="hidden" data-f="user_id" value="${m.id}"></div><div class="small muted">Existing user</div>`
      : `<input data-f="name" placeholder="Full name" value="${esc(m.name || '')}"><input data-f="email" type="email" placeholder="email@example.com" value="${esc(m.email || '')}">`}
    <div class="input-unit"><input data-f="ownership_pct" type="number" step="any" value="${m.ownership_pct ?? ''}" aria-label="Ownership percent"><select disabled><option>%</option></select></div>
    <input data-f="title" placeholder="Title (e.g. Member)" value="${esc(m.title || '')}">
    <button type="button" class="btn ghost sm" data-rm="${i}" aria-label="Remove member">✕</button></div>`;
}

function readMembers(form) {
  return [...form.querySelectorAll('[data-m]')].map((r) => {
    const m = {};
    r.querySelectorAll('[data-f]').forEach((x) => (m[x.dataset.f] = x.dataset.f === 'ownership_pct' ? Number(x.value || 0) : x.dataset.f === 'user_id' ? +x.value : x.value.trim()));
    return m;
  });
}

/** Create (inv = null) or edit an investor and its member ownership split. */
async function investorModal(inv, done) {
  const users = await get('/investor-users');
  let members = inv ? inv.members.map((m) => ({ ...m })) : [{ ownership_pct: 100 }];
  const { form } = modal({
    title: inv ? `Edit ${inv.name}` : 'New investor', wide: true,
    body: `<div class="form-grid">
      ${inv ? '' : field('Investor type', sel('kind', [['individual', 'Individual (one user)'], ['llc', 'LLC (one or more member users)']], 'individual'), 'full')}
      ${field('Legal / display name', inp('name', inv?.name, 'required placeholder="Lakeview Holdings LLC"'))}
      <label class="f" data-tax="individual">SSN (individual)${inp('ssn', inv?.ssn, 'placeholder="123-45-6789" inputmode="numeric" autocomplete="off" maxlength="11"')}</label>
      <label class="f" data-tax="llc">EIN (LLC)${inp('ein', inv?.ein, 'placeholder="12-3456789" inputmode="numeric" autocomplete="off" maxlength="10"')}</label>
      ${field('Contact email', inp('email', inv?.email, 'type="email"'))}${field('Phone', inp('phone', inv?.phone))}
      ${field('Notes', `<textarea name="notes">${esc(inv?.notes || '')}</textarea>`, 'full')}</div>
      <div class="row" style="margin:18px 0 8px"><h3>Users & ownership</h3><span class="spacer"></span><span class="small" id="pctTotal"></span></div>
      <p class="small muted" style="margin:0 0 10px">Each user gets a login and sees the properties assigned to this investor. New users start with the password <b>welcome123</b>.</p>
      <div id="mrows"></div>
      <div class="row" id="addRow"><button type="button" class="btn sm" id="addNew">+ New user</button>
        ${users.length ? `<select id="addExisting" style="width:auto"><option value="">+ Add existing investor user…</option>${users.map((u) => `<option value="${u.id}">${esc(u.name)} (${esc(u.email)})</option>`).join('')}</select>` : ''}</div>`,
    submitLabel: inv ? 'Save' : 'Create investor',
    onSubmit: async (f, close) => {
      const k = inv ? inv.kind : f.kind.value;
      const d = { name: f.name.value, email: f.email.value, phone: f.phone.value, notes: f.notes.value, members: readMembers(f) };
      if (k === 'individual') d.ssn = f.ssn.value; else d.ein = f.ein.value;
      if (inv) await patch(`/investors/${inv.id}`, d);
      else await post('/investors', { ...d, kind: f.kind.value });
      close(); toast(inv ? 'Saved' : 'Investor created'); done?.();
    },
  });
  const kind = () => (inv ? inv.kind : form.kind.value);
  const fmtTax = (el, ssn) => el.addEventListener('input', () => {
    const v = el.value.replace(/\D/g, '').slice(0, 9);
    el.value = ssn ? [v.slice(0, 3), v.slice(3, 5), v.slice(5)].filter(Boolean).join('-') : v.length > 2 ? `${v.slice(0, 2)}-${v.slice(2)}` : v;
  });
  fmtTax(form.ssn, true); fmtTax(form.ein, false);
  const draw = () => {
    form.querySelectorAll('[data-tax]').forEach((l) => (l.hidden = l.dataset.tax !== kind()));
    form.querySelector('#mrows').innerHTML = members.map((m, i) => memberRow(m, i, users)).join('');
    const single = kind() === 'individual';
    form.querySelector('#addRow').hidden = single && members.length >= 1;
    form.querySelectorAll('[data-rm]').forEach((b) => (b.hidden = members.length <= 1));
    if (single) form.querySelectorAll('[data-f="ownership_pct"]').forEach((x) => { x.value = 100; x.readOnly = true; });
    total();
  };
  const total = () => {
    const t = readMembers(form).reduce((s, m) => s + (m.ownership_pct || 0), 0);
    const el = form.querySelector('#pctTotal');
    el.innerHTML = Math.abs(t - 100) < 0.01 ? `<span class="badge good">✓ 100% allocated</span>` : `<span class="badge bad">! ${t}% allocated, needs 100%</span>`;
  };
  form.querySelector('#mrows').addEventListener('input', total);
  form.querySelector('#mrows').addEventListener('click', (e) => {
    const i = e.target.closest('[data-rm]')?.dataset.rm;
    if (i == null) return;
    members = readMembers(form).map((m, j) => ({ ...members[j], ...m }));
    members.splice(+i, 1); draw();
  });
  form.querySelector('#addNew').onclick = () => { members = readMembers(form).map((m, j) => ({ ...members[j], ...m })); members.push({ ownership_pct: 0 }); draw(); };
  form.querySelector('#addExisting')?.addEventListener('change', (e) => {
    const u = users.find((x) => x.id === +e.target.value);
    e.target.value = '';
    if (!u || members.some((m) => m.id === u.id)) return;
    members = readMembers(form).map((m, j) => ({ ...members[j], ...m }));
    members.push({ id: u.id, name: u.name, email: u.email, ownership_pct: 0 }); draw();
  });
  form.kind?.addEventListener('change', () => { if (form.kind.value === 'individual') members = [members[0] || {}]; draw(); });
  draw();
}

export async function renderList(page) {
  const list = await get('/investors');
  if (!isRealtor() && list.length === 1) { location.hash = `#/investors/${list[0].id}`; return; }
  page.innerHTML = `<div class="page-head"><div><h1>${isRealtor() ? 'Investors' : 'My entities'}</h1>
      <p>${isRealtor() ? 'Individuals and LLCs you manage. Assign properties to them; every member user gets access.' : 'Entities you are a member of.'}</p></div>
      ${isRealtor() ? '<button class="btn primary" id="newInv">+ New investor</button>' : ''}</div>
    ${list.length ? `<div class="card"><div class="table-wrap"><table><tr><th>Investor</th><th>Type</th><th>Users</th><th class="r">Properties</th><th class="r">Portfolio value</th><th class="r">Equity</th><th class="r">Cash flow / mo</th></tr>
      ${list.map((i) => `<tr class="click" data-id="${i.id}"><td><b>${esc(i.name)}</b><div class="small muted">${esc(i.email || '')}</div></td>
        <td>${i.kind === 'llc' ? badge('scheduled', 'LLC') : badge('normal', 'Individual')}<div class="small muted">${i.tax_id_masked ? `${i.tax_id_type} ${esc(i.tax_id_masked)}` : `No ${i.tax_id_type}`}</div></td>
        <td>${i.members.map((m) => `${esc(m.name)} <span class="muted small">${pct(m.ownership_pct, 0)}</span>`).join('<br>')}</td>
        <td class="r">${i.totals.properties}</td><td class="r">${usd(i.totals.portfolio_value)}</td><td class="r">${usd(i.totals.equity)}</td>
        <td class="r ${signClass(i.totals.monthly_cash_flow)}">${usd(i.totals.monthly_cash_flow)}</td></tr>`).join('')}</table></div></div>`
      : empty('◆', 'No investors yet.', isRealtor() ? '<button class="btn primary" id="newInv2">+ New investor</button>' : '')}`;
  page.querySelectorAll('[data-id]').forEach((r) => (r.onclick = () => (location.hash = `#/investors/${r.dataset.id}`)));
  const open = () => investorModal(null, () => renderList(page));
  page.querySelector('#newInv')?.addEventListener('click', open);
  page.querySelector('#newInv2')?.addEventListener('click', open);
}

export async function renderDetail(page, id) {
  const [inv, bills] = await Promise.all([get(`/investors/${id}`), get(`/investor-charges?investor_id=${id}`)]);
  const openBills = bills.filter((c) => ['due', 'partial'].includes(c.status));
  const t = inv.totals;
  const rentTotal = inv.properties.reduce((s, p) => s + p.statement.scheduled_rent, 0);
  page.innerHTML = `<div class="page-head"><div><div class="small muted"><a href="#/investors">${isRealtor() ? 'Investors' : 'My entities'}</a> /</div>
      <div class="row"><h1>${esc(inv.name)}</h1>${inv.kind === 'llc' ? badge('scheduled', 'LLC') : badge('normal', 'Individual')}</div>
      <p>${[inv.tax_id_masked && `${inv.tax_id_type} ${inv.tax_id_masked}`, inv.email, inv.phone].filter(Boolean).map(esc).join(' · ')}</p></div>
      ${isRealtor() ? '<div class="row"><button class="btn" id="edit">Edit & ownership</button><button class="btn danger" id="del">Delete</button></div>' : ''}</div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card stat"><div class="label">Properties</div><div class="value">${t.properties}</div></div>
      <div class="card stat"><div class="label">Portfolio value</div><div class="value">${usd(t.portfolio_value)}</div></div>
      <div class="card stat"><div class="label">Equity</div><div class="value">${usd(t.equity)}</div></div>
      <div class="card stat"><div class="label">Cash flow / mo</div><div class="value ${signClass(t.monthly_cash_flow)}">${money(t.monthly_cash_flow, rentTotal)}</div><div class="sub">on ${usd(rentTotal)} rent</div></div></div>
    <div class="grid g2">
      <div class="card"><div class="card-head"><h3>Users & ownership split</h3></div><div class="table-wrap"><table>
        <tr><th>User</th><th>Title</th><th class="r">Ownership</th><th class="r">Cash flow share / mo</th></tr>
        ${inv.members.map((m) => `<tr><td><b>${esc(m.name)}</b>${m.id === state.user.id ? ' <span class="badge info">You</span>' : ''}<div class="small muted">${esc(m.email)}</div></td><td>${esc(m.title || '')}</td>
          <td class="r">${pct(m.ownership_pct, 1)}</td><td class="r ${signClass(m.monthly_share)}">${money(m.monthly_share, rentTotal, { digits: 2 })}</td></tr>`).join('')}</table></div></div>
      <div class="card"><div class="card-head"><h3>Assigned properties</h3>${isRealtor() ? '<button class="btn sm" id="assign">+ Assign property</button>' : ''}</div>
        ${inv.properties.length ? `<div class="table-wrap"><table><tr><th>Property</th><th class="r">Rent</th><th class="r">Occupied</th><th class="r">Cash flow</th>${isRealtor() ? '<th></th>' : ''}</tr>
        ${inv.properties.map((p) => `<tr><td><a href="#/properties/${p.id}"><b>${esc(p.name)}</b></a><div class="small muted">${esc(p.city)}, ${esc(p.state)}</div></td>
          <td class="r">${usd(p.statement.scheduled_rent)}</td><td class="r">${p.statement.occupied}/${p.statement.units}</td>
          <td class="r ${signClass(p.statement.cash_flow)}">${money(p.statement.cash_flow, p.statement.scheduled_rent)}</td>
          ${isRealtor() ? `<td class="r"><button class="btn ghost sm" data-unassign="${p.id}">Unassign</button></td>` : ''}</tr>`).join('')}</table></div>`
          : empty('⌂', 'No properties assigned yet.')}</div></div>
    <div class="card" style="margin-top:16px"><div class="card-head"><div><h3>Bills to ${isRealtor() ? 'this investor' : 'you'}</h3>
        <div class="small muted">${openBills.length ? `${openBills.length} open · ${usd2(openBills.reduce((s, c) => s + c.balance, 0))} due` : 'Nothing due'}</div></div>
        ${isRealtor() ? '<button class="btn sm primary" id="billInv">+ Bill investor</button>' : ''}</div><div id="ibills">${investorBillsTable(bills, { showInvestor: false })}</div></div>
    <div id="docs" style="margin-top:16px"></div>
    ${inv.notes ? `<div class="card card-pad" style="margin-top:16px"><h3>Notes</h3><p class="muted" style="margin:6px 0 0">${esc(inv.notes)}</p></div>` : ''}`;
  const again = () => renderDetail(page, id);
  bindInvestorBills(page.querySelector('#ibills'), bills, again);
  page.querySelector('#billInv')?.addEventListener('click', () => investorBillModal(inv.id, again));
  await docsCard(page.querySelector('#docs'), { investor_id: inv.id }, { title: 'Entity documents' });
  page.querySelector('#edit')?.addEventListener('click', () => investorModal(inv, again));
  page.querySelector('#del')?.addEventListener('click', async () => {
    if (await confirmBox(`Delete ${inv.name}? Its properties become unassigned; user accounts are kept.`, 'Delete investor')) { await del(`/investors/${inv.id}`); location.hash = '#/investors'; }
  });
  page.querySelectorAll('[data-unassign]').forEach((b) => (b.onclick = async () => { await patch(`/properties/${b.dataset.unassign}`, { investor_id: null }); toast('Unassigned'); again(); }));
  page.querySelector('#assign')?.addEventListener('click', async () => {
    const props = (await get('/properties')).filter((p) => p.investor_id !== inv.id);
    if (!props.length) { toast('Every property is already assigned here'); return; }
    modal({ title: `Assign a property to ${inv.name}`,
      body: field('Property', sel('pid', props.map((p) => [p.id, `${p.name} — ${p.investor_name ? 'currently ' + p.investor_name : 'unassigned'}`]), props[0].id)),
      submitLabel: 'Assign',
      onSubmit: async (f, close) => { await patch(`/properties/${f.pid.value}`, { investor_id: inv.id }); close(); toast('Assigned'); again(); } });
  });
}
