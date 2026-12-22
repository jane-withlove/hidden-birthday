// 관리자 집계: /admin.html 에서 비밀번호(ADMIN_KEY)로 조회
const crypto = require('crypto');
const { redis, noDb, rateLimited, kstDay } = require('./_lib');
// 비밀번호 비교: 길이·내용이 달라도 걸리는 시간이 같도록 (추측 공격 방지)
const same = (a, b) => { const h = (x) => crypto.createHash('sha256').update(String(x)).digest(); return crypto.timingSafeEqual(h(a), h(b)); };

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!redis) return noDb(res);
  const key = process.env.ADMIN_KEY;
  const given = String(req.headers['x-admin-key'] || '');
  // 무작위 대입 공격 방지: IP당 1분 20회, 틀린 비밀번호 15분 동안 10회까지
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  if (await rateLimited(req, 'admin', 20)) return res.status(429).json({ ok: false, error: '잠시 후 다시 시도해 주세요.' });
  const failKey = 'rl:adminfail:' + ip;
  if (Number(await redis.get(failKey) || 0) >= 10) return res.status(429).json({ ok: false, error: '비밀번호를 여러 번 틀렸어요. 15분 뒤에 다시 시도해 주세요.' });
  if (!key || !same(given, key)) {
    const n = await redis.incr(failKey); if (n === 1) await redis.expire(failKey, 900);
    return res.status(401).json({ ok: false, error: '비밀번호가 맞지 않습니다.' });
  }

  // 게임 순위 초기화 (관리자 페이지 버튼)
  if (req.method === 'POST' && String(req.query && req.query.action || '') === 'resetAll') {
    await redis.del('game:time', 'game:seq', 'game:owner', 'game:code', 'game:pin',
      'rsvp:total', 'rsvp:age', 'rsvp:gender', 'rsvp:cross', 'rsvp:party', 'rsvp:people', 'rsvp:lock', 'rsvp:ref', 'rsvp:ref_by',
      'guestbook', 'ref:shares', 'ref:visits', 'ref:shares_by', 'ref:visits_by');
    for (const d of ((await redis.smembers('d:days')) || [])) await redis.del('d:' + d);
    await redis.del('d:days');
    return res.status(200).json({ ok: true, reset: 'all' });
  }
  if (req.method === 'POST' && String(req.query && req.query.action || '') === 'resetGame') {
    await redis.del('game:time', 'game:seq', 'game:owner', 'game:code', 'game:pin');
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
  // 코드별 유입: 방문(기기) · 참가 확정
  const [vBy, rBy] = await Promise.all([redis.hgetall('ref:visits_by'), redis.hgetall('rsvp:ref_by')]);
  const codes = new Set([...Object.keys(vBy || {}), ...Object.keys(rBy || {})]);
  const byCode = [...codes].map((code) => ({ code, visits: Number((vBy || {})[code] || 0), rsvp: Number((rBy || {})[code] || 0) }))
    .sort((a, b) => b.rsvp - a.rsvp || b.visits - a.visits);
  // 📅 날짜별 통계: 기록이 있는 날 + 방명록 작성 날짜(지난 날짜도 계산)
  const days = new Set(((await redis.smembers('d:days')) || []).map(String));
  const gbDay = {};
  for (const r of ((await redis.lrange('guestbook', 0, 999)) || [])) {
    try { const e = typeof r === 'string' ? JSON.parse(r) : r; if (e && e.at) { const d = kstDay(Date.parse(e.at)); gbDay[d] = (gbDay[d] || 0) + 1; days.add(d); } } catch {}
  }
  const dayList = [...days].sort().reverse().slice(0, 30);
  const dayRows = await Promise.all(dayList.map((d) => redis.hgetall('d:' + d)));
  const daily = dayList.map((d, i) => {
    const h = dayRows[i] || {}, n = (k) => Number(h[k] || 0), src = {}, srcR = {};
    Object.keys(h).forEach((k) => { if (k.startsWith('v:')) src[k.slice(2)] = n(k); if (k.startsWith('r:')) srcR[k.slice(2)] = n(k); });
    return { day: d, pv: n('pv'), rsvp: n('rsvp'), people: n('people'), gb: Math.max(n('gb'), gbDay[d] || 0), play: n('play'), finish: n('finish'), save: n('save'), share: n('share'), src, srcR };
  });
  return res.status(200).json({
    ok: true,
    daily,
    rsvp: { total: Number(total || 0), age: age || {}, gender: gender || {}, cross: cross || {} },
    guestbook: { total: guestTotal || 0 },
    game: { top: game, players },
    party: { counts: party || {}, people: Number(people || 0) },
    invite: { lockRsvp: Number(lockRsvp || 0), refRsvp: Number(refRsvp || 0), shares: Number(shares || 0), visits: Number(visits || 0), byCode },
  });
};
