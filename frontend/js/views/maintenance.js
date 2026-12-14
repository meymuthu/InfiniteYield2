import { get, patch, post } from '../api.js';
import { ago, badge, empty, esc, field, fmtDate, formData, inp, modal, sel, state, title, toast, usd } from '../ui.js';
import { refresh } from '../app.js';

const CATS = ['plumbing', 'electrical', 'hvac', 'appliance', 'pest', 'roof', 'exterior', 'safety', 'locks_keys', 'flooring', 'general'];
const PRI = [['low', 'Low'], ['normal', 'Normal'], ['high', 'High: affects daily living'], ['emergency', 'Emergency: water, gas, no heat, safety']];
const COLS = [['open', 'New'], ['active', 'Scheduled / in progress'], ['on_hold', 'On hold'], ['done', 'Closed']];
const colOf = (s) => (s === 'open' ? 'open' : ['scheduled', 'in_progress'].includes(s) ? 'active' : s === 'on_hold' ? 'on_hold' : 'done');

export async function newRequestModal(property) {
  const renter = state.user.role === 'renter';
  const props = renter ? [] : property ? [property] : await get('/properties');
  const unitOpts = (p) => [['', 'Whole property / common area'], ...(p?.units || []).map((u) => [u.id, u.name])];
  modal({
    title: 'New maintenance request', wide: true,
    body: `<div class="form-grid">
      ${renter ? '' : field('Property', sel('property_id', props.map((p) => [p.id, p.name]), property?.id || props[0]?.id)) + field('Unit', sel('unit_id', unitOpts(property || props[0]), ''))}
      ${field('What needs fixing?', inp('title', '', 'required placeholder="Kitchen faucet is leaking"'), 'full')}
      ${field('Category', sel('category', CATS.map((c) => [c, title(c)]), 'general'))}${field('Priority', sel('priority', PRI, 'normal'))}
      ${field('Details', '<textarea name="description" placeholder="When did it start? Where exactly? Anything you already tried?"></textarea>', 'full')}
      <label class="check full"><input type="checkbox" name="entry_permitted" checked> OK to enter if no one is home</label></div>
      <p class="small muted">For fire, gas leaks or flooding, call 911 or your utility first, then submit here.</p>`,
    submitLabel: 'Submit request',
    onOpen: (f) => { if (f.property_id) f.property_id.onchange = () => { f.unit_id.innerHTML = unitOpts(props.find((p) => p.id === +f.property_id.value)).map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join(''); }; },
    onSubmit: async (f, close) => {
      const d = formData(f);
      d.entry_permitted = d.entry_permitted ? 1 : 0;
      if (d.property_id) d.property_id = +d.property_id;
      d.unit_id = d.unit_id ? +d.unit_id : null;
      const m = await post('/maintenance', d);
      close(); toast('Request submitted'); location.hash = `#/maintenance/${m.id}`;
    },
  });
}

const priBadge = (p) => (p === 'normal' || p === 'low' ? `<span class="badge">${title(p)}</span>` : badge(p));

export function maintTable(list, showProperty = true) {
  if (!list.length) return empty('⚒', 'No maintenance requests.');
  const showCost = state.user.role !== 'renter';
  return `<div class="table-wrap"><table><tr><th>#</th><th>Request</th>${showProperty ? '<th>Property · unit</th>' : ''}<th>Priority</th><th>Status</th><th>Vendor</th>${showCost ? '<th class="r">Cost</th>' : ''}<th>Updated</th></tr>
    ${list.map((m) => `<tr class="click" onclick="location.hash='#/maintenance/${m.id}'"><td class="muted">${m.id}</td><td><b>${esc(m.title)}</b><div class="small muted">${esc(title(m.category))} · by ${esc(m.requested_by_name)}</div></td>
      ${showProperty ? `<td>${esc(m.property_name)}${m.unit_name ? ' · ' + esc(m.unit_name) : ''}</td>` : ''}<td>${priBadge(m.priority)}</td><td>${badge(m.status)}</td><td>${esc(m.vendor || '—')}</td>
      ${showCost ? `<td class="r">${m.actual_cost != null ? usd(m.actual_cost) : m.estimated_cost != null ? `<span class="muted">~${usd(m.estimated_cost)}</span>` : '—'}</td>` : ''}<td class="small muted">${ago(m.updated_at)}</td></tr>`).join('')}</table></div>`;
}

export async function renderList(page, view = 'board') {
  const all = await get('/maintenance');
  const renter = state.user.role === 'renter';
  const props = [...new Map(all.map((m) => [m.property_id, m.property_name])).entries()];
  const f = renderList.filter || (renderList.filter = { property: '', priority: '' });
  const list = all.filter((m) => (!f.property || m.property_id === +f.property) && (!f.priority || m.priority === f.priority));
  const openCount = all.filter((m) => !['completed', 'cancelled'].includes(m.status)).length;
  page.innerHTML = `<div class="page-head"><div><h1>Maintenance</h1><p>${openCount} open · ${all.filter((m) => ['high', 'emergency'].includes(m.priority) && !['completed', 'cancelled'].includes(m.status)).length} urgent</p></div>
      <div class="row"><div class="seg" role="group" aria-label="View"><button data-v="board" class="${view === 'board' ? 'on' : ''}">Board</button><button data-v="list" class="${view === 'list' ? 'on' : ''}">List</button></div>
      <button class="btn primary" id="newReq">+ New request</button></div></div>
    ${renter ? '' : `<div class="row" style="margin-bottom:14px"><select id="fp" style="width:auto"><option value="">All properties</option>${props.map(([id, n]) => `<option value="${id}" ${+f.property === id ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>
      <select id="fpr" style="width:auto"><option value="">Any priority</option>${['emergency', 'high', 'normal', 'low'].map((p) => `<option value="${p}" ${f.priority === p ? 'selected' : ''}>${title(p)}</option>`).join('')}</select></div>`}
    ${view === 'list' ? `<div class="card">${maintTable(list)}</div>` : `<div class="kanban">${COLS.map(([k, l]) => {
      const items = list.filter((m) => colOf(m.status) === k);
      return `<div class="col"><h4>${l}<span>${items.length}</span></h4>${items.map((m) => `<div class="ticket" onclick="location.hash='#/maintenance/${m.id}'">
        <div class="row" style="margin-bottom:6px">${priBadge(m.priority)}<span class="spacer"></span><span class="small muted">#${m.id}</span></div>
        <div class="t">${esc(m.title)}</div><div class="small muted">${esc(m.property_name)}${m.unit_name ? ' · ' + esc(m.unit_name) : ''}</div>
        <div class="row small muted" style="margin-top:8px">${badge(m.status)}<span class="spacer"></span>${m.comment_count ? `💬 ${m.comment_count}` : ''} ${ago(m.updated_at)}</div></div>`).join('') || '<div class="small muted" style="padding:6px">Nothing here</div>'}</div>`;
    }).join('')}</div>`}`;
  page.querySelectorAll('[data-v]').forEach((b) => (b.onclick = () => renderList(page, b.dataset.v)));
  page.querySelector('#newReq').onclick = () => newRequestModal();
  page.querySelector('#fp')?.addEventListener('change', (e) => { f.property = e.target.value; renderList(page, view); });
  page.querySelector('#fpr')?.addEventListener('change', (e) => { f.priority = e.target.value; renderList(page, view); });
}

export async function renderDetail(page, id) {
  const m = await get(`/maintenance/${id}`);
  const role = state.user.role;
  const closed = ['completed', 'cancelled'].includes(m.status);
  page.innerHTML = `<div class="page-head"><div><div class="small muted"><a href="#/maintenance">Maintenance</a> / #${m.id}</div>
      <div class="row"><h1>${esc(m.title)}</h1>${priBadge(m.priority)}${badge(m.status)}</div>
      <p>${esc(m.property_name)}${m.unit_name ? ' · ' + esc(m.unit_name) : ''} · ${esc(title(m.category))} · opened ${fmtDate(m.created_at)} by ${esc(m.requested_by_name)}</p></div>
      ${role === 'renter' && !closed ? '<button class="btn danger" id="cancel">Cancel request</button>' : ''}</div>
    <div class="detail-grid">
      <div class="stack"><div class="card card-pad"><h3>Details</h3><p style="white-space:pre-wrap;margin:8px 0 0">${esc(m.description || 'No details given.')}</p>
        <div class="small muted" style="margin-top:10px">${m.entry_permitted ? '✓ Permission to enter granted' : '✕ Contact renter before entering'}</div></div>
        <div class="card"><div class="card-head"><h3>Updates</h3><span class="small muted">${m.comments.length} messages</span></div>
          <div class="card-pad" style="padding-top:6px">${m.comments.map((c) => c.body.startsWith('Status changed') ? `<div class="comment sys">${esc(c.author)}: ${esc(c.body)} · ${ago(c.created_at)}</div>`
            : `<div class="comment"><div class="row"><span class="who">${esc(c.author)}</span><span class="badge">${c.author_role}</span><span class="spacer"></span><span class="small muted">${ago(c.created_at)}</span></div>
              <div style="margin-top:4px;white-space:pre-wrap">${esc(c.body)}</div></div>`).join('') || '<div class="muted small">No updates yet.</div>'}
          <form id="cf" class="row" style="margin-top:12px;align-items:flex-end"><textarea name="body" placeholder="Write an update or question…" style="flex:1;min-height:60px" required></textarea><button class="btn primary">Send</button></form></div></div></div>
      <div class="card card-pad">${role === 'realtor' ? `<h3 style="margin-bottom:12px">Work order</h3><form id="wf" class="stack" style="gap:10px">
          ${field('Status', sel('status', ['open', 'scheduled', 'in_progress', 'on_hold', 'completed', 'cancelled'], m.status))}
          ${field('Priority', sel('priority', PRI.map(([v]) => [v, title(v)]), m.priority))}
          ${field('Vendor', inp('vendor', m.vendor, 'placeholder="Who is doing the work?"'))}
          ${field('Scheduled for', inp('scheduled_for', m.scheduled_for, 'type="date"'))}
          ${field('Estimated cost', inp('estimated_cost', m.estimated_cost, 'type="number" step="any"'))}
          ${field('Actual cost', inp('actual_cost', m.actual_cost, 'type="number" step="any"'))}
          <div class="small muted">Completing with an actual cost logs a one-time expense on the property.</div>
          <button class="btn primary">Update work order</button></form>`
        : `<h3>Status</h3><div class="stack" style="gap:8px;margin-top:10px">
          <div class="row"><span class="muted">Status</span><span class="spacer"></span>${badge(m.status)}</div>
          <div class="row"><span class="muted">Vendor</span><span class="spacer"></span>${esc(m.vendor || 'Not assigned yet')}</div>
          <div class="row"><span class="muted">Scheduled</span><span class="spacer"></span>${m.scheduled_for ? fmtDate(m.scheduled_for) : '—'}</div>
          ${role === 'investor' ? `<div class="row"><span class="muted">Estimate</span><span class="spacer"></span>${usd(m.estimated_cost)}</div><div class="row"><span class="muted">Actual</span><span class="spacer"></span>${usd(m.actual_cost)}</div>` : ''}
          ${m.completed_at ? `<div class="row"><span class="muted">Completed</span><span class="spacer"></span>${fmtDate(m.completed_at)}</div>` : ''}</div>`}</div></div>`;
  const again = () => renderDetail(page, id);
  page.querySelector('#cf').onsubmit = async (e) => {
    e.preventDefault();
    try { await post(`/maintenance/${id}/comments`, { body: e.target.body.value }); again(); } catch (err) { toast(err.message, true); }
  };
  page.querySelector('#wf')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = formData(e.target);
    Object.keys(d).forEach((k) => { if (d[k] === '') d[k] = null; });
    try { await patch(`/maintenance/${id}`, d); toast('Work order updated'); again(); } catch (err) { toast(err.message, true); }
  });
  page.querySelector('#cancel')?.addEventListener('click', () => modal({ title: 'Cancel request', body: '<p>Cancel this request? You can always submit a new one.</p>', submitLabel: 'Cancel request', cancelLabel: 'Keep it',
    onSubmit: async (_f, close) => { await patch(`/maintenance/${id}`, { status: 'cancelled' }); close(); again(); } }));
}
