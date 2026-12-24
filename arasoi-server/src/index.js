// 入口。Origin を確かめ、部屋コードの DO に渡すだけ。部屋の判定はすべて DO 側で行う。
import { MAX_MESSAGE_BYTES } from './config.js';
export { Room } from './room.js';
export { Registry } from './registry.js';

const ALLOWED_ORIGIN = /^(https:\/\/yzrswork\.github\.io|https?:\/\/localhost(:\d+)?)$/;
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 読み違えやすい I O 0 1 を除いた32文字
const ROUTE = /^\/rooms(?:\/([A-HJ-NP-Za-hj-np-z2-9]{8})\/(join|ws))?$/;

const newCode = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => CODE_CHARS[byte % 32]).join('');

async function readBody(request) {
  const length = request.headers.get('Content-Length');
  if (length === null) return { status: 411, body: { error: 'length_required' } };
  if (!(Number(length) <= MAX_MESSAGE_BYTES)) return { status: 413, body: { error: 'too_large' } };
  try {
    return { input: await request.json() };
  } catch {
    return { status: 400, body: { error: 'bad_json' } };
  }
}

async function createRoom(env, input) {
  let result;
  // コードの衝突はまず起きないが、起きたときは引き直す
  for (let i = 0; i < 3; i++) {
    const code = newCode();
    result = await env.ROOMS.getByName(code).create(code, input);
    if (result.body.error !== 'code_taken') break;
  }
  return result;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (!ALLOWED_ORIGIN.test(origin ?? '')) return Response.json({ error: 'forbidden_origin' }, { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' };
    const reply = ({ status, body }) => Response.json(body, { status, headers });

    const route = ROUTE.exec(new URL(request.url).pathname);
    if (!route) return reply({ status: 404, body: { error: 'not_found' } });
    const code = route[1]?.toUpperCase(), action = route[2];

    if (action === 'ws') {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
        return reply({ status: 426, body: { error: 'websocket_required' } });
      }
      return env.ROOMS.getByName(code).fetch(request);
    }
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: { ...headers,
        'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    if (request.method !== 'POST') return reply({ status: 405, body: { error: 'method_not_allowed' } });

    const { input, ...invalid } = await readBody(request);
    if (invalid.status) return reply(invalid);
    return reply(action === 'join' ? await env.ROOMS.getByName(code).join(input) : await createRoom(env, input));
  },
};
