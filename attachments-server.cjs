const { randomUUID } = require('node:crypto');
const { S3Client, PutObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const FILE_TYPES = new Map([['image/jpeg', 'jpg'], ['image/png', 'png'], ['application/pdf', 'pdf']]);
const OBJECT_PATH = /^(join-forms|company-sales)\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{1,100}\.(jpg|png|pdf)$/;

function reply(response, status, body) {
  // Rejected requests may still have an unread upload body. Never reuse that connection.
  if (status >= 400) response.shouldKeepAlive = false;
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  response.end(JSON.stringify(body));
}

async function readBody(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) {
      const error = new Error('الملف يتجاوز الحجم المسموح.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function validFile(bytes, type) {
  if (type === 'image/jpeg') return bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (type === 'image/png') return bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  return type === 'application/pdf' && bytes.subarray(0, 5).toString('ascii') === '%PDF-';
}

function createAttachmentHandler({ env = process.env, fetchImpl = fetch, storage } = {}) {
  let client;
  const uploads = new Map();
  const config = () => {
    if (!env.R2_ACCOUNT_ID || !env.R2_BUCKET_NAME || !env.R2_ACCESS_KEY_ID || !env.R2_SECRET_ACCESS_KEY) return null;
    return {
      region: 'auto', endpoint: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: env.R2_ACCESS_KEY_ID, secretAccessKey: env.R2_SECRET_ACCESS_KEY },
    };
  };
  const store = storage || {
    async put(key, bytes, type) {
      client ||= new S3Client(config());
      await client.send(new PutObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key: key, Body: bytes, ContentType: type, CacheControl: 'private, no-store' }), { abortSignal: AbortSignal.timeout(30000) });
    },
    async sign(key) {
      client ||= new S3Client(config());
      return getSignedUrl(client, new GetObjectCommand({ Bucket: env.R2_BUCKET_NAME, Key: key, ResponseCacheControl: 'private, no-store' }), { expiresIn: 60 });
    },
  };
  async function requireAdmin(request) {
    const url = env.SUPABASE_URL;
    const apiKey = env.SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_ANON_KEY;
    if (!url || !apiKey) return 503;
    const authorization = request.headers.authorization || '';
    if (!/^Bearer \S{1,8192}$/.test(authorization)) return 401;
    const headers = { Authorization: authorization, apikey: apiKey };
    const userResponse = await fetchImpl(`${url}/auth/v1/user`, { headers, signal: AbortSignal.timeout(10000) });
    if (!userResponse.ok) return userResponse.status >= 500 ? 502 : 401;
    const user = await userResponse.json();
    if (!/^[0-9a-f-]{36}$/.test(user.id || '')) return 401;
    const memberResponse = await fetchImpl(`${url}/rest/v1/admin_members?user_id=eq.${user.id}&active=eq.true&select=user_id&limit=1`, { headers, signal: AbortSignal.timeout(10000) });
    if (!memberResponse.ok) return 502;
    const members = await memberResponse.json();
    return Array.isArray(members) && members.some(member => member.user_id === user.id) ? 200 : 403;
  }

  return async function handleAttachments(request, response, route) {
    try {
      if (request.method !== 'POST') { reply(response, 405, { message: 'الطريقة غير مدعومة.' }); return; }
      const origin = request.headers.origin;
      const expected = env.SITE_URL ? new URL(env.SITE_URL).origin : `http://${request.headers.host}`;
      if (!origin || origin !== expected || request.headers['sec-fetch-site'] === 'cross-site') {
        reply(response, 403, { message: 'مصدر الطلب غير مسموح.' }); return;
      }
      if (!config()) { reply(response, 503, { message: 'خدمة المرفقات غير متاحة حاليًا.' }); return; }
      if (route === '/api/attachments/upload') {
        const url = new URL(request.url, 'http://localhost');
        const folder = url.searchParams.get('folder');
        const documentKey = url.searchParams.get('key');
        const type = request.headers['content-type']?.split(';')[0].trim();
        if (!['join-forms', 'company-sales'].includes(folder) || !/^[A-Za-z0-9_-]{1,100}$/.test(documentKey || '') || !FILE_TYPES.has(type)) {
          reply(response, 422, { message: 'نوع المرفق أو بياناته غير صالحة.' }); return;
        }
        const declaredSize = Number(request.headers['content-length']);
        if (!Number.isSafeInteger(declaredSize) || declaredSize <= 0 || declaredSize > MAX_FILE_BYTES) {
          reply(response, 413, { message: 'حجم المرفق المسموح من 1 بايت إلى 5 ميجابايت.' }); return;
        }
        // Bound each server process's public upload rate. Do not trust user-supplied proxy/IP headers.
        const now = Date.now();
        for (const [ip, value] of uploads) if (value.expires <= now) uploads.delete(ip);
        const ip = request.socket.remoteAddress || 'unknown';
        const usage = uploads.get(ip) || { count: 0, expires: now + 600000 };
        if (usage.count >= 120 || uploads.size >= 10000) { reply(response, 429, { message: 'طلبات رفع كثيرة. حاول بعد قليل.' }); return; }
        usage.count += 1; uploads.set(ip, usage);
        const bytes = await readBody(request, MAX_FILE_BYTES);
        if (bytes.length !== declaredSize || !validFile(bytes, type)) {
          reply(response, 422, { message: 'محتوى الملف لا يطابق نوعه.' }); return;
        }
        const key = `${folder}/${randomUUID()}/${documentKey}.${FILE_TYPES.get(type)}`;
        await store.put(key, bytes, type);
        reply(response, 201, { path: `r2:${key}` }); return;
      }
      if (route === '/api/attachments/sign') {
        const status = await requireAdmin(request);
        if (status !== 200) { reply(response, status, { message: status === 503 ? 'خدمة المرفقات غير متاحة حاليًا.' : 'سجّل الدخول بحساب إدارة مصرح له لفتح المرفق.' }); return; }
        let body;
        try { body = JSON.parse((await readBody(request, 8192)).toString()); }
        catch { reply(response, 400, { message: 'بيانات المرفق غير صالحة.' }); return; }
        const key = typeof body?.path === 'string' && body.path.startsWith('r2:') ? body.path.slice(3) : '';
        if (!OBJECT_PATH.test(key)) { reply(response, 422, { message: 'مسار المرفق غير صالح.' }); return; }
        reply(response, 200, { url: await store.sign(key), expiresIn: 60 }); return;
      }
      reply(response, 404, { message: 'المسار غير موجود.' });
    } catch (error) {
      // Never log private object names, signed URLs, credentials, or request bodies.
      console.error('Attachment service failed:', error.name || 'Error');
      reply(response, error.status === 413 ? 413 : 502, { message: 'تعذر معالجة المرفق. حاول مرة أخرى.' });
    }
  };
}

module.exports = { createAttachmentHandler, MAX_FILE_BYTES };
