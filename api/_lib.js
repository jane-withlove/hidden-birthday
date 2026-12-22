// 공통 도구: Redis 연결, 요청 본문 읽기, 간단한 도배 방지
const { Redis } = require('@upstash/redis');

// 버셀 마켓플레이스의 Upstash Redis를 연결하면 아래 두 이름 중 하나로 환경변수가 생깁니다.
const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

const redis = url && token ? new Redis({ url, token }) : null;

function noDb(res) {
  res.status(500).json({ ok: false, error: '저장소가 연결되지 않았습니다. 버셀에서 Upstash Redis를 연결해 주세요.' });
}

async function readBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return await new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 10000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

// 같은 IP에서 1분에 limit번까지만 저장 허용
async function rateLimited(req, name, limit) {
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const key = `rl:${name}:${ip}`;
  const n = await redis.incr(key);
  if (n === 1) await redis.expire(key, 60);
  return n > limit;
}

// 📅 날짜별 통계 (한국 시간 기준): d:YYYY-MM-DD 해시에 항목별로 더함, 90일 뒤 자동 삭제
const kstDay = (ms) => new Date((ms || Date.now()) + 9 * 3600 * 1000).toISOString().slice(0, 10);
async function daily(field, n) {
  try { const k = 'd:' + kstDay(); await redis.hincrby(k, field, n || 1); await redis.expire(k, 90 * 86400); await redis.sadd('d:days', kstDay()); } catch {}
}

module.exports = { redis, noDb, readBody, rateLimited, kstDay, daily };
