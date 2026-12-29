/* 뚝섬역 1번 출구 → separates 3D 달리기 미니게임 (three.js r128, 전역 THREE 필요)
   실제 경로: 1번 출구 → 고가 아래 → 교차로·횡단보도 → 가로수길 → separates */
(() => {
  'use strict';
  // ---- 규칙 (api/score.js 와 같아야 함) ----
  const TOTAL = 240, SPEED0 = 7.5, SPEED1 = 11;        // 거리(m)와 시작·끝 기본 속도(m/s)
  const GRAV = -42, FALL_MUL = 2.5, JUMP_V = 12.43, AIR_V = 10, JUMP_BUF = .15;   // 높이 약 1.84m, 내려올 땐 1.7배 빠르게 (체공 약 0.52초)
  const BOOST_MUL = 1.5, BOOST_T = 2;                   // ⚡ 부스터: 2초 동안 1.5배
  // 😇 천사: 장애물 4개를 넘을 때마다 1번 충전, 한 판 최대 3번
  const ANGEL_NEED = 4, ANGEL_MAX = 3;
  const FLY_T = 2, FLY_MUL = 1.7;        // 날개 비행: 2초 무적 + 1.7배
  const CHEER_T = 3, CHEER_MUL = 1.3;    // 응원단: 3초 1.3배 + 선물 자석
  const DJ_MAX = 3, DJ_T = 3, PED_N = 10, PED_SEC = .2, MASTER_SEC = .5, PERF_SEC = .1, GRACE_T = 1, TEMPT_SEC = 2;                   // 유혹 미끼를 밟으면 기록 +2초
  const DEVIL_V = 5.5;                   // 돌발 악마가 달려오는 속도(m/s)
  const GIFT_SEC = .3, MAX_GIFTS = 12, MAX_BOOSTS = 10; // 🎁 선물 하나당 기록 -0.3초

  // 실제 경로 구간 (게임 속 m)
  const SEC = [
    { from: 0,   to: 72,  name: '고가 아래 직진' },
    { from: 72,  to: 112, name: '교차로' },
    { from: 112, to: 132, name: '횡단보도 건너기' },
    { from: 132, to: 228, name: '가로수길' },
    { from: 228, to: 999, name: 'separates 도착' },
  ];
  const secAt = (x) => SEC.find(s => x >= s.from && x < s.to) || SEC[SEC.length - 1];

  const THEMES = {
    night: {
      sky: ['#12051c', '#4a0d1e', '#a8342a'], fog: [0x2a0814, 30, 85], hemi: [0xffc9a8, 0x2a0610, .5], sun: [0xffdcb0, .85],
      exposure: .95, lit: true, snow: true, walk: '#6f6668', road: 0x140e12, concrete: 0x4d4448, brick: [0x6e1f1a, 0x5a1a16, 0x7d2a20, 0x66261c],
      glass: 0x1d2a40, white: 0x8a8486, tree: 0x2a1c18, far: 0x2a0b16, deck: 0x3b3236,
    },
    day: {
      sky: ['#6fa9e6', '#b9d8f2', '#f4efe6'], fog: [0xd6e6f2, 45, 130], hemi: [0xdfeaf7, 0x6a5a4e, .62], sun: [0xfff1d8, 1.15],
      exposure: .92, lit: false, snow: false, walk: '#9d9b98', road: 0x333338, concrete: 0xbab6af, brick: [0x9a3a2a, 0x8a3324, 0xa8452f, 0x7e2f25],
      glass: 0x6f8fae, white: 0xeeeeea, tree: 0x5a4636, far: 0xb7c3cf, deck: 0xa9a49c,
    },
  };

  const $ = (id) => document.getElementById(id);
  const L = (ko, en) => (window.L ? window.L(ko, en) : ko);
  const SND = (n) => { if (window.HB_SND) window.HB_SND.sfx(n); };
  const api = (p, o) => (window.HB_API ? window.HB_API(p, o) : Promise.resolve({ ok: false }));
  const FONT = "'Noto Serif KR','Noto Serif CJK KR','Apple SD Gothic Neo','Malgun Gothic',sans-serif";
  const SANS = "'Apple SD Gothic Neo','Malgun Gothic','Noto Sans KR','Noto Sans CJK KR',sans-serif";

  let T = null, renderer, scene, camera, sun, clock, th, theme = 'night';
  let player, P, shadowBlob, snow;
  let obstacles = [], giftsArr = [], pops = [], peds = [], pyHist = [];   // peds: 길가는 사람 (눌러서 데려오기)
  let state = 'idle', dist = 0, speed = SPEED0, vy = 0, py = 0, gifts = 0, passed = 0, runT = 0, finished = false;
  let lastStep = true, gt = 0, boosts = 0, angels = 0, charges = 0, passSince = 0, boostLeft = 0, flyLeft = 0, graceLeft = 0, cheerLeft = 0, tempts = 0, perfects = 0, roles = { fly: false, cheer: false, devil: false }, jumpBuf = 0, airJump = false, djLeft = 3, djT = 0, autoNext = 'fly', trailT = 0, runReq = null;
  let baits = [], helpers = [], toastT = 0;
  const fmt = (sec) => { const ms = Math.max(0, Math.round(sec * 1000)); const m = Math.floor(ms / 60000), s2 = Math.floor(ms / 1000) % 60, r = ms % 1000; return `${String(m).padStart(2, '0')}:${String(s2).padStart(2, '0')}.${String(r).padStart(3, '0')}`; };
  const master = () => roles.fly && roles.cheer && roles.devil;   // 😇 천사 마스터: 비행·응원단·악마 처치를 한 판에 모두
  const joined = () => peds.filter(p => p.joined).length;
  const record = () => Math.max(0, runT + tempts * TEMPT_SEC - gifts * GIFT_SEC - perfects * PERF_SEC - (master() ? MASTER_SEC : 0) - joined() * PED_SEC);
  // 날아오르는 비둘기: 0 ~ 0.7m 사이를 오르내림
  const flyY = (o, t) => o.fly ? o.fly.amp * (.5 - .5 * Math.cos(o.fly.w * t + o.fly.ph)) : 0;
  const hitAt = (o, x, y, t) => { if (o.gone || Math.abs(o.x - x) >= o.w / 2 + .22) return false; if (o.rat && Math.abs(o.rat.z - .1) > .45) return false; const y0 = flyY(o, t); return y < y0 + o.h - .08 && y + 1.8 > y0 + .08; };
  let raf = 0, curSec = '';

  try { const s = localStorage.getItem('hb_theme'); if (s === 'day' || s === 'night') theme = s; } catch {}

  // ---------- 도우미 ----------
  const texCache = {};
  function canvasTex(w, h, draw, key) {
    if (key && texCache[key]) return texCache[key];
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4;
    if (key) texCache[key] = t; return t;
  }
  const M = (color, extra) => new T.MeshStandardMaterial(Object.assign({ color, roughness: .7, metalness: 0 }, extra || {}));
  const box = (w, h, d, mat, x, y, z) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); scene.add(m); return m; };
  const hex = (n) => '#' + n.toString(16).padStart(6, '0');

  // 건물 정면 텍스처 (낮: 유리창 / 밤: 불 켜진 창)
  function facade(kind, base) {
    const key = kind + base + theme;
    return canvasTex(128, 256, (g, w, h) => {
      g.fillStyle = th.lit ? '#000' : hex(base); g.fillRect(0, 0, w, h);
      if (kind === 'glass') {
        for (let x = 0; x < w; x += 32) for (let y = 0; y < h; y += 42) {
          const on = th.lit ? Math.random() < .55 : true;
          g.fillStyle = th.lit ? (on ? '#ffc979' : '#0c0a12') : (Math.random() < .3 ? '#a9c8e4' : '#7d9cbc');
          g.fillRect(x + 2, y + 2, 28, 38);
        }
      } else if (kind === 'white') {
        for (let y = 20; y < h; y += 64) { g.fillStyle = th.lit ? '#ffd08a' : '#5d7088'; g.fillRect(6, y, w - 12, 36); }
      } else {
        if (!th.lit) { g.strokeStyle = 'rgba(0,0,0,.12)'; for (let y = 0; y < h; y += 6) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } }
        for (let y = 18; y < h - 10; y += 34) for (let x = 14; x < w - 10; x += 34) {
          const on = Math.random() < .62;
          g.fillStyle = th.lit ? (on ? (Math.random() < .5 ? '#ffcf7a' : '#ffad5c') : '#1a0b0b') : '#3c4a5a';
          g.fillRect(x, y, 18, 22);
          if (!th.lit) { g.fillStyle = 'rgba(255,255,255,.25)'; g.fillRect(x, y, 18, 4); }
        }
      }
    }, key);
  }
  function building(kind, x, w, h, z, color) {
    const t = facade(kind, color).clone(); t.needsUpdate = true;
    t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(Math.max(1, Math.round(w / 2.4)), Math.max(1, Math.round(h / 4.5)));
    const mat = th.lit
      ? M(color, { emissive: 0xffffff, emissiveMap: t, emissiveIntensity: 1.1, roughness: .85 })
      : M(0xffffff, { map: t, roughness: kind === 'glass' ? .25 : .85, metalness: kind === 'glass' ? .3 : 0 });
    const b = box(w, h, 5, mat, x + w / 2, h / 2, z); b.receiveShadow = true;
    box(w + .3, .3, 5.3, M(th.lit ? 0x2a1416 : 0x6b6460), x + w / 2, h + .15, z);
    return b;
  }

  // ---------- 장면 ----------
  function disposeScene() {
    if (!scene) return;
    scene.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) [].concat(o.material).forEach(m => m.dispose()); });
    Object.keys(texCache).forEach(k => { texCache[k].dispose(); delete texCache[k]; });
    obstacles = []; giftsArr = []; pops = []; baits = []; helpers = [];
  }

  function buildWorld() {
    disposeScene();
    th = THEMES[theme];
    scene = new T.Scene();
    scene.background = canvasTex(4, 256, (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, th.sky[0]); gr.addColorStop(.55, th.sky[1]); gr.addColorStop(1, th.sky[2]);
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
    scene.fog = new T.Fog(th.fog[0], th.fog[1], th.fog[2]);
    renderer.toneMappingExposure = th.exposure;
    scene.add(new T.HemisphereLight(th.hemi[0], th.hemi[1], th.hemi[2]));
    sun = new T.DirectionalLight(th.sun[0], th.sun[1]);
    sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -16, right: 16, top: 12, bottom: -8, near: 1, far: 50 });
    sun.shadow.bias = -.0015; scene.add(sun, sun.target);
    if (th.lit) { const rim = new T.DirectionalLight(0xff8a5a, .55); rim.position.set(8, 4, -8); scene.add(rim); }

    buildGround(); buildRoute(); buildPlayer(); if (th.snow) buildSnow(); else snow = null;
  }

  function buildGround() {
    const len = TOTAL + 90, cx = len / 2 - 35;
    const road = box(len, .2, 9, M(th.road, { roughness: .95 }), cx, -.1, 6.2); road.receiveShadow = true;
    const tile = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = th.walk; g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(0,0,0,.18)'; g.lineWidth = 3;
      for (let y = 0; y <= h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); for (let x = (y / 32) % 2 ? 0 : 32; x <= w; x += 64) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); } }
    });
    tile.wrapS = tile.wrapT = T.RepeatWrapping; tile.repeat.set(len / 2, 2);
    const walk = box(len, .3, 4, M(0xffffff, { map: tile, roughness: .85 }), cx, 0, 0); walk.receiveShadow = true;
    box(len, .34, .25, M(th.lit ? 0x9a8e88 : 0xd9d4cc), cx, .02, 2.1);
    // 노란 점자블록 줄
    const tact = M(0xe2b23a, { roughness: .6 });
    for (let x = -35; x < len - 35; x += 1.2) box(1.1, .04, .32, tact, x, .17, -1.1);
    // 차선
    const lane = M(0xf2cd44, { emissive: th.lit ? 0x6b4a00 : 0, emissiveIntensity: .4 });
    for (let x = -35; x < len - 35; x += 6) box(2.6, .02, .16, lane, x, .01, 6.2);
  }

  function lamp(x) {
    const pole = M(th.lit ? 0x1d1416 : 0x3b3b3e, { metalness: .5, roughness: .4 });
    const p = box(.14, 4.4, .14, pole, x, 2.2, -1.75); p.castShadow = true;
    box(.9, .08, .08, pole, x + .4, 4.35, -1.75);
    const bulb = new T.Mesh(new T.SphereGeometry(.17, 12, 8), new T.MeshBasicMaterial({ color: th.lit ? 0xffd38a : 0xf4f1ea }));
    bulb.position.set(x + .8, 4.2, -1.75); scene.add(bulb);
    if (th.lit) {
      const glowT = canvasTex(64, 64, (g, w) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,214,140,1)'); r.addColorStop(1, 'rgba(255,170,80,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); }, 'glow');
      const s = new T.Sprite(new T.SpriteMaterial({ map: glowT, color: 0xffc070, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: .85 }));
      s.scale.set(3.2, 3.2, 1); s.position.copy(bulb.position); scene.add(s);
      const pool = new T.Mesh(new T.CircleGeometry(1.8, 24), new T.MeshBasicMaterial({ map: glowT, transparent: true, opacity: .35, depthWrite: false, blending: T.AdditiveBlending }));
      pool.rotation.x = -Math.PI / 2; pool.position.set(x + .8, .17, -.6); scene.add(pool);
    }
  }

  function tree(x, z) {
    const bark = M(th.tree, { roughness: .95 });
    const t = new T.Mesh(new T.CylinderGeometry(.12, .18, 4.6, 8), bark); t.position.set(x, 2.3, z); t.castShadow = true; scene.add(t);
    for (let i = 0; i < 6; i++) {
      const b = new T.Mesh(new T.CylinderGeometry(.03, .07, 1.8 + Math.random(), 5), bark);
      const a = i / 6 * Math.PI * 2, tilt = .5 + Math.random() * .4;
      b.position.set(x + Math.cos(a) * .35, 3.6 + Math.random() * 1.2, z + Math.sin(a) * .35);
      b.rotation.set(Math.sin(a) * tilt, 0, -Math.cos(a) * tilt); b.castShadow = true; scene.add(b);
    }
  }

  function labelTex(lines, bg, fg, w, h, key) {
    return canvasTex(w, h, (g) => {
      g.fillStyle = bg; g.fillRect(0, 0, w, h);
      g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
      lines.forEach(l => { g.font = l.f; g.fillText(l.t, w / 2 + (l.dx || 0), l.y); });
    }, key);
  }

  function buildRoute() {
    // --- 1번 출구 (계단 + 초록 표지) ---
    const glassG = M(0x2f8a5a, { transparent: true, opacity: .55, roughness: .2, metalness: .2 });
    const stairBase = M(th.lit ? 0x5a5458 : 0x9a968f);
    for (let i = 0; i < 8; i++) box(2, .3, 1.6, stairBase, -6 + i * .32, .15 + i * .3, -1.6);
    box(3.2, 2.8, .08, glassG, -4.8, 2.2, -.75);
    box(3.6, .12, 2.2, M(0x2a7a4e), -4.8, 3.7, -1.6);
    const sT = canvasTex(512, 160, (g, w, h) => {
      g.fillStyle = '#123'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#00a84d'; g.beginPath(); g.arc(70, 80, 46, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.font = `bold 58px ${SANS}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('2', 70, 84);
      g.textAlign = 'left'; g.font = `bold 60px ${SANS}`; g.fillText('뚝섬역', 136, 64);
      g.font = `bold 34px ${SANS}`; g.fillStyle = '#ffd34a'; g.fillText('1번 출구 · START', 138, 124);
    }, 'station');
    const sign = new T.Mesh(new T.PlaneGeometry(3.2, 1), new T.MeshBasicMaterial({ map: sT })); sign.position.set(-4.4, 4.4, -.6); scene.add(sign);

    // --- 고가 철도 (0 ~ 72m) ---
    const conc = M(th.deck, { roughness: .9 });
    const deck = box(78, 1.3, 14, conc, 32, 8.2, 2); deck.castShadow = true; deck.receiveShadow = true;
    box(78, .9, .5, M(th.concrete), 32, 9.1, -5); box(78, .9, .5, M(th.concrete), 32, 9.1, 9);
    const stripe = canvasTex(64, 128, (g, w, h) => { for (let y = 0; y < h; y += 32) { g.fillStyle = '#f2c230'; g.fillRect(0, y, w, 16); g.fillStyle = '#1a1a1a'; g.fillRect(0, y + 16, w, 16); } }, 'stripe');
    const stripeM = M(0xffffff, { map: stripe, roughness: .6 });
    for (let x = 2; x < 72; x += 11) {
      const p = box(1.1, 7.6, 1.1, conc, x, 3.8, -2.9); p.castShadow = true;
      box(1.8, .8, 1.6, conc, x, 7.3, -2.9);
      box(1.16, 1.4, 1.16, stripeM, x, .9, -2.9);
    }
    // 고가 아래 쪽 건물
    let bx = -14;
    while (bx < 70) { const w = 4 + Math.random() * 4; building(Math.random() < .6 ? 'brick' : 'concrete', bx, w, 6 + Math.random() * 6, -7.5, Math.random() < .6 ? th.brick[(Math.random() * 4) | 0] : th.concrete); bx += w + .6; }

    // --- 교차로 (72 ~ 112m): 탁 트인 광장, 먼 고층 ---
    for (let x = 74; x < 112; x += 9) building('glass', x, 6, 16 + Math.random() * 14, -20, th.glass);
    tree(80, -2.4); tree(96, -2.4);

    // --- 횡단보도 (112 ~ 132m) + 흰 건물 ---
    const zebra = M(0xf4f4f0, { roughness: .5 });
    for (let x = 114; x < 130; x += 1.1) box(.55, .03, 3.6, zebra, x, .17, 0);
    building('white', 108, 26, 11, -9, th.white);

    // --- 가로수길 (132 ~ 228m) ---
    bx = 132;
    while (bx < 226) {
      const w = 4.5 + Math.random() * 4, kind = Math.random() < .55 ? 'brick' : 'glass';
      building(kind, bx, w, 7 + Math.random() * 7, -6.2, kind === 'brick' ? th.brick[(Math.random() * 4) | 0] : th.glass);
      bx += w + .4;
    }
    for (let x = 136; x < 226; x += 7) tree(x, -2.3);
    const fenceM = M(0x1c1c1f, { metalness: .5, roughness: .4 });
    for (let x = 132; x < 226; x += .6) box(.05, 1, .05, fenceM, x, .6, -1.95);
    box(94, .06, .06, fenceM, 179, 1.08, -1.95); box(94, .06, .06, fenceM, 179, .4, -1.95);

    // 가로등 (고가 아래 제외)
    for (let x = 76; x < TOTAL + 20; x += 18) lamp(x);

    // 먼 실루엣
    const far = M(th.far, { roughness: 1 });
    for (let fx = -30; fx < TOTAL + 60; fx += 7) { const h = 10 + Math.random() * 16; box(6.5, h, 2, far, fx, h / 2, -26); }

    // --- separates (도착) ---
    const brickT = canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = hex(th.brick[0]); g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,.18)'; g.lineWidth = 2;
      for (let y = 0; y < h; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); for (let x = (y / 16) % 2 ? 0 : 16; x < w; x += 32) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 16); g.stroke(); } }
    }, 'sepBrick');
    brickT.wrapS = brickT.wrapT = T.RepeatWrapping; brickT.repeat.set(4, 4);
    const sep = box(12, 10, 6, M(0xffffff, { map: brickT, roughness: .85 }), TOTAL + 5, 5, -5.2); sep.receiveShadow = true;
    const sepT = labelTex([{ t: 'separates', f: `600 96px ${SANS}`, y: 92 }], hex(th.brick[0]), '#ffffff', 640, 180, 'sepSign');
    const sepSign = new T.Mesh(new T.PlaneGeometry(6, 1.7), new T.MeshBasicMaterial({ map: sepT })); sepSign.position.set(TOTAL + 5, 6.6, -2.17); scene.add(sepSign);
    const glassFront = M(th.lit ? 0xffd9a0 : 0xbcd2e2, { emissive: th.lit ? 0xffb860 : 0x000000, emissiveIntensity: th.lit ? .8 : 0, roughness: .1, metalness: .2 });
    box(9, 4.2, .1, glassFront, TOTAL + 5, 2.1, -2.15);
    box(9.6, .3, 1.6, M(0x2a2a2c), TOTAL + 5, 4.4, -1.4);
    if (th.lit) { const l = new T.PointLight(0xffc070, 2.2, 14); l.position.set(TOTAL + 5, 3, 0); scene.add(l); }
    // 결승선
    box(.12, .12, 4.2, M(0xf2cd44, { emissive: 0x8a6a10, emissiveIntensity: .6 }), TOTAL, 1.1, .2);
  }

  function buildPlayer() {
    player = new T.Group();
    const coat = M(0xd8282b, { roughness: .5 }), white = M(0xfff6ea, { roughness: .9 }), skin = M(0xffd2b0, { roughness: .6 }), dark = M(0x2a1416), gold = M(0xf2cd44, { metalness: .6, roughness: .3 });
    const body = new T.Group();
    const add = (geo, mat, x, y, z, parent) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); (parent || body).add(m); return m; };
    add(new T.SphereGeometry(.42, 24, 18), coat, 0, .78, 0).scale.set(1, 1.08, .92);
    add(new T.TorusGeometry(.38, .06, 8, 24), dark, 0, .7, 0).rotation.x = Math.PI / 2;
    add(new T.BoxGeometry(.16, .12, .06), gold, 0, .7, .38);
    add(new T.SphereGeometry(.33, 24, 18), skin, 0, 1.42, 0);
    const eye = new T.SphereGeometry(.045, 8, 6), eyeM = M(0x1a0b0b); add(eye, eyeM, .12, 1.47, .29); add(eye, eyeM, -.12, 1.47, .29);
    const ch = new T.SphereGeometry(.05, 8, 6), chM = M(0xff8f8f); add(ch, chM, .2, 1.38, .25); add(ch, chM, -.2, 1.38, .25);
    add(new T.TorusGeometry(.3, .08, 10, 24), white, 0, 1.62, 0).rotation.x = Math.PI / 2;
    add(new T.ConeGeometry(.3, .62, 20), coat, -.05, 1.92, 0).rotation.z = .35;
    const pom = add(new T.SphereGeometry(.1, 12, 10), white, -.27, 2.18, 0);
    const limb = (geo, mat, x, y, z, tip) => { const piv = new T.Group(); piv.position.set(x, y, z); const m = new T.Mesh(geo, mat); m.position.y = -.22; piv.add(m); if (tip) { tip.position.y -= .22; piv.add(tip); } return piv; };
    const boot = () => { const b = new T.Mesh(new T.BoxGeometry(.24, .12, .16), dark); b.position.set(.06, -.22, 0); return b; };
    const mit = () => { const b = new T.Mesh(new T.SphereGeometry(.09, 10, 8), white); b.position.y = -.2; return b; };
    const legG = new T.CylinderGeometry(.1, .09, .45, 10), armG = new T.CylinderGeometry(.08, .08, .38, 10);
    const legL = limb(legG, dark, 0, .4, .16, boot()), legR = limb(legG, dark, 0, .4, -.16, boot());
    const armL = limb(armG, coat, 0, 1.0, .42, mit()), armR = limb(armG, coat, 0, 1.0, -.42, mit());
    player.add(body, legL, legR, armL, armR);
    player.traverse(o => { if (o.isMesh) o.castShadow = true; });
    player.rotation.y = Math.PI / 2 - .95;
    scene.add(player);
    P = { body, legL, legR, armL, armR, pom };
    shadowBlob = new T.Mesh(new T.CircleGeometry(.5, 24), new T.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: .3, depthWrite: false }));
    shadowBlob.rotation.x = -Math.PI / 2; scene.add(shadowBlob);
  }

  // 🙋 길가는 사람: 누르면 합류해서 뒤따라 달림
  const PED_LOOK = [[0x2f5d8a, 0x1d2b3a], [0x3d7a4f, 0x2a2a2a], [0xe0a030, 0x3a2a1a], [0x7a4fa0, 0x222233], [0xf2efe6, 0x4a3a2a], [0x2a2a2e, 0x5a4636], [0xc9584a, 0x2a2a3a], [0x8fb7d9, 0x3a3a3a], [0x6b4a3a, 0x1f1f24], [0xe58fa8, 0x2c2c34]];
  function makePed(i) {
    const [coatC, pantC] = PED_LOOK[i % PED_LOOK.length], g = new T.Group();
    const coat = M(coatC, { roughness: .7 }), pant = M(pantC, { roughness: .8 }), skin = M(0xffd2b0, { roughness: .6 }), hair = M(i % 3 ? 0x2a1a12 : 0x6a4a2a, { roughness: .8 });
    const body = new T.Mesh(new T.CylinderGeometry(.27, .32, .78, 14), coat); body.position.y = 1.05; g.add(body);
    const head = new T.Mesh(new T.SphereGeometry(.24, 16, 12), skin); head.position.y = 1.68; g.add(head);
    const hr = new T.Mesh(new T.SphereGeometry(.255, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), hair); hr.position.y = 1.72; g.add(hr);
    const leg = () => { const p = new T.Group(); const m = new T.Mesh(new T.CylinderGeometry(.09, .08, .62, 8), pant); m.position.y = -.31; p.add(m); p.position.y = .66; g.add(p); return p; };
    const lL = leg(), lR = leg(); lL.position.z = .12; lR.position.z = -.12;
    const hit = new T.Mesh(new T.BoxGeometry(2.6, 4.2, 2.6), new T.MeshBasicMaterial({ visible: false })); hit.position.y = 1.1; g.add(hit);
    const tag = new T.Sprite(new T.SpriteMaterial({ map: canvasTex(128, 128, (c) => { c.font = `88px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('👋', 64, 70); }, 'pedTag'), transparent: true, depthWrite: false }));
    tag.scale.set(1.2, 1.2, 1); tag.position.y = 2.6; g.add(tag);
    g.scale.setScalar(.55);   // 주인공의 절반 정도 크기
    g.traverse(o => { if (o.isMesh && o !== hit) o.castShadow = true; });
    return { g, lL, lR, hit, tag };
  }
  function addPeds(R) {
    for (let i = 0; i < PED_N; i++) {
      const x = 28 + i * 20.5 + R() * 6, side = i % 2 ? 1.55 : -1.55, m = makePed(i);
      m.g.position.set(x, .15, side); m.g.rotation.y = -Math.PI / 2; scene.add(m.g);
      peds.push({ ...m, x, z: side, joined: false, slot: -1, i });
    }
  }
  // 화면을 누른 곳에 행인이 있으면 합류 (점프 대신)
  let ray = null, ndc = null;
  function tryRecruit(e) {
    if (state !== 'run' || !peds.length) return false;
    if (!ray) { ray = new T.Raycaster(); ndc = new T.Vector2(); }
    const rc = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - rc.left) / rc.width) * 2 - 1, -((e.clientY - rc.top) / rc.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const cand = peds.filter(p => !p.joined && p.x - dist > -1.5 && p.x - dist < 28);
    const hits = ray.intersectObjects(cand.map(p => p.hit), false);
    if (!hits.length) return false;
    const p = cand.find(c => c.hit === hits[0].object);
    p.joined = true; p.slot = joined() - 1; p.g.remove(p.tag);
    pop(new T.Vector3(p.x, 2, p.z), 0xfff1c2); SND('gift');
    toast(L(`🙋 합류! ${joined()}명 · -${(joined() * PED_SEC).toFixed(1)}초`, `🙋 Joined! ${joined()} · −${(joined() * PED_SEC).toFixed(1)}s`), 900);
    const el = $('gPedBox'); if (el) { el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
    return true;
  }

  function buildSnow() {
    const n = 700, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { pos[i * 3] = Math.random() * 60 - 20; pos[i * 3 + 1] = Math.random() * 18; pos[i * 3 + 2] = Math.random() * 22 - 12; }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3));
    const t = canvasTex(32, 32, (c) => { const r = c.createRadialGradient(16, 16, 0, 16, 16, 16); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = r; c.fillRect(0, 0, 32, 32); }, 'snow');
    snow = new T.Points(g, new T.PointsMaterial({ size: .14, map: t, transparent: true, depthWrite: false, opacity: .9 }));
    scene.add(snow);
  }

  // ---------- 장애물 / 선물 ----------
  const OB = {
    bollard: { w: .4, h: .95, make() {
      const g = new T.Group(); const blk = M(0x1b1b1d, { roughness: .4, metalness: .3 });
      const p = new T.Mesh(new T.CylinderGeometry(.13, .15, .9, 14), blk); p.position.y = .45;
      const cap = new T.Mesh(new T.SphereGeometry(.13, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), blk); cap.position.y = .9;
      const band = new T.Mesh(new T.CylinderGeometry(.152, .152, .07, 14), M(0xf2f2f2, { emissive: th.lit ? 0x777777 : 0 })); band.position.y = .72;
      g.add(p, cap, band); return g; } },
    bike: { w: 1.6, h: .95, make() {
      const g = new T.Group(); const frame = M(0x2f6f4f, { metalness: .4, roughness: .4 }), tire = M(0x151515);
      [-.55, .55].forEach(x => { const w = new T.Mesh(new T.TorusGeometry(.32, .045, 8, 24), tire); w.position.set(x, .34, 0); g.add(w); });
      const bar = (len, x, y, rz) => { const m = new T.Mesh(new T.CylinderGeometry(.03, .03, len, 6), frame); m.position.set(x, y, 0); m.rotation.z = rz; g.add(m); };
      bar(1.0, 0, .55, Math.PI / 2); bar(.6, -.28, .45, .9); bar(.6, .3, .48, -.7); bar(.4, .55, .62, .3);
      const seat = new T.Mesh(new T.BoxGeometry(.25, .05, .12), tire); seat.position.set(-.38, .74, 0); g.add(seat);
      const hb = new T.Mesh(new T.CylinderGeometry(.025, .025, .45, 6), tire); hb.rotation.x = Math.PI / 2; hb.position.set(.6, .82, 0); g.add(hb);
      const basket = new T.Mesh(new T.BoxGeometry(.3, .2, .3), M(0x9a7a4a)); basket.position.set(.78, .7, 0); g.add(basket);
      return g; } },
    // 🐀 쥐: 도로 쪽에서 왼쪽 건물 쪽으로 빠르게 가로질러 감 (타이밍이 맞으면 그냥 지나가고, 아니면 점프)
    rat: { w: .8, h: .5, make() {
      const g = new T.Group(), fur = M(0x8a827a, { roughness: .9 }), pink = M(0xe8a0a0, { roughness: .7 }), eyeM = M(0x111111);
      const body = new T.Mesh(new T.SphereGeometry(.22, 14, 10), fur); body.scale.set(1.5, .9, 1); body.position.y = .2; g.add(body);
      const head = new T.Mesh(new T.ConeGeometry(.13, .3, 12), fur); head.rotation.z = -Math.PI / 2; head.position.set(.38, .22, 0); g.add(head);
      const nose = new T.Mesh(new T.SphereGeometry(.035, 8, 6), pink); nose.position.set(.53, .22, 0); g.add(nose);
      [-1, 1].forEach(sd => { const ear = new T.Mesh(new T.CircleGeometry(.07, 12), pink); ear.position.set(.3, .34, .08 * sd); ear.rotation.y = Math.PI / 2; g.add(ear);
        const eye = new T.Mesh(new T.SphereGeometry(.025, 6, 5), eyeM); eye.position.set(.43, .27, .06 * sd); g.add(eye); });
      const tail = new T.Mesh(new T.TorusGeometry(.25, .018, 6, 16, Math.PI * 1.1), pink); tail.position.set(-.45, .2, 0); tail.rotation.z = Math.PI * .55; g.add(tail);
      g.scale.setScalar(1.3); const wrap = new T.Group(); wrap.add(g); wrap.userData.inner = g; return wrap; } },
    cone: { w: .7, h: .95, make() {
      const g = new T.Group();
      const base = new T.Mesh(new T.BoxGeometry(.7, .08, .7), M(0xff6a1a)); base.position.y = .04;
      const c = new T.Mesh(new T.ConeGeometry(.3, .9, 20), M(0xff6a1a, { roughness: .45 })); c.position.y = .5;
      const s1 = new T.Mesh(new T.CylinderGeometry(.19, .23, .12, 20), M(0xffffff, { roughness: .4 })); s1.position.y = .5; const s2 = s1.clone(); s2.scale.set(.6, 1, .6); s2.position.y = .74;
      g.add(base, c, s1, s2); return g; } },
    pigeon: { w: .8, h: .62, make() {
      const g = new T.Group(); const gray = M(0x8a8f9a), dg = M(0x4f5560);
      const b = new T.Mesh(new T.SphereGeometry(.3, 16, 12), gray); b.scale.set(1.3, .9, .9); b.position.y = .34;
      const h = new T.Mesh(new T.SphereGeometry(.16, 14, 10), dg); h.position.set(.36, .56, 0);
      const neck = new T.Mesh(new T.SphereGeometry(.13, 10, 8), M(0x4aa07a, { metalness: .5, roughness: .3 })); neck.position.set(.28, .46, 0);
      const beak = new T.Mesh(new T.ConeGeometry(.04, .12, 8), M(0xd9a24a)); beak.rotation.z = -Math.PI / 2; beak.position.set(.52, .55, 0);
      const tail = new T.Mesh(new T.BoxGeometry(.3, .05, .2), dg); tail.position.set(-.42, .36, 0); tail.rotation.z = .3;
      g.add(b, h, neck, beak, tail); g.userData.head = h; return g; } },
  };
  const POOL = { '고가 아래 직진': ['bollard', 'bollard', 'cone', 'rat'], '교차로': ['bike', 'pigeon', 'bollard', 'cone'], '횡단보도 건너기': ['pigeon', 'pigeon', 'cone'], '가로수길': ['rat', 'bike', 'pigeon', 'cone', 'bollard'] };

  // ---------- 천사 / 악마 ----------
  function makeAngel(item) {
    const g = new T.Group();
    const robe = M(0xfffaf0, { roughness: .7 }), skin = M(0xffd9bd, { roughness: .6 }), gold = M(0xf6d36a, { emissive: 0xc89a2a, emissiveIntensity: th.lit ? .9 : .4, metalness: .5, roughness: .3 });
    const body = new T.Mesh(new T.ConeGeometry(.3, .78, 18), robe); body.position.y = .42; g.add(body);
    const head = new T.Mesh(new T.SphereGeometry(.2, 16, 12), skin); head.position.y = .95; g.add(head);
    const hair = new T.Mesh(new T.SphereGeometry(.21, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), M(0xf3d58a)); hair.position.y = .97; g.add(hair);
    const halo = new T.Mesh(new T.TorusGeometry(.17, .028, 8, 24), gold); halo.rotation.x = Math.PI / 2; halo.position.y = 1.24; g.add(halo);
    const wingM = M(0xffffff, { roughness: .5, emissive: th.lit ? 0x555555 : 0 });
    const wings = [];
    [-1, 1].forEach(sd => { const piv = new T.Group(); piv.position.set(-.12, .72, .12 * sd); const w = new T.Mesh(new T.SphereGeometry(.3, 12, 10), wingM); w.scale.set(.25, 1, .55); w.position.set(-.08, .12, .22 * sd); piv.add(w); g.add(piv); wings.push({ piv, sd }); });
    if (item === 'trumpet') { const tr = new T.Mesh(new T.ConeGeometry(.1, .5, 12, 1, true), gold); tr.rotation.z = -Math.PI / 2; tr.position.set(.42, .9, 0); g.add(tr); }
    if (item === 'drum') { const dr = new T.Mesh(new T.CylinderGeometry(.2, .2, .22, 16), M(0xc0242a)); dr.rotation.x = Math.PI / 2; dr.position.set(.25, .55, 0); g.add(dr); }
    g.userData.wings = wings;
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return g;
  }
  function makeDevil(fork) {
    const g = new T.Group();
    const red = M(0x8e44c4, { roughness: .45 }), dark = M(0x2a0a2e), horn = M(0xf1e3c2, { roughness: .4 }), white = M(0xffffff), yel = M(0xffe14a, { emissive: 0xffb000, emissiveIntensity: .8 });
    const body = new T.Mesh(new T.SphereGeometry(.34, 18, 14), red); body.scale.set(1, 1.1, .9); body.position.y = .42; g.add(body);
    const head = new T.Mesh(new T.SphereGeometry(.27, 18, 14), red); head.position.y = .9; g.add(head);
    [-1, 1].forEach(sd => {
      const h = new T.Mesh(new T.ConeGeometry(.07, .26, 10), horn); h.position.set(0, 1.16, .14 * sd); h.rotation.x = -.35 * sd; g.add(h);
      const e = new T.Mesh(new T.SphereGeometry(.06, 8, 6), yel); e.position.set(.22, .95, .1 * sd); g.add(e);
      const brow = new T.Mesh(new T.BoxGeometry(.03, .03, .12), dark); brow.position.set(.25, 1.03, .09 * sd); brow.rotation.x = .5 * sd; g.add(brow);
      const leg = new T.Mesh(new T.CylinderGeometry(.07, .06, .2, 8), dark); leg.position.set(0, .1, .14 * sd); g.add(leg);
    });
    const grin = new T.Mesh(new T.TorusGeometry(.09, .018, 6, 16, Math.PI), white); grin.rotation.set(0, Math.PI / 2, Math.PI); grin.position.set(.25, .84, 0); g.add(grin);
    const tail = new T.Mesh(new T.CylinderGeometry(.025, .025, .5, 6), red); tail.position.set(-.38, .35, 0); tail.rotation.z = 1.1; g.add(tail);
    const tip = new T.Mesh(new T.ConeGeometry(.08, .14, 4), dark); tip.position.set(-.6, .48, 0); tip.rotation.z = 1.1; g.add(tip);
    if (fork) {
      const pole = new T.Mesh(new T.CylinderGeometry(.025, .025, 1.1, 6), dark); pole.position.set(.3, .75, -.2); pole.rotation.z = -.5; g.add(pole);
      [-.07, 0, .07].forEach(z => { const p = new T.Mesh(new T.ConeGeometry(.02, .16, 6), dark); p.position.set(.58, 1.25, -.2 + z); p.rotation.z = -.5; g.add(p); });
    }
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return g;
  }
  function bubbleSprite() {
    const txt = L('더 좋은 데 갈래? 😏', 'Wanna go somewhere better? 😏');
    const tex = canvasTex(512, 160, (c) => {
      c.fillStyle = 'rgba(30,6,24,.88)'; c.strokeStyle = '#ff5ad1'; c.lineWidth = 6;
      c.beginPath(); c.roundRect ? c.roundRect(8, 8, 496, 112, 40) : c.rect(8, 8, 496, 112); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(90, 118); c.lineTo(70, 152); c.lineTo(130, 118); c.fill();
      c.fillStyle = '#fff'; let fs = 44; do { c.font = `bold ${fs}px ${SANS}`; fs -= 2; } while (c.measureText(txt).width > 450 && fs > 20); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, 256, 64);
    }, 'bubble_' + (window.HB_lang ? window.HB_lang() : 'ko'));
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); sp.scale.set(3.6, 1.12, 1); return sp;
  }
  // 응원단 말풍선 (흰 바탕 + 금색 테두리)
  function cheerBubble(txt, key) {
    const tex = canvasTex(400, 150, (c) => {
      c.fillStyle = 'rgba(255,250,236,.96)'; c.strokeStyle = '#e8c46e'; c.lineWidth = 7;
      c.beginPath(); c.roundRect ? c.roundRect(8, 8, 384, 104, 46) : c.rect(8, 8, 384, 104); c.fill(); c.stroke();
      c.beginPath(); c.moveTo(180, 110); c.lineTo(200, 144); c.lineTo(222, 110); c.fill();
      c.fillStyle = '#9e2422'; let fs = 46; do { c.font = `bold ${fs}px ${SANS}`; fs -= 2; } while (c.measureText(txt).width > 340 && fs > 20); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, 200, 62);
    }, 'cheer_' + key + '_' + (window.HB_lang ? window.HB_lang() : 'ko'));
    const sp = new T.Sprite(new T.SpriteMaterial({ map: tex, transparent: true, depthWrite: false })); sp.scale.set(2.3, .86, 1); sp.position.y = 2.05; return sp;
  }
  function baitMesh() {
    const txt = L('😈 유혹 함정', '😈 TRAP');
    const tex = canvasTex(512, 180, (c) => {
      const gr = c.createLinearGradient(0, 0, 512, 0); gr.addColorStop(0, '#5a10c8'); gr.addColorStop(.5, '#c21fae'); gr.addColorStop(1, '#5a10c8');
      c.fillStyle = gr; c.fillRect(0, 0, 512, 180);
      c.strokeStyle = 'rgba(255,255,255,.85)'; c.lineWidth = 10; c.setLineDash([26, 18]); c.strokeRect(8, 8, 496, 164);
      c.fillStyle = '#fff'; c.font = `bold 64px ${SANS}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(txt, 256, 92);
    }, 'trap_' + (window.HB_lang ? window.HB_lang() : 'ko'));
    const m = new T.Mesh(new T.PlaneGeometry(4, 1.4), new T.MeshBasicMaterial({ map: tex, transparent: true }));
    m.rotation.set(-Math.PI / 2, 0, Math.PI / 2); return m;   // 인도 폭(4m) 전체, 진행 방향 1.4m
  }

  let giftProto = null;
  function makeGift() {
    if (!giftProto || giftProto.userData.theme !== theme) {
      giftProto = new T.Group(); giftProto.userData.theme = theme;
      const bx = new T.Mesh(new T.BoxGeometry(.5, .5, .5), M(0xd8282b, { roughness: .35, emissive: 0x3a0505 }));
      const rM = M(0xf2cd44, { metalness: .7, roughness: .25, emissive: 0x5a3c00, emissiveIntensity: .5 });
      const r1 = new T.Mesh(new T.BoxGeometry(.52, .52, .1), rM), r2 = new T.Mesh(new T.BoxGeometry(.1, .52, .52), rM);
      const bow1 = new T.Mesh(new T.TorusGeometry(.1, .035, 8, 16), rM); bow1.position.set(.08, .3, 0); bow1.rotation.y = Math.PI / 2;
      const bow2 = bow1.clone(); bow2.position.x = -.08;
      giftProto.add(bx, r1, r2, bow1, bow2);
      giftProto.traverse(o => { if (o.isMesh) o.castShadow = true; });
    }
    return giftProto.clone();
  }

  let boltProto = null;
  function makeBolt() {
    if (!boltProto || boltProto.userData.theme !== theme) {
      boltProto = new T.Group(); boltProto.userData.theme = theme;
      const sh = new T.Shape();
      [[.06, .42], [-.2, -.02], [-.02, -.02], [-.1, -.42], [.2, .06], [.02, .06]].forEach(([x, y], i) => i ? sh.lineTo(x, y) : sh.moveTo(x, y));
      sh.closePath();
      const bolt = new T.Mesh(new T.ExtrudeGeometry(sh, { depth: .12, bevelEnabled: true, bevelThickness: .03, bevelSize: .03, bevelSegments: 2 }),
        M(0xffd23a, { emissive: 0xffa800, emissiveIntensity: th.lit ? 1.1 : .6, metalness: .3, roughness: .3 }));
      bolt.position.z = -.06; bolt.scale.set(1.15, 1.15, 1.15);
      const ring = new T.Mesh(new T.TorusGeometry(.42, .035, 8, 28), M(0x7fe3ff, { emissive: 0x3fb8ff, emissiveIntensity: .9 }));
      boltProto.add(bolt, ring);
      boltProto.traverse(o => { if (o.isMesh) o.castShadow = true; });
    }
    return boltProto.clone();
  }

  function makeCourse() {
    // 모든 사람이 같은 코스를 달림 (고정 시드) → 연습할수록 기록이 줄어듦
    let seed = 1225; const R = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    [...obstacles, ...giftsArr].forEach(o => scene.remove(o.mesh));
    baits.forEach(b => { scene.remove(b.devil); scene.remove(b.bub); scene.remove(b.bait); });
    helpers.forEach(h => scene.remove(h.g));
    peds.forEach(p => scene.remove(p.g));
    pops.forEach(p => scene.remove(p.pts)); obstacles = []; giftsArr = []; pops = []; baits = []; helpers = []; peds = []; pyHist = [];
    let x = 30, nG = 0, nB = 0;   // 처음 30m는 장애물 없는 연습 구간
    const place = (k, x, sec) => {
      const def = OB[k], m = def.make(); m.position.set(x, 0, .1); if (k === 'pigeon') m.rotation.y = Math.PI;
      m.traverse(o => { if (o.isMesh) o.castShadow = true; });
      scene.add(m);
      const o = { x, w: def.w, h: def.h, mesh: m, kind: k, fly: null };
      if (k === 'rat') { o.rat = { z: 2.7, go: false }; m.position.z = 2.7; m.rotation.y = Math.PI / 2; }   // 도로 쪽(오른쪽)에서 출발
      if (k === 'pigeon' && sec !== '고가 아래 직진' && R() < .55) o.fly = { amp: .45 + R() * .25, w: 2.4 + R() * 1.2, ph: R() * 6.28 };
      obstacles.push(o);
    };
    // 악마 등장 위치
    const r0 = () => (R() - .5) * 10;
    const plan = [{ at: 42 + r0(), k: 'drun' }, { at: 95 + r0(), k: 'tempt' }, { at: 150 + r0(), k: 'dfight' }, { at: 178 + r0(), k: 'drun' }, { at: 205 + r0(), k: 'tempt' }].sort((a, b) => a.at - b.at);
    while (x < TOTAL - 10) {
      const sec = secAt(x).name, prog = x / TOTAL;
      const pool = POOL[sec] || ['cone'];
      if (plan.length && x >= plan[0].at) {
        const k = plan.shift().k;
        if (k === 'tempt') addBait(x);
        else addDevil(k, x);
      } else { const k = pool[(R() * pool.length) | 0]; if (k !== 'pigeon') place(k, x, sec); }   // 🕊️ 비둘기는 뺌 (그 자리는 빈 길)
      // 연속 점프 구간: 작은 장애물 2개가 붙어서 나옴 (교차로부터, 뒤로 갈수록 자주)
      let pair = false;
      if (false && x > 120 && obstacles[obstacles.length - 1].w <= .8 && !obstacles[obstacles.length - 1].devil && R() < .22 + prog * .35) { x += 1.8; place(R() < .5 ? 'cone' : 'bollard', x, sec); pair = true; }
      const gap = (8.8 - prog * 2.0 + R() * 2.2) * 1.2;   // 간격 20% 넓힘: 10.6~13.2m → 8.2~10.8m, 연속 장애물 없음
      // 장애물 사이: ⚡부스터(바닥) 또는 🎁선물(공중) 중 하나
      const r = R(), mid = x + gap * .5;
      if (r < .38 && nB < MAX_BOOSTS) { addItem('boost', mid, .62); nB++; }
      else if (r < .76 && nG < MAX_GIFTS) { addItem('gift', mid, 2.05); nG++; }
      x += gap;
    }
    // 🐀 쥐 3마리: 정해진 자리 근처의 혼자 있는 장애물을 쥐로 바꿈 (코스 배치는 그대로)
    [62, 138, 206].forEach(at => {
      const ok = (o, i) => !o.devil && !o.fly && !o.rat && OB[o.kind].w <= .8 && (!obstacles[i - 1] || o.x - obstacles[i - 1].x > 4) && (!obstacles[i + 1] || obstacles[i + 1].x - o.x > 4);
      let best = null; obstacles.forEach((o, i) => { if (ok(o, i) && (!best || Math.abs(o.x - at) < Math.abs(best.x - at))) best = o; });
      if (!best) return;
      scene.remove(best.mesh); const m = OB.rat.make(); m.traverse(q => { if (q.isMesh) q.castShadow = true; }); m.position.set(best.x, 0, 2.7); m.rotation.y = Math.PI / 2; scene.add(m);
      Object.assign(best, { kind: 'rat', w: OB.rat.w, h: OB.rat.h, mesh: m, rat: { z: 2.7, go: false } });
    });
    addPeds(R);   // 행인은 코스를 다 만든 뒤에 배치 (기존 코스 배치는 그대로)
  }
  function addDevil(k, x) {
    const m = new T.Group();
    if (k === 'dfight') {
      const a = makeDevil(false), b = makeDevil(false); a.position.set(-.55, 0, 0); b.position.set(.55, 0, 0); b.rotation.y = Math.PI;
      const dust = new T.Mesh(new T.SphereGeometry(.7, 12, 10), new T.MeshBasicMaterial({ color: 0xcbb89a, transparent: true, opacity: .35, depthWrite: false })); dust.scale.set(1.6, .6, 1); dust.position.y = .35;
      m.add(a, b, dust); m.userData.pair = [a, b]; m.userData.dust = dust;
    } else { const d = makeDevil(true); d.rotation.y = Math.PI; m.add(d); m.userData.d = d; }
    m.position.set(x, 0, .1); scene.add(m);
    obstacles.push({ x, w: k === 'dfight' ? 2.2 : .8, h: k === 'dfight' ? 1.05 : 1.15, mesh: m, kind: k, fly: null, devil: true, active: false });
  }
  function addBait(x) {
    const devil = makeDevil(false); devil.position.set(x + .6, 0, -1.3); devil.rotation.y = -.6; devil.scale.setScalar(1.25); scene.add(devil);
    const bub = bubbleSprite(); bub.position.set(x + .6, 2.35, -1.1); scene.add(bub);
    const bait = baitMesh(); bait.position.set(x, .17, 0); scene.add(bait);
    baits.push({ x, devil, bub, bait, taken: false });
  }
  function addItem(kind, x, y) { const g = kind === 'boost' ? makeBolt() : makeGift(); g.position.set(x, y, .1); scene.add(g); giftsArr.push({ kind, x, y, mesh: g, taken: false }); }

  function pop(pos, color) {
    const n = 26, arr = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) { arr.set([pos.x, pos.y, pos.z], i * 3); vel.push(new T.Vector3((Math.random() - .5) * 5, Math.random() * 5 + 1, (Math.random() - .5) * 5)); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(arr, 3));
    const pts = new T.Points(g, new T.PointsMaterial({ color, size: .16, transparent: true, depthWrite: false, blending: th.lit ? T.AdditiveBlending : T.NormalBlending }));
    scene.add(pts); pops.push({ pts, vel, life: 1 });
  }

  // ---------- 게임 흐름 ----------
  function reset() {
    dist = 0; speed = SPEED0; vy = 0; py = 0; gifts = 0; passed = 0; finished = false; runT = 0; curSec = '';
    boosts = 0; angels = 0; charges = 0; passSince = 0; boostLeft = 0; flyLeft = 0; graceLeft = 0; cheerLeft = 0; tempts = 0; perfects = 0; roles = { fly: false, cheer: false, devil: false }; jumpBuf = 0; airJump = false; djLeft = DJ_MAX; djT = 0; if (player) player.visible = true; autoNext = 'fly'; runReq = null; fxClass(); toast('');
    player.rotation.x = 0; makeCourse(); hud(); placeCamera(true);
  }
  function start() {
    state = 'run'; $('gReady').hidden = true; $('gOver').hidden = true;
    // 서버에 출발 시각 기록 (기록 조작 방지)
    runReq = window.HB_closed ? Promise.resolve(null) : api('/api/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) });
  }
  function toast(msg, ms, big) {
    const el = $('gToast'); if (!el) return;
    el.classList.toggle('big', !!big);
    el.textContent = msg || ''; el.classList.toggle('on', !!msg); toastT = msg ? (ms || 1400) / 1000 : 0;
  }
  // 😇 천사 부르기: 상황에 따라 자동으로 효과 선택
  function callAngel() {
    if (state !== 'run' || charges <= 0 || flyLeft > 0) return;
    charges--; angels++;
    const target = obstacles.find(o => o.devil && !o.gone && o.x - dist > -.5 && o.x - dist < 14);
    if (target && target.kind === 'drun') {
      // 달려오는 악마 → 천사가 대신 싸움
      target.gone = true; roles.devil = true;
      const a = makeAngel(); a.position.set(target.x - .7, 2.6, .1); scene.add(a);
      helpers.push({ g: a, kind: 'fight', life: .9, target });
      SND('fight'); toast(L('😇 천사가 대신 싸워요!', '😇 Your angel’s got this!'));
    } else if (target && target.kind === 'dfight') {
      // 싸우는 악마들 → 천사가 길 밖으로 밀어냄
      target.gone = true; roles.devil = true;
      const a = makeAngel(); a.position.set(target.x - .4, 2.4, 1.6); scene.add(a);
      helpers.push({ g: a, kind: 'push', life: 1.2, target });
      SND('push'); toast(L('😇 천사가 악마들을 밀어내요!', '😇 Angel’s clearing them out!'));
    } else if (!roles.fly || (roles.cheer && autoNext === 'fly')) {   // 아직 안 쓴 역할이 먼저 나옴
      autoNext = 'cheer'; roles.fly = true; flyLeft = FLY_T; vy = 0;
      [-1, 1].forEach(sd => { const a = makeAngel(); a.scale.setScalar(.8); scene.add(a); helpers.push({ g: a, kind: 'carry', sd, life: FLY_T }); });
      SND('fly'); toast(L('😇 날개 비행! 2초 무적', '😇 Wing lift! 2s invincible'));
    } else {
      autoNext = 'fly'; roles.cheer = true; cheerLeft = CHEER_T;
      const lines = [L('할 수 있어! 🎺', 'You got this! 🎺'), L('달려라~! 🥁', 'Go go go! 🥁'), L('거의 다 왔어! ✨', 'Almost there! ✨')];
      ['trumpet', 'drum', 'trumpet', 'drum', 'trumpet', 'drum'].forEach((it, i) => { const a = makeAngel(it); a.scale.setScalar(.85); a.rotation.y = Math.PI; if (i % 2 === 0) { const bb = cheerBubble(lines[i / 2], i / 2); bb.visible = i === 0; a.userData.bubble = bb; a.add(bb); } scene.add(a); helpers.push({ g: a, kind: 'cheer', i, life: CHEER_T }); });
      SND('choir'); toast(L('😇 천사 응원단 출동! 가속 + 길 정리', '😇 Cheer squad! Speed-up + path cleared'));
    }
    fxClass(); hud();
  }
  function fxClass() {
    const s = $('gStage'); if (!s) return;
    const ang = flyLeft > 0 || cheerLeft > 0;
    s.classList.toggle('fx-angel', ang); s.classList.toggle('fx-boost', !ang && boostLeft > 0);
    if (window.HB_SND) window.HB_SND.fast(ang || boostLeft > 0);
  }
  function jump() {
    if (state === 'ready') { begin(); }
    if (state !== 'run') return;
    if (flyLeft > 0) return;
    if (py <= .001) doJump();
    else if (vy < 0 && py < .35) jumpBuf = JUMP_BUF;   // 착지 직전이면 2단 점프 대신 착지 후 바로 점프
    else if (airJump && djLeft > 0) { airJump = false; djLeft--; jumpBuf = 0; vy = Math.max(vy, 0) * .4 + AIR_V + .5; P.body.scale.set(1.2, .78, 1.2); pop(new T.Vector3(dist, py, .1), 0xffffff); SND('jump'); }   // 올라가는 중에 눌러도 확실히 한 번 더 뜀   // 🦘 2단 점프: 한 판 3번, 5초마다 1번 충전, 악마 밟으면 +1
    else jumpBuf = JUMP_BUF;   // 착지 직전에 누르면 기억했다가 닿자마자 점프
  }
  function doJump() {
    jumpBuf = 0; airJump = true; vy = JUMP_V; P.body.scale.set(1.12, .86, 1.12); SND('jump'); markPerfect();
  }
  // ✨ 퍼펙트 점프: 넘을 수 있는 가장 늦은 순간 직전(0.12초 안)에 뛰면, 그 장애물을 넘었을 때 -0.1초
  function markPerfect() {
    let o = null, front = 1e9;
    for (const c of obstacles) {
      if (c.devil || c.gone || c.passed || c.fly || c.rat) continue;
      const f = c.x - c.w / 2 - .22 - dist;
      if (f >= 0 && f < front) { front = f; o = c; }
    }
    if (!o) return;
    const hh = o.h - .08, disc = JUMP_V * JUMP_V + 2 * GRAV * hh;
    if (disc <= 0) return;
    const H = JUMP_V * JUMP_V / (2 * -GRAV), tUp = (JUMP_V - Math.sqrt(disc)) / -GRAV, tDown = JUMP_V / -GRAV + Math.sqrt(2 * (H - hh) / (-GRAV * FALL_MUL));
    const tFront = front / speed, tBack = (front + o.w + .44) / speed;
    if (tFront >= tUp && tFront <= tUp + .12 && tBack <= tDown) o.perf = true;
  }
  function hud() {
    $('gDist').textContent = Math.floor(dist) + 'm';
    $('gGifts').textContent = gifts; const pe = $('gPeds'); if (pe) pe.textContent = joined();
    $('gTime').textContent = fmt(runT);
    const d = $('gDash'), full = angels + charges >= ANGEL_MAX;
    $('gGauge').style.height = (charges > 0 || full ? 100 : passSince / ANGEL_NEED * 100) + '%';
    document.querySelectorAll('#gPips i').forEach((el, i) => { el.className = i < angels ? 'used' : i < angels + charges ? 'on' : ''; });
    d.classList.toggle('on', charges > 0 && flyLeft <= 0); d.classList.toggle('act', flyLeft > 0 || cheerLeft > 0);
    d.classList.toggle('spent', angels >= ANGEL_MAX);
    $('gBar').style.width = (dist / TOTAL * 100) + '%';
    $('gRunner').style.left = (dist / TOTAL * 100) + '%';
    const s = secAt(dist).name;
    if (s !== curSec) { curSec = s; const el = $('gSec'); el.textContent = '📍 ' + (window.HB_tw ? window.HB_tw(s) : s); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  }

  function endGame(fin) {
    if (fin) { try { fetch('/api/ref', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'fin' }) }).catch(() => {}); } catch {} }   // 📅 완주 수 집계
    state = 'over'; finished = fin;
    SND(fin ? 'fanfare' : 'crash');
    if (fin) dist = TOTAL;
    hud();
    flyLeft = 0; cheerLeft = 0; boostLeft = 0; fxClass(); toast('');
    $('gOverTitle').textContent = fin ? L('🏁 separates 도착!', '🏁 You made it to separates!') : L('앗, 부딪혔어요!', 'Oops, wipeout!');
    $('gOverSub').textContent = fin ? L('완주 기록', 'Your time') : L(`separates까지 ${TOTAL - Math.floor(dist)}m 남았어요`, `Only ${TOTAL - Math.floor(dist)}m to go!`);
    $('gFinal').textContent = fin ? fmt(record()) : Math.floor(dist) + 'm';
    $('gBreak').textContent = fin
      ? L(`주행 ${fmt(runT)}` + (perfects ? ` · 퍼펙트 ${perfects}개 -${(perfects * PERF_SEC).toFixed(1)}초` : '') + (joined() ? ` · 🙋 행인 ${joined()}명 -${(joined() * PED_SEC).toFixed(1)}초` : '') + (master() ? ' · 😇 천사 마스터 -0.5초' : '') + (tempts ? ` · 유혹 +${tempts * TEMPT_SEC}초` : ''), `Run time ${fmt(runT)}` + (perfects ? ` · ${perfects} perfect −${(perfects * PERF_SEC).toFixed(1)}s` : '') + (joined() ? ` · 🙋 ${joined()} joined −${(joined() * PED_SEC).toFixed(1)}s` : '') + (master() ? ' · 😇 Angel Master −0.5s' : '') + (tempts ? ` · tricked +${tempts * TEMPT_SEC}s` : ''))
      : L('완주해야 기록이 남아요. 다시 도전!', 'Finish the run to make the board. Go again!');
    $('gSaveMsg').textContent = ''; $('gSave').disabled = false; $('gCode').hidden = true;
    if (fin && master()) toast(L('😇 천사 마스터! -0.5초', '😇 Angel Master! −0.5s'), 1800, true);
    pendingSave = fin && !window.HB_closed; lastRec = record(); $('gSaveBox').classList.toggle('need', pendingSave);
    if (pendingSave) { $('gSaveMsg').textContent = L('🏆 닉네임+비밀번호를 써야 순위와 1등 인증코드가 남아요', '🏆 Add a nickname + PIN to get on the board and get a winner code'); try { const n = localStorage.getItem('hb_nick'); if (n && !$('gName').value) $('gName').value = n; } catch {} if (window.__hbFillPin) window.__hbFillPin(); }
    $('gSaveBox').hidden = !fin || !!window.HB_closed;
    if (fin && window.HB_closed) $('gSaveMsg').textContent = L('🏁 12/25 오전 11시에 기록이 마감됐어요. 현장에서 만나요!', '🏁 The leaderboard closed Dec 25, 11 AM. See you at the party!');
    $('gPhoto').hidden = !fin;
    const l = playsLeft();
    $('gRetry').textContent = retryText(l);
    const gap = $('gGap'); gap.textContent = ''; gap.hidden = true;
    setTimeout(() => { $('gOver').hidden = false; loadRank().then(() => { if (fin) gapMsg(record()); }); }, fin ? 1200 : 700);
  }

  // 1등과의 차이를 숫자로 보여줘서 "조금만 더" 하게 만들기
  function gapMsg(rec) {
    const top = window.__hbTop, el = $('gGap'); if (!el) return;
    let mine = null; try { mine = JSON.parse(ls.get('hb_mine_v3') || 'null'); } catch {}
    let t;
    if (!top) t = L('🥇 아직 기록이 없어요. 저장하면 바로 1등!', '🥇 No times yet. Save now and you’re #1!');
    else if (rec * 1000 < top.ms) t = L('🥇 지금 기록이면 1등! 꼭 저장하세요', '🥇 That’s a new #1! Save it now');
    else if (mine && mine.name === top.name) t = L('👑 지금 1등은 나! 기록을 더 줄여서 지켜보세요', '👑 You’re #1! Shave more time to stay on top');
    else {
      const d = rec - top.ms / 1000, n = Math.ceil((d + .0005) / GIFT_SEC);
      t = n <= MAX_GIFTS
        ? L(`🔥 1등까지 ${d.toFixed(1)}초! 선물 ${n}개만 더 먹으면 역전`, `🔥 ${d.toFixed(1)}s off #1! Grab ${n} more gift${n > 1 ? 's' : ''} to take the lead`)
        : L(`🔥 1등까지 ${d.toFixed(1)}초! 퍼펙트 점프와 천사로 줄여보세요`, `🔥 ${d.toFixed(1)}s off #1! Use perfect jumps and angels to close the gap`);
    }
    el.textContent = t; el.hidden = false;
  }

  function placeCamera(snap) {
    const tx = player.position.x, portrait = camera.aspect < .9;
    const want = portrait ? new T.Vector3(tx - 5.2, 3.6, 6.2) : new T.Vector3(tx - 2.5, 3.8, 10);
    want.y += py * .55;
    if (snap) camera.position.copy(want); else camera.position.lerp(want, .1);
    camera.lookAt(tx + (portrait ? 6 : 5), (portrait ? 1.1 : 1.4) + py * .45, portrait ? -.6 : 0);
    sun.position.set(tx - 8, 16, 12); sun.target.position.set(tx + 2, 0, 0);
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 1 / 30), t = clock.elapsedTime;
    gt += dt;   // 게임 시계 (프레임이 끊겨도 장애물 움직임과 판정이 어긋나지 않게)
    if (state === 'run') {
      runT += dt;
      const was = flyLeft > 0 || cheerLeft > 0 || boostLeft > 0;
      if (flyLeft > 0) { flyLeft = Math.max(0, flyLeft - dt); if (flyLeft === 0) graceLeft = GRACE_T; }   // 비행이 끝나면 착지 보호 시작
      if (djLeft < DJ_MAX) { djT += dt; if (djT >= DJ_T) { djT = 0; djLeft++; } } else djT = 0;
      if (graceLeft > 0) { graceLeft = Math.max(0, graceLeft - dt); player.visible = graceLeft === 0 || Math.floor(gt * 14) % 2 === 0; }
      if (cheerLeft > 0) cheerLeft = Math.max(0, cheerLeft - dt);
      if (boostLeft > 0) boostLeft = Math.max(0, boostLeft - dt);
      if (was && !(flyLeft > 0 || cheerLeft > 0 || boostLeft > 0)) fxClass();
      const mul = Math.max(flyLeft > 0 ? FLY_MUL : 1, cheerLeft > 0 ? CHEER_MUL : 1, boostLeft > 0 ? BOOST_MUL : 1);   // 겹치면 큰 쪽만 적용
      speed = (SPEED0 + (SPEED1 - SPEED0) * (dist / TOTAL)) * mul;
      dist += speed * dt;
      if (flyLeft > 0) { py += (1.15 - py) * Math.min(1, dt * 8); vy = 0; }
      else { vy += GRAV * (vy < 0 ? FALL_MUL : 1) * dt; py += vy * dt; if (py < 0) { if (vy < -6) P.body.scale.set(1.14, .84, 1.14); py = 0; vy = 0; airJump = false; if (jumpBuf > 0) doJump(); } }
      if (jumpBuf > 0) jumpBuf = Math.max(0, jumpBuf - dt);
      // 돌발 악마: 가까워지면 마주 달려옴
      for (const o of obstacles) if (o.kind === 'drun' && !o.gone) {
        if (!o.active && o.x - dist < 22) { o.active = true; SND('devil'); }
        if (o.active && o.x > dist - 6) { o.x -= DEVIL_V * dt; o.mesh.position.x = o.x; }
      }
      // 🎺 응원단: 천사들 줄(앞 5m)에 닿는 일반 장애물을 하나씩 치움 → 퍼펙트로 인정
      if (cheerLeft > 0) for (const o of obstacles) if (!o.gone && !o.devil && o.x - dist < 5.2 && o.x - dist > -.3) {
        o.gone = true; o.cleared = true; o.mesh.visible = false; pop(new T.Vector3(o.x, .7, .1), 0xffe9a8); pop(new T.Vector3(o.x, 1.2, .1), 0xfff1c2); SND('gift');
      }
      for (const o of obstacles) {
        if (!o.gone && (flyLeft > 0 || graceLeft > 0) && Math.abs(o.x - dist) < o.w / 2 + .5) { o.gone = true; o.mesh.visible = false; pop(new T.Vector3(o.x, .6, .1), 0xfff1c2); SND('smash'); }
        // 😈 점프 중(발이 땅에서 떨어진 상태)에 악마에 닿으면 무조건 물리침
        if (o.devil && !o.gone && py > .05 && Math.abs(o.x - dist) < o.w / 2 + .3) {
          o.gone = true; vy = Math.max(vy, 9); airJump = true; djLeft = Math.min(DJ_MAX, djLeft + 1); P.body.scale.set(1.15, .85, 1.15);
          pop(new T.Vector3(o.x, o.h, .1), 0xa85be0); pop(new T.Vector3(o.x, o.h, .1), 0xffe14a);
          helpers.push({ g: new T.Group(), kind: 'squash', life: .35, target: o });
          SND('stomp'); toast(L('😈 밟기 성공!', '😈 Stomped!'), 1000);
          continue;
        }
        if (hitAt(o, dist, py, gt)) { endGame(false); pop(new T.Vector3(dist, .8, .1), 0xffffff); break; }
        if (!o.passed && dist > o.x + o.w / 2 + .22) {
          o.passed = true; passed++;
          if (o.cleared && !o.perf) perfects++;
          if (o.perf) { perfects++; pop(new T.Vector3(o.x, o.h + .4, .1), 0xfff1c2); SND('gift'); toast(L(`✨ PERFECT! -0.1초 (${perfects})`, `✨ PERFECT! -0.1s (${perfects})`), 800); }
          if (angels + charges < ANGEL_MAX && ++passSince >= ANGEL_NEED) { passSince = 0; charges++; SND('ready'); toast(L('😇 천사 충전!', '😇 Angel ready!'), 900); }
        }
      }
      // 유혹 미끼: 땅에서 밟으면 +2초
      for (const b of baits) {
        if (b.taken || b.done) continue;
        if (!b.warned && b.x - dist < speed * 2) { b.warned = true; SND('devil'); toast(L('😈 유혹 함정! 점프로 넘어가세요', '😈 Trap ahead! Jump over it'), 1500); }
        if (py < .25 && Math.abs(b.x - dist) < .7) {
          b.taken = true; tempts++; scene.remove(b.bait); pop(new T.Vector3(b.x, .5, .1), 0xb04dff); pop(new T.Vector3(b.x, 1.2, .1), 0xff3fb4); SND('tricked');
          toast(L(`😈 속았다! +${TEMPT_SEC}초`, `😈 Gotcha! +${TEMPT_SEC}s`), 1800, true);
        } else if (dist > b.x + .7) { b.done = true; pop(new T.Vector3(b.x, 1, .1), 0xfff1c2); toast(L('😇 유혹 뿌리침!', '😇 Resisted!'), 900); }
      }
      // 응원단: 앞쪽 선물 끌어오기
      if (cheerLeft > 0) for (const g of giftsArr) if (!g.taken && g.kind === 'gift' && g.x - dist > -.5 && g.x - dist < 12) { g.x += (dist - g.x) * Math.min(1, dt * 6); g.y += (py + .9 - g.y) * Math.min(1, dt * 6); g.mesh.position.x = g.x; }
      for (const g of giftsArr) {
        if (!g.taken && Math.abs(g.x - dist) < .6 && Math.abs(g.y - (py + .9)) < .95) {
          g.taken = true; scene.remove(g.mesh);
          if (g.kind === 'boost') { boosts++; boostLeft = BOOST_T; fxClass(); pop(g.mesh.position, 0x7fe3ff); SND('boost'); }
          else { gifts++; pop(g.mesh.position, 0xffd36a); SND('gift'); const el = $('gGiftsBox'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
        }
      }
      if ((flyLeft > 0 || cheerLeft > 0) && (trailT -= dt) <= 0) { trailT = .09; pop(new T.Vector3(dist - .4, .9 + py, .1), 0xfff1c2); }
      if (toastT > 0 && (toastT -= dt) <= 0) toast('');
      if (state === 'run' && dist >= TOTAL) { endGame(true); for (let i = 0; i < 4; i++) setTimeout(() => pop(new T.Vector3(TOTAL + (Math.random() - .5) * 3, 2 + Math.random() * 2, .5), i % 2 ? 0xffd36a : 0xff5a5a), i * 160); }
      hud();
    }
    // 캐릭터
    player.position.set(dist, py + .02, .1);
    const running = state === 'run' && py === 0, ph = t * speed * 2.1;
    const sgn = Math.sin(ph) >= 0; if (running && sgn !== lastStep) SND('step'); lastStep = sgn;
    const sw = running ? Math.sin(ph) * .9 : Math.sin(t * 2) * .08;
    P.legL.rotation.z = sw; P.legR.rotation.z = -sw; P.armL.rotation.z = -sw * .8; P.armR.rotation.z = sw * .8;
    if (py > 0) { P.legL.rotation.z = .7; P.legR.rotation.z = -.3; P.armL.rotation.z = -2.4; P.armR.rotation.z = -2.2; }
    if (flyLeft > 0) { P.legL.rotation.z = Math.sin(t * 12) * .5; P.legR.rotation.z = -Math.sin(t * 12) * .5; P.armL.rotation.z = -2.9; P.armR.rotation.z = -2.9; }
    if (state === 'over' && finished) { P.armL.rotation.z = -2.6 + Math.sin(t * 10) * .4; P.armR.rotation.z = -.3; }
    P.body.position.y = running ? Math.abs(Math.sin(ph)) * .08 : 0;
    P.body.scale.x += (1 - P.body.scale.x) * .18; P.body.scale.y += (1 - P.body.scale.y) * .18; P.body.scale.z += (1 - P.body.scale.z) * .18;
    P.pom.position.y = 2.18 + Math.sin(t * 9) * .02;
    player.rotation.x = state === 'over' && !finished ? Math.min(player.rotation.x + dt * 5, 1.2) : 0;
    // 🙋 행인: 합류 전엔 천천히 걸어오고, 합류하면 뒤에 한 줄로 서서 내 점프를 따라 함
    pyHist.push([t, py]); if (pyHist.length > 240) pyHist.shift();
    const pyAt = (tt) => { for (let k = pyHist.length - 1; k >= 0; k--) if (pyHist[k][0] <= tt) return pyHist[k][1]; return 0; };
    for (const p of peds) {
      if (!p.joined) {
        if (state === 'run' && p.x - dist < 40) p.x -= dt * .9;
        const w = Math.sin(t * 5 + p.i) * .5; p.lL.rotation.z = w; p.lR.rotation.z = -w;
        p.g.position.set(p.x, .15, p.z); p.g.rotation.y = -Math.PI / 2;
        if (p.tag.parent) p.tag.position.y = 2.6 + Math.sin(t * 4 + p.i) * .12;
      } else {
        // 주인공 바로 뒤에 두 줄로 바짝 붙어 따라옴 (합류 순간 0.25초 동안만 날아와 붙음)
        const row = Math.floor(p.slot / 2), tx = dist - .75 - row * .6, tz = .1 + (p.slot % 2 ? .45 : -.3);
        p.jt = (p.jt || 0) + dt; const k = p.jt < .25 ? Math.min(1, dt * 14) : 1;
        p.x += (tx - p.x) * k; p.z += (tz - p.z) * k;
        const fy = pyAt(t - .06 * (row + 1));
        p.g.position.set(p.x, .15 + fy, p.z); p.g.rotation.y = Math.PI / 2 - .95;
        const w = state === 'run' && fy === 0 ? Math.sin(ph + p.slot) * .9 : (fy > 0 ? .6 : 0); p.lL.rotation.z = w; p.lR.rotation.z = -w;
      }
    }
    shadowBlob.position.set(dist, .17, .1); const sh = 1 - Math.min(py / 3, .6); shadowBlob.scale.set(sh, sh, sh); shadowBlob.material.opacity = .3 * sh;
    for (const g of giftsArr) if (!g.taken) { g.mesh.rotation.y = g.kind === 'boost' ? Math.sin(t * 3 + g.x) * .6 : t * 2 + g.x; g.mesh.position.y = g.y + Math.sin(t * 3 + g.x) * .08; }
    for (const o of obstacles) {
        if (o.rat && !o.gone) {   // 주인공이 9m 앞까지 오면 건물 쪽으로 달려감
          if (state === 'run' && o.x - dist < 9) o.rat.go = true;
          if (o.rat.go && state === 'run') o.rat.z -= dt * 4;
          o.mesh.position.z = o.rat.z; const inn = o.mesh.userData.inner; if (inn) inn.position.y = o.rat.go ? Math.abs(Math.sin(t * 28)) * .06 : 0;
          if (o.rat.z < -2.5) { o.gone = true; o.mesh.visible = false; }
        }
    }
    for (const o of obstacles) if (o.kind === 'pigeon') {
      const h = o.mesh.userData.head; if (h) h.position.x = .36 + Math.max(0, Math.sin(t * 6 + o.x)) * .08;
      if (o.fly) { o.mesh.position.y = flyY(o, gt); o.mesh.rotation.z = Math.sin(t * 14 + o.x) * .12; }
    }
    // 천사·악마 움직임
    for (const o of obstacles) if (o.devil && !o.gone) {
      if (o.kind === 'drun') { const d = o.mesh.userData.d; d.position.y = Math.abs(Math.sin(t * (o.active ? 16 : 4))) * (o.active ? .18 : .05); }
      else { const [a, b] = o.mesh.userData.pair; a.position.y = Math.abs(Math.sin(t * 11)) * .15; b.position.y = Math.abs(Math.sin(t * 11 + 1.5)) * .15; a.rotation.z = Math.sin(t * 9) * .3; b.rotation.z = -Math.sin(t * 9) * .3; o.mesh.userData.dust.scale.x = 1.5 + Math.sin(t * 7) * .2; }
    }
    for (const b of baits) { if (!b.taken) b.bait.material.opacity = .75 + Math.sin(t * 6) * .25; b.devil.position.y = Math.abs(Math.sin(t * 3)) * .06; }
    helpers = helpers.filter(h => {
      h.life -= dt; const g = h.g;
      (g.userData.wings || []).forEach(w => { w.piv.rotation.x = Math.sin(t * 18) * .5 * w.sd; });
      if (h.kind === 'carry') g.position.set(dist - .1, py + 1.55, .1 + .55 * h.sd);
      else if (h.kind === 'cheer') { if (g.userData.bubble) g.userData.bubble.visible = Math.min(2, Math.floor((CHEER_T - h.life) / (CHEER_T / 3))) === h.i / 2;   // 말풍선은 1초씩 번갈아
        g.position.set(dist + 5 + (h.i % 2) * .7, 1.25 + Math.abs(Math.sin(t * 6 + h.i)) * .25, -1.75 + h.i * .7); g.rotation.z = Math.sin(t * 8 + h.i) * .15; }   // 앞쪽에서 도로 폭 전체를 채우고 주인공을 마주 보며 응원
      else if (h.kind === 'fight') {
        const o = h.target; g.position.y += (1.0 - g.position.y) * Math.min(1, dt * 10); g.position.x = o.x - .7;
        o.mesh.rotation.z = Math.sin(t * 40) * .3; o.mesh.position.y = Math.max(0, o.mesh.position.y + dt * (h.life < .45 ? 6 : 0));
        if (h.life < .45 && o.mesh.visible) { pop(new T.Vector3(o.x, .8, .1), 0xfff1c2); pop(new T.Vector3(o.x, .8, .1), 0xa85be0); o.mesh.visible = false; }
      } else if (h.kind === 'squash') {
        const m = h.target.mesh; m.scale.y = Math.max(.15, h.life / .35); m.scale.x = m.scale.z = 1 + (1 - h.life / .35) * .4;
      } else if (h.kind === 'push') {
        const o = h.target; g.position.y += (.9 - g.position.y) * Math.min(1, dt * 8); g.position.z += (.2 - g.position.z) * Math.min(1, dt * 3); g.position.x = o.x - .4;
        o.mesh.position.z -= dt * 5; o.mesh.rotation.x -= dt * 1.2;
        if (o.mesh.position.z < -4) o.mesh.visible = false;
      }
      if (h.life <= 0) { scene.remove(g); if (h.kind === 'fight' || h.kind === 'push') h.target.mesh.visible = false; return false; }
      return true;
    });
    pops = pops.filter(p => {
      p.life -= dt * 1.3; const a = p.pts.geometry.attributes.position;
      for (let i = 0; i < p.vel.length; i++) { p.vel[i].y -= 9 * dt; a.setXYZ(i, a.getX(i) + p.vel[i].x * dt, a.getY(i) + p.vel[i].y * dt, a.getZ(i) + p.vel[i].z * dt); }
      a.needsUpdate = true; p.pts.material.opacity = Math.max(0, p.life);
      if (p.life <= 0) { scene.remove(p.pts); p.pts.geometry.dispose(); p.pts.material.dispose(); return false; } return true;
    });
    if (snow) {
      const sp = snow.geometry.attributes.position;
      for (let i = 0; i < sp.count; i++) { let y = sp.getY(i) - dt * 1.2; if (y < 0) y = 18; sp.setY(i, y); }
      sp.needsUpdate = true; snow.position.x = dist;
    }
    placeCamera(false);
    renderer.render(scene, camera);
  }

  function resize() {
    if (!renderer) return;
    const s = $('gStage'), w = s.clientWidth, h = s.clientHeight;
    renderer.setSize(w, h); camera.aspect = w / h;
    camera.fov = w / h < .9 ? 58 : 42; camera.updateProjectionMatrix();
  }

  // ---------- 낮/밤 ----------
  function setTheme(next) {
    theme = next;
    try { localStorage.setItem('hb_theme', next); } catch {}
    document.querySelectorAll('.g-theme button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.theme === next)));
    if (renderer) { buildWorld(); reset(); }
  }

  // ---------- 랭킹 ----------
  function renderRank(top, mine) {
    const ol = $('gRank'); ol.textContent = '';
    if (!top || !top.length) { const li = document.createElement('li'); li.className = 'empty'; li.textContent = L('아직 기록이 없어요. 첫 1등이 되어보세요!', 'No runs yet. Grab the #1 spot!'); ol.appendChild(li); return; }
    top.forEach((r, i) => {
      const li = document.createElement('li'); if (mine && r.name === mine) li.className = 'me';
      const a = document.createElement('span'); a.className = 'rk'; a.textContent = i < 3 ? ['🥇', '🥈', '🥉'][i] : (i + 1);
      const b = document.createElement('span'); b.className = 'nm'; b.textContent = r.name;
      const c = document.createElement('span'); c.className = 'sc'; c.textContent = fmt(Number(r.ms) / 1000);
      li.append(a, b, c); ol.appendChild(li);
    });
  }
  async function loadRank(mine) { const r = await api('/api/score'); if (r && r.ok) { window.__hbTop = r.top && r.top[0]; renderRank(r.top, mine); } }
  function myToken() {
    let t = null;
    try { t = localStorage.getItem('hb_token'); } catch {}
    if (!t || !/^[a-f0-9]{32}$/.test(t)) {
      const a = new Uint8Array(16); crypto.getRandomValues(a);
      t = Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
      try { localStorage.setItem('hb_token', t); } catch {}
      window.__hbTok = window.__hbTok || t; t = window.__hbTok;
    }
    return t;
  }
  function showCode(name, code) {
    const box = $('gCode'); if (!box) return;
    box.textContent = '';
    const a = document.createElement('span'); a.className = 'cl'; a.textContent = L(`🔑 ${name}님의 인증코드`, `🔑 ${name}'s winner code`);
    const b = document.createElement('b'); b.textContent = code;
    const c = document.createElement('span'); c.className = 'ch'; c.textContent = L('1등이면 현장에서 보여주세요 · 캡처 필수!', 'Show this at the party if you’re #1 · screenshot it!');
    box.append(a, b, c); box.hidden = false;
  }
  async function save() {
    const name = $('gName').value.trim().replace(/\s+/g, ' ').slice(0, 10);
    if (!name) { $('gSaveMsg').textContent = L('닉네임을 입력해 주세요.', 'Enter a nickname first.'); $('gName').focus(); return; }
    const pin = $('gPin').value.trim();
    if (!/^\d{4}$/.test(pin)) { $('gSaveMsg').textContent = L('비밀번호 숫자 4자리를 입력해 주세요.', 'Enter a 4-digit PIN.'); $('gPin').focus(); return; }
    if (!finished) return;
    $('gSave').disabled = true; $('gSaveMsg').textContent = L('기록 남기는 중…', 'Saving your run…');
    try { localStorage.setItem('hb_nick', name); } catch {}
    const st = runReq ? await runReq : null;
    if (!st || !st.ok || !st.runId) { $('gSaveMsg').textContent = L('출발 기록을 확인하지 못했어요. 다시 달려 주세요.', 'We missed your start. Run it again!'); return; }
    const body = { action: 'save', runId: st.runId, token: myToken(), name, pin, runMs: Math.round(runT * 1000), gifts, boosts, angels, tempts, perfects, master: master(), peds: joined(), passed, finished: true };
    const r = await api('/api/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r && r.ok) {
      runReq = null;
      try { const ps = JSON.parse(localStorage.getItem('hb_pins') || '{}'); ps[name] = pin; localStorage.setItem('hb_pins', JSON.stringify(ps)); } catch {}
      $('gSaveMsg').textContent = r.best < r.record ? L(`최고 기록 ${fmt(r.best / 1000)} 유지 중 · 현재 ${r.rank}위`, `Your best is still ${fmt(r.best / 1000)} · you're #${r.rank}`) : L(`${r.rank}위로 기록됐어요! (참가 ${r.players}명)`, `You're #${r.rank}! (${r.players} players)`);
      $('gSaveBox').hidden = true; pendingSave = false; loadRank(name);
      if (r.code) { try { localStorage.setItem('hb_mine_v3', JSON.stringify({ name, code: r.code, best: r.best })); } catch {} window.__hbMine = { name, code: r.code, best: r.best }; showCode(name, r.code); }
      if (window.HB_refreshTop) window.HB_refreshTop();
    } else {
      $('gSaveMsg').textContent = (r && r.error) || L('잠시 후 다시 시도해 주세요.', 'Something went wrong. Try again in a sec.');
      if (r && r.closed) { window.HB_closed = true; $('gSaveBox').hidden = true; }
      else { $('gSave').disabled = false; if (r && (r.pinWrong || r.pinBad)) { $('gPin').select(); } else if (r && r.taken) { $('gName').select(); } }
    }
  }

  // ---------- 플레이 기회 · 잠금 · 미션 ----------
  // 처음 3판 무료 → 다 쓰면 5분 잠금 (기다리면 1판) / 미션 하나당 +3판 / 미션 2개 모두 완료하면 무제한
  const FREE = 3, PER_MISSION = 3, LOCK_MS = 5 * 60 * 1000;
  const ls = { get(k) { try { return localStorage.getItem(k); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch {} } };
  let PL = null;
  function pl() {
    if (!PL) { try { PL = JSON.parse(ls.get('hb_play') || 'null'); } catch {} PL = Object.assign({ used: 0, wait: 0, lockAt: 0, m2: false }, PL || {}); }
    return PL;
  }
  const savePl = () => ls.set('hb_play', JSON.stringify(PL));
  const m1 = () => !!(ls.get('hb_m1_v2') || ls.get('hb_rsvp_v2') || window.__hbM1);
  const m2 = () => !!pl().m2;
  // 점검용: 주소 뒤에 ?test 또는 ?test=1 을 붙이면 횟수 제한 없이 플레이 (기기에 저장하지 않음)
  const TEST = (() => { try { const v = new URLSearchParams(location.search).get('test'); return v !== null && v !== '0'; } catch { return false; } })();
  const unlimited = () => TEST || (m1() && m2());
  const allowance = () => FREE + PER_MISSION * ((m1() ? 1 : 0) + (m2() ? 1 : 0)) + pl().wait;
  function playsLeft() {
    if (unlimited()) return Infinity;
    const P = pl(); let left = allowance() - P.used;
    if (left > 0) { if (P.lockAt) { P.lockAt = 0; savePl(); } return left; }
    if (!P.lockAt) { P.lockAt = Date.now(); savePl(); }
    if (Date.now() - P.lockAt >= LOCK_MS) { P.wait++; P.lockAt = 0; savePl(); return 1; }   // 5분 기다리면 1판
    return 0;
  }
  function retryText(l) { return l === Infinity ? L('다시 달리기 ∞', 'Run again ∞') : l > 0 ? L(`다시 달리기 (${l}/${allowance()})`, `Run again (${l}/${allowance()})`) : L('🔒 다시 달리기', '🔒 Run again'); }
  function leftText() {
    const l = playsLeft();
    if (TEST) return L('🧪 테스트 모드 · 무제한', '🧪 Test mode · unlimited');
    return l === Infinity ? L('🎮 무제한 플레이 ∞', '🎮 Unlimited runs ∞') : L(`🎮 남은 기회 ${l}/${allowance()}`, `🎮 Runs left ${l}/${allowance()}`);
  }
  function begin() {
    if (playsLeft() <= 0) { showLock(); return; }
    if (!unlimited()) { pl().used++; savePl(); }
    if (window.HB_SND) window.HB_SND.bgm(true);
    start();
  }
  let lockTimer = 0;
  function showLock() {
    state = 'locked';
    $('gReady').hidden = true; $('gOver').hidden = true; $('gLock').hidden = false; $('gLockMsg').textContent = '';
    $('gMis1').classList.toggle('done', m1()); $('gMis2').classList.toggle('done', m2());
    // 1등과의 차이
    let mine = null; try { mine = JSON.parse(ls.get('hb_mine_v3') || 'null'); } catch {}
    const top = window.__hbTop, gap = $('gLockGap');
    if (mine && mine.best && top && top.ms && mine.name !== top.name) { gap.textContent = L(`1등 기록 ${fmt(top.ms / 1000)}까지 ${((mine.best - top.ms) / 1000).toFixed(3)}초!`, `You're ${((mine.best - top.ms) / 1000).toFixed(3)}s off #1 (${fmt(top.ms / 1000)})!`); gap.hidden = false; }
    else if (mine && top && mine.name === top.name) { gap.textContent = L('👑 지금 1등이에요! 자리를 지켜보세요', '👑 You’re #1 right now! Hold the spot'); gap.hidden = false; }
    else gap.hidden = true;
    clearInterval(lockTimer);
    const tick = () => {
      if (playsLeft() > 0) { unlockToReady(); return; }
      const ms = Math.max(0, LOCK_MS - (Date.now() - pl().lockAt));
      $('gLockT').textContent = `${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;
    };
    tick(); lockTimer = setInterval(tick, 1000);
  }
  function unlockToReady(msg) {
    clearInterval(lockTimer);
    if ($('game').hidden) return;
    $('gLock').hidden = true; reset(); state = 'ready'; $('gReady').hidden = false; $('gLeftR').textContent = (msg ? msg + ' · ' : '') + leftText();
  }
  window.HB_missionUpdate = () => { window.__hbM1 = true; if (state === 'locked' && playsLeft() > 0) unlockToReady(L('🎉 +3판', '🎉 +3 runs')); };

  // 친구 초대 (공유 버튼을 누르면 미션 완료)
  function myRef() {
    let r = ls.get('hb_ref');
    if (!r || !/^[a-z0-9]{8}$/.test(r)) { const c = 'abcdefghijkmnpqrstuvwxyz23456789', a = new Uint8Array(8); crypto.getRandomValues(a); r = Array.from(a, x => c[x % c.length]).join(''); ls.set('hb_ref', r); }
    return r;
  }
  async function invite(msgEl, kind) {
    const ref = myRef(), url = location.href.split(/[?#]/)[0] + '?ref=' + ref + (window.HB_lang && window.HB_lang() === 'en' ? '&lang=en' : '');
    let mine = null; try { mine = JSON.parse(ls.get('hb_mine_v3') || 'null'); } catch {}
    const text = kind === 'card' ? L('💌 12/25 단 하루, 특별한 생일파티에 초대합니다! 세퍼레이츠 · 무료입장', '💌 One day only, Dec 25 — you’re invited to a special birthday party! separates · free entry') : mine && mine.best ? L(`생일파티 오픈런 내 기록 ${fmt(mine.best / 1000)} 깨볼 사람? 🏃 1등은 현장 선물!`, `My Birthday Party Rush time: ${fmt(mine.best / 1000)}. Think you can beat it? 🏃 #1 gets a gift at the party!`) : L('생일파티 오픈런! 뚝섬역 → 파티장 달리기 1등은 현장 선물 🏃', 'Birthday Party Rush! Race from Ttukseom Station to the party. #1 gets a gift 🏃');
    let ok = false;
    if (navigator.share) {
      try { await navigator.share({ title: 'THE HIDDEN BIRTHDAY', text, url }); ok = true; }
      catch (e) { if (e && e.name === 'AbortError') return false; }
    }
    if (!ok) {
      try { await navigator.clipboard.writeText(text + '\n' + url); ok = true; }
      catch { const ta = document.createElement('textarea'); ta.value = text + '\n' + url; document.body.appendChild(ta); ta.select(); try { ok = document.execCommand('copy'); } catch {} ta.remove(); }
      if (ok && msgEl) msgEl.textContent = L('초대 링크를 복사했어요. 친구에게 붙여넣어 보내주세요!', 'Invite link copied! Paste it to a friend.');
    }
    if (!ok) { if (msgEl) msgEl.textContent = L('공유하지 못했어요. 주소창 링크를 직접 보내주세요.', 'Couldn’t share. Send them the page link instead.'); return false; }
    api('/api/ref', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'share', ref }) });
    const first = !pl().m2; pl().m2 = true; savePl();
    return first;
  }
  window.HB_invite = invite;

  // ---------- 열기 / 닫기 ----------
  function init3D() {
    T = window.THREE;
    renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputEncoding = T.sRGBEncoding;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
    $('gStage').prepend(renderer.domElement);
    camera = new T.PerspectiveCamera(58, 1, .1, 220);
    clock = new T.Clock();
    addEventListener('resize', resize);
    buildWorld();
  }
  function open() {
    if (!window.THREE) { const m = $('gameMsg'); if (m) m.textContent = L('게임을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.', 'The game didn’t load. Check your connection.'); return; }
    $('game').hidden = false; document.body.style.overflow = 'hidden'; document.body.classList.add('gaming');
    if (window.HB_SND) { window.HB_SND.quiet(); window.HB_SND.bgm(true); }
    if (!renderer) init3D();
    resize(); reset(); state = 'ready';
    $('gReady').hidden = false; $('gOver').hidden = true; $('gLock').hidden = true;
    $('gLeftR').textContent = leftText();
    if (playsLeft() <= 0) showLock();
    if (!window.__hbTop) loadRank();
    try { const n = localStorage.getItem('hb_nick'); if (n) $('gName').value = n; } catch {} if (window.__hbFillPin) window.__hbFillPin();
    if (!raf) { clock.getDelta(); frame(); }
  }
  function close() {
    $('game').hidden = true; document.body.style.overflow = ''; document.body.classList.remove('gaming');
    if (window.HB_SND) window.HB_SND.bgm(false);
    cancelAnimationFrame(raf); raf = 0; state = 'idle'; clearInterval(lockTimer);
  }

  if (window.HB_onLang) window.HB_onLang(() => {
    if (!$('game') || $('game').hidden) return;
    if ($('gLeftR')) $('gLeftR').textContent = leftText();
    if (state === 'over') { $('gRetry').textContent = retryText(playsLeft()); loadRank(); }
    const el = $('gSec'); if (el) el.textContent = '📍 ' + (window.HB_tw ? window.HB_tw(secAt(dist).name) : secAt(dist).name);
  });
  // 완주 후 저장 전 이탈 막기: 1등 기록이면 저장해야만 넘어감, 아니면 확인창 한 번
  let pendingSave = false, lastRec = 0;
  function leaveOk() {
    if (!pendingSave || state !== 'over') return true;
    const top = window.__hbTop;
    if (!top || lastRec * 1000 < top.ms) {
      $('gSaveMsg').textContent = L('🥇 1등 기록이에요! 닉네임을 쓰고 저장해야 넘어갈 수 있어요', '🥇 That’s a #1 time! Save it with a nickname before moving on');
      const b = $('gSaveBox'); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); $('gName').focus();
      return false;
    }
    if (!confirm(L('기록이 저장되지 않아요. 그래도 넘어갈까요?', 'Your time won’t be saved. Move on anyway?'))) { $('gName').focus(); return false; }
    pendingSave = false; return true;
  }
  const guard = (fn) => (...a) => { if (leaveOk()) fn(...a); };
  let inited = false;
  function init() {
    if (inited || !$('game')) return; inited = true;
    $('gameOpen').addEventListener('click', open);
    $('gClose').addEventListener('click', guard(close));
    $('gStage').addEventListener('pointerdown', (e) => { if (e.target.closest('button,input,a,.g-panel')) return; e.preventDefault(); if (tryRecruit(e)) return; jump(); });
    $('gStart').addEventListener('click', (e) => { e.stopPropagation(); begin(); });
    document.querySelectorAll('.g-theme button').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); setTheme(b.dataset.theme); }));
    document.querySelectorAll('.g-theme button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.theme === theme)));
    addEventListener('keydown', (e) => {
      if ($('game').hidden || document.activeElement === $('gName')) { if (e.code === 'Escape' && !$('game').hidden && leaveOk()) close(); return; }
      if (e.code === 'Space' || e.code === 'ArrowUp') { e.preventDefault(); jump(); }
      if (e.code === 'KeyA' || e.code === 'KeyD' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') { e.preventDefault(); callAngel(); }
      if (e.code === 'Escape' && leaveOk()) close();
    });
    $('gDash').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); callAngel(); });
    $('gRetry').addEventListener('click', guard(() => { reset(); begin(); }));
    $('gMis1').addEventListener('click', () => { if (m1()) return; window.HB_fromLock = true; close(); if (window.HB_goJoin) window.HB_goJoin(); });
    $('gMis2').addEventListener('click', async () => { if (await invite($('gLockMsg'))) { $('gMis2').classList.add('done'); if (playsLeft() > 0) unlockToReady(L('👥 +3판', '👥 +3 runs')); } });
    $('gInvite').addEventListener('click', async () => { const first = await invite($('gSaveMsg')); if (first) { $('gSaveMsg').textContent = L('👥 초대 완료! 플레이 기회 +3판', '👥 Invite sent! +3 runs'); const l = playsLeft(); $('gRetry').textContent = retryText(l); } });
    $('gLockClose').addEventListener('click', close);
    $('gSave').addEventListener('click', save);
    $('gName').addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    $('gPin').addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    const fillPin = () => { try { const ps = JSON.parse(localStorage.getItem('hb_pins') || '{}'); const v = ps[$('gName').value.trim()]; if (v) $('gPin').value = v; } catch {} };
    $('gName').addEventListener('input', fillPin); window.__hbFillPin = fillPin;
    $('gGoYes').addEventListener('click', guard(() => { close(); if (window.HB_openYes) window.HB_openYes(); }));
    $('gGoNo').addEventListener('click', guard(() => { close(); if (window.HB_openNo) window.HB_openNo(); }));
    $('gGoMap').addEventListener('click', guard(() => { close(); if (window.HB_goMap) window.HB_goMap(); }));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
