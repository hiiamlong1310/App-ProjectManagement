import { esc, newId, num, pct } from '../util.js';
import { store } from '../store.js';
import { parseShareLink } from '../link.js';
import { folderSupported } from '../adapters/folder.js';
import { form, options, people, tagFor, avatar } from '../ui.js';

const LINK = 'pm-link';
export const savedLink = () => { try { return localStorage.getItem(LINK) ?? ''; } catch { return ''; } };
export const saveLink = (v) => { try { if (v) localStorage.setItem(LINK, v); else localStorage.removeItem(LINK); } catch { /* không lưu được cũng không sao */ } };
export const ui = { link: savedLink(), note: '', waiting: null };

export function dataView(cfg) {
  const demo = store.adapter?.kind === 'demo', p = store.project, parsed = ui.link ? parseShareLink(ui.link) : null, can = folderSupported();
  const people_ = store.all('members').sort((a, b) => a.name.localeCompare(b.name, 'vi')), lines = store.all('lines').sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return `<div class="bar"><h2>Data</h2></div>
  <p class="state">${demo ? 'You are viewing <b>sample data</b>, stored only in this browser.' : `Connected to <b>${esc(store.adapter?.label)}</b>. All changes are saved to this folder.`}</p>
  ${store.problems.length ? `<div class="warn"><b>${store.problems.length} file(s) could not be read or are duplicated.</b> This usually happens when two people edit at the same time. Open the folder to check: ${store.problems.slice(0, 5).map(esc).join(', ')}</div>` : ''}
  <section class="panel"><h3>Data folder on this computer</h3>
    <p>Choose a folder and allow the app to read and write. It can be any local folder, or one synced by OneDrive so your team shares the same data. No link is needed.</p>
    <p class="acts"><button class="primary" data-act="pick"${can ? '' : ' disabled'}>Choose folder</button>${ui.waiting ? `<button data-act="reconnect">Reopen “${esc(ui.waiting.name)}”</button>` : ''}${demo ? '' : '<button data-act="disconnect">Disconnect</button>'}</p>
    ${can ? '' : '<p class="muted">This needs Chrome or Edge on a computer, with the app open in its own tab. Previews and phones can only use sample data.</p>'}
    ${ui.note ? `<p class="err" role="alert">${esc(ui.note)}</p>` : ''}
    <details${ui.link || cfg.clientId ? ' open' : ''}><summary>Use a SharePoint sharing link (optional)</summary>
    <label><span>Folder sharing link</span><input type="url" id="link" data-change="link" value="${esc(ui.link)}" placeholder="https://company.sharepoint.com/:f:/…" autocomplete="off"></label>
    ${parsed && !parsed.ok ? `<p class="err">${esc(parsed.error)}</p>` : ''}
    ${parsed?.ok ? `<p class="ok">The folder link is valid. <a href="${esc(parsed.url)}" target="_blank" rel="noopener noreferrer">Open folder</a></p>${parsed.personal ? '<p class="warn">This is a personal OneDrive. If that account is locked, the whole team loses the data. Use a folder in a shared site instead.</p>' : ''}` : ''}
    ${cfg.clientId ? `<p><button data-act="graph"${parsed?.ok ? '' : ' disabled'}>Sign in to Microsoft and connect</button></p>` : '<p>Open the link, then select <b>Sync</b> or <b>Add shortcut to OneDrive</b>. The folder will appear in File Explorer, and you can pick it with <b>Choose folder</b> above.</p>'}</details></section>
  <section class="panel two"><div><h3>Who are you?</h3><label><span>Name recorded with your edits</span><select id="me" data-change="me">${options(people('Not selected'), store.me)}</select></label></div>
  <div><h3>Project</h3><p>${esc(p.name)}<br><span class="muted">Defect types: ${esc((p.defectTypes ?? []).join(', ') || 'not set')}. Target defect rate: ${pct(p.defectTarget, 2)}</span></p><button data-act="project">Edit project details</button></div></section>
  <section class="panel two"><div><h3>Members</h3><ul class="chips">${people_.map((m) => `<li><button data-act="member" data-id="${esc(m.id)}">${avatar(m, true)}${esc(m.name)}<small>${esc(m.role)}</small></button></li>`).join('')}</ul><button data-act="member">Add member</button></div>
  <div><h3>Production lines</h3><ul class="chips">${lines.map((l) => `<li><button data-act="lineitem" data-id="${esc(l.id)}">${esc(l.name)}</button></li>`).join('')}</ul><button data-act="lineitem">Add line</button></div></section>
  <section class="panel"><h3>Backup</h3><p>Save all the data currently open as one JSON file.</p><button data-act="export">Download backup</button> ${demo ? '<button data-act="demo-reset">Reset sample data</button>' : ''}</section>`;
}
export function editMember(id) {
  const old = store.get('members', id), m = old ?? { id: newId('m'), name: '', role: '' }, tag = tagFor('members', m.id);
  form({ title: old ? 'Edit member' : 'Add member', fields: [{ name: 'name', label: 'Name', value: m.name, required: true }, { name: 'role', label: 'Department or role', value: m.role }], onSave: (v, f) => store.save('members', { ...m, ...v }, tag(f)), onDelete: old ? () => store.remove('members', m.id, tag()) : null });
}
export function editLine(id) {
  const old = store.get('lines', id), l = old ?? { id: newId('l'), name: '' }, tag = tagFor('lines', l.id);
  form({ title: old ? 'Edit line' : 'Add line', fields: [{ name: 'name', label: 'Line name', value: l.name, required: true }], onSave: (v, f) => store.save('lines', { ...l, ...v }, tag(f)), onDelete: old ? () => store.remove('lines', l.id, tag()) : null });
}
export function editProject() {
  const p = store.project, tag = tagFor('settings', 'project');
  form({ title: 'Project details', fields: [{ name: 'name', label: 'Project name', value: p.name, required: true }, { name: 'defectTypes', label: 'Defect types, separated by commas', type: 'area', value: (p.defectTypes ?? []).join(', ') }, { name: 'defectTarget', label: 'Target defect rate (%)', type: 'number', step: 'any', value: p.defectTarget }],
    onSave: (v, f) => store.save('settings', { ...p, name: v.name, defectTypes: [...new Set(v.defectTypes.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))], defectTarget: num(v.defectTarget) }, tag(f)) });
}
