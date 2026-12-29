import { esc, newId, num, pct } from '../util.js';
import { store } from '../store.js';
import { parseShareLink } from '../link.js';
import { folderSupported } from '../adapters/folder.js';
import { form, options, people, tagFor } from '../ui.js';

const LINK = 'pm-link';
export const savedLink = () => { try { return localStorage.getItem(LINK) ?? ''; } catch { return ''; } };
export const saveLink = (v) => { try { if (v) localStorage.setItem(LINK, v); else localStorage.removeItem(LINK); } catch { /* không lưu được cũng không sao */ } };
export const ui = { link: savedLink(), note: '', waiting: null };

export function dataView(cfg) {
  const demo = store.adapter?.kind === 'demo', p = store.project, parsed = ui.link ? parseShareLink(ui.link) : null, can = folderSupported();
  const people_ = store.all('members').sort((a, b) => a.name.localeCompare(b.name, 'vi')), lines = store.all('lines').sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  return `<div class="bar"><h2>Dữ liệu</h2></div>
  <p class="state">${demo ? 'Bạn đang xem <b>dữ liệu mẫu</b>, chỉ lưu trong trình duyệt này.' : `Đang kết nối: <b>${esc(store.adapter?.label)}</b>. Mọi thay đổi được ghi vào thư mục này.`}</p>
  ${store.problems.length ? `<div class="warn"><b>${store.problems.length} file không đọc được hoặc bị trùng.</b> Thường là do hai người sửa cùng lúc. Hãy mở thư mục để kiểm tra: ${store.problems.slice(0, 5).map(esc).join(', ')}</div>` : ''}
  <section class="panel"><h3>Kết nối thư mục SharePoint</h3>
    <label><span>1. Dán link chia sẻ của thư mục</span><input type="url" id="link" data-change="link" value="${esc(ui.link)}" placeholder="https://congty.sharepoint.com/:f:/…" autocomplete="off"></label>
    ${parsed && !parsed.ok ? `<p class="err">${esc(parsed.error)}</p>` : ''}
    ${parsed?.ok ? `<p class="ok">Link thư mục hợp lệ. <a href="${esc(parsed.url)}" target="_blank" rel="noopener noreferrer">Mở thư mục</a></p>${parsed.personal ? '<p class="warn">Đây là OneDrive của một cá nhân. Nếu tài khoản đó bị khóa, cả nhóm mất dữ liệu. Nên chuyển sang thư mục trong một Site chung.</p>' : ''}` : ''}
    ${cfg.clientId ? `<p><button class="primary" data-act="graph"${parsed?.ok ? '' : ' disabled'}>2. Đăng nhập Microsoft và kết nối</button></p>` : `<p>2. Trên trang SharePoint vừa mở, bấm <b>Đồng bộ</b> (Sync) hoặc <b>Thêm lối tắt vào OneDrive</b> (Add shortcut to OneDrive). Thư mục sẽ xuất hiện trong File Explorer.</p>
    <p>3. Chọn đúng thư mục đó và cho phép app đọc, ghi.</p>`}
    <p><button class="${cfg.clientId ? '' : 'primary'}" data-act="pick"${can ? '' : ' disabled'}>Chọn thư mục đã đồng bộ</button> ${ui.waiting ? `<button data-act="reconnect">Mở lại “${esc(ui.waiting.name)}”</button>` : ''} ${demo ? '' : '<button data-act="disconnect">Ngắt kết nối</button>'}</p>
    ${can ? '' : '<p class="muted">Bước này cần Chrome hoặc Edge trên máy tính, mở app ở trang riêng. Bản xem thử và điện thoại chỉ dùng được dữ liệu mẫu.</p>'}
    ${ui.note ? `<p class="err" role="alert">${esc(ui.note)}</p>` : ''}</section>
  <section class="panel two"><div><h3>Bạn là ai</h3><label><span>Tên ghi trong lịch sử sửa</span><select id="me" data-change="me">${options(people('Chưa chọn'), store.me)}</select></label></div>
  <div><h3>Dự án</h3><p>${esc(p.name)}<br><span class="muted">Loại lỗi: ${esc((p.defectTypes ?? []).join(', ') || 'chưa đặt')}. Mục tiêu tỉ lệ lỗi: ${pct(p.defectTarget, 2)}</span></p><button data-act="project">Sửa thông tin dự án</button></div></section>
  <section class="panel two"><div><h3>Thành viên</h3><ul class="chips">${people_.map((m) => `<li><button data-act="member" data-id="${esc(m.id)}">${esc(m.name)}<small>${esc(m.role)}</small></button></li>`).join('')}</ul><button data-act="member">Thêm thành viên</button></div>
  <div><h3>Line sản xuất</h3><ul class="chips">${lines.map((l) => `<li><button data-act="lineitem" data-id="${esc(l.id)}">${esc(l.name)}</button></li>`).join('')}</ul><button data-act="lineitem">Thêm line</button></div></section>
  <section class="panel"><h3>Sao lưu</h3><p>Lấy toàn bộ dữ liệu đang mở thành một file JSON.</p><button data-act="export">Tải bản sao lưu</button> ${demo ? '<button data-act="demo-reset">Đặt lại dữ liệu mẫu</button>' : ''}</section>`;
}
export function editMember(id) {
  const old = store.get('members', id), m = old ?? { id: newId('m'), name: '', role: '' }, tag = tagFor('members', m.id);
  form({ title: old ? 'Sửa thành viên' : 'Thêm thành viên', fields: [{ name: 'name', label: 'Tên', value: m.name, required: true }, { name: 'role', label: 'Bộ phận hoặc vai trò', value: m.role }], onSave: (v, f) => store.save('members', { ...m, ...v }, tag(f)), onDelete: old ? () => store.remove('members', m.id, tag()) : null });
}
export function editLine(id) {
  const old = store.get('lines', id), l = old ?? { id: newId('l'), name: '' }, tag = tagFor('lines', l.id);
  form({ title: old ? 'Sửa line' : 'Thêm line', fields: [{ name: 'name', label: 'Tên line', value: l.name, required: true }], onSave: (v, f) => store.save('lines', { ...l, ...v }, tag(f)), onDelete: old ? () => store.remove('lines', l.id, tag()) : null });
}
export function editProject() {
  const p = store.project, tag = tagFor('settings', 'project');
  form({ title: 'Thông tin dự án', fields: [{ name: 'name', label: 'Tên dự án', value: p.name, required: true }, { name: 'defectTypes', label: 'Các loại lỗi, cách nhau bằng dấu phẩy', type: 'area', value: (p.defectTypes ?? []).join(', ') }, { name: 'defectTarget', label: 'Mục tiêu tỉ lệ lỗi (%)', type: 'number', step: 'any', value: p.defectTarget }],
    onSave: (v, f) => store.save('settings', { ...p, name: v.name, defectTypes: [...new Set(v.defectTypes.split(/[,\n]/).map((s) => s.trim()).filter(Boolean))], defectTarget: num(v.defectTarget) }, tag(f)) });
}
