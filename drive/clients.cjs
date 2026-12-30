const { digest } = require('./archive.cjs');
const api = 'https://www.googleapis.com/drive/v3/files';
const upload = 'https://www.googleapis.com/upload/drive/v3/files';
const selection = 'id,parents,webViewLink,appProperties,shared,ownedByMe,trashed,mimeType,md5Checksum';
const folderType = 'application/vnd.google-apps.folder';
const { createHash } = require('node:crypto');
const checksum = bytes => createHash('md5').update(bytes).digest('hex');

async function checked(fetcher, url, options, action) {
  const result = await fetcher(url, { ...options, signal: AbortSignal.timeout(90000), redirect: 'error' });
  if (!result.ok) throw new Error(action + ':' + result.status);
  return result;
}

function sourceClient(env, fetcher = fetch) {
  const base = new URL(env.SUPABASE_URL);
  if (base.protocol !== 'https:') throw new Error('supabase-url');
  const key = env.WEAA_DRIVE_SUPABASE_KEY;
  const headers = { apikey: key };
  if (!key.startsWith('sb_secret_')) {
    const role = JSON.parse(Buffer.from(key.split('.')[1] || '', 'base64url').toString()).role;
    if (role !== 'service_role') throw new Error('supabase-key');
    headers.Authorization = 'Bearer ' + key;
  }
  return {
    async rows(table) {
      const rows = [];
      let after;
      while (true) {
        const url = new URL('/rest/v1/' + table, base);
        url.searchParams.set('order', 'id.asc');
        url.searchParams.set('limit', '500');
        if (after) url.searchParams.set('id', 'gt.' + after);
        const response = await checked(fetcher, url, { headers }, 'read');
        const page = await response.json();
        if (!Array.isArray(page)) throw new Error('invalid-page');
        if (!page.length) return rows;
        const next = page.at(-1).id;
        if (!next || (after && next <= after)) throw new Error('pagination');
        rows.push(...page);
        after = next;
      }
    },
    async download(path) {
      const url = new URL('/storage/v1/object/authenticated/join-attachments/' + path, base);
      const res = await fetcher(url, { headers, signal: AbortSignal.timeout(30000), redirect: 'error' });
      if (res.status === 404) return null;
      if (res.status === 400 && String((await res.json().catch(() => ({}))).statusCode) === '404') return null;
      if (!res.ok) throw new Error('download:' + res.status);
      return Buffer.from(await res.arrayBuffer());
    },
  };
}

async function driveClient(env, fetcher = fetch) {
  const scope = digest(['weaa', new URL(env.SUPABASE_URL).origin]);
  const entries = new Map();
  let auth, expires = 0;
  async function request(url, options = {}) {
    if (Date.now() >= expires) {
      const response = await checked(fetcher, 'https://oauth2.googleapis.com/token', {
        method: 'POST', body: new URLSearchParams({
          client_id: env.WEAA_GOOGLE_CLIENT_ID, client_secret: env.WEAA_GOOGLE_CLIENT_SECRET,
          refresh_token: env.WEAA_GOOGLE_REFRESH_TOKEN, grant_type: 'refresh_token',
        }),
      }, 'authorization');
      const token = await response.json();
      if (!token.access_token) throw new Error('authorization');
      auth = 'Bearer ' + token.access_token;
      expires = Date.now() + (token.expires_in - 120) * 1000;
    }
    return checked(fetcher, url, { ...options, headers: { ...options.headers, Authorization: auth } }, 'drive');
  }
  function properties(key) { return { weaa: scope, item: digest(key) }; }
  function remember(file) {
    if (!file.ownedByMe || file.shared !== false || file.trashed || !file.webViewLink || !file.appProperties?.item) throw new Error('private-folder');
    const previous = entries.get(file.appProperties.item);
    if (previous && previous.id !== file.id) throw new Error('duplicate');
    entries.set(file.appProperties.item, file);
    return file;
  }
  function find(key, parent) {
    const item = entries.get(digest(key));
    if (item && parent && !item.parents?.includes(parent)) throw new Error('folder-moved');
    return item;
  }
  return {
    async index() {
      let page;
      do {
        const url = new URL(api);
        url.searchParams.set('q', "trashed = false and appProperties has { key='weaa' and value='" + scope + "' }");
        url.searchParams.set('fields', 'nextPageToken,incompleteSearch,files(' + selection + ')');
        url.searchParams.set('pageSize', '1000');
        if (page) url.searchParams.set('pageToken', page);
        const data = await (await request(url)).json();
        if (data.incompleteSearch || !Array.isArray(data.files)) throw new Error('incomplete-index');
        data.files.forEach(remember);
        page = data.nextPageToken;
      } while (page);
    },
    find,
    async folder(key, name, parent) {
      const old = find(key, parent);
      if (old) return old;
      const metadata = { name, mimeType: folderType, appProperties: properties(key) };
      if (parent) metadata.parents = [parent];
      return remember(await (await request(api + '?fields=' + selection, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(metadata),
      })).json());
    },
    async upload(key, name, parent, mimeType, bytes, current, snapshot) {
      const metadata = { name, mimeType, appProperties: properties(key) };
      if (snapshot) Object.assign(metadata.appProperties, { snapshot, original: checksum(bytes) });
      const headers = { 'Content-Type': 'application/json', 'X-Upload-Content-Type': mimeType, 'X-Upload-Content-Length': String(bytes.length) };
      if (current) {
        const live = await request(api + '/' + current.id + '?fields=' + selection);
        const latest = await live.json();
        const tag = live.headers.get('etag');
        if (!tag || latest.trashed || latest.shared || !latest.ownedByMe || !latest.parents?.includes(parent) ||
            !latest.md5Checksum || latest.md5Checksum !== current.appProperties.original ||
            latest.appProperties?.snapshot !== current.appProperties.snapshot) throw new Error('workbook-conflict');
        headers['If-Match'] = tag;
      } else metadata.parents = [parent];
      const start = await request(upload + (current ? '/' + current.id : '') + '?uploadType=resumable&fields=' + selection, {
        method: current ? 'PATCH' : 'POST', headers, body: JSON.stringify(metadata),
      });
      const target = new URL(start.headers.get('location'));
      if (target.protocol !== 'https:' || !['www.googleapis.com', 'content.googleapis.com'].includes(target.hostname)) throw new Error('upload-host');
      const response = await request(target, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: bytes });
      return remember(await response.json());
    },
  };
}
module.exports = { driveClient, sourceClient };
