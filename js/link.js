// Đọc link chia sẻ SharePoint/OneDrive mà người dùng dán vào.
export function parseShareLink(text) {
  const raw = String(text ?? '').trim();
  // Link hay bị dán lặp hai lần dính liền nhau, nên chỉ lấy link đầu tiên.
  const first = raw.match(/https:\/\/[^\s"'<>]+?(?=h?ttps?:\/\/|[\s"'<>]|$)/i)?.[0];
  if (!first) return { ok: false, error: 'No valid link found. The link must start with https://' };
  let url;
  try { url = new URL(first); } catch { return { ok: false, error: 'This link could not be read. Copy it again from SharePoint.' }; }
  if (!/\.sharepoint\.com$/i.test(url.hostname)) {
    return { ok: false, error: 'This is not a company SharePoint or OneDrive link.' };
  }
  const kind = url.pathname.match(/^\/:([a-z]):\//i)?.[1]?.toLowerCase();
  if (kind && kind !== 'f') return { ok: false, error: 'This link points to a file. Paste a folder link instead.' };
  url.searchParams.delete('email'); // địa chỉ email không cần cho việc mở link
  return { ok: true, url: url.href, personal: /-my\.sharepoint\.com$/i.test(url.hostname) };
}

// Cách mã hóa theo tài liệu Microsoft Graph "Access shared items".
export function encodeShareUrl(url) {
  const bin = String.fromCharCode(...new TextEncoder().encode(url));
  return `u!${btoa(bin).replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-')}`;
}
