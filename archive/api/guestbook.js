// 방명록: GET 최신 50개 조회, POST 새 메시지 저장
const { redis, noDb, readBody, rateLimited, daily } = require('./_lib');

const PRESETS = [
  '생일 축하합니다!',
  '행복한 하루 보내세요 🎂',
  '다음엔 꼭 갈게요!',
  '메리 크리스마스 & 해피 버스데이 🎄',
];

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!redis) return noDb(res);

  if (req.method === 'GET') {
    const rows = await redis.lrange('guestbook', 0, 49);
    const list = rows.map((r) => (typeof r === 'string' ? JSON.parse(r) : r));
    const total = await redis.llen('guestbook');
    return res.status(200).json({ ok: true, total, list });
  }

  if (req.method === 'POST') {
    if (await rateLimited(req, 'gb', 5)) {
      return res.status(429).json({ ok: false, error: '잠시 후 다시 남겨 주세요.' });
    }
    const body = await readBody(req);
    const message = String(body.message || '').trim().slice(0, 200);
    const name = String(body.name || '').trim().slice(0, 20) || '익명';
    if (!message) return res.status(400).json({ ok: false, error: '메시지를 입력해 주세요.' });
    const entry = {
      name,
      message,
      preset: PRESETS.includes(message),
      at: new Date().toISOString(),
    };
    await redis.lpush('guestbook', JSON.stringify(entry));
    await daily('gb');
    return res.status(200).json({ ok: true, entry });
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ ok: false });
};
