// 친구 초대 집계: 공유 버튼 클릭 수, 초대 링크로 들어온 기기 수 (개인 정보 저장 없음)
const { redis, noDb, readBody, rateLimited, daily } = require('./_lib');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!redis) return noDb(res);
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ ok: false }); }
  if (await rateLimited(req, 'ref', 20)) return res.status(429).json({ ok: false });
  const b = await readBody(req);
  // 전체 방문: 같은 브라우저는 하루 1번만 보냄 (개인 정보 없음)
  if (b.action === 'pv') { await daily('pv'); return res.status(200).json({ ok: true }); }
  if (b.action === 'fin') { await daily('finish'); return res.status(200).json({ ok: true }); }   // 게임 완주
  const ref = String(b.ref || '');
  if (!/^[a-z0-9_]{4,24}$/.test(ref)) return res.status(400).json({ ok: false });
  if (b.action === 'share') {
    await Promise.all([redis.incr('ref:shares'), redis.hincrby('ref:shares_by', ref, 1), daily('share')]);
  } else if (b.action === 'visit') {
    await Promise.all([redis.incr('ref:visits'), redis.hincrby('ref:visits_by', ref, 1), daily('v:' + ref)]);
  } else return res.status(400).json({ ok: false });
  return res.status(200).json({ ok: true });
};
