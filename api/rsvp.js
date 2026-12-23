// 참석 응답: 연령대·성별만 숫자로 집계 (개인 정보는 저장하지 않음)
const { redis, noDb, readBody, rateLimited, daily } = require('./_lib');

const AGES = ['10대', '20대', '30대', '40대', '50대 이상'];
const GENDERS = ['여성', '남성'];
const PARTY = ['1명', '2명', '3명', '4명', '5명 이상'];   // 본인 포함 방문 인원

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!redis) return noDb(res);

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false });
  }
  if (await rateLimited(req, 'rsvp', 3)) {
    return res.status(429).json({ ok: false, error: '잠시 후 다시 시도해 주세요.' });
  }
  const body = await readBody(req);
  const age = String(body.age || '');
  const gender = String(body.gender || '');
  const party = String(body.party || '');
  if (!AGES.includes(age) || !GENDERS.includes(gender) || !PARTY.includes(party)) {
    return res.status(400).json({ ok: false, error: '연령대, 성별, 방문 인원을 골라 주세요.' });
  }
  // 중복 막기: 같은 연결(IP)에서 같은 응답이 10분 안에 다시 오면 저장된 것으로 답하고 세지 않음
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || 'unknown';
  const fresh = await redis.set(`dup:rsvp:${ip}:${age}|${gender}|${party}`, 1, { nx: true, ex: 600 });
  if (!fresh) return res.status(200).json({ ok: true, dup: true });
  await Promise.all([
    redis.incr('rsvp:total'),
    redis.hincrby('rsvp:age', age, 1),
    redis.hincrby('rsvp:gender', gender, 1),
    redis.hincrby('rsvp:cross', `${age}|${gender}`, 1),
    redis.hincrby('rsvp:party', party, 1),
    redis.incrby('rsvp:people', PARTY.indexOf(party) + 1),   // 5명 이상은 5명으로 계산
    daily('rsvp'), daily('people', PARTY.indexOf(party) + 1),
    /^[a-z0-9_]{4,24}$/.test(String(body.ref || '')) ? daily('r:' + String(body.ref)) : null,
    // 게임 잠금 해제를 위해 확정한 응답, 친구 초대 링크로 들어와 확정한 응답은 따로 셈
    body.via === 'game_lock' ? redis.incr('rsvp:lock') : null,
    /^[a-z0-9_]{4,24}$/.test(String(body.ref || '')) ? redis.incr('rsvp:ref') : null,
    // 어떤 코드(광고·프로필·친구)로 들어와 확정했는지 코드별로 셈
    /^[a-z0-9_]{4,24}$/.test(String(body.ref || '')) ? redis.hincrby('rsvp:ref_by', String(body.ref), 1) : null,
  ]);
  return res.status(200).json({ ok: true });
};
