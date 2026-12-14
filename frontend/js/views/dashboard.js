import { get, post } from '../api.js';
import { ago, badge, barChart, empty, esc, field, fmtDate, formData, inp, modal, money, pct, sel, signClass, state, toast, usd, usd2 } from '../ui.js';
import { payModal } from './bills.js';
import { newRequestModal } from './maintenance.js';
import { refresh } from '../app.js';

const stat = (label, value, sub = '', cls = '') =>
  `<div class="card stat"><div class="label">${label}</div><div class="value ${cls}">${value}</div><div class="sub">${sub}</div></div>`;

function announcements(d) {
  const canPost = state.user.role === 'realtor';
  return `<div class="card"><div class="card-head"><h3>Announcements</h3>${canPost ? '<button class="btn sm" id="annBtn">+ Post</button>' : ''}</div>
    ${d.announcements.length ? d.announcements.map((a) => `<div class="list-item"><div style="flex:1"><div class="row"><b>${esc(a.title)}</b>
      <span class="badge">${esc(a.property_name || 'All properties')}</span><span class="spacer"></span><span class="small muted">${ago(a.created_at)}</span></div>
      <div class="muted" style="margin-top:4px">${esc(a.body)}</div></div></div>`).join('') : empty('✉', 'No announcements yet')}</div>`;
}

async function postAnnouncement() {
  const props = await get('/properties');
  modal({
    title: 'Post an announcement',
    body: `<div class="stack" style="gap:12px">${field('Send to', sel('property_id', [['', 'All properties'], ...props.map((p) => [p.id, p.name])], ''))}
      ${field('Title', inp('title', '', 'required'))}${field('Message', '<textarea name="body" required></textarea>')}</div>`,
    submitLabel: 'Post',
    onSubmit: async (f, close) => { await post('/announcements', formData(f)); close(); toast('Posted'); refresh(); },
  });
}

export async function render(el) {
  const d = await get('/dashboard');
  if (d.role === 'renter') return renderRenter(el, d);
  const u = state.user;
  const rent = d.scheduled_rent;
  el.innerHTML = `<div class="page-head"><div><h1>Good ${new Date().getHours() < 12 ? 'morning' : 'afternoon'}, ${esc(u.name.split(' ')[0])}</h1>
      <p>${d.role === 'realtor' ? 'Everything across your managed portfolio.' : 'Your ownership across every entity.'}</p></div>
      <div class="row">${d.role === 'realtor' ? '<a class="btn" href="#/analyzer">◎ Analyze a deal</a><a class="btn primary" href="#/properties">⌂ Properties</a>' : '<a class="btn primary" href="#/analyzer">◎ Analyze a deal</a>'}</div></div>
    <div class="grid g4">
      ${stat('Portfolio value', usd(d.portfolio_value), `${usd(d.equity)} equity`)}
      ${stat('Monthly cash flow', money(d.cash_flow, rent), `NOI ${money(d.noi, rent)} · ${state.mode === 'pct' ? 'of ' + usd(rent) + ' rent' : 'after debt service'}`, signClass(d.cash_flow))}
      ${stat('Occupancy', pct(d.units ? (d.occupied / d.units) * 100 : 0, 0), `${d.occupied} of ${d.units} units · ${d.properties} properties`)}
      ${stat('Outstanding rent', usd(d.outstanding), d.overdue ? `<span class="neg">${usd(d.overdue)} overdue</span>` : 'Nothing overdue')}
    </div>
    ${d.entities ? `<div class="card" style="margin-top:16px"><div class="card-head"><h3>My ownership</h3></div><div class="table-wrap"><table>
      <tr><th>Entity</th><th>Type</th><th class="r">Members</th><th class="r">My share</th><th class="r">Entity cash flow / mo</th><th class="r">My cash flow / mo</th></tr>
      ${d.entities.map((e) => `<tr class="click" onclick="location.hash='#/investors/${e.id}'"><td><b>${esc(e.name)}</b></td><td>${e.kind === 'llc' ? 'LLC' : 'Individual'}</td>
        <td class="r">${e.members}</td><td class="r">${pct(e.ownership_pct, 0)}</td><td class="r ${signClass(e.monthly_cash_flow)}">${usd(e.monthly_cash_flow)}</td>
        <td class="r ${signClass(e.my_share)}"><b>${usd(e.my_share)}</b></td></tr>`).join('')}</table></div></div>` : ''}
    <div class="grid g2" style="margin-top:16px">
      <div class="card card-pad"><div class="row" style="margin-bottom:8px"><h3>Rent collections</h3><span class="spacer"></span><span class="small muted">Last 6 months</span></div><div id="collChart"></div></div>
      <div class="card card-pad"><div class="row" style="margin-bottom:8px"><h3>Cash flow by property</h3><span class="spacer"></span><span class="small muted">${state.mode === 'pct' ? '% of rent' : '$ / month'}</span></div><div id="cfChart"></div></div>
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card"><div class="card-head"><h3>Needs attention</h3></div>
        <div class="list-item"><span class="badge ${d.urgent_maintenance ? 'bad' : 'good'}">${d.urgent_maintenance ? '!' : '✓'} ${d.urgent_maintenance} urgent</span>
          <div style="flex:1"><b>${d.open_maintenance} open work orders</b><div class="small muted">High & emergency priority shown as urgent</div></div><a href="#/maintenance" class="btn sm">Open</a></div>
        <div class="list-item"><span class="badge ${d.overdue ? 'bad' : 'good'}">${d.overdue ? '!' : '✓'} ${usd(d.overdue)}</span>
          <div style="flex:1"><b>Overdue balances</b><div class="small muted">${usd(d.collected_this_month)} of ${usd(d.billed_this_month)} collected this month</div></div><a href="#/bills" class="btn sm">Review</a></div>
        ${d.expiring_leases.length ? d.expiring_leases.map((l) => `<div class="list-item"><span class="badge warn">• ${fmtDate(l.end_date)}</span>
          <div style="flex:1"><b>Lease ending: ${esc(l.renter)}</b><div class="small muted">${esc(l.property)} · ${esc(l.unit)} · ${usd(l.rent)}/mo</div></div><a class="btn sm" href="#/renters">Renew</a></div>`).join('')
          : '<div class="list-item muted small">No leases end in the next 90 days.</div>'}
      </div>
      ${announcements(d)}
    </div>`;

  barChart(el.querySelector('#collChart'), {
    labels: d.collections.map((c) => new Date(c.month + '-02').toLocaleDateString('en-US', { month: 'short' })),
    series: [{ name: 'Billed', color: 'var(--series-1)', values: d.collections.map((c) => c.billed) },
             { name: 'Collected', color: 'var(--series-2)', values: d.collections.map((c) => c.collected) }],
  });
  const byProp = d.by_property;
  if (state.mode === 'pct') {
    barChart(el.querySelector('#cfChart'), {
      labels: byProp.map((p) => p.name.split(' ')[0]),
      series: [{ name: 'Cash flow % of rent', color: 'var(--series-1)', values: byProp.map((p) => (p.scheduled_rent ? (p.cash_flow / p.scheduled_rent) * 100 : 0)) }],
      format: (v) => pct(v), axis: (v) => `${v}%`,
    });
  } else {
    barChart(el.querySelector('#cfChart'), {
      labels: byProp.map((p) => p.name.split(' ')[0]),
      series: [{ name: 'Cash flow', color: 'var(--series-1)', values: byProp.map((p) => p.cash_flow) }],
      format: usd2,
    });
  }
  el.querySelector('#annBtn')?.addEventListener('click', postAnnouncement);
}

function renderRenter(el, d) {
  const l = d.lease;
  const c = d.next_charge;
  const bal = c ? c.amount - c.paid : 0;
  el.innerHTML = `<div class="page-head"><div><h1>Hi, ${esc(state.user.name.split(' ')[0])}</h1>
      <p>${l ? `${esc(l.property_name)} · ${esc(l.unit_name)} · ${esc(l.address)}, ${esc(l.city)}` : 'No active lease on file.'}</p></div></div>
    <div class="hero-renter"><div><div style="opacity:.8">Total balance due</div><div class="amt">${usd2(d.outstanding)}</div>
      <div style="opacity:.8">${c ? `Next: ${esc(c.description || c.kind)} · due ${fmtDate(c.due_date)}${c.due_date < new Date().toISOString().slice(0, 10) ? ' · <b>past due</b>' : ''}` : 'You are all paid up ✓'}</div></div>
      <div class="row">${c ? `<button class="btn" id="payNow">Pay ${usd2(bal)}</button>` : ''}<a class="btn" href="#/bills">View bills</a></div></div>
    <div class="grid g3" style="margin-top:16px">
      ${stat('Monthly rent', l ? usd(l.rent) : '—', l ? `Due on day ${l.due_day} · ${l.grace_days}-day grace` : '')}
      ${stat('Lease ends', l ? fmtDate(l.end_date) : '—', l ? `Started ${fmtDate(l.start_date)}` : '')}
      ${stat('Open requests', d.open_maintenance, d.urgent_maintenance ? `${d.urgent_maintenance} urgent` : 'Maintenance')}
    </div>
    <div class="grid g2" style="margin-top:16px">
      <div class="card card-pad"><h3>Something broken?</h3><p class="muted">Tell us what's wrong. Add as much detail as you can, and say whether we may enter while you're out.</p>
        <div class="row"><button class="btn primary" id="newReq">⚒ New maintenance request</button><a class="btn" href="#/maintenance">My requests</a></div></div>
      ${announcements(d)}
    </div>`;
  el.querySelector('#payNow')?.addEventListener('click', () => payModal(c.id, bal, refresh));
  el.querySelector('#newReq').onclick = () => newRequestModal();
}
