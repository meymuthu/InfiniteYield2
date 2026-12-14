import { del, get, post } from '../api.js';
import { badge, esc, field, fmtDate, lineChart, modal, money, num, pct, sel, signClass, state, toast, usd, usd2 } from '../ui.js';

let inputs = null;
let market = null;
let markets = null;
let timer = null;

const n = (name, value, attrs = '') => `<input type="number" step="any" name="${name}" value="${value ?? ''}" ${attrs}>`;
const unitPick = (name, value) => sel(name, [['usd', '$'], ['pct', '%']], value);

function expenseRow(e, i) {
  return `<div class="exp-item" data-i="${i}">
    <div class="row" style="gap:6px;flex-wrap:nowrap"><input data-e="name" value="${esc(e.name)}" aria-label="Expense name" style="flex:1">
      <button type="button" class="btn ghost sm" data-rm="${i}" aria-label="Remove ${esc(e.name)}">✕</button></div>
    <div class="exp-sub">
      <div class="input-unit"><input type="number" step="any" data-e="value" value="${e.value ?? ''}" aria-label="Amount">
        <select data-e="value_type" aria-label="Dollars or percent"><option value="usd" ${e.value_type === 'usd' ? 'selected' : ''}>$</option><option value="pct" ${e.value_type === 'pct' ? 'selected' : ''}>%</option></select></div>
      ${e.value_type === 'pct'
        ? `<select data-e="pct_basis" aria-label="Percent of"><option value="rent" ${e.pct_basis !== 'value' ? 'selected' : ''}>of rent</option><option value="value" ${e.pct_basis === 'value' ? 'selected' : ''}>of value / yr</option></select>`
        : `<select data-e="frequency" aria-label="Frequency"><option value="monthly" ${e.frequency === 'monthly' ? 'selected' : ''}>per month</option><option value="annual" ${e.frequency === 'annual' ? 'selected' : ''}>per year</option></select>`}
      <div class="calc" data-calc="${i}"></div></div></div>`;
}

function formHtml() {
  const i = inputs;
  return `<form id="af" class="stack" autocomplete="off">
    <div class="card card-pad"><div class="row" style="margin-bottom:12px"><h3>Location</h3><span class="spacer"></span><span class="small muted" id="mkSrc"></span></div>
      <div class="form-grid">
        ${field('Street address', `<input name="address" value="${esc(i.address || '')}" placeholder="123 Main St">`, 'full')}
        ${field('City', `<input name="city" value="${esc(i.city || '')}" list="metroList" placeholder="Cleveland">`)}
        ${field('State', sel('state', [['', '—'], ...markets.states.map((s) => [s, s])], i.state))}
        ${field('Beds', n('beds', i.beds))}${field('Baths', n('baths', i.baths))}
      </div>
      <datalist id="metroList">${markets.metros.map((m) => `<option value="${esc(m.split(',')[0])}">${esc(m)}</option>`).join('')}</datalist>
      <button type="button" class="btn sm" id="lookup" style="margin-top:12px">⟳ Fill taxes, insurance, rent & growth from location</button>
    </div>
    <div class="card card-pad"><h3 style="margin-bottom:12px">Purchase</h3><div class="form-grid">
      ${field('Purchase price', n('purchase_price', i.purchase_price))}
      ${field('After-repair value', n('after_repair_value', i.after_repair_value))}
      ${field('Rehab budget', n('rehab_cost', i.rehab_cost))}
      ${field('Closing costs', `<div class="input-unit">${n('closing_costs', i.closing_costs)}${unitPick('closing_costs_type', i.closing_costs_type)}</div>`)}
    </div></div>
    <div class="card card-pad"><div class="row" style="margin-bottom:12px"><h3>Financing</h3><span class="spacer"></span>
      <label class="check"><input type="checkbox" name="financed" ${i.financed ? 'checked' : ''}> Use a loan</label></div>
      <div class="form-grid" id="loanFields" ${i.financed ? '' : 'hidden'}>
        ${field('Down payment %', n('down_payment_pct', i.down_payment_pct))}
        ${field('Interest rate %', n('interest_rate', i.interest_rate))}
        ${field('Term (years)', sel('loan_term_years', [[15, '15 years'], [20, '20 years'], [30, '30 years']], i.loan_term_years))}
      </div></div>
    <div class="card card-pad"><h3 style="margin-bottom:12px">Income</h3><div class="form-grid">
      ${field('Monthly rent (all units)', n('monthly_rent', i.monthly_rent))}
      ${field('Other income / month', n('other_income', i.other_income))}
      ${field('Vacancy', `<div class="input-unit">${n('vacancy', i.vacancy)}${unitPick('vacancy_type', i.vacancy_type)}</div>`)}
    </div><div class="small muted" style="margin-top:8px">Vacancy as % of rent, or a fixed $ per month.</div></div>
    <div class="card card-pad"><div class="row" style="margin-bottom:12px"><h3>Operating expenses</h3><span class="spacer"></span>
      <button type="button" class="btn sm" id="addExp">+ Add</button></div>
      <div class="small muted" style="margin-bottom:10px">Enter each line in dollars or as a percent: of rent, or of property value per year (typical for taxes).</div>
      <div id="expRows">${i.expenses.map(expenseRow).join('')}</div></div>
    <div class="card card-pad"><h3 style="margin-bottom:12px">Growth & exit</h3><div class="form-grid">
      ${field('Appreciation % / yr', n('appreciation_pct', i.appreciation_pct))}
      ${field('Rent growth % / yr', n('rent_growth_pct', i.rent_growth_pct))}
      ${field('Expense growth % / yr', n('expense_growth_pct', i.expense_growth_pct))}
      ${field('Hold period (years)', n('hold_years', i.hold_years, 'min="1" max="40"'))}
      ${field('Selling costs %', n('selling_costs_pct', i.selling_costs_pct))}
    </div></div>
  </form>`;
}

function readForm(form) {
  const out = { ...inputs };
  form.querySelectorAll('[name]').forEach((el) => {
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'number' || el.name === 'loan_term_years') out[el.name] = el.value === '' ? 0 : Number(el.value);
    else out[el.name] = el.value;
  });
  out.expenses = [...form.querySelectorAll('.exp-item')].map((r) => {
    const prev = inputs.expenses[+r.dataset.i] || {};
    const e = { ...prev };
    r.querySelectorAll('[data-e]').forEach((x) => { e[x.dataset.e] = x.dataset.e === 'value' ? Number(x.value || 0) : x.value; });
    if (e.value_type === 'pct') e.frequency = 'monthly';
    else e.pct_basis = 'rent';
    if (!e.frequency) e.frequency = 'monthly';
    return e;
  });
  return out;
}

const metric = (label, value, sub = '', cls = '') => `<div><span>${label}</span><b class="${cls}">${value}</b><small>${sub}</small></div>`;

function resultsHtml(r) {
  const m = r.metrics, mo = r.monthly, rent = mo.rent;
  const line = (label, amt, strong = false, neg = false) => `<tr class="${strong ? 'total' : ''}"><td>${label}</td>
    <td class="r ${state.mode === 'usd' ? '' : 'muted'}">${neg ? (amt ? '−' : '') + usd(Math.abs(amt)) : usd(amt)}</td>
    <td class="r ${state.mode === 'pct' ? '' : 'muted'}">${rent ? pct((amt / rent) * 100) : '—'}</td></tr>`;
  const mk = market ? `<div class="card card-pad"><div class="row"><h3>${esc(market.city || 'Market')}${market.state ? ', ' + esc(market.state) : ''}</h3>
      <span class="badge ${market.source === 'metro' ? 'good' : 'warn'}">${market.source === 'metro' ? '✓ Metro data' : market.source === 'state' ? '• State averages' : '• National averages'}</span>
      <span class="spacer"></span><span class="small muted">Location score</span><b style="font-size:20px">${market.location_score}</b><span class="muted small">/100</span></div>
      <div class="kv" style="margin-top:12px;grid-template-columns:repeat(4,1fr)">
        <div><span>Median price</span><b>${usd(market.median_price)}</b></div><div><span>Median rent</span><b>${usd(market.median_rent)}</b></div>
        <div><span>Rent-to-price</span><b>${pct(market.rent_to_price_pct, 2)}</b></div><div><span>Price-to-rent</span><b>${market.price_to_rent_ratio}×</b></div>
        <div><span>Property tax</span><b>${pct(market.property_tax_pct, 2)}</b></div><div><span>Insurance (est.)</span><b>${usd(market.insurance_annual)}/yr</b></div>
        <div><span>Appreciation</span><b>${pct(market.appreciation_pct)}</b></div><div><span>Est. rent here</span><b>${usd(market.estimated_rent)}</b></div></div>
      <div class="small muted" style="margin-top:10px">${esc(market.note)}</div></div>` : '';
  return `<div class="card"><div class="card-pad row" style="gap:16px;align-items:flex-start">
      <div class="grade ${r.grade}" aria-label="Deal grade ${r.grade}">${r.grade}</div>
      <div style="flex:1;min-width:220px"><div class="row"><h2>Monthly cash flow</h2></div>
        <div style="font-size:30px;font-weight:750" class="num ${signClass(mo.cash_flow)}">${money(mo.cash_flow, rent, { digits: 0 })}${state.mode === 'pct' ? ' <span class="small muted">of rent</span>' : ''}</div>
        <div class="muted small">${usd(r.annual.cash_flow)} / year · ${usd(r.summary.cash_invested)} cash invested</div></div>
      <div style="flex:1.4;min-width:260px">${r.notes.map((x) => `<div class="note ${x.level}"><span class="i">${x.level === 'good' ? '✓' : '!'}</span>${esc(x.text)}</div>`).join('')}</div></div>
    <div class="metric-grid">
      ${metric('Cap rate', pct(m.cap_rate, 2), 'NOI ÷ all-in cost')}
      ${metric('Cash-on-cash', pct(m.cash_on_cash, 2), 'Year-1 cash flow ÷ cash in', signClass(m.cash_on_cash))}
      ${metric('ARR', pct(m.arr, 2), `Avg. annual return, ${inputs.hold_years} yrs`, signClass(m.arr))}
      ${metric('IRR', m.irr == null ? '—' : pct(m.irr, 2), 'Incl. sale at exit', signClass(m.irr))}
      ${metric('DSCR', m.dscr == null ? 'No loan' : num(m.dscr), 'Lenders want ≥ 1.25')}
      ${metric('Annualized return', m.annualized_return == null ? '—' : pct(m.annualized_return, 2), 'Compound, on equity')}
      ${metric('Equity multiple', m.equity_multiple == null ? '—' : num(m.equity_multiple) + '×', `${usd(m.total_profit)} total profit`)}
      ${metric('1% rule', pct(m.one_pct_rule, 2), 'Rent ÷ all-in cost')}
      ${metric('Gross rent multiplier', m.grm == null ? '—' : num(m.grm, 1), 'Price ÷ annual rent')}
      ${metric('Break-even occupancy', pct(m.break_even_occupancy), 'Expenses + debt ÷ income')}
      ${metric('Expense ratio', pct(m.expense_ratio), 'Opex + vacancy ÷ income')}
      ${metric('50% rule cash flow', usd(m.fifty_rule_cash_flow), 'Rent × 50% − mortgage', signClass(m.fifty_rule_cash_flow))}
    </div></div>
    ${mk}
    <div class="grid g2">
      <div class="card"><div class="card-head"><h3>Monthly operating statement</h3><span class="small muted">${state.mode === 'pct' ? '% of rent highlighted' : '$ highlighted'}</span></div>
        <div class="table-wrap"><table><tr><th>Line</th><th class="r">$ / month</th><th class="r">% of rent</th></tr>
        ${line('Gross rent', rent)}${mo.other_income ? line('Other income', mo.other_income) : ''}${line('Vacancy', mo.vacancy, false, true)}
        ${r.expense_lines.filter((e) => e.monthly).map((e) => line(esc(e.name), e.monthly, false, true)).join('')}
        ${line('Net operating income', mo.noi, true)}${line('Mortgage (P&I)', mo.debt_service, false, true)}${line('Cash flow', mo.cash_flow, true)}</table></div></div>
      <div class="card"><div class="card-head"><h3>Deal structure</h3></div><div class="table-wrap"><table>
        <tr><td>Purchase price</td><td class="r">${usd(r.summary.purchase_price)}</td></tr>
        <tr><td>Loan amount</td><td class="r">${usd(r.summary.loan_amount)}</td></tr>
        <tr><td>Down payment</td><td class="r">${usd(r.summary.down_payment)}</td></tr>
        <tr><td>Closing costs</td><td class="r">${usd(r.summary.closing_costs)}</td></tr>
        <tr><td>Rehab</td><td class="r">${usd(r.summary.rehab_cost)}</td></tr>
        <tr class="total"><td>Total cash invested</td><td class="r">${usd(r.summary.cash_invested)}</td></tr>
        <tr><td>Monthly P&I</td><td class="r">${usd2(r.summary.monthly_pi)}</td></tr></table></div></div>
    </div>
    <div class="card card-pad"><div class="row" style="margin-bottom:8px"><h3>Wealth build over ${inputs.hold_years} years</h3></div><div id="projChart"></div></div>
    <div class="card"><div class="card-head"><h3>Year-by-year projection</h3><span class="small muted">Total return assumes a sale that year</span></div>
      <div class="table-wrap"><table><tr><th>Year</th><th class="r">Gross rent</th><th class="r">Expenses</th><th class="r">NOI</th><th class="r">Cash flow</th>
        <th class="r">Value</th><th class="r">Loan</th><th class="r">Equity</th><th class="r">Total profit</th><th class="r">Total return</th></tr>
      ${r.projection.map((y) => `<tr><td>${y.year}</td><td class="r">${usd(y.gross_rent)}</td><td class="r">${usd(y.expenses + y.vacancy)}</td><td class="r">${usd(y.noi)}</td>
        <td class="r ${signClass(y.cash_flow)}">${usd(y.cash_flow)}</td><td class="r">${usd(y.property_value)}</td><td class="r">${usd(y.loan_balance)}</td>
        <td class="r">${usd(y.equity)}</td><td class="r ${signClass(y.total_profit)}">${usd(y.total_profit)}</td><td class="r">${pct(y.total_return_pct)}</td></tr>`).join('')}
      </table></div></div>`;
}

async function recalc(page) {
  const form = page.querySelector('#af');
  inputs = readForm(form);
  const r = await post('/analyze', inputs);
  page.querySelector('#results').innerHTML = resultsHtml(r);
  r.expense_lines.forEach((e, i) => {
    const c = page.querySelector(`[data-calc="${i}"]`);
    if (c) c.textContent = e.value_type === 'pct' ? `${usd(e.monthly)}/mo` : `${pct(e.pct_of_rent)} of rent`;
  });
  lineChart(page.querySelector('#projChart'), {
    labels: r.projection.map((y) => `Yr ${y.year}`),
    series: [
      { name: 'Equity', color: 'var(--series-1)', values: r.projection.map((y) => y.equity) },
      { name: 'Cum. cash flow', color: 'var(--series-2)', values: r.projection.map((y) => y.cumulative_cash_flow) },
    ],
  });
}

async function lookupMarket(page) {
  const form = page.querySelector('#af');
  inputs = readForm(form);
  const d = await get(`/analyze/defaults?city=${encodeURIComponent(inputs.city)}&state=${encodeURIComponent(inputs.state)}&price=${inputs.purchase_price || ''}&beds=${inputs.beds || ''}`);
  market = d.market;
  const keep = { address: inputs.address, city: inputs.city, state: d.inputs.state, beds: inputs.beds, baths: inputs.baths,
    purchase_price: inputs.purchase_price || d.inputs.purchase_price, after_repair_value: inputs.after_repair_value || d.inputs.purchase_price,
    rehab_cost: inputs.rehab_cost, financed: inputs.financed, down_payment_pct: inputs.down_payment_pct, interest_rate: inputs.interest_rate,
    loan_term_years: inputs.loan_term_years, closing_costs: inputs.closing_costs, closing_costs_type: inputs.closing_costs_type };
  // Location-driven fields come from the lookup; carry over user-added expense lines.
  const byName = Object.fromEntries(d.inputs.expenses.map((e) => [e.name, e]));
  const expenses = inputs.expenses.map((e) => (['Property tax', 'Insurance'].includes(e.name) ? byName[e.name] : e));
  inputs = { ...d.inputs, ...keep, expenses };
  page.querySelector('#formCol').innerHTML = formHtml();
  bindForm(page);
  page.querySelector('#mkSrc').textContent = market.source === 'metro' ? 'Metro data applied' : `${market.source} averages applied`;
  await recalc(page);
  toast(`Applied ${market.source} data: tax ${market.property_tax_pct}%, insurance ${usd(market.insurance_annual)}/yr, rent ≈ ${usd(market.estimated_rent)}`);
}

function bindForm(page) {
  const form = page.querySelector('#af');
  const schedule = () => { clearTimeout(timer); timer = setTimeout(() => recalc(page).catch((e) => toast(e.message, true)), 250); };
  form.addEventListener('input', schedule);
  form.addEventListener('change', (e) => {
    if (e.target.name === 'financed') page.querySelector('#loanFields').hidden = !e.target.checked;
    if (e.target.dataset.e === 'value_type') { inputs = readForm(form); redrawExpenses(page); }
    schedule();
  });
  page.querySelector('#addExp').onclick = () => {
    inputs = readForm(form);
    inputs.expenses.push({ name: 'New expense', value_type: 'usd', value: 0, pct_basis: 'rent', frequency: 'monthly' });
    redrawExpenses(page);
  };
  page.querySelector('#expRows').addEventListener('click', (e) => {
    const i = e.target.closest('[data-rm]')?.dataset.rm;
    if (i == null) return;
    inputs = readForm(form);
    inputs.expenses.splice(+i, 1);
    redrawExpenses(page);
    schedule();
  });
  page.querySelector('#lookup').onclick = () => lookupMarket(page).catch((e) => toast(e.message, true));
}

function redrawExpenses(page) {
  page.querySelector('#expRows').innerHTML = inputs.expenses.map(expenseRow).join('');
  recalc(page).catch(() => {});
}

async function savedList(page) {
  const list = await get('/analyses');
  const isRealtor = state.user.role === 'realtor';
  const investors = isRealtor ? await get('/investors') : [];
  const box = page.querySelector('#saved');
  box.innerHTML = `<div class="card"><div class="card-head"><h3>Saved analyses</h3><span class="small muted">${list.length} saved</span></div>
    ${list.length ? `<div class="table-wrap"><table><tr><th>Deal</th><th>Grade</th><th class="r">Price</th><th class="r">Rent</th><th class="r">Cash flow</th><th class="r">Cap</th><th class="r">CoC</th><th class="r">ARR</th>
      <th>${isRealtor ? 'Shared with' : 'From'}</th><th></th></tr>
      ${list.map((a) => `<tr><td><a href="#/analyzer/${a.id}"><b>${esc(a.name)}</b></a><div class="small muted">${esc(a.location || '')} · ${fmtDate(a.created_at)}</div></td>
        <td>${a.summary ? `<span class="badge ${'AB'.includes(a.summary.grade) ? 'good' : a.summary.grade === 'C' ? 'warn' : 'bad'}">${a.summary.grade}</span>` : ''}</td>
        <td class="r">${usd(a.summary?.price)}</td><td class="r">${usd(a.summary?.rent)}</td>
        <td class="r ${signClass(a.summary?.cash_flow)}">${money(a.summary?.cash_flow, a.summary?.rent)}</td>
        <td class="r">${pct(a.summary?.cap_rate)}</td><td class="r">${pct(a.summary?.cash_on_cash)}</td><td class="r">${pct(a.summary?.arr)}</td>
        <td>${isRealtor ? sel('share', [['', 'Not shared'], ...investors.map((i) => [i.id, i.name])], a.shared_investor_id, `data-share="${a.id}" style="width:auto"`) : esc(a.author)}</td>
        <td class="r" style="white-space:nowrap">${isRealtor ? `<button class="btn sm" data-convert="${a.id}" title="Create a property from this deal">→ Property</button>` : ''}
          ${a.user_id === state.user.id ? `<button class="btn ghost sm danger" data-del="${a.id}" aria-label="Delete">✕</button>` : ''}</td></tr>`).join('')}</table></div>`
      : '<div class="empty small">Run numbers above and press <b>Save analysis</b>.</div>'}</div>`;
  box.querySelectorAll('[data-share]').forEach((s) => (s.onchange = async () => {
    await post(`/analyses/${s.dataset.share}/share`, { investor_id: s.value ? +s.value : null });
    toast(s.value ? 'Shared with investor' : 'Unshared');
  }));
  box.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => { await del(`/analyses/${b.dataset.del}`); savedList(page); }));
  box.querySelectorAll('[data-convert]').forEach((b) => (b.onclick = () => {
    const a = list.find((x) => x.id === +b.dataset.convert);
    modal({
      title: 'Create property from analysis',
      body: `<p class="muted">Creates <b>${esc(a.name)}</b> with its price, loan and expense lines.</p><div class="form-grid">
        ${field('Status', sel('status', [['prospect', 'Prospect (under review)'], ['active', 'Active (purchased)']], 'prospect'))}
        ${field('Assign to investor', sel('investor_id', [['', 'Unassigned'], ...investors.map((i) => [i.id, i.name])], a.shared_investor_id))}</div>`,
      submitLabel: 'Create property',
      onSubmit: async (f, close) => {
        const p = await post(`/analyses/${a.id}/convert`, { status: f.status.value, investor_id: f.investor_id.value ? +f.investor_id.value : null });
        close();
        location.hash = `#/properties/${p.id}`;
      },
    });
  }));
}

export async function render(page, id) {
  markets = markets || await get('/market/list');
  market = null;
  if (id) {
    const list = await get('/analyses');
    const a = list.find((x) => x.id === +id);
    if (!a) throw new Error('Analysis not found');
    inputs = a.inputs;
  } else {
    const d = await get('/analyze/defaults?city=Cleveland&state=OH&price=180000&beds=3');
    inputs = d.inputs;
    market = d.market;
  }
  if (inputs.city && !market) market = (await get(`/analyze/defaults?city=${encodeURIComponent(inputs.city)}&state=${inputs.state}&price=${inputs.purchase_price}&beds=${inputs.beds || ''}`)).market;
  page.innerHTML = `<div class="page-head"><div><h1>Deal analyzer</h1><p>Underwrite a rental by location: cash flow, cap rate, cash-on-cash, ARR and IRR.</p></div>
      <div class="row"><a class="btn" href="#/analyzer">New analysis</a><button class="btn primary" id="saveBtn">Save analysis</button></div></div>
    <div class="analyzer-grid">
      <div id="formCol">${formHtml()}</div><div id="results" class="stack"></div></div>
    <div id="saved" style="margin-top:16px"></div>`;
  bindForm(page);
  await recalc(page);
  await savedList(page);
  page.querySelector('#saveBtn').onclick = () => {
    inputs = readForm(page.querySelector('#af'));
    const suggested = inputs.address ? `${inputs.address}${inputs.city ? ', ' + inputs.city : ''}` : `${inputs.city || 'Deal'} – ${usd(inputs.purchase_price)}`;
    modal({
      title: 'Save analysis', body: field('Name', `<input name="name" value="${esc(suggested)}" required>`), submitLabel: 'Save',
      onSubmit: async (f, close) => {
        await post('/analyses', { name: f.name.value, inputs });
        close(); toast('Analysis saved'); savedList(page);
      },
    });
  };
}
