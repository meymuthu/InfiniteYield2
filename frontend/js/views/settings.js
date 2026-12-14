import { patch } from '../api.js';
import { esc, field, formData, inp, sel, state, toast } from '../ui.js';
import { refresh } from '../app.js';

export async function render(page) {
  const u = state.user;
  page.innerHTML = `<div class="page-head"><div><h1>Settings</h1><p>Your profile and how amounts are shown.</p></div></div>
    <div class="grid g2" style="align-items:start">
      <form class="card card-pad stack" id="pf" style="gap:12px"><h3>Profile</h3>
        ${field('Name', inp('name', u.name, 'required'))}${field('Phone', inp('phone', u.phone))}
        ${field('Email', `<input value="${esc(u.email)}" disabled>`)}
        ${field('Show rent & expense amounts as', sel('display_mode', [['usd', 'Dollars ($)'], ['pct', 'Percent of gross rent (%)']], state.mode))}
        <div class="small muted">Same as the $ / % switch in the top bar. Every amount can still be entered either way.</div>
        <div><button class="btn primary">Save profile</button></div></form>
      <form class="card card-pad stack" id="pw" style="gap:12px"><h3>Change password</h3>
        ${field('Current password', inp('current_password', '', 'type="password" required autocomplete="current-password"'))}
        ${field('New password', inp('new_password', '', 'type="password" required minlength="6" autocomplete="new-password"'))}
        <div><button class="btn">Update password</button></div></form></div>`;
  page.querySelector('#pf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const me = await patch('/me', formData(e.target));
      Object.assign(state.user, me);
      state.mode = me.display_mode;
      document.querySelectorAll('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.m === state.mode));
      toast('Saved');
      refresh();
    } catch (err) { toast(err.message, true); }
  };
  page.querySelector('#pw').onsubmit = async (e) => {
    e.preventDefault();
    try { await patch('/me', formData(e.target)); e.target.reset(); toast('Password updated'); } catch (err) { toast(err.message, true); }
  };
}
