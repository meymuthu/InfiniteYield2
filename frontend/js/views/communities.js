// Communities: group properties (subdivision, HOA, complex, neighborhood) and keep HOA details in one place.
import { del, get, patch, post } from '../api.js';
import { confirmBox, empty, esc, field, formData, inp, modal, money, pct, propGradient, sel, signClass, state, toast, usd } from '../ui.js';
import { docsCard } from './vault.js';

const isRealtor = () => state.user.role === 'realtor';
const FREQ = [['monthly', 'Monthly'], ['quarterly', 'Quarterly'], ['annual', 'Annual']];
const lines = (t) => String(t || '').split('\n').map((x) => x.trim()).filter(Boolean);

function communityModal(c, done) {
  modal({
    title: c ? `Edit ${c.name}` : 'New community', wide: true,
    body: `<div class="form-grid">
      ${field('Name', inp('name', c?.name, 'required placeholder="Brookside Commons"'), 'full')}
      ${field('City', inp('city', c?.city))}${field('State', inp('state', c?.state, 'maxlength="2" placeholder="OH"'))}${field('ZIP', inp('zip', c?.zip))}
      ${field('Description', `<textarea name="description">${esc(c?.description || '')}</textarea>`, 'full')}</div>
      <h3 style="margin:18px 0 10px">HOA / association</h3><div class="form-grid">
      ${field('HOA name', inp('hoa_name', c?.hoa_name, 'placeholder="Leave blank if none"'))}${field('Contact person', inp('hoa_contact', c?.hoa_contact))}
      ${field('Phone', inp('hoa_phone', c?.hoa_phone))}${field('Email', inp('hoa_email', c?.hoa_email, 'type="email"'))}
      ${field('Dues per property', inp('hoa_fee', c?.hoa_fee, 'type="number" step="any" min="0"'))}${field('Billed', sel('hoa_fee_frequency', FREQ, c?.hoa_fee_frequency || 'monthly'))}
      ${field('Amenities (one per line)', `<textarea name="amenities">${esc(c?.amenities || '')}</textarea>`)}
      ${field('Rules & restrictions', `<textarea name="rules">${esc(c?.rules || '')}</textarea>`)}</div>`,
    submitLabel: c ? 'Save' : 'Create community',
    onSubmit: async (f, close) => {
      const d = formData(f);
      const saved = c ? await patch(`/communities/${c.id}`, d) : await post('/communities', d);
      close(); toast(c ? 'Saved' : 'Community created'); done?.(saved);
    },
  });
}

export async function renderList(page) {
  const list = await get('/communities');
  page.innerHTML = `<div class="page-head"><div><h1>Communities</h1>
      <p>${isRealtor() ? 'Group properties by subdivision, HOA, complex or neighborhood, and keep association details in one place.' : 'Communities your properties belong to.'}</p></div>
      ${isRealtor() ? '<button class="btn primary" id="newC">+ New community</button>' : ''}</div>
    ${list.length ? `<div class="grid g3">${list.map((c) => `<div class="card prop-card" data-cid="${c.id}" tabindex="0">
        <div class="prop-img" style="background:${propGradient(c.id + 2)};height:90px"><span class="type">${c.hoa_name ? 'HOA' : 'Community'}</span></div>
        <div class="prop-body"><div><h3>${esc(c.name)}</h3><div class="small muted">${esc([c.city, c.state].filter(Boolean).join(', ') || '—')}</div></div>
          <div class="kv"><div><span>Properties</span><b>${c.totals.properties}</b></div><div><span>Units</span><b>${c.totals.occupied}/${c.totals.units}</b></div>
            <div><span>HOA dues</span><b>${c.hoa_fee ? `${usd(c.hoa_fee)}/${c.hoa_fee_frequency === 'annual' ? 'yr' : c.hoa_fee_frequency === 'quarterly' ? 'qtr' : 'mo'}` : '—'}</b></div></div></div></div>`).join('')}</div>`
      : empty('▣', isRealtor() ? 'No communities yet. Create one, then add properties to it.' : 'None of your properties is in a community yet.',
        isRealtor() ? '<button class="btn primary" id="newC2">+ New community</button>' : '')}`;
  page.querySelectorAll('[data-cid]').forEach((c) => (c.onclick = () => (location.hash = `#/communities/${c.dataset.cid}`)));
  const create = () => communityModal(null, (c) => (location.hash = `#/communities/${c.id}`));
  page.querySelector('#newC')?.addEventListener('click', create);
  page.querySelector('#newC2')?.addEventListener('click', create);
}

export async function renderDetail(page, id) {
  const c = await get(`/communities/${id}`);
  const t = c.totals;
  page.innerHTML = `<div class="page-head"><div><div class="small muted"><a href="#/communities">Communities</a> /</div>
      <h1>${esc(c.name)}</h1><p>${esc([c.city, c.state, c.zip].filter(Boolean).join(', '))}${c.description ? ' · ' + esc(c.description) : ''}</p></div>
      ${isRealtor() ? '<div class="row"><button class="btn" id="edit">Edit</button><button class="btn danger" id="del">Delete</button></div>' : ''}</div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card stat"><div class="label">Properties</div><div class="value">${t.properties}</div></div>
      <div class="card stat"><div class="label">Occupancy</div><div class="value">${t.units ? pct((t.occupied / t.units) * 100, 0) : '—'}</div><div class="sub">${t.occupied} of ${t.units} units</div></div>
      <div class="card stat"><div class="label">Scheduled rent / mo</div><div class="value">${usd(t.scheduled_rent)}</div></div>
      <div class="card stat"><div class="label">Cash flow / mo</div><div class="value ${signClass(t.cash_flow)}">${money(t.cash_flow, t.scheduled_rent)}</div></div></div>
    <div class="grid g2">
      <div class="card"><div class="card-head"><h3>Properties</h3>${isRealtor() ? '<button class="btn sm" id="addP">+ Add property</button>' : ''}</div>
        ${c.properties.length ? `<div class="table-wrap"><table><tr><th>Property</th><th>Owner</th><th class="r">Rent</th><th class="r">Occupied</th><th class="r">Cash flow</th>${isRealtor() ? '<th></th>' : ''}</tr>
        ${c.properties.map((p) => `<tr><td><a href="#/properties/${p.id}"><b>${esc(p.name)}</b></a><div class="small muted">${esc(p.address)}, ${esc(p.city)}</div></td>
          <td>${esc(p.investor_name || '—')}</td><td class="r">${usd(p.statement.scheduled_rent)}</td><td class="r">${p.statement.occupied}/${p.statement.units}</td>
          <td class="r ${signClass(p.statement.cash_flow)}">${money(p.statement.cash_flow, p.statement.scheduled_rent)}</td>
          ${isRealtor() ? `<td class="r"><button class="btn ghost sm" data-rm="${p.id}">Remove</button></td>` : ''}</tr>`).join('')}</table></div>`
          : empty('⌂', 'No properties in this community yet.')}</div>
      <div class="card card-pad"><h3>HOA / association</h3>
        ${c.hoa_name || c.hoa_fee ? `<div class="kv" style="margin-top:12px;grid-template-columns:1fr 1fr">
            <div><span>Association</span><b>${esc(c.hoa_name || '—')}</b></div>
            <div><span>Dues per property</span><b>${c.hoa_fee ? `${usd(c.hoa_fee)} ${esc(c.hoa_fee_frequency)}` : '—'}</b></div>
            <div><span>Contact</span><b>${esc(c.hoa_contact || '—')}</b></div>
            <div><span>Phone / email</span><b>${[c.hoa_phone, c.hoa_email].filter(Boolean).map(esc).join('<br>') || '—'}</b></div></div>`
          : '<p class="muted">No HOA on file.</p>'}
        ${lines(c.amenities).length ? `<h3 style="margin-top:16px">Amenities</h3><ul class="muted" style="padding-left:18px;margin:6px 0 0">${lines(c.amenities).map((a) => `<li>${esc(a)}</li>`).join('')}</ul>` : ''}
        ${c.rules ? `<h3 style="margin-top:16px">Rules & restrictions</h3><p class="muted" style="margin:6px 0 0;white-space:pre-line">${esc(c.rules)}</p>` : ''}</div></div>
    <div id="docs" style="margin-top:16px"></div>`;
  const again = () => renderDetail(page, id);
  await docsCard(page.querySelector('#docs'), { community_id: c.id }, { title: 'Community documents', canUpload: isRealtor() });
  page.querySelector('#edit')?.addEventListener('click', () => communityModal(c, again));
  page.querySelector('#del')?.addEventListener('click', async () => {
    if (await confirmBox(`Delete ${c.name}? Its properties stay; they just leave the community.`, 'Delete community')) {
      await del(`/communities/${c.id}`); location.hash = '#/communities';
    }
  });
  page.querySelectorAll('[data-rm]').forEach((b) => (b.onclick = async () => { await patch(`/properties/${b.dataset.rm}`, { community_id: null }); toast('Removed'); again(); }));
  page.querySelector('#addP')?.addEventListener('click', async () => {
    const props = (await get('/properties')).filter((p) => p.community_id !== c.id);
    if (!props.length) { toast('Every property is already in this community'); return; }
    modal({ title: `Add a property to ${c.name}`,
      body: field('Property', sel('pid', props.map((p) => [p.id, `${p.name}${p.community_name ? ' (now in ' + p.community_name + ')' : ''}`]), props[0].id)),
      submitLabel: 'Add',
      onSubmit: async (f, close) => { await patch(`/properties/${f.pid.value}`, { community_id: c.id }); close(); toast('Added'); again(); } });
  });
}
