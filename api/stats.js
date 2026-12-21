// 관리자 집계: /admin.html 에서 비밀번호(ADMIN_KEY)로 조회
const { redis, noDb } = require('./_lib');

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!redis) return noDb(res);
  const key = process.env.ADMIN_KEY;
  const given = String(req.headers['x-admin-key'] || '');
  if (!key || given !== key) return res.status(401).json({ ok: false, error: '비밀번호가 맞지 않습니다.' });

  // 게임 순위 초기화 (관리자 페이지 버튼)
  if (req.method === 'POST' && String(req.query && req.query.action || '') === 'resetGame') {
    await redis.del('game:time', 'game:seq', 'game:owner', 'game:code');
    return res.status(200).json({ ok: true, reset: true });
  }

  const [total, age, gender, cross, guestTotal] = await Promise.all([
    redis.get('rsvp:total'),
    redis.hgetall('rsvp:age'),
    redis.hgetall('rsvp:gender'),
    redis.hgetall('rsvp:cross'),
    redis.llen('guestbook'),
  ]);
  // 게임 TOP 10 + 인증코드 (현장 확인용, 공개 API에는 코드 없음)
  // 정렬 점수 = 기록(ms) × 1,000,000 + 저장 순번 (낮을수록 위, 동일 기록이면 먼저 달성한 분이 위)
  const raw = await redis.zrange('game:time', 0, 9, { withScores: true });
  const game = [];
  for (let i = 0; i < raw.length; i += 2) {
    const name = String(raw[i]);
    game.push({ name, ms: Math.floor(Number(raw[i + 1]) / 1e6), code: String((await redis.hget('game:code', name)) || '-') });
  }
  const players = await redis.zcard('game:time');
  const [lockRsvp, refRsvp, shares, visits, party, people] = await Promise.all([redis.get('rsvp:lock'), redis.get('rsvp:ref'), redis.get('ref:shares'), redis.get('ref:visits'), redis.hgetall('rsvp:party'), redis.get('rsvp:people')]);
  return res.status(200).json({
    ok: true,
    rsvp: { total: Number(total || 0), age: age || {}, gender: gender || {}, cross: cross || {} },
    guestbook: { total: guestTotal || 0 },
    game: { top: game, players },
    party: { counts: party || {}, people: Number(people || 0) },
    invite: { lockRsvp: Number(lockRsvp || 0), refRsvp: Number(refRsvp || 0), shares: Number(shares || 0), visits: Number(visits || 0) },
  });
};
