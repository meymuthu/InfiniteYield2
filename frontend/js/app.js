import { get, patch, post, setToken, getToken } from './api.js';
import { esc, state, toast } from './ui.js';
import * as dashboard from './views/dashboard.js';
import * as analyzer from './views/analyzer.js';
import * as properties from './views/properties.js';
import * as investors from './views/investors.js';
import * as renters from './views/renters.js';
import * as bills from './views/bills.js';
import * as maintenance from './views/maintenance.js';
import * as settings from './views/settings.js';
import * as marketing from './views/marketing.js';
import * as communities from './views/communities.js';
import * as vault from './views/vault.js';
import { renderPay } from './views/pay.js';

const NAV = {
  realtor: [
    ['Overview'], ['#/', '▦', 'Dashboard'], ['#/analyzer', '◎', 'Deal analyzer'],
    ['Manage'], ['#/properties', '⌂', 'Properties'], ['#/communities', '▣', 'Communities'], ['#/investors', '◆', 'Investors'], ['#/renters', '☺', 'Renters & leases'],
    ['Operations'], ['#/bills', '$', 'Bills & payments'], ['#/maintenance', '⚒', 'Maintenance'], ['#/vault', '🔒', 'Vault'],
    ['Marketing'], ['#/marketing', '📣', 'Marketing'],
  ],
  investor: [
    ['Overview'], ['#/', '▦', 'Dashboard'], ['#/opportunities', '📣', 'Opportunities'], ['#/analyzer', '◎', 'Deal analyzer'],
    ['Portfolio'], ['#/properties', '⌂', 'My properties'], ['#/communities', '▣', 'Communities'], ['#/investors', '◆', 'My entities'], ['#/renters', '☺', 'Renters'],
    ['Operations'], ['#/bills', '$', 'Rent roll & bills'], ['#/maintenance', '⚒', 'Maintenance'], ['#/vault', '🔒', 'Vault'],
  ],
  renter: [
    ['Home'], ['#/', '▦', 'Home'], ['#/bills', '$', 'Pay & bills'], ['#/maintenance', '⚒', 'Maintenance'], ['#/lease', '▤', 'My lease'], ['#/vault', '▢', 'Documents'],
  ],
};

const ROUTES = [
  [/^#\/$/, dashboard.render],
  [/^#\/analyzer(?:\/(\d+))?$/, analyzer.render],
  [/^#\/properties$/, properties.renderList],
  [/^#\/properties\/(\d+)$/, properties.renderDetail],
  [/^#\/lease$/, properties.renderLease],
  [/^#\/investors$/, investors.renderList],
  [/^#\/investors\/(\d+)$/, investors.renderDetail],
  [/^#\/renters$/, renters.render],
  [/^#\/bills$/, bills.render],
  [/^#\/maintenance$/, maintenance.renderList],
  [/^#\/maintenance\/(\d+)$/, maintenance.renderDetail],
  [/^#\/settings$/, settings.render],
  [/^#\/communities$/, communities.renderList],
  [/^#\/communities\/(\d+)$/, communities.renderDetail],
  [/^#\/vault$/, vault.render],
  [/^#\/marketing$/, marketing.renderList],
  [/^#\/marketing\/(\d+)$/, marketing.renderDetail],
  [/^#\/opportunities$/, marketing.renderOpportunities],
  [/^#\/opportunities\/(\d+)$/, marketing.renderOpportunity],
];

const root = document.getElementById('app');

function renderLogin() {
  root.innerHTML = `<div class="login-wrap">
    <div class="login-art">
      <div class="logo" style="padding:0"><div class="logo-mark">∞</div>InfiniteYield</div>
      <div><h1>Find the deal. Run the property. Keep every party in the loop.</h1>
      <ul style="margin-top:24px">
        <li>◎ Analyze rentals by location: cash flow, cap rate, CoC, ARR, IRR</li>
        <li>◆ Realtors manage investors (individuals & multi-member LLCs)</li>
        <li>$ Rents, expenses and fees in dollars or percent</li>
        <li>⚒ Renters pay bills and file maintenance requests online</li></ul></div>
      <div class="small" style="opacity:.6">Demo build: data is stored locally in SQLite.</div>
    </div>
    <div class="login-form"><form class="card" id="lf">
      <h2>Sign in</h2><p class="muted" style="margin:4px 0 18px">Use your account, or pick a demo user.</p>
      <div class="stack" style="gap:12px">
        <label class="f">Email<input name="email" type="email" autocomplete="username" required></label>
        <label class="f">Password<input name="password" type="password" autocomplete="current-password" required></label>
        <button class="btn primary" style="justify-content:center">Sign in</button>
      </div>
      <div class="demo-users"><div class="small muted" style="margin-bottom:2px">Demo accounts (password <b>demo123</b>)</div>
        ${[['realtor@demo.com', 'Riley · Realtor'], ['maya@demo.com', 'Maya · LLC investor (60%)'], ['ian@demo.com', 'Ian · Individual investor'], ['rita@demo.com', 'Rita · Renter']]
          .map(([e, l]) => `<button type="button" class="btn sm" data-demo="${e}"><span>${l}</span><span class="muted">${e}</span></button>`).join('')}
      </div></form></div></div>`;
  const form = root.querySelector('#lf');
  const go = async (email, password) => {
    try {
      const r = await post('/auth/login', { email, password });
      setToken(r.token);
      location.hash = '#/';
      await boot();
    } catch (e) { toast(e.message, true); }
  };
  form.onsubmit = (e) => { e.preventDefault(); go(form.email.value, form.password.value); };
  root.querySelectorAll('[data-demo]').forEach((b) => (b.onclick = () => go(b.dataset.demo, 'demo123')));
}

function renderShell() {
  const u = state.user;
  const nav = NAV[u.role].map((n) => (n.length === 1 ? `<div class="nav-section">${n[0]}</div>`
    : `<a href="${n[0]}" data-nav="${n[0]}"><span class="ico">${n[1]}</span>${n[2]}</a>`)).join('');
  root.innerHTML = `<div class="app">
    <aside class="sidebar"><div class="logo"><div class="logo-mark">∞</div>InfiniteYield</div>
      <nav class="nav">${nav}<div class="nav-section">Account</div><a href="#/settings" data-nav="#/settings"><span class="ico">⚙</span>Settings</a></nav>
      <div class="me"><div><b>${esc(u.name)}</b></div><div class="small" style="opacity:.7">${esc(u.email)}</div>
        <div class="row" style="justify-content:space-between;margin-top:6px"><span class="role">${u.role}${u.investors?.length ? ' · ' + esc(u.investors.map((i) => i.name).join(', ')) : ''}</span>
        <a href="#" id="logout" style="color:#9fc7bd" class="small">Sign out</a></div></div>
    </aside>
    <div class="main">
      <div class="topbar"><div id="crumb" class="muted small"></div>
        <div class="row"><span class="small muted">Show amounts as</span>
          <div class="seg sm" id="modeSeg" role="group" aria-label="Display amounts as dollars or percent of rent">
            <button data-m="usd">$ Dollars</button><button data-m="pct">% of rent</button></div></div></div>
      <div class="content" id="view"></div>
    </div></div>`;
  root.querySelector('#logout').onclick = async (e) => {
    e.preventDefault();
    try { await post('/auth/logout'); } catch { /* already gone */ }
    setToken(null);
    location.hash = '#/login';
    renderLogin();
  };
  const seg = root.querySelector('#modeSeg');
  const paint = () => seg.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.m === state.mode));
  paint();
  seg.onclick = async (e) => {
    const m = e.target.dataset.m;
    if (!m || m === state.mode) return;
    state.mode = m;
    paint();
    route();
    patch('/me', { display_mode: m }).catch(() => {});
  };
}

let renderSeq = 0;
async function route() {
  if (!state.user) return;
  const hash = location.hash || '#/';
  if (hash === '#/login') { location.hash = '#/'; return; }
  const view = document.getElementById('view');
  if (!view) return;
  document.querySelectorAll('[data-nav]').forEach((a) => {
    const n = a.dataset.nav;
    a.classList.toggle('active', n === '#/' ? hash === '#/' : hash.startsWith(n));
  });
  const found = ROUTES.map(([re, fn]) => [hash.match(re), fn]).find(([m]) => m);
  const seq = ++renderSeq;
  if (!found) { view.innerHTML = '<div class="empty"><div class="big">?</div>Page not found</div>'; return; }
  const [m, fn] = found;
  view.innerHTML = '<div class="muted">Loading…</div>';
  try {
    // Views render into their own page element (and may re-render it later).
    const page = document.createElement('div');
    await fn(page, ...m.slice(1));
    if (seq !== renderSeq) return; // a newer navigation won
    view.replaceChildren(page);
    window.scrollTo(0, 0);
  } catch (e) {
    if (seq === renderSeq) view.innerHTML = `<div class="empty"><div class="big">!</div>${esc(e.message)}</div>`;
  }
}
export const refresh = route;

const publicToken = () => (location.hash.match(/^#\/l\/([\w-]+)$/) || [])[1];
const payToken = () => (location.hash.match(/^#\/p\/([\w-]+)$/) || [])[1];

/** Public pages (rental listings, pay links) need no login. Returns true when one was shown. */
function publicPage() {
  if (publicToken()) { marketing.renderPublic(root, publicToken()); return true; }
  if (payToken()) { renderPay(root, payToken()); return true; }
  return false;
}
let shownPublic = false;

async function boot() {
  shownPublic = publicPage();
  if (shownPublic) return;
  if (!getToken()) { renderLogin(); return; }
  try {
    state.user = await get('/me');
    state.mode = state.user.display_mode || 'usd';
  } catch { renderLogin(); return; }
  renderShell();
  route();
}

window.addEventListener('hashchange', () => {
  if (publicPage()) { shownPublic = true; return; }
  // Leaving a public page: the app shell is gone, so boot again.
  if (shownPublic) { shownPublic = false; boot(); return; }
  if (state.user) route();
});
boot();
