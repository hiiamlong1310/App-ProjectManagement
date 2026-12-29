import { ConflictError } from './common.js';
import { encodeShareUrl } from '../link.js';
import { safeId } from '../util.js';

const API = 'https://graph.microsoft.com/v1.0';

/* Đọc ghi thẳng thư mục trong link chia sẻ qua Microsoft Graph.
   Cần IT đăng ký app, vì Graph luôn yêu cầu đăng nhập Microsoft. */
export class GraphAdapter {
  kind = 'graph';
  #cache = new Map();
  constructor(getToken, driveId, rootId, name) {
    this.getToken = getToken; this.label = `SharePoint: ${name}`;
    this.base = `${API}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(rootId)}`;
  }
  static async open(getToken, shareUrl) {
    const res = await fetch(`${API}/shares/${encodeShareUrl(shareUrl)}/driveItem`, {
      headers: { Authorization: `Bearer ${await getToken()}`, Prefer: 'redeemSharingLink' },
    });
    if (!res.ok) throw new Error(explain(res.status));
    const item = await res.json();
    if (!item.folder) throw new Error('This link does not point to a folder.');
    return new GraphAdapter(getToken, item.parentReference.driveId, item.id, item.name);
  }
  async #call(url, init = {}, tries = 3) {
    const res = await fetch(url, { ...init, headers: { ...init.headers, Authorization: `Bearer ${await this.getToken()}` } });
    if ((res.status === 429 || res.status === 503) && tries > 1) {
      const wait = Math.min(Number(res.headers.get('Retry-After')) || 2, 30);
      await new Promise((r) => setTimeout(r, wait * 1000));
      return this.#call(url, init, tries - 1);
    }
    return res;
  }
  #path(coll, id) { return `${this.base}:/${coll}/${id}.json:`; }
  async list(coll) {
    const files = [], records = [], problems = [];
    let url = `${this.base}:/${coll}:/children?$top=200`;
    while (url) {
      const res = await this.#call(url);
      if (res.status === 404) return { records, problems };
      if (!res.ok) throw new Error(explain(res.status));
      const page = await res.json();
      files.push(...page.value.filter((f) => f.file && f.name.endsWith('.json')));
      url = page['@odata.nextLink'];
    }
    const queue = [...files];
    const worker = async () => {
      for (let f; (f = queue.shift());) {
        const id = f.name.slice(0, -5), key = `${coll}/${id}`, hit = this.#cache.get(key);
        if (hit?.tag === f.eTag) { records.push({ id, data: structuredClone(hit.data), tag: f.eTag }); continue; }
        // downloadUrl đã có sẵn quyền tạm thời, không gửi kèm token.
        const res = await fetch(f['@microsoft.graph.downloadUrl']);
        if (!res.ok) throw new Error(explain(res.status));
        let data = null;
        try { data = await res.json(); } catch { /* file hỏng */ }
        if (!safeId(id) || data?.id !== id) { problems.push(`${coll}/${f.name}`); continue; }
        this.#cache.set(key, { data, tag: f.eTag });
        records.push({ id, data: structuredClone(data), tag: f.eTag });
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    return { records, problems };
  }
  async #current(coll, id) {
    const res = await this.#call(this.#path(coll, id).slice(0, -1));
    if (res.status === 404) return undefined;
    if (!res.ok) throw new Error(explain(res.status));
    return (await res.json()).eTag;
  }
  async put(coll, id, data, tag) {
    if (tag !== null && (await this.#current(coll, id)) !== (tag ?? undefined)) throw new ConflictError();
    const res = await this.#call(`${this.#path(coll, id)}/content`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json', ...(tag ? { 'If-Match': tag } : {}) }, body: JSON.stringify(data, null, 1),
    });
    if (res.status === 412 || res.status === 409) throw new ConflictError();
    if (!res.ok) throw new Error(explain(res.status));
    const next = (await res.json()).eTag;
    this.#cache.set(`${coll}/${id}`, { data: structuredClone(data), tag: next });
    return next;
  }
  async remove(coll, id, tag) {
    const res = await this.#call(this.#path(coll, id).slice(0, -1), { method: 'DELETE', headers: tag ? { 'If-Match': tag } : {} });
    if (res.status === 412) throw new ConflictError();
    if (!res.ok && res.status !== 404) throw new Error(explain(res.status));
    this.#cache.delete(`${coll}/${id}`);
  }
}

function explain(status) {
  if (status === 401) return 'Your session has expired. Connect again.';
  if (status === 403) return 'Your account or this app does not have access to this folder.';
  if (status === 404) return 'The folder in this link was not found.';
  if (status === 423) return 'The file is locked. Try again in a few minutes.';
  return `SharePoint returned error ${status}. Try again.`;
}

let msalApp;
export async function signIn(cfg) {
  if (!globalThis.msal) {
    await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/msal-browser.min.js'; s.onload = ok; s.onerror = () => no(new Error('The sign-in library could not be loaded.')); document.head.append(s); });
  }
  if (!msalApp) {
    msalApp = new globalThis.msal.PublicClientApplication({
      auth: { clientId: cfg.clientId, authority: `https://login.microsoftonline.com/${cfg.tenant}`, redirectUri: new URL('auth.html', location.href).href },
      cache: { cacheLocation: 'sessionStorage' },
    });
    await msalApp.initialize();
  }
  const scopes = cfg.scopes;
  const account = msalApp.getAllAccounts()[0] ?? (await msalApp.loginPopup({ scopes })).account;
  return async () => {
    try { return (await msalApp.acquireTokenSilent({ scopes, account })).accessToken; } catch (e) {
      if (!(e instanceof globalThis.msal.InteractionRequiredAuthError)) throw e;
      return (await msalApp.acquireTokenPopup({ scopes, account })).accessToken;
    }
  };
}
