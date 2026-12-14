import { get, patch, post } from '../api.js';
import { badge, empty, esc, field, fmtDate, formData, inp, modal, sel, state, toast, usd, usd2 } from '../ui.js';
import { leaseModal } from './properties.js';

export async function render(page) {
  const [renters, leases] = await Promise.all([get('/renters'), get('/leases')]);
  const realtor = state.user.role === 'realtor';
  const today = new Date().toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10);
  page.innerHTML = `<div class="page-head"><div><h1>${realtor ? 'Renters & leases' : 'Renters'}</h1><p>${leases.filter((l) => l.status === 'active').length} active leases · ${renters.length} renter records</p></div>
      ${realtor ? '<div class="row"><button class="btn" id="addRenter">+ Renter account</button><button class="btn primary" id="newLease">+ New lease</button></div>' : ''}</div>
    <div class="card"><div class="table-wrap"><table>
      <tr><th>Renter</th><th>Property · unit</th><th>Lease term</th><th class="r">Rent</th><th class="r">Balance</th><th>Status</th>${realtor ? '<th></th>' : ''}</tr>
      ${renters.length ? renters.map((r) => `<tr><td><b>${esc(r.name)}</b><div class="small muted">${esc(r.email)}${r.phone ? ' · ' + esc(r.phone) : ''}</div></td>
        <td>${r.property_id ? `<a href="#/properties/${r.property_id}">${esc(r.property_name)}</a> · ${esc(r.unit_name)}` : '<span class="muted">No lease</span>'}</td>
        <td>${r.lease_id ? `${fmtDate(r.start_date)} – ${fmtDate(r.end_date)}${r.lease_status === 'active' && r.end_date <= soon ? ` ${badge(r.end_date < today ? 'overdue' : 'pending', r.end_date < today ? 'Expired' : 'Ends soon')}` : ''}` : '—'}</td>
        <td class="r">${r.rent ? usd(r.rent) : '—'}</td><td class="r ${r.balance > 0 ? 'neg' : ''}">${r.lease_id ? usd2(r.balance) : '—'}</td>
        <td>${r.lease_status ? badge(r.lease_status) : ''}</td>
        ${realtor ? `<td class="r">${r.lease_id && r.lease_status === 'active' ? `<button class="btn sm" data-renew="${r.lease_id}">Renew</button> <button class="btn ghost sm" data-end="${r.lease_id}">End</button>` : ''}</td>` : ''}</tr>`).join('')
        : `<tr><td colspan="7">${empty('☺', 'No renters yet.')}</td></tr>`}
    </table></div></div>`;
  if (!realtor) return;
  const again = () => render(page);
  page.querySelector('#addRenter').onclick = () => modal({
    title: 'Add renter account',
    body: `<div class="form-grid">${field('Name', inp('name', '', 'required'))}${field('Email', inp('email', '', 'type="email" required'))}
      ${field('Phone', inp('phone'))}${field('Temporary password', inp('password', 'welcome123'))}</div>`,
    onSubmit: async (f, close) => { await post('/users', { ...formData(f), role: 'renter' }); close(); toast('Renter added'); again(); },
  });
  page.querySelector('#newLease').onclick = async () => {
    const props = await get('/properties');
    const vacant = props.flatMap((p) => p.units.filter((u) => !u.lease).map((u) => ({ ...u, label: `${p.name} · ${u.name}` })));
    if (!vacant.length) { toast('No vacant units. Add a unit or end a lease first.'); return; }
    modal({ title: 'Choose a vacant unit', body: field('Unit', sel('unit', vacant.map((u) => [u.id, `${u.label} (${usd(u.market_rent)} market)`]), vacant[0].id)),
      submitLabel: 'Next', onSubmit: async (f, close) => { close(); leaseModal(vacant.find((u) => u.id === +f.unit.value), again); } });
  };
  page.querySelectorAll('[data-renew]').forEach((b) => (b.onclick = () => {
    const l = leases.find((x) => x.id === +b.dataset.renew);
    const end = new Date(l.end_date + 'T00:00:00'); end.setFullYear(end.getFullYear() + 1);
    modal({ title: `Renew lease · ${l.renter_name}`,
      body: `<div class="form-grid">${field('New end date', inp('end_date', end.toISOString().slice(0, 10), 'type="date"'))}
        ${field('New monthly rent', inp('rent', Math.round(l.rent * 1.03), 'type="number" step="any"'))}</div>
        <p class="small muted">Suggested rent is +3%. Current rent ${usd(l.rent)}.</p>`,
      submitLabel: 'Renew', onSubmit: async (f, close) => { await patch(`/leases/${l.id}`, formData(f)); close(); toast('Lease renewed'); again(); } });
  }));
  page.querySelectorAll('[data-end]').forEach((b) => (b.onclick = () => modal({
    title: 'End lease', body: '<p>Mark this lease as ended? The unit becomes vacant. Open bills stay on the renter\'s account.</p>', submitLabel: 'End lease',
    onSubmit: async (_f, close) => { await patch(`/leases/${b.dataset.end}`, { status: 'ended' }); close(); toast('Lease ended'); again(); },
  })));
}
