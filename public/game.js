/* 뚝섬역 1번 출구 → separates 3D 달리기 미니게임 (three.js r128, 전역 THREE 필요)
   실제 경로: 1번 출구 → 고가 아래 → 교차로·횡단보도 → 가로수길 → separates */
(() => {
  'use strict';
  // ---- 규칙 (api/score.js 와 같아야 함) ----
  const TOTAL = 240, SPEED0 = 7.5, SPEED1 = 11;        // 거리(m)와 시작·끝 기본 속도(m/s)
  const GRAV = -30, JUMP_V = 10.5;
  const BOOST_MUL = 1.5, BOOST_T = 2;                   // ⚡ 부스터: 2초 동안 1.5배
  const DASH_MUL = 1.8, DASH_T = 1.5, DASH_NEED = 4;    // 🔥 대시: 장애물 4개 넘으면 충전, 1.5초 동안 1.8배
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
  let obstacles = [], giftsArr = [], pops = [];
  let state = 'idle', dist = 0, speed = SPEED0, vy = 0, py = 0, gifts = 0, passed = 0, runT = 0, finished = false;
  let lastStep = true, gt = 0, boosts = 0, dashes = 0, gauge = 0, boostLeft = 0, dashLeft = 0, trailT = 0, runReq = null;
  const fmt = (sec) => { const ms = Math.max(0, Math.round(sec * 1000)); const m = Math.floor(ms / 60000), s2 = Math.floor(ms / 1000) % 60, r = ms % 1000; return `${String(m).padStart(2, '0')}:${String(s2).padStart(2, '0')}.${String(r).padStart(3, '0')}`; };
  const record = () => Math.max(0, runT - gifts * GIFT_SEC);
  // 날아오르는 비둘기: 0 ~ 0.7m 사이를 오르내림
  const flyY = (o, t) => o.fly ? o.fly.amp * (.5 - .5 * Math.cos(o.fly.w * t + o.fly.ph)) : 0;
  const hitAt = (o, x, y, t) => { if (Math.abs(o.x - x) >= o.w / 2 + .22) return false; const y0 = flyY(o, t); return y < y0 + o.h - .08 && y + 1.8 > y0 + .08; };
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
    obstacles = []; giftsArr = []; pops = [];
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
    kick: { w: 1.5, h: .55, make() {
      const g = new T.Group();
      const deck = new T.Mesh(new T.BoxGeometry(1.3, .08, .3), M(0x1e8f8a)); deck.position.y = .18;
      const w1 = new T.Mesh(new T.CylinderGeometry(.1, .1, .08, 14), M(0x222222)); w1.rotation.x = Math.PI / 2; w1.position.set(.55, .1, 0); const w2 = w1.clone(); w2.position.x = -.55;
      const pole = new T.Mesh(new T.CylinderGeometry(.035, .035, 1.1, 8), M(0xdddddd, { metalness: .6, roughness: .3 })); pole.position.set(.62, .72, 0); pole.rotation.z = -.15;
      g.add(deck, w1, w2, pole); g.rotation.z = .55; g.position.y = .25;
      const wrap = new T.Group(); wrap.add(g); return wrap; } },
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
  const POOL = { '고가 아래 직진': ['bollard', 'bollard', 'cone', 'kick'], '교차로': ['bike', 'pigeon', 'bollard', 'cone'], '횡단보도 건너기': ['pigeon', 'pigeon', 'cone'], '가로수길': ['kick', 'bike', 'pigeon', 'cone', 'bollard'] };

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
    [...obstacles, ...giftsArr].forEach(o => scene.remove(o.mesh));
    pops.forEach(p => scene.remove(p.pts)); obstacles = []; giftsArr = []; pops = [];
    let x = 15, nG = 0, nB = 0;
    const place = (k, x, sec) => {
      const def = OB[k], m = def.make(); m.position.set(x, 0, .1); if (k === 'pigeon') m.rotation.y = Math.PI;
      m.traverse(o => { if (o.isMesh) o.castShadow = true; });
      scene.add(m);
      const o = { x, w: def.w, h: def.h, mesh: m, kind: k, fly: null };
      if (k === 'pigeon' && sec !== '고가 아래 직진' && Math.random() < .55) o.fly = { amp: .45 + Math.random() * .25, w: 2.4 + Math.random() * 1.2, ph: Math.random() * 6.28 };
      obstacles.push(o);
    };
    while (x < TOTAL - 10) {
      const sec = secAt(x).name, prog = x / TOTAL;
      const pool = POOL[sec] || ['cone'];
      place(pool[(Math.random() * pool.length) | 0], x, sec);
      // 연속 점프 구간: 작은 장애물 2개가 붙어서 나옴 (교차로부터, 뒤로 갈수록 자주)
      let pair = false;
      if (x > 72 && Math.random() < .18 + prog * .3) { x += 2.5; place(Math.random() < .5 ? 'cone' : 'bollard', x, sec); pair = true; }
      const gap = 11.5 - prog * 3.8 + Math.random() * 3 + (pair ? 2.5 : 0);   // 11.5~14.5m → 7.7~10.7m 로 점점 좁아짐 (연속 구간 뒤엔 숨 돌릴 틈)
      // 장애물 사이: ⚡부스터(바닥) 또는 🎁선물(공중) 중 하나
      const r = Math.random(), mid = x + gap * .5;
      if (r < .38 && nB < MAX_BOOSTS) { addItem('boost', mid, .62); nB++; }
      else if (r < .76 && nG < MAX_GIFTS) { addItem('gift', mid, 2.05); nG++; }
      x += gap;
    }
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
    boosts = 0; dashes = 0; gauge = 0; boostLeft = 0; dashLeft = 0; runReq = null; fxClass();
    player.rotation.x = 0; makeCourse(); hud(); placeCamera(true);
  }
  function start() {
    state = 'run'; $('gReady').hidden = true; $('gOver').hidden = true;
    // 서버에 출발 시각 기록 (기록 조작 방지)
    runReq = window.HB_closed ? Promise.resolve(null) : api('/api/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start' }) });
  }
  function dash() {
    if (state !== 'run' || gauge < DASH_NEED || dashLeft > 0) return;
    gauge = 0; dashLeft = DASH_T; dashes++; fxClass(); hud(); SND('dash');
  }
  function fxClass() {
    const s = $('gStage'); if (!s) return;
    s.classList.toggle('fx-dash', dashLeft > 0); s.classList.toggle('fx-boost', dashLeft <= 0 && boostLeft > 0);
    if (window.HB_SND) window.HB_SND.fast(dashLeft > 0 || boostLeft > 0);
  }
  function jump() {
    if (state === 'ready') { begin(); }
    if (state !== 'run') return;
    if (py <= .001) { vy = JUMP_V; P.body.scale.set(1.12, .86, 1.12); SND('jump'); }
  }
  function hud() {
    $('gDist').textContent = Math.floor(dist) + 'm';
    $('gGifts').textContent = gifts;
    $('gTime').textContent = fmt(runT);
    const d = $('gDash'); $('gGauge').style.height = (Math.min(gauge, DASH_NEED) / DASH_NEED * 100) + '%';
    d.classList.toggle('on', gauge >= DASH_NEED && dashLeft <= 0); d.classList.toggle('act', dashLeft > 0);
    $('gBar').style.width = (dist / TOTAL * 100) + '%';
    $('gRunner').style.left = (dist / TOTAL * 100) + '%';
    const s = secAt(dist).name;
    if (s !== curSec) { curSec = s; const el = $('gSec'); el.textContent = '📍 ' + (window.HB_tw ? window.HB_tw(s) : s); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  }

  function endGame(fin) {
    state = 'over'; finished = fin;
    SND(fin ? 'fanfare' : 'crash');
    if (fin) dist = TOTAL;
    hud();
    dashLeft = 0; boostLeft = 0; fxClass();
    $('gOverTitle').textContent = fin ? L('🏁 separates 도착!', '🏁 You made it to separates!') : L('앗, 부딪혔어요!', 'Oops, wipeout!');
    $('gOverSub').textContent = fin ? L('완주 기록', 'Your time') : L(`separates까지 ${TOTAL - Math.floor(dist)}m 남았어요`, `Only ${TOTAL - Math.floor(dist)}m to go!`);
    $('gFinal').textContent = fin ? fmt(record()) : Math.floor(dist) + 'm';
    $('gBreak').textContent = fin
      ? L(`주행 ${fmt(runT)}`, `Run time ${fmt(runT)}`)
      : L('완주해야 기록이 남아요. 다시 도전!', 'Finish the run to make the board. Go again!');
    $('gSaveMsg').textContent = ''; $('gSave').disabled = false; $('gCode').hidden = true;
    $('gSaveBox').hidden = !fin || !!window.HB_closed;
    if (fin && window.HB_closed) $('gSaveMsg').textContent = L('🏁 12/25 오전 11시에 기록이 마감됐어요. 현장에서 만나요!', '🏁 The leaderboard closed Dec 25, 11 AM. See you at the party!');
    $('gPhoto').hidden = !fin;
    const l = playsLeft();
    $('gRetry').textContent = retryText(l);
    setTimeout(() => { $('gOver').hidden = false; loadRank(); }, fin ? 1200 : 700);
  }

  function placeCamera(snap) {
    const tx = player.position.x, portrait = camera.aspect < .9;
    const want = portrait ? new T.Vector3(tx - 5.2, 3.6, 6.2) : new T.Vector3(tx - 2.5, 3.8, 10);
    if (snap) camera.position.copy(want); else camera.position.lerp(want, .1);
    camera.lookAt(tx + (portrait ? 6 : 5), portrait ? 1.1 : 1.4, portrait ? -.6 : 0);
    sun.position.set(tx - 8, 16, 12); sun.target.position.set(tx + 2, 0, 0);
  }

  function frame() {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 1 / 30), t = clock.elapsedTime;
    gt += dt;   // 게임 시계 (프레임이 끊겨도 장애물 움직임과 판정이 어긋나지 않게)
    if (state === 'run') {
      runT += dt;
      const was = dashLeft > 0 || boostLeft > 0;
      if (dashLeft > 0) dashLeft = Math.max(0, dashLeft - dt);
      if (boostLeft > 0) boostLeft = Math.max(0, boostLeft - dt);
      if (was && !(dashLeft > 0 || boostLeft > 0)) fxClass();
      const mul = dashLeft > 0 ? DASH_MUL : boostLeft > 0 ? BOOST_MUL : 1;   // 겹치면 큰 쪽만 적용
      speed = (SPEED0 + (SPEED1 - SPEED0) * (dist / TOTAL)) * mul;
      dist += speed * dt;
      vy += GRAV * dt; py += vy * dt; if (py < 0) { if (vy < -6) P.body.scale.set(1.14, .84, 1.14); py = 0; vy = 0; }
      for (const o of obstacles) {
        if (hitAt(o, dist, py, gt)) { endGame(false); pop(new T.Vector3(dist, .8, .1), 0xffffff); break; }
        if (!o.passed && dist > o.x + o.w / 2 + .22) { o.passed = true; passed++; if (gauge < DASH_NEED) { gauge++; if (gauge === DASH_NEED && dashLeft <= 0) SND('ready'); } }
      }
      for (const g of giftsArr) {
        if (!g.taken && Math.abs(g.x - dist) < .6 && Math.abs(g.y - (py + .9)) < .95) {
          g.taken = true; scene.remove(g.mesh);
          if (g.kind === 'boost') { boosts++; boostLeft = BOOST_T; fxClass(); pop(g.mesh.position, 0x7fe3ff); SND('boost'); }
          else { gifts++; pop(g.mesh.position, 0xffd36a); SND('gift'); const el = $('gGiftsBox'); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
        }
      }
      if (dashLeft > 0 && (trailT -= dt) <= 0) { trailT = .08; pop(new T.Vector3(dist - .4, .9 + py, .1), 0xff7a2a); }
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
    if (state === 'over' && finished) { P.armL.rotation.z = -2.6 + Math.sin(t * 10) * .4; P.armR.rotation.z = -.3; }
    P.body.position.y = running ? Math.abs(Math.sin(ph)) * .08 : 0;
    P.body.scale.x += (1 - P.body.scale.x) * .18; P.body.scale.y += (1 - P.body.scale.y) * .18; P.body.scale.z += (1 - P.body.scale.z) * .18;
    P.pom.position.y = 2.18 + Math.sin(t * 9) * .02;
    player.rotation.x = state === 'over' && !finished ? Math.min(player.rotation.x + dt * 5, 1.2) : 0;
    shadowBlob.position.set(dist, .17, .1); const sh = 1 - Math.min(py / 3, .6); shadowBlob.scale.set(sh, sh, sh); shadowBlob.material.opacity = .3 * sh;
    for (const g of giftsArr) if (!g.taken) { g.mesh.rotation.y = g.kind === 'boost' ? Math.sin(t * 3 + g.x) * .6 : t * 2 + g.x; g.mesh.position.y = g.y + Math.sin(t * 3 + g.x) * .08; }
    for (const o of obstacles) if (o.kind === 'pigeon') {
      const h = o.mesh.userData.head; if (h) h.position.x = .36 + Math.max(0, Math.sin(t * 6 + o.x)) * .08;
      if (o.fly) { o.mesh.position.y = flyY(o, gt); o.mesh.rotation.z = Math.sin(t * 14 + o.x) * .12; }
    }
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
    if (!finished) return;
    $('gSave').disabled = true; $('gSaveMsg').textContent = L('기록 남기는 중…', 'Saving your run…');
    try { localStorage.setItem('hb_nick', name); } catch {}
    const st = runReq ? await runReq : null;
    if (!st || !st.ok || !st.runId) { $('gSaveMsg').textContent = L('출발 기록을 확인하지 못했어요. 다시 달려 주세요.', 'We missed your start. Run it again!'); return; }
    const body = { action: 'save', runId: st.runId, token: myToken(), name, runMs: Math.round(runT * 1000), gifts, boosts, dashes, passed, finished: true };
    const r = await api('/api/score', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (r && r.ok) {
      runReq = null;
      $('gSaveMsg').textContent = r.best < r.record ? L(`최고 기록 ${fmt(r.best / 1000)} 유지 중 · 현재 ${r.rank}위`, `Your best is still ${fmt(r.best / 1000)} · you're #${r.rank}`) : L(`${r.rank}위로 기록됐어요! (참가 ${r.players}명)`, `You're #${r.rank}! (${r.players} players)`);
      $('gSaveBox').hidden = true; loadRank(name);
      if (r.code) { try { localStorage.setItem('hb_mine', JSON.stringify({ name, code: r.code, best: r.best })); } catch {} window.__hbMine = { name, code: r.code, best: r.best }; showCode(name, r.code); }
      if (window.HB_refreshTop) window.HB_refreshTop();
    } else {
      $('gSaveMsg').textContent = (r && r.error) || L('잠시 후 다시 시도해 주세요.', 'Something went wrong. Try again in a sec.');
      if (r && r.closed) { window.HB_closed = true; $('gSaveBox').hidden = true; }
      else { $('gSave').disabled = false; if (r && r.taken) { $('gName').select(); } }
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
  const m1 = () => !!(ls.get('hb_m1') || ls.get('hb_rsvp') || window.__hbM1);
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
    let mine = null; try { mine = JSON.parse(ls.get('hb_mine') || 'null'); } catch {}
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
  async function invite(msgEl) {
    const ref = myRef(), url = location.href.split(/[?#]/)[0] + '?ref=' + ref + (window.HB_lang && window.HB_lang() === 'en' ? '&lang=en' : '');
    let mine = null; try { mine = JSON.parse(ls.get('hb_mine') || 'null'); } catch {}
    const text = mine && mine.best ? L(`생일파티 오픈런 내 기록 ${fmt(mine.best / 1000)} 깨볼 사람? 🏃 1등은 현장 선물!`, `My Birthday Party Rush time: ${fmt(mine.best / 1000)}. Think you can beat it? 🏃 #1 gets a gift at the party!`) : L('생일파티 오픈런! 뚝섬역 → 파티장 달리기 1등은 현장 선물 🏃', 'Birthday Party Rush! Race from Ttukseom Station to the party. #1 gets a gift 🏃');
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
    try { const n = localStorage.getItem('hb_nick'); if (n) $('gName').value = n; } catch {}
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
  let inited = false;
  function init() {
    if (inited || !$('game')) return; inited = true;
    $('gameOpen').addEventListener('click', open);
    $('gClose').addEventListener('click', close);
    $('gStage').addEventListener('pointerdown', (e) => { if (e.target.closest('button,input,a,.g-panel')) return; e.preventDefault(); jump(); });
    $('gStart').addEventListener('click', (e) => { e.stopPropagation(); begin(); });
    document.querySelectorAll('.g-theme button').forEach(b => b.addEventListener('click', (e) => { e.stopPropagation(); setTheme(b.dataset.theme); }));
    document.querySelectorAll('.g-theme button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.theme === theme)));
    addEventListener('keydown', (e) => {
      if ($('game').hidden || document.activeElement === $('gName')) { if (e.code === 'Escape' && !$('game').hidden) close(); return; }
      if (e.code === 'Space' || e.code === 'ArrowUp') { e.preventDefault(); jump(); }
      if (e.code === 'KeyD' || e.code === 'ShiftLeft' || e.code === 'ShiftRight') { e.preventDefault(); dash(); }
      if (e.code === 'Escape') close();
    });
    $('gDash').addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); dash(); });
    $('gRetry').addEventListener('click', () => { reset(); begin(); });
    $('gMis1').addEventListener('click', () => { if (m1()) return; window.HB_fromLock = true; close(); if (window.HB_goJoin) window.HB_goJoin(); });
    $('gMis2').addEventListener('click', async () => { if (await invite($('gLockMsg'))) { $('gMis2').classList.add('done'); if (playsLeft() > 0) unlockToReady(L('👥 +3판', '👥 +3 runs')); } });
    $('gInvite').addEventListener('click', async () => { const first = await invite($('gSaveMsg')); if (first) { $('gSaveMsg').textContent = L('👥 초대 완료! 플레이 기회 +3판', '👥 Invite sent! +3 runs'); const l = playsLeft(); $('gRetry').textContent = retryText(l); } });
    $('gLockClose').addEventListener('click', close);
    $('gSave').addEventListener('click', save);
    $('gName').addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    $('gGoYes').addEventListener('click', () => { close(); if (window.HB_openYes) window.HB_openYes(); });
    $('gGoNo').addEventListener('click', () => { close(); if (window.HB_openNo) window.HB_openNo(); });
    $('gGoMap').addEventListener('click', () => { close(); if (window.HB_goMap) window.HB_goMap(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
