const { digest } = require('./archive.cjs');
const api = 'https://www.googleapis.com/drive/v3/files';
const upload = 'https://www.googleapis.com/upload/drive/v3/files';
const selection = 'id,name,parents,webViewLink,appProperties,shared,ownedByMe,trashed,mimeType,md5Checksum';
const folderType = 'application/vnd.google-apps.folder';
const { createHash, randomUUID } = require('node:crypto');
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
    // A workbook this app already made under another key. Updating it moves it to the new key.
    adopt(name, parent) {
      const matches = [...entries.values()].filter(file => file.name === name && file.parents?.includes(parent) &&
        file.mimeType !== folderType && file.appProperties.original);
      if (matches.length > 1) throw new Error('duplicate');
      return matches[0];
    },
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
      if (current) {
        // Drive v3 may omit the HTTP ETag. v2 returns it in the file resource.
        // Send the condition with the bytes and properties in one write.
        const file = '/drive/v2/files/' + encodeURIComponent(current.id);
        const fields = 'etag,labels(trashed),shared,ownedByMe,parents(id),md5Checksum,properties';
        const live = await request('https://www.googleapis.com' + file + '?fields=' + fields);
        const latest = await live.json();
        const tag = latest.etag || live.headers.get('etag');
        const props = Object.fromEntries((latest.properties || []).filter(p => p.visibility === 'PRIVATE').map(p => [p.key, p.value]));
        if (!tag || latest.labels?.trashed !== false || latest.shared !== false || !latest.ownedByMe ||
            !latest.parents?.some(p => p.id === parent) || !latest.md5Checksum || latest.md5Checksum !== current.appProperties.original ||
            props.snapshot !== current.appProperties.snapshot || props.item !== current.appProperties.item) throw new Error('workbook-conflict');
        const properties = Object.entries(metadata.appProperties).map(([key,value]) => ({key,value,visibility:'PRIVATE'}));
        const boundary = 'weaa-' + randomUUID();
        const body = Buffer.concat([
          Buffer.from('--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify({properties}) +
            '\r\n--' + boundary + '\r\nContent-Type: ' + mimeType + '\r\n\r\n'),
          bytes, Buffer.from('\r\n--' + boundary + '--\r\n'),
        ]);
        await request('https://www.googleapis.com/upload' + file + '?uploadType=multipart&fields=id,md5Checksum', {
          method: 'PUT', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary, 'If-Match': tag }, body,
        });
        const result = await (await request(api + '/' + current.id + '?fields=' + selection)).json();
        if (result.md5Checksum !== metadata.appProperties.original || result.appProperties?.snapshot !== snapshot) throw new Error('workbook-conflict');
        return remember(result);
      }
      metadata.parents = [parent];
      const headers = { 'Content-Type': 'application/json', 'X-Upload-Content-Type': mimeType, 'X-Upload-Content-Length': String(bytes.length) };
      const start = await request(upload + '?uploadType=resumable&fields=' + selection, {
        method: 'POST', headers, body: JSON.stringify(metadata),
      });
      const target = new URL(start.headers.get('location'));
      if (target.protocol !== 'https:' || !['www.googleapis.com', 'content.googleapis.com'].includes(target.hostname)) throw new Error('upload-host');
      const response = await request(target, { method: 'PUT', headers: { 'Content-Type': mimeType }, body: bytes });
      return remember(await response.json());
    },
  };
}
module.exports = { driveClient, sourceClient };
