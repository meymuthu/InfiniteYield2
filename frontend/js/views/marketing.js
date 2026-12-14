// Marketing: listings to investors (for sale) and potential renters (for rent), pushes, leads, inquiries.
import { del, get, patch, post } from '../api.js';
import { ago, badge, confirmBox, empty, esc, field, fmtDate, formData, inp, modal, money, pct, propGradient, sel, signClass, state, title, toast, usd, usd2 } from '../ui.js';

const STATUS = {
  draft: ['', 'Draft'], active: ['good', 'Active'], pending: ['warn', 'Pending'], closed: ['info', 'Closed'], withdrawn: ['', 'Withdrawn'],
};
const STATUS_HELP = {
  draft: 'Being prepared. Not visible to anyone yet.',
  active: 'On the market. Can be pushed; rental page is live.',
  pending: 'Under contract / application in review. Still visible.',
  closed: 'Sold or leased.',
  withdrawn: 'Taken off the market.',
};
const ICON = { good: '✓', warn: '•', info: '◷' };
export const statusBadge = (s) => {
  const [k, l] = STATUS[s] || ['', title(s)];
  return `<span class="badge ${k}">${ICON[k] ? `<span aria-hidden="true">${ICON[k]}</span>` : ''}${l}</span>`;
};
const audienceBadge = (a) => (a === 'investor' ? '<span class="badge info">◆ For sale · investors</span>' : '<span class="badge">☺ For rent · renters</span>');
const priceOf = (l) => (l.audience === 'investor' ? usd(l.asking_price) : `${usd(l.rent)}<span class="muted small">/mo</span>`);
const publicUrl = (l) => `${location.origin}/#/l/${l.public_token}`;
const lines = (s) => (s || '').split('\n').map((x) => x.trim()).filter(Boolean);

/* ------------------------------------------------------------------ list */
export async function renderList(page, tab = 'listings') {
  const filt = renderList.f || (renderList.f = { audience: '', status: 'open', q: '' });
  const [listings, leads] = await Promise.all([get('/listings'), get('/leads')]);
  const open = listings.filter((l) => ['active', 'pending'].includes(l.status));
  page.innerHTML = `<div class="page-head"><div><h1>Marketing</h1><p>List properties for sale to investors or units for rent, then push them to the right people.</p></div>
      <div class="row">${tab === 'leads' ? '<button class="btn primary" id="newLead">+ Add lead</button>' : '<button class="btn primary" id="newListing">+ New listing</button>'}</div></div>
    <div class="grid g4" style="margin-bottom:16px">
      <div class="card stat"><div class="label">Live listings</div><div class="value">${open.length}</div><div class="sub">${listings.filter((l) => l.status === 'draft').length} drafts</div></div>
      <div class="card stat"><div class="label">Pushed to</div><div class="value">${listings.reduce((s, l) => s + l.push_count, 0)}</div><div class="sub">investor entities & leads</div></div>
      <div class="card stat"><div class="label">Investor interest</div><div class="value">${listings.reduce((s, l) => s + l.interested_count, 0)}</div><div class="sub">marked "interested"</div></div>
      <div class="card stat"><div class="label">Renter inquiries</div><div class="value">${listings.reduce((s, l) => s + l.inquiry_count, 0)}</div><div class="sub">${leads.filter((l) => l.status === 'new').length} new leads</div></div></div>
    <div class="tabs">${[['listings', `Listings (${listings.length})`], ['leads', `Potential renters (${leads.length})`]].map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`).join('')}</div>
    <div id="body"></div>`;
  page.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => renderList(page, b.dataset.tab)));
  page.querySelector('#newListing')?.addEventListener('click', () => newListingModal());
  page.querySelector('#newLead')?.addEventListener('click', () => leadModal(null, () => renderList(page, 'leads')));
  const body = page.querySelector('#body');
  if (tab === 'leads') return leadsTable(body, leads, () => renderList(page, 'leads'));

  body.innerHTML = `<div class="row" style="margin-bottom:14px">
      <input id="q" placeholder="Search title or property" style="max-width:260px" value="${esc(filt.q)}">
      ${sel('fa', [['', 'All audiences'], ['investor', 'For sale · investors'], ['renter', 'For rent · renters']], filt.audience, 'id="fa" style="width:auto"')}
      ${sel('fs', [['open', 'Live (active + pending)'], ['', 'All statuses'], ...Object.entries(STATUS).map(([k, [, l]]) => [k, l])], filt.status, 'id="fs" style="width:auto"')}</div>
    <div class="card" id="tbl"></div>`;
  const draw = () => {
    const shown = listings.filter((l) => (!filt.audience || l.audience === filt.audience)
      && (filt.status === '' || (filt.status === 'open' ? ['active', 'pending'].includes(l.status) : l.status === filt.status))
      && (!filt.q || `${l.title} ${l.property_name} ${l.city}`.toLowerCase().includes(filt.q.toLowerCase())));
    body.querySelector('#tbl').innerHTML = shown.length ? `<div class="table-wrap"><table>
      <tr><th>Listing</th><th>Audience</th><th class="r">Price / rent</th><th>Status</th><th class="r">Pushed</th><th class="r">Interested</th><th class="r">Inquiries</th><th class="r">Views</th><th>Updated</th></tr>
      ${shown.map((l) => `<tr class="click" data-id="${l.id}"><td><div class="row" style="flex-wrap:nowrap;gap:12px"><div style="width:42px;height:42px;border-radius:8px;flex:none;background:${propGradient(l.property_id)}"></div>
          <div><b>${esc(l.title)}</b><div class="small muted">${esc(l.property_name)}${l.unit_name ? ' · ' + esc(l.unit_name) : ''} · ${esc(l.city)}, ${esc(l.state)}</div></div></div></td>
        <td>${audienceBadge(l.audience)}</td><td class="r">${priceOf(l)}</td><td>${statusBadge(l.status)}</td>
        <td class="r">${l.push_count}</td><td class="r">${l.audience === 'investor' ? l.interested_count : '—'}</td>
        <td class="r">${l.audience === 'renter' ? l.inquiry_count : '—'}</td><td class="r">${l.audience === 'renter' ? l.views : '—'}</td>
        <td class="small muted">${ago(l.updated_at)}</td></tr>`).join('')}</table></div>`
      : empty('📣', 'No listings match.', '<button class="btn primary" data-new>+ New listing</button>');
    body.querySelectorAll('[data-id]').forEach((r) => (r.onclick = () => (location.hash = `#/marketing/${r.dataset.id}`)));
    body.querySelector('[data-new]')?.addEventListener('click', () => newListingModal());
  };
  body.querySelector('#q').oninput = (e) => { filt.q = e.target.value; draw(); };
  body.querySelector('#fa').onchange = (e) => { filt.audience = e.target.value; draw(); };
  body.querySelector('#fs').onchange = (e) => { filt.status = e.target.value; draw(); };
  draw();
}

async function newListingModal(preset = {}) {
  const props = await get('/properties');
  const { form } = modal({
    title: 'New listing', wide: true,
    body: `<div class="form-grid">
      ${field('Who is this for?', sel('audience', [['investor', 'Investors: sell a property'], ['renter', 'Potential renters: lease a unit']], preset.audience || 'investor'), 'full')}
      ${field('Property', sel('property_id', props.map((p) => [p.id, `${p.name} · ${p.city}, ${p.state}${p.status === 'prospect' ? ' (prospect)' : ''}`]), preset.property_id || props[0]?.id))}
      <div id="unitWrap">${field('Unit', '<select name="unit_id"></select>')}</div>
      ${field('Title', inp('title', '', 'placeholder="Leave blank to generate one"'), 'full')}
      <div id="priceWrap">${field('Asking price', inp('asking_price', '', 'type="number" step="any"'))}</div>
      <div id="rentWrap" class="form-grid" style="grid-column:1/-1">${field('Monthly rent', inp('rent', '', 'type="number" step="any"'))}${field('Deposit', inp('deposit', '', 'type="number" step="any"'))}
        ${field('Available from', inp('available_date', new Date().toISOString().slice(0, 10), 'type="date"'))}</div>
      ${field('Description', '<textarea name="description" placeholder="What makes it a good buy / a great home?"></textarea>', 'full')}
      ${field('Highlights (one per line)', '<textarea name="highlights" style="min-height:64px" placeholder="New roof 2022&#10;Below-market rents"></textarea>', 'full')}
      ${field('Start as', sel('status', [['draft', 'Draft: keep private for now'], ['active', 'Active: ready to push']], 'draft'))}</div>`,
    submitLabel: 'Create listing',
    onSubmit: async (f, close) => {
      const d = formData(f);
      Object.keys(d).forEach((k) => { if (d[k] === '' || d[k] === null) delete d[k]; });
      d.property_id = +d.property_id;
      if (d.audience === 'renter') d.unit_id = +d.unit_id; else { delete d.unit_id; delete d.rent; delete d.deposit; delete d.available_date; }
      const l = await post('/listings', d);
      close(); toast('Listing created'); location.hash = `#/marketing/${l.id}`;
    },
  });
  const sync = () => {
    const renter = form.audience.value === 'renter';
    const p = props.find((x) => x.id === +form.property_id.value);
    form.querySelector('#unitWrap').hidden = !renter;
    form.querySelector('#rentWrap').hidden = !renter;
    form.querySelector('#priceWrap').hidden = renter;
    const units = p?.units || [];
    form.unit_id.innerHTML = units.map((u) => `<option value="${u.id}">${esc(u.name)} · ${u.beds} bd / ${u.baths} ba${u.lease ? ` · leased to ${esc(u.lease.renter_name)} until ${fmtDate(u.lease.end_date)}` : ' · vacant'}</option>`).join('');
    const vac = units.find((u) => !u.lease);
    if (vac) form.unit_id.value = vac.id;
    syncUnit();
    form.asking_price.placeholder = p?.current_value ? `${usd(p.current_value)} (current value)` : '';
  };
  const syncUnit = () => {
    const p = props.find((x) => x.id === +form.property_id.value);
    const u = p?.units.find((x) => x.id === +form.unit_id.value);
    form.rent.placeholder = u ? `${usd(u.market_rent)} market` : '';
    form.deposit.placeholder = form.rent.placeholder;
  };
  form.audience.onchange = sync;
  form.property_id.onchange = sync;
  form.unit_id.onchange = syncUnit;
  sync();
}

/* ------------------------------------------------------------------ leads (potential renters) */
const LEAD_ST = ['new', 'contacted', 'touring', 'applied', 'converted', 'lost'];
const leadBadge = (s) => `<span class="badge ${({ new: 'warn', touring: 'info', applied: 'info', converted: 'good' })[s] || ''}">${title(s)}</span>`;

function leadsTable(el, leads, again) {
  el.innerHTML = `<div class="card">${leads.length ? `<div class="table-wrap"><table>
    <tr><th>Name</th><th>Contact</th><th>Looking for</th><th>Move-in</th><th>Source</th><th class="r">Pushed</th><th class="r">Inquiries</th><th>Stage</th><th></th></tr>
    ${leads.map((l) => `<tr><td><b>${esc(l.name)}</b>${l.notes ? `<div class="small muted" style="max-width:260px">${esc(l.notes)}</div>` : ''}</td>
      <td class="small">${esc(l.email || '')}${l.phone ? `<div class="muted">${esc(l.phone)}</div>` : ''}</td>
      <td>${l.beds_wanted ? `${l.beds_wanted} bd` : 'Any'}${l.max_rent ? ` · up to ${usd(l.max_rent)}` : ''}</td>
      <td>${l.move_in ? fmtDate(l.move_in) : '—'}</td><td class="small muted">${esc(l.source || '')}</td>
      <td class="r">${l.pushes}</td><td class="r">${l.inquiries}</td>
      <td>${sel('st', LEAD_ST.map((s) => [s, title(s)]), l.status, `data-st="${l.id}" style="width:auto;padding:4px 8px"`)}</td>
      <td class="r" style="white-space:nowrap"><button class="btn ghost sm" data-edit="${l.id}">Edit</button><button class="btn ghost sm danger" data-del="${l.id}" aria-label="Delete ${esc(l.name)}">✕</button></td></tr>`).join('')}</table></div>`
    : empty('☺', 'No potential renters yet. Add leads, or share a rental listing\'s public page and inquiries will land here.')}</div>`;
  el.querySelectorAll('[data-st]').forEach((s) => (s.onchange = async () => { await patch(`/leads/${s.dataset.st}`, { status: s.value }); toast('Stage updated'); }));
  el.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => leadModal(leads.find((l) => l.id === +b.dataset.edit), again)));
  el.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { if (await confirmBox('Delete this lead and their push history?', 'Delete lead')) { await del(`/leads/${b.dataset.del}`); again(); } }));
}

function leadModal(l, done) {
  modal({
    title: l ? `Edit ${l.name}` : 'Add potential renter',
    body: `<div class="form-grid">${field('Name', inp('name', l?.name, 'required'))}${field('Source', inp('source', l?.source, 'placeholder="Zillow, referral, sign…"'))}
      ${field('Email', inp('email', l?.email, 'type="email"'))}${field('Phone', inp('phone', l?.phone))}
      ${field('Bedrooms wanted', inp('beds_wanted', l?.beds_wanted, 'type="number" step="any"'))}${field('Max rent / mo', inp('max_rent', l?.max_rent, 'type="number" step="any"'))}
      ${field('Move-in date', inp('move_in', l?.move_in, 'type="date"'))}${field('Stage', sel('status', LEAD_ST.map((s) => [s, title(s)]), l?.status || 'new'))}
      ${field('Notes', `<textarea name="notes">${esc(l?.notes || '')}</textarea>`, 'full')}</div>`,
    onSubmit: async (f, close) => {
      const d = formData(f);
      Object.keys(d).forEach((k) => { if (d[k] === '') d[k] = null; });
      if (l) await patch(`/leads/${l.id}`, d); else await post('/leads', d);
      close(); toast(l ? 'Saved' : 'Lead added'); done?.();
    },
  });
}

/* ------------------------------------------------------------------ detail (realtor) */
function snapshotHtml(l) {
  const s = l.snapshot;
  if (l.audience === 'renter') {
    const u = s.units[0] || {};
    return `<div class="kv" style="grid-template-columns:repeat(4,1fr)"><div><span>Rent</span><b>${usd(l.rent)}/mo</b></div><div><span>Deposit</span><b>${usd(l.deposit)}</b></div>
      <div><span>Beds / baths</span><b>${u.beds ?? '—'} / ${u.baths ?? '—'}</b></div><div><span>Available</span><b>${l.available_date ? fmtDate(l.available_date) : 'Now'}</b></div></div>`;
  }
  const rentBase = s.noi_basis === 'in-place' ? s.scheduled_rent : s.proforma_rent;
  return `<div class="metric-grid" style="border-top:0;grid-template-columns:repeat(4,1fr)">
      <div><span>Asking price</span><b>${usd(l.asking_price)}</b><small>${s.units.length} unit${s.units.length === 1 ? '' : 's'}</small></div>
      <div><span>Cap rate at ask</span><b>${pct(s.cap_rate_at_ask, 2)}</b><small>${s.noi_basis} NOI</small></div>
      <div><span>${state.mode === 'pct' ? 'NOI margin' : 'NOI / year'}</span><b>${state.mode === 'pct' ? pct(rentBase ? (s.noi_annual / 12 / rentBase) * 100 : null) : usd(s.noi_annual)}</b><small>${state.mode === 'pct' ? 'of gross rent' : usd(s.noi_annual / 12) + ' / month'}</small></div>
      <div><span>GRM at ask</span><b>${s.grm_at_ask ?? '—'}</b><small>${pct(s.occupancy_pct, 0)} occupied today</small></div>
      ${s.noi_basis === 'in-place' ? `<div style="grid-column:span 4"><span>Pro forma at market rents</span><b>${pct(s.proforma_cap_rate, 2)} cap</b><small>${usd(s.proforma_noi_annual)} NOI with every unit at market rent, 5% vacancy</small></div>` : ''}</div>
    <div class="table-wrap"><table><tr><th>Unit</th><th>Beds / baths</th><th class="r">Current rent</th><th class="r">Market rent</th></tr>
      ${s.units.map((u) => `<tr><td>${esc(u.name)}</td><td>${u.beds} / ${u.baths}</td><td class="r">${u.occupied ? usd(u.current_rent) : '<span class="muted">Vacant</span>'}</td><td class="r">${usd(u.market_rent)}</td></tr>`).join('')}</table></div>
    <div class="table-wrap"><table><tr><th>Pro forma expenses${s.expenses_assumed ? ' <span class="badge warn">• typical assumptions</span>' : ''}</th><th class="r">$ / month</th><th class="r">% of rent</th></tr>
      ${s.expense_lines.map((e) => `<tr><td>${esc(e.category)}</td><td class="r ${state.mode === 'usd' ? '' : 'muted'}">${usd(e.monthly)}</td><td class="r ${state.mode === 'pct' ? '' : 'muted'}">${pct(e.pct_of_rent)}</td></tr>`).join('')}</table></div>`;
}

const listingBody = (l) => `${l.description ? `<p style="white-space:pre-wrap;margin:0 0 12px">${esc(l.description)}</p>` : '<p class="muted">No description yet.</p>'}
  ${lines(l.highlights).length ? `<ul style="margin:0;padding-left:18px;line-height:1.8">${lines(l.highlights).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>` : ''}`;

export async function renderDetail(page, id) {
  if (state.user.role === 'investor') return renderOpportunity(page, id);
  const l = await get(`/listings/${id}`);
  const again = () => renderDetail(page, id);
  const isSale = l.audience === 'investor';
  const responded = l.pushes.filter((p) => p.response);
  page.innerHTML = `<div class="page-head"><div><div class="small muted"><a href="#/marketing">Marketing</a> / #${l.id}</div>
      <div class="row"><h1>${esc(l.title)}</h1>${statusBadge(l.status)}</div>
      <p>${audienceBadge(l.audience)} · <a href="#/properties/${l.property_id}">${esc(l.property_name)}</a>${l.unit_name ? ' · ' + esc(l.unit_name) : ''} · ${esc(l.address)}, ${esc(l.city)}, ${esc(l.state)}</p></div>
      <div class="row"><button class="btn" id="edit">Edit</button><button class="btn danger" id="del">Delete</button>
        <button class="btn primary" id="push" ${['closed', 'withdrawn'].includes(l.status) ? 'disabled title="Reopen the listing to push it"' : ''}>📣 Push to ${isSale ? 'investors' : 'renters'}</button></div></div>
    <div class="card card-pad" style="margin-bottom:16px"><div class="row"><b>Status</b>
      <div class="seg" role="group" aria-label="Listing status">${Object.entries(STATUS).map(([k, [, lab]]) => `<button data-status="${k}" class="${l.status === k ? 'on' : ''}">${lab}</button>`).join('')}</div>
      <span class="small muted">${STATUS_HELP[l.status]}</span><span class="spacer"></span>
      <span class="small muted">${l.published_at ? `Listed ${fmtDate(l.published_at)}` : 'Never published'}${l.closed_at ? ` · closed ${fmtDate(l.closed_at)}` : ''}</span></div></div>
    <div class="detail-grid">
      <div class="stack">
        <div class="card"><div class="prop-img" style="background:${propGradient(l.property_id)};height:110px;border-radius:10px 10px 0 0"><span class="type">${esc(title(l.property_type))}</span></div>
          <div class="card-pad"><div class="row" style="margin-bottom:10px"><h2>${priceOf(l)}</h2></div>${listingBody(l)}</div></div>
        <div class="card"><div class="card-head"><h3>${isSale ? 'What investors see: the numbers' : 'Unit details'}</h3></div>${isSale ? snapshotHtml(l) : `<div class="card-pad">${snapshotHtml(l)}</div>`}</div>
        ${!isSale ? `<div class="card"><div class="card-head"><h3>Inquiries</h3><span class="small muted">From the public listing page</span></div>
          ${l.inquiries.length ? l.inquiries.map((q) => `<div class="list-item"><div style="flex:1"><div class="row"><b>${esc(q.name)}</b><span class="small muted">${esc(q.email || '')} ${esc(q.phone || '')}</span><span class="spacer"></span><span class="small muted">${ago(q.created_at)}</span></div>
            ${q.message ? `<div style="margin-top:4px">${esc(q.message)}</div>` : ''}</div></div>`).join('') : empty('✉', 'No inquiries yet. Share the public page to collect them.')}</div>` : ''}
      </div>
      <div class="stack">
        ${!isSale ? `<div class="card card-pad"><h3>Public listing page</h3><p class="small muted" style="margin:6px 0 10px">Anyone with the link can view it while the listing is Active or Pending, and send an inquiry. ${l.views} views so far.</p>
          <input readonly value="${esc(publicUrl(l))}" id="pubUrl" style="font-size:12px"><div class="row" style="margin-top:8px"><button class="btn sm" id="copy">Copy link</button><a class="btn sm" href="${esc(publicUrl(l))}" target="_blank" rel="noopener">Open ↗</a></div></div>` : ''}
        <div class="card"><div class="card-head"><h3>Pushed to</h3><span class="small muted">${l.pushes.length} recipient${l.pushes.length === 1 ? '' : 's'}${isSale ? ` · ${responded.length} responded` : ''}</span></div>
          ${l.pushes.length ? l.pushes.map((p) => `<div class="list-item"><div style="flex:1">
              <div class="row"><b>${esc(p.investor_name || p.lead_name)}</b>${p.investor_kind ? `<span class="badge">${p.investor_kind === 'llc' ? 'LLC' : 'Individual'}</span>` : ''}<span class="spacer"></span>
                ${p.response === 'interested' ? '<span class="badge good">✓ Interested</span>' : p.response === 'pass' ? '<span class="badge">Passed</span>' : p.viewed_at ? '<span class="badge info">◷ Viewed</span>' : '<span class="badge warn">• Sent</span>'}</div>
              <div class="small muted">${esc(title(p.channel))} · ${ago(p.pushed_at)}${p.lead_email ? ' · ' + esc(p.lead_email) : ''}</div>
              ${p.response_note ? `<div style="margin-top:4px">“${esc(p.response_note)}”${p.responded_by_name ? ` <span class="small muted">— ${esc(p.responded_by_name)}</span>` : ''}</div>` : ''}</div></div>`).join('')
            : empty('📣', `Not pushed yet. Send it to ${isSale ? 'investors' : 'potential renters'}.`)}</div>
      </div></div>`;
  page.querySelector('#push').onclick = () => pushModal(l, again);
  page.querySelector('#edit').onclick = () => editModal(l, again);
  page.querySelector('#del').onclick = async () => { if (await confirmBox('Delete this listing, its push history and inquiries?', 'Delete listing')) { await del(`/listings/${l.id}`); location.hash = '#/marketing'; } };
  page.querySelector('#copy')?.addEventListener('click', async () => { try { await navigator.clipboard.writeText(publicUrl(l)); toast('Link copied'); } catch { page.querySelector('#pubUrl').select(); } });
  page.querySelectorAll('[data-status]').forEach((b) => (b.onclick = () => setStatus(l, b.dataset.status, again)));
}

async function setStatus(l, status, done) {
  if (status === l.status) return;
  if (status !== 'closed') { await patch(`/listings/${l.id}`, { status }); toast(`Marked ${STATUS[status][1].toLowerCase()}`); return done(); }
  // Closing: optionally record who bought / rented it.
  const isSale = l.audience === 'investor';
  const people = isSale ? await get('/investors') : await get('/leads');
  const interested = new Set(l.pushes.filter((p) => p.response === 'interested').map((p) => p.investor_id));
  modal({
    title: isSale ? 'Close: property sold' : 'Close: unit leased',
    body: `${field(isSale ? 'Buyer (optional)' : 'New renter (optional)', sel('who', [['', isSale ? 'Sold outside the platform' : 'Not from the lead list'],
        ...people.map((x) => [x.id, isSale ? `${x.name}${interested.has(x.id) ? ' (interested)' : ''}` : `${x.name} · ${title(x.status)}`])], ''))}
      <p class="small muted">${isSale ? 'Choosing a buyer assigns the property to that investor, so all its members get access.' : 'Choosing a lead marks them converted. Create their lease from Renters & leases.'}</p>`,
    submitLabel: 'Close listing',
    onSubmit: async (f, close) => {
      const body = { status: 'closed' };
      if (f.who.value) body[isSale ? 'buyer_investor_id' : 'lead_id'] = +f.who.value;
      await patch(`/listings/${l.id}`, body);
      close(); toast('Listing closed'); done();
    },
  });
}

function editModal(l, done) {
  const isSale = l.audience === 'investor';
  modal({
    title: 'Edit listing', wide: true,
    body: `<div class="form-grid">${field('Title', inp('title', l.title, 'required'), 'full')}
      ${isSale ? field('Asking price', inp('asking_price', l.asking_price, 'type="number" step="any"'))
        : field('Monthly rent', inp('rent', l.rent, 'type="number" step="any"')) + field('Deposit', inp('deposit', l.deposit, 'type="number" step="any"')) + field('Available from', inp('available_date', l.available_date, 'type="date"'))}
      ${field('Description', `<textarea name="description">${esc(l.description || '')}</textarea>`, 'full')}
      ${field('Highlights (one per line)', `<textarea name="highlights" style="min-height:64px">${esc(l.highlights || '')}</textarea>`, 'full')}</div>`,
    onSubmit: async (f, close) => {
      const d = formData(f);
      Object.keys(d).forEach((k) => { if (d[k] === '') d[k] = null; });
      await patch(`/listings/${l.id}`, d); close(); toast('Saved'); done();
    },
  });
}

async function pushModal(l, done) {
  const isSale = l.audience === 'investor';
  const pushed = new Map(l.pushes.map((p) => [isSale ? p.investor_id : p.lead_id, p]));
  let people = isSale ? await get('/investors') : await get('/leads');
  if (isSale) people = people.filter((i) => i.id !== l.owner_investor_id); // don't market a property to its owner
  const fits = (ld) => (!ld.max_rent || ld.max_rent >= l.rent) && (!ld.beds_wanted || !l.beds || ld.beds_wanted <= l.beds);
  const rowHtml = (x) => {
    const prev = pushed.get(x.id);
    const sub = isSale ? `${x.kind === 'llc' ? `LLC · ${x.members.length} users` : 'Individual'} · owns ${x.totals.properties} propert${x.totals.properties === 1 ? 'y' : 'ies'}`
      : `${[x.beds_wanted && `${x.beds_wanted} bd`, x.max_rent && `≤ ${usd(x.max_rent)}`, x.move_in && `move-in ${fmtDate(x.move_in)}`].filter(Boolean).join(' · ') || 'No criteria'} · ${title(x.status)}`;
    const good = !isSale && fits(x);
    return `<label class="list-item" style="cursor:pointer;padding:10px 4px;align-items:center"><input type="checkbox" name="r" value="${x.id}" style="width:auto" ${!prev && (isSale || good) ? 'checked' : ''}>
      <div style="flex:1"><b>${esc(x.name)}</b><div class="small muted">${esc(sub)}</div></div>
      ${!isSale ? (good ? '<span class="badge good">✓ Fits</span>' : '<span class="badge">Outside criteria</span>') : ''}
      ${prev ? `<span class="badge info">Sent ${ago(prev.pushed_at)}</span>` : ''}</label>`;
  };
  const { form } = modal({
    title: `Push “${l.title}”`, wide: true,
    body: `${l.status === 'draft' ? '<label class="check" style="margin-bottom:12px"><input type="checkbox" name="publish" checked> Publish the listing (set Active) and push</label>' : ''}
      <div class="row" style="margin-bottom:6px"><h3>${isSale ? 'Investors' : 'Potential renters'}</h3><span class="spacer"></span>
        <button type="button" class="btn ghost sm" id="all">Select all</button><button type="button" class="btn ghost sm" id="none">Clear</button></div>
      <div id="people" style="max-height:300px;overflow-y:auto;border:1px solid var(--border);border-radius:8px;padding:0 10px">
        ${people.length ? people.map(rowHtml).join('') : `<div class="empty small">No ${isSale ? 'investors' : 'leads'} yet.</div>`}</div>
      ${!isSale ? `<details style="margin-top:10px"><summary class="small" style="cursor:pointer">+ Add a new potential renter and include them</summary>
        <div class="form-grid" style="margin-top:10px">${field('Name', inp('n_name'))}${field('Email', inp('n_email', '', 'type="email"'))}${field('Phone', inp('n_phone'))}${field('Source', inp('n_source', '', 'placeholder="Walk-in, Zillow…"'))}</div></details>` : ''}
      <div class="form-grid" style="margin-top:14px">
        ${field('Send via', sel('channel', isSale ? [['app', 'In-app (Opportunities)'], ['email', 'In-app + email']] : [['email', 'Email'], ['sms', 'Text message'], ['email_sms', 'Email + text']], isSale ? 'app' : 'email'))}
        <div></div>${field('Personal note (optional)', `<textarea name="message" style="min-height:64px" placeholder="${isSale ? 'Fits your buy box: 6%+ cap, cash-flowing from day one.' : 'Thought this might be a fit. Happy to set up a showing.'}"></textarea>`, 'full')}</div>
      <p class="small muted">${isSale ? 'Every user of each selected investor sees it under Opportunities and can reply Interested or Pass.' : 'Each lead gets the public listing link. Demo mode records the send; connect an email/SMS provider to deliver it.'}</p>`,
    submitLabel: 'Push listing',
    onSubmit: async (f, close) => {
      const ids = [...f.querySelectorAll('[name=r]:checked')].map((c) => +c.value);
      if (!isSale && f.n_name.value.trim()) {
        const lead = await post('/leads', { name: f.n_name.value.trim(), email: f.n_email.value.trim() || null, phone: f.n_phone.value.trim() || null, source: f.n_source.value.trim() || null, beds_wanted: l.beds, max_rent: l.rent });
        ids.push(lead.id);
      }
      const r = await post(`/listings/${l.id}/push`, { [isSale ? 'investor_ids' : 'lead_ids']: ids, channel: f.channel.value, message: f.message.value.trim() || null, publish: !!f.publish?.checked });
      close();
      toast(`Pushed to ${r.sent} new recipient${r.sent === 1 ? '' : 's'}${r.resent ? `, re-sent to ${r.resent}` : ''}`);
      done();
    },
  });
  form.querySelector('#all').onclick = () => form.querySelectorAll('[name=r]').forEach((c) => (c.checked = true));
  form.querySelector('#none').onclick = () => form.querySelectorAll('[name=r]').forEach((c) => (c.checked = false));
}

/* ------------------------------------------------------------------ investor: opportunities */
export async function renderOpportunities(page) {
  const list = await get('/opportunities');
  page.innerHTML = `<div class="page-head"><div><h1>Opportunities</h1><p>Properties your realtor has sent to you for purchase.</p></div></div>
    ${list.length ? `<div class="grid g3">${list.map((o) => `<div class="card prop-card" data-id="${o.id}" tabindex="0">
      <div class="prop-img" style="background:${propGradient(o.property_id)}"><span class="type">${esc(title(o.property_type))}</span><span class="st">${statusBadge(o.status)}</span></div>
      <div class="prop-body"><div><h3>${esc(o.title)}</h3><div class="small muted">${esc(o.city)}, ${esc(o.state)} · for ${esc(o.investor_name)}</div></div>
        <div class="kv"><div><span>Asking</span><b>${usd(o.asking_price)}</b></div><div><span>Cap rate</span><b>${pct(o.cap_rate_at_ask, 2)}</b></div><div><span>Units</span><b>${o.units}</b></div></div>
        <div class="row small"><span class="muted">Sent ${ago(o.pushed_at)}</span><span class="spacer"></span>
          ${o.response === 'interested' ? '<span class="badge good">✓ Interested</span>' : o.response === 'pass' ? '<span class="badge">Passed</span>' : o.viewed_at ? '<span class="badge info">◷ Viewed</span>' : '<span class="badge warn">• New</span>'}</div></div></div>`).join('')}</div>`
      : `<div class="card">${empty('📣', 'Nothing yet. When your realtor sends you a property, it shows up here.')}</div>`}`;
  page.querySelectorAll('[data-id]').forEach((c) => (c.onclick = () => (location.hash = `#/opportunities/${c.dataset.id}`)));
}

export async function renderOpportunity(page, id) {
  const l = await get(`/listings/${id}`);
  const r = l.my_response || {};
  page.innerHTML = `<div class="page-head"><div><div class="small muted"><a href="#/opportunities">Opportunities</a> /</div>
      <div class="row"><h1>${esc(l.title)}</h1>${statusBadge(l.status)}</div><p>${esc(l.address)}, ${esc(l.city)}, ${esc(l.state)} ${esc(l.zip || '')} · ${esc(title(l.property_type))}${l.year_built ? ` · built ${l.year_built}` : ''}</p></div>
      <a class="btn" href="#/analyzer">◎ Run my own numbers</a></div>
    <div class="detail-grid"><div class="stack">
      <div class="card"><div class="prop-img" style="background:${propGradient(l.property_id)};height:120px;border-radius:10px 10px 0 0"><span class="type">${esc(title(l.property_type))}</span></div>
        <div class="card-pad"><h2 style="margin-bottom:10px">${usd(l.asking_price)}</h2>${listingBody(l)}
        ${r.message ? `<div class="card-pad" style="background:var(--brand-soft);border-radius:8px;margin-top:14px"><b>Note from your realtor</b><div style="margin-top:4px">${esc(r.message)}</div></div>` : ''}</div></div>
      <div class="card"><div class="card-head"><h3>The numbers</h3><span class="small muted">${l.snapshot.noi_basis === 'pro forma' ? 'Pro forma at market rents' : 'Based on current leases'}</span></div>${snapshotHtml(l)}</div></div>
      <div class="card card-pad"><h3>Your response</h3>
        ${r.response ? `<p style="margin:8px 0">${r.response === 'interested' ? '<span class="badge good">✓ You are interested</span>' : '<span class="badge">You passed</span>'} <span class="small muted">${ago(r.responded_at)}</span></p>${r.response_note ? `<p class="muted">“${esc(r.response_note)}”</p>` : ''}` : '<p class="muted small" style="margin:8px 0">Let your realtor know if you want to pursue it. They see your reply and note.</p>'}
        ${['active', 'pending'].includes(l.status) ? `<form id="rf" class="stack" style="gap:10px"><textarea name="note" placeholder="Questions, offer range, when you can tour…">${esc(r.response_note || '')}</textarea>
          <div class="row"><button class="btn primary" name="resp" value="interested">✓ I'm interested</button><button class="btn" name="resp" value="pass">Pass</button></div></form>`
          : `<p class="small muted">This listing is ${STATUS[l.status][1].toLowerCase()}.</p>`}</div></div>`;
  const f = page.querySelector('#rf');
  f?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await post(`/opportunities/${id}/respond`, { response: e.submitter.value, note: f.note.value.trim() || null });
      toast(e.submitter.value === 'interested' ? 'Your realtor has been told you are interested' : 'Marked as pass');
      renderOpportunity(page, id);
    } catch (err) { toast(err.message, true); }
  });
}

/* ------------------------------------------------------------------ public rental page (no login) */
export async function renderPublic(root, token) {
  let l;
  try { l = await fetch(`/api/public/listings/${encodeURIComponent(token)}`).then(async (r) => { if (!r.ok) throw new Error((await r.json()).detail); return r.json(); }); }
  catch (e) { root.innerHTML = `<div class="content" style="margin:60px auto">${empty('⌂', e.message || 'Listing not found')}</div>`; return; }
  root.innerHTML = `<div style="background:var(--surface);border-bottom:1px solid var(--border)"><div class="content" style="margin:0 auto;padding-top:14px;padding-bottom:14px">
      <div class="logo" style="color:var(--text);padding:0"><div class="logo-mark" style="color:#fff">∞</div>InfiniteYield <span class="muted small" style="font-weight:500">· Rentals</span></div></div></div>
    <div class="content" style="margin:0 auto">
      <div class="prop-img" style="background:${propGradient(l.id)};height:220px;border-radius:14px;padding:22px"><span class="type">${esc(title(l.property_type))}</span>${l.status === 'pending' ? '<span class="st"><span class="badge warn">• Application pending</span></span>' : ''}</div>
      <div class="detail-grid" style="margin-top:20px"><div class="stack">
        <div><h1>${esc(l.title)}</h1><p class="muted" style="margin:6px 0 0">${esc(l.address)}${l.unit_name ? ', Unit ' + esc(l.unit_name) : ''} · ${esc(l.city)}, ${esc(l.state)} ${esc(l.zip || '')}</p></div>
        <div class="card"><div class="kv card-pad" style="grid-template-columns:repeat(5,1fr)"><div><span>Rent</span><b>${usd(l.rent)}/mo</b></div><div><span>Deposit</span><b>${usd(l.deposit)}</b></div>
          <div><span>Bedrooms</span><b>${l.beds ?? '—'}</b></div><div><span>Bathrooms</span><b>${l.baths ?? '—'}</b></div><div><span>Available</span><b>${l.available_date ? fmtDate(l.available_date) : 'Now'}</b></div></div></div>
        <div class="card card-pad"><h3 style="margin-bottom:10px">About this home</h3>${listingBody(l)}</div></div>
      <form class="card card-pad stack" id="inq" style="gap:10px"><h3>Interested? Ask a question or book a showing</h3>
        ${field('Your name', inp('name', '', 'required'))}${field('Email', inp('email', '', 'type="email"'))}${field('Phone', inp('phone'))}
        ${field('Message', '<textarea name="message" placeholder="When can I see it? Are pets OK?"></textarea>')}
        <button class="btn primary" style="justify-content:center">Send inquiry</button><p class="small muted" style="margin:0">We reply within one business day.</p></form></div></div>`;
  root.querySelector('#inq').onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    if (!d.email && !d.phone) { toast('Leave an email or phone so we can reply', true); return; }
    const r = await fetch(`/api/public/listings/${encodeURIComponent(token)}/inquire`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
    if (!r.ok) { toast((await r.json()).detail || 'Could not send', true); return; }
    e.target.outerHTML = `<div class="card card-pad"><h3>Thanks, ${esc(d.name.split(' ')[0])}!</h3><p class="muted">Your inquiry was sent. We'll be in touch soon.</p></div>`;
  };
}
