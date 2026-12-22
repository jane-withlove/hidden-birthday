// 미니게임 랭킹: 240m 완주 시간이 빠를수록 1등
// GET: TOP 10 / POST {action:'start'}: 출발 기록 / POST {action:'save'}: 완주 기록 저장
// - 닉네임은 처음 쓴 기기만 사용 가능, 닉네임마다 인증코드 발급 (관리자 페이지에서만 조회)
// - 동일 기록이면 먼저 달성한 사람이 위 (저장 순번을 함께 기록)
const crypto = require('crypto');
const { redis, noDb, readBody, rateLimited, daily } = require('./_lib');

// 기록 마감: 2026-12-25 11:00 (한국 시간). 이후에는 게임은 되지만 기록은 받지 않음
const DEADLINE = Date.parse('2026-12-25T11:00:00+09:00');

// 게임 규칙 (public/game.js 와 같아야 함)
const TOTAL_M = 240, SPEED0 = 7.5, SPEED1 = 11;
const BOOST_MUL = 1.5, BOOST_T = 2;
const ANGEL_NEED = 4, ANGEL_MAX = 3, FLY_T = 2, FLY_MUL = 1.7, CHEER_T = 3, CHEER_MUL = 1.3;
const PED_MAX = 10, PED_MS = 200, MASTER_MS = 500, PERF_MS = 100, TEMPT_MS = 2000, MAX_TEMPT = 10;
const GIFT_MS = 300, MAX_GIFTS = 12, MAX_BOOSTS = 10, MAX_OBS = 60;
// 부스터·대시 없이 달릴 때 걸리는 시간(초) — 속도가 7.5 → 11 로 일정하게 오르는 경우
const BASE_SEC = TOTAL_M / (SPEED1 - SPEED0) * Math.log(SPEED1 / SPEED0);
const BOOST_SAVE = BOOST_T * (BOOST_MUL - 1);   // 부스터 1번으로 줄일 수 있는 최대 시간(초)
const ANGEL_SAVE = Math.max(FLY_T * (FLY_MUL - 1), CHEER_T * (CHEER_MUL - 1));   // 천사 1번으로 줄일 수 있는 최대 시간(초)

const RANK = 'game:time';   // 천사·악마 규칙 시즌 (관리자 페이지에서 초기화 가능)   // 정렬 점수 = 기록(ms) × 1,000,000 + 저장 순번  → 낮을수록 위
const SEQ_BASE = 1e6;
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 헷갈리는 0/O, 1/I/L 제외
const newCode = () => 'HB-' + Array.from({ length: 4 }, () => CODE_CHARS[crypto.randomInt(CODE_CHARS.length)]).join('');
const toMs = (v) => Math.floor(Number(v) / SEQ_BASE);
// 닉네임 비밀번호(숫자 4자리): 해시로만 저장, 닉네임마다 10분에 5번까지 틀릴 수 있음
const pinHash = (name, pin) => crypto.createHash('sha256').update('hb-pin|' + name + '|' + pin).digest('hex');
async function checkPin(name, pin, token, allowCreate) {
  if (!/^\d{4}$/.test(pin)) return { status: 400, body: { ok: false, pinBad: true, error: '비밀번호 숫자 4자리를 입력해 주세요.' } };
  const failKey = 'rl:pin:' + name;
  if (Number(await redis.get(failKey) || 0) >= 5) return { status: 429, body: { ok: false, error: '비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 시도해 주세요.' } };
  const h = pinHash(name, pin), saved = await redis.hget('game:pin', name);
  if (saved) {
    if (String(saved) === h) return null;
  } else if (allowCreate) {
    // 비밀번호가 없는 예전 닉네임: 처음 쓴 브라우저에서만 비밀번호를 정할 수 있음
    const owner = await redis.hget('game:owner', name);
    if (owner && String(owner) !== 't:' + token) return { status: 409, body: { ok: false, taken: true, error: '이미 다른 분이 쓰는 닉네임이에요. 다른 닉네임을 써 주세요.' } };
    if (await redis.hsetnx('game:pin', name, h)) return null;
    if (String(await redis.hget('game:pin', name)) === h) return null;
  } else {
    return { status: 404, body: { ok: false, error: '그 닉네임의 기록을 찾지 못했어요.' } };
  }
  const n = await redis.incr(failKey); if (n === 1) await redis.expire(failKey, 600);
  return { status: 401, body: { ok: false, pinWrong: true, error: saved ? '이미 쓰는 닉네임이에요. 내 닉네임이면 비밀번호를 확인해 주세요.' : '비밀번호가 맞지 않아요.' } };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (!redis) return noDb(res);
  const closed = Date.now() >= DEADLINE;

  if (req.method === 'GET') {
    const raw = await redis.zrange(RANK, 0, 9, { withScores: true });
    const top = [];
    for (let i = 0; i < raw.length; i += 2) top.push({ name: String(raw[i]), ms: toMs(raw[i + 1]) });
    return res.status(200).json({ ok: true, top, closed, deadline: DEADLINE });
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ ok: false });
  }

  const b = await readBody(req);
  if (closed) return res.status(403).json({ ok: false, closed: true, error: '12/25 오전 11시에 기록이 마감됐어요. 게임은 계속 즐길 수 있어요!' });

  // 출발: 서버 시각 기록 (15분 보관)
  if (b.action === 'start') {
    if (await rateLimited(req, 'start', 40)) return res.status(429).json({ ok: false, error: '잠시 후 다시 시도해 주세요.' });
    const runId = crypto.randomBytes(12).toString('hex');
    await redis.set('run:' + runId, Date.now(), { ex: 900 });
    await daily('play');
    return res.status(200).json({ ok: true, runId });
  }

  // 내 인증코드 다시 보기: 닉네임 + 비밀번호
  if (b.action === 'code') {
    if (await rateLimited(req, 'code', 10)) return res.status(429).json({ ok: false, error: '잠시 후 다시 시도해 주세요.' });
    const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 10);
    if (!name) return res.status(400).json({ ok: false, error: '닉네임을 입력해 주세요.' });
    const bad = await checkPin(name, String(b.pin || ''), '', false);
    if (bad) return res.status(bad.status).json(bad.body);
    const code = await redis.hget('game:code', name), sc = await redis.zscore(RANK, name);
    if (!code || sc == null) return res.status(404).json({ ok: false, error: '그 닉네임의 기록을 찾지 못했어요.' });
    return res.status(200).json({ ok: true, name, code: String(code), best: toMs(sc), rank: (await redis.zrank(RANK, name)) + 1 });
  }

  // 완주 기록 저장
  if (await rateLimited(req, 'score', 6)) return res.status(429).json({ ok: false, error: '잠시 후 다시 시도해 주세요.' });
  const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 10);
  const token = String(b.token || ''), runId = String(b.runId || '');
  const runMs = Math.round(Number(b.runMs));
  const gifts = Math.floor(Number(b.gifts)), boosts = Math.floor(Number(b.boosts)), angels = Math.floor(Number(b.angels)), tempts = Math.floor(Number(b.tempts || 0)), perfects = Math.floor(Number(b.perfects || 0)), master = b.master === true, peds = Math.floor(Number(b.peds || 0)), passed = Math.floor(Number(b.passed));
  const int = (v, max) => Number.isFinite(v) && v >= 0 && v <= max;

  if (!name) return res.status(400).json({ ok: false, error: '닉네임을 입력해 주세요.' });
  if (!/^[a-f0-9]{32}$/.test(token) || !/^[a-f0-9]{24}$/.test(runId)) return res.status(400).json({ ok: false, error: '잠시 후 다시 시도해 주세요.' });

  // 닉네임 + 비밀번호 확인 (틀려도 이번 기록은 다시 저장할 수 있게 출발 기록을 지우기 전에 확인)
  const bad = await checkPin(name, String(b.pin || ''), token, true);
  if (bad) return res.status(bad.status).json(bad.body);

  const startAt = Number(await redis.get('run:' + runId));
  if (!startAt) return res.status(400).json({ ok: false, error: '출발 기록을 확인하지 못했어요. 다시 달려 주세요.' });
  await redis.del('run:' + runId);   // 한 번 달린 기록은 한 번만 저장
  const elapsed = Date.now() - startAt;

  const minSec = (BASE_SEC - BOOST_SAVE * boosts - ANGEL_SAVE * angels) * 0.97;
  const valid =
    b.finished === true &&
    int(gifts, MAX_GIFTS) && int(boosts, MAX_BOOSTS) && int(passed, MAX_OBS) && int(angels, Math.min(ANGEL_MAX, Math.floor(passed / ANGEL_NEED))) && int(tempts, MAX_TEMPT) && int(perfects, passed) && (!master || angels === ANGEL_MAX) && int(peds, PED_MAX) &&
    Number.isFinite(runMs) && runMs >= minSec * 1000 && runMs <= 180000 &&
    runMs <= elapsed + 400;   // 실제로 흐른 시간보다 짧은 기록은 불가
  if (!valid) return res.status(400).json({ ok: false, error: '기록을 확인할 수 없어요. 다시 달려 주세요.' });

  await redis.hsetnx('game:owner', name, 't:' + token);   // 처음 쓴 브라우저 기록 (참고용)
  // 인증코드: 닉네임마다 하나, 처음 저장할 때 만들고 이후엔 그대로
  await redis.hsetnx('game:code', name, newCode());
  const code = String(await redis.hget('game:code', name));

  const recordMs = Math.max(0, runMs + tempts * TEMPT_MS - gifts * GIFT_MS - perfects * PERF_MS - (master ? MASTER_MS : 0) - peds * PED_MS);
  const seq = await redis.incr('game:seq');
  await redis.zadd(RANK, { lt: true }, { score: recordMs * SEQ_BASE + (seq % SEQ_BASE), member: name });
  const best = toMs(await redis.zscore(RANK, name));
  const rank = (await redis.zrank(RANK, name)) + 1;
  const players = await redis.zcard(RANK);
  await daily('save');
  return res.status(200).json({ ok: true, rank, best, record: recordMs, players, code });
};
