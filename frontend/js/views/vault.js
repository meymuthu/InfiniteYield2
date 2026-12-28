// Document vault: upload, list, download and delete files linked to a property, investor or community.
import { del, get, getToken } from '../api.js';
import { post } from '../api.js';
import { badge, confirmBox, empty, esc, field, fmtDate, inp, modal, sel, state, title, toast } from '../ui.js';

export const CATEGORIES = [['lease', 'Lease'], ['deed', 'Deed / title'], ['closing', 'Closing documents'], ['insurance', 'Insurance'], ['tax', 'Tax (W-9, 1099, K-1…)'],
  ['inspection', 'Inspection'], ['hoa', 'HOA'], ['receipt', 'Receipt'], ['invoice', 'Invoice'], ['legal', 'Legal'],
  ['operating_agreement', 'Operating agreement'], ['photo', 'Photo'], ['other', 'Other']];
const catLabel = (c) => (CATEGORIES.find(([k]) => k === c) || [c, title(c)])[1];
const ICON = { lease: '▤', deed: '⌂', closing: '✎', insurance: '☂', tax: '§', inspection: '⚲', hoa: '▣', receipt: '$', invoice: '$', legal: '⚖', operating_agreement: '◆', photo: '▧', other: '▢' };
const MAX = 15 * 1024 * 1024;

const size = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : n >= 1024 ? `${Math.round(n / 1024)} KB` : `${n} B`);
const canDelete = (d) => state.user.role === 'realtor' || (state.user.role === 'investor' && d.uploaded_by === state.user.id);
const linkOf = (d) => [d.property_name && `<a href="#/properties/${d.property_id}">⌂ ${esc(d.property_name)}</a>`,
  d.investor_name && `<a href="#/investors/${d.investor_id}">◆ ${esc(d.investor_name)}</a>`,
  d.community_name && `<a href="#/communities/${d.community_id}">▣ ${esc(d.community_name)}</a>`].filter(Boolean).join(' · ') || '<span class="muted">General (realtor only)</span>';

/** Files need the session token, so fetch them and hand the browser a blob. */
async function download(d) {
  const r = await fetch(`/api/documents/${d.id}/download`, { headers: { Authorization: 'Bearer ' + getToken() } });
  if (!r.ok) { toast((await r.json().catch(() => ({}))).detail || 'Download failed', true); return; }
  const url = URL.createObjectURL(await r.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: d.filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const readFile = (file) => new Promise((res, rej) => {
  const fr = new FileReader();
  fr.onload = () => res(String(fr.result).split(',', 2)[1]);
  fr.onerror = () => rej(new Error('Could not read the file'));
  fr.readAsDataURL(file);
});

function docsTable(list, { showLink = true } = {}) {
  if (!list.length) return empty('▢', 'No documents yet.');
  return `<div class="table-wrap"><table><tr><th>Document</th><th>Category</th>${showLink ? '<th>Linked to</th>' : ''}<th>Added</th><th class="r">Size</th><th></th></tr>
    ${list.map((d) => `<tr><td><b>${ICON[d.category] || '▢'} ${esc(d.title)}</b><div class="small muted">${esc(d.filename)}${d.notes ? ' · ' + esc(d.notes) : ''}</div></td>
      <td>${esc(catLabel(d.category))}${d.share_with_renters ? ' ' + badge('good', 'Renters') : ''}</td>${showLink ? `<td class="small">${linkOf(d)}</td>` : ''}
      <td class="small">${fmtDate(d.created_at)}<div class="muted">${esc(d.uploaded_by_name || '')}</div></td><td class="r small">${size(d.size)}</td>
      <td class="r" style="white-space:nowrap"><button class="btn sm" data-dl="${d.id}">Download</button>${canDelete(d) ? `<button class="btn ghost sm danger" data-deldoc="${d.id}" aria-label="Delete">✕</button>` : ''}</td></tr>`).join('')}</table></div>`;
}

function bind(el, list, again) {
  el.querySelectorAll('[data-dl]').forEach((b) => (b.onclick = () => download(list.find((d) => d.id === +b.dataset.dl))));
  el.querySelectorAll('[data-deldoc]').forEach((b) => (b.onclick = async () => {
    const d = list.find((x) => x.id === +b.dataset.deldoc);
    if (await confirmBox(`Delete "${d.title}" from the vault? This cannot be undone.`, 'Delete')) { await del(`/documents/${d.id}`); toast('Deleted'); again(); }
  }));
}

/** Upload modal. `fixed` pre-links the document ({property_id} / {investor_id} / {community_id}). */
export async function uploadModal(fixed = {}, done) {
  const role = state.user.role;
  let targets = [];
  if (!Object.keys(fixed).length) {
    const [props, invs, comms] = await Promise.all([get('/properties'), get('/investors'), role === 'realtor' ? get('/communities') : []]);
    targets = [...(role === 'realtor' ? [['', 'General (realtor only)']] : []),
      ...invs.map((i) => [`investor_id:${i.id}`, `◆ ${i.name}`]), ...props.map((p) => [`property_id:${p.id}`, `⌂ ${p.name}`]),
      ...comms.map((c) => [`community_id:${c.id}`, `▣ ${c.name}`])];
  }
  const { form } = modal({
    title: 'Add to vault',
    body: `<div class="form-grid">${field('File (up to 15 MB)', '<input type="file" name="file" required>', 'full')}
      ${field('Title', inp('title', '', 'placeholder="Defaults to the file name"'))}${field('Category', sel('category', CATEGORIES, 'other'))}
      ${targets.length ? field('Belongs to', sel('target', targets, targets[0]?.[0]), 'full') : ''}
      ${field('Notes', inp('notes', '', 'placeholder="Optional"'), 'full')}
      <label class="check full" id="shareRow"><input type="checkbox" name="share_with_renters"> Renters of this property can see and download it</label></div>`,
    submitLabel: 'Upload',
    onSubmit: async (f, close) => {
      const file = f.file.files[0];
      if (!file) throw new Error('Choose a file to upload');
      if (file.size > MAX) throw new Error('Files can be up to 15 MB');
      const link = { ...fixed };
      if (f.target?.value) { const [k, v] = f.target.value.split(':'); link[k] = +v; }
      await post('/documents', { ...link, title: f.title.value.trim(), category: f.category.value, notes: f.notes.value.trim(),
        share_with_renters: f.share_with_renters.checked, filename: file.name, content_type: file.type, data: await readFile(file) });
      close(); toast('Saved to the vault'); done?.();
    },
  });
  const share = () => {
    const t = form.target?.value || Object.keys(fixed)[0] || '';
    form.querySelector('#shareRow').hidden = !(t.startsWith('property_id') || t.startsWith('community_id'));
  };
  form.target?.addEventListener('change', share);
  share();
  form.file.onchange = () => { if (!form.title.value) form.title.value = (form.file.files[0]?.name || '').replace(/\.[^.]+$/, ''); };
}

/** A documents card for a property, investor or community page. */
export async function docsCard(el, filter, { title: heading = 'Documents', canUpload = state.user.role !== 'renter' } = {}) {
  const qs = new URLSearchParams(filter).toString();
  const list = await get(`/documents?${qs}`);
  el.innerHTML = `<div class="card"><div class="card-head"><div><h3>${esc(heading)}</h3><div class="small muted">Stored in the vault</div></div>
    ${canUpload ? '<button class="btn sm" data-up>+ Upload</button>' : ''}</div>${docsTable(list, { showLink: false })}</div>`;
  const again = () => docsCard(el, filter, { title: heading, canUpload });
  bind(el, list, again);
  el.querySelector('[data-up]')?.addEventListener('click', () => uploadModal(filter, again));
}

export async function render(page) {
  const list = await get('/documents');
  const role = state.user.role;
  let f = { cat: '', q: '' };
  page.innerHTML = `<div class="page-head"><div><h1>${role === 'renter' ? 'Documents' : 'Vault'}</h1>
      <p>${role === 'renter' ? 'Documents your property manager has shared with you.' : 'Leases, deeds, insurance, tax forms and receipts, linked to properties, investors and communities.'}</p></div>
      ${role !== 'renter' ? '<button class="btn primary" id="up">+ Upload</button>' : ''}</div>
    <div class="row" style="margin-bottom:16px"><input id="q" placeholder="Search title, file, property…" style="max-width:280px">
      <select id="cat" style="width:auto"><option value="">All categories</option>${CATEGORIES.map(([k, l]) => `<option value="${k}">${esc(l)}</option>`).join('')}</select>
      <span class="spacer"></span><span class="small muted">${list.length} documents</span></div>
    <div class="card" id="tbl"></div>
    ${role !== 'renter' ? '<p class="small muted">Investors see documents linked to their entities, properties and communities. Renters see only documents you mark as shared with renters. Files under "General" are visible to realtors only.</p>' : ''}`;
  const draw = () => {
    const shown = list.filter((d) => (!f.cat || d.category === f.cat) && (!f.q || `${d.title} ${d.filename} ${d.property_name || ''} ${d.investor_name || ''} ${d.community_name || ''}`.toLowerCase().includes(f.q)));
    const el = page.querySelector('#tbl');
    el.innerHTML = docsTable(shown, { showLink: role !== 'renter' });
    bind(el, list, () => render(page));
  };
  page.querySelector('#q').oninput = (e) => { f.q = e.target.value.toLowerCase(); draw(); };
  page.querySelector('#cat').onchange = (e) => { f.cat = e.target.value; draw(); };
  page.querySelector('#up')?.addEventListener('click', () => uploadModal({}, () => render(page)));
  draw();
}
