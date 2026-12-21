/* 초대장 사운드: 파일 없이 Web Audio로 오르골·종소리를 직접 합성
   - 첫 화면: 처음 터치하면 신비로운 오르골 음악(반복)
   - 실링 클릭: 왁스 깨지는 소리 + 반짝임
   - 컨페티: 팡 소리 → 생일축하 오르골 1번
   - 오른쪽 위 🔊/🔇 버튼, 설정은 기기에 저장 / 게임을 열면 음악 멈춤 */
(() => {
  'use strict';
  const AC = window.AudioContext || window.webkitAudioContext;
  let ctx = null, master = null, musicBus = null, sfxBus = null, verb = null, NB = null;   // NB: 미리 만든 잡음 2초 (매번 새로 만들지 않고 재사용)
  let on = true;
  try { on = localStorage.getItem('hb_sound') !== 'off'; } catch {}
  let mystery = null, bday = null, opened = false;

  const btns = [document.getElementById('sndBtn'), document.getElementById('gSnd')].filter(Boolean);
  function paint() {
    btns.forEach(btn => {
      btn.textContent = on ? '🔊' : '🔇';
      btn.setAttribute('aria-label', on ? (window.L ? L('소리 끄기', 'Sound off') : '소리 끄기') : (window.L ? L('소리 켜기', 'Sound on') : '소리 켜기'));
      btn.setAttribute('aria-pressed', String(on));
    });
  }
  paint();

  // ---------- 기본 장치 ----------
  function impulse(sec, decay) {
    const len = Math.floor(ctx.sampleRate * sec), buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
    return buf;
  }
  function init() {
    if (ctx || !AC) return !!ctx;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = on ? .9 : 0;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    master.connect(comp); comp.connect(ctx.destination);
    verb = ctx.createConvolver(); verb.buffer = impulse(3.2, 2.6);
    const wet = ctx.createGain(); wet.gain.value = .42; verb.connect(wet); wet.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = .55; musicBus.connect(master); musicBus.connect(verb);
    sfxBus = ctx.createGain(); sfxBus.gain.value = .8; sfxBus.connect(master); sfxBus.connect(verb);
    NB = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const nd = NB.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
    return true;
  }
  const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);   // MIDI 번호 → 주파수

  // 오르골 한 음: 맑은 기본음 + 살짝 어긋난 배음 + 금속성 '틱'
  function box(midi, t, vel, dest, len) {
    const f = hz(midi), g = ctx.createGain(), L = len || 2.2;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + .004); g.gain.exponentialRampToValueAtTime(.0008, t + L);
    g.connect(dest || musicBus);
    [[1, 1], [2.005, .32], [3.99, .12], [5.42, .05]].forEach(([m, a]) => {
      const o = ctx.createOscillator(), og = ctx.createGain();
      o.type = 'sine'; o.frequency.value = f * m; og.gain.value = a;
      if (m > 2) { og.gain.setValueAtTime(a, t); og.gain.exponentialRampToValueAtTime(.0005, t + L * .35); }
      o.connect(og); og.connect(g); o.start(t); o.stop(t + L + .05);
    });
    const n = ctx.createBufferSource(); n.buffer = NB; const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 5000;
    const ng = ctx.createGain(); ng.gain.setValueAtTime(vel * .25, t); ng.gain.linearRampToValueAtTime(0, t + .012); n.connect(hp); hp.connect(ng); ng.connect(dest || musicBus); n.start(t, Math.random() * 1.9, .015);
  }
  // 종소리: 낮고 긴 울림
  function bell(midi, t, vel, dest) {
    const f = hz(midi), g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + .01); g.gain.exponentialRampToValueAtTime(.0005, t + 5);
    g.connect(dest || musicBus);
    [[1, 1], [2.76, .35], [5.4, .18], [8.93, .08], [.5, .4]].forEach(([m, a]) => {
      const o = ctx.createOscillator(), og = ctx.createGain(); o.frequency.value = f * m; og.gain.value = a;
      o.connect(og); og.connect(g); o.start(t); o.stop(t + 5.1);
    });
  }
  // 은은한 바탕 화음
  function pad(midis, t, dur, vel, dest) {
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vel, t + dur * .4); g.gain.linearRampToValueAtTime(0, t + dur);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; g.connect(lp); lp.connect(dest || musicBus);
    midis.forEach(m => [-6, 6].forEach(c => { const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(m); o.detune.value = c; o.connect(g); o.start(t); o.stop(t + dur + .1); }));
  }
  function noise(t, dur, freq, q, vel, type, dest) {
    const n = ctx.createBufferSource(); n.buffer = NB; const f = ctx.createBiquadFilter(); f.type = type || 'bandpass'; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(.0005, t + dur);
    n.connect(f); f.connect(g); g.connect(dest || sfxBus); n.start(t, Math.random() * (1.95 - Math.min(dur, 1.9)), dur);
  }

  // ---------- 1. 신비로운 오르골 (반복) ----------
  function startMystery() {
    if (mystery || opened || !init()) return;
    const bus = ctx.createGain(); bus.gain.setValueAtTime(0, ctx.currentTime); bus.gain.linearRampToValueAtTime(1, ctx.currentTime + 2.5); bus.connect(musicBus);
    // D단조 add9 계열 아르페지오, 4마디 반복 (마디당 2.4초)
    const bars = [
      { pad: [50, 57, 62], arp: [74, 77, 81, 76, 77, 74] },   // Dm(add9)
      { pad: [46, 53, 58], arp: [72, 77, 81, 79, 77, 74] },   // B♭maj7
      { pad: [43, 50, 55], arp: [71, 74, 79, 78, 74, 71] },   // Gm6
      { pad: [45, 52, 57], arp: [73, 76, 81, 79, 76, 73] },   // A(sus)
    ];
    const BAR = 2.4, st = { bar: 0, next: ctx.currentTime + .15, bus, timer: 0 };
    const sched = () => {
      while (st.next < ctx.currentTime + 1.2) {
        const b = bars[st.bar % bars.length], t0 = st.next;
        pad(b.pad, t0, BAR + .6, .05, bus);
        b.arp.forEach((m, i) => box(m, t0 + i * (BAR / 6), i === 0 ? .2 : .13, bus, 2.4));
        if (st.bar % 4 === 0) bell(62, t0, .07, bus);
        if (st.bar % 2 === 1) box(86, t0 + BAR * .92, .05, bus, 3);   // 반짝이는 높은 음
        st.bar++; st.next += BAR;
      }
    };
    sched(); st.timer = setInterval(sched, 300); mystery = st;
  }
  function stopMystery(fade) {
    if (!mystery) return;
    const st = mystery; mystery = null; clearInterval(st.timer);
    const t = ctx.currentTime; st.bus.gain.cancelScheduledValues(t); st.bus.gain.setValueAtTime(st.bus.gain.value, t); st.bus.gain.linearRampToValueAtTime(0, t + (fade || .8));
    setTimeout(() => st.bus.disconnect(), ((fade || .8) + 6) * 1000);
  }

  // ---------- 2. 실링 깨지는 소리 ----------
  function sealSfx() {
    if (!init()) return;
    const t = ctx.currentTime + .01;
    // 둔탁한 '툭'
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(170, t); o.frequency.exponentialRampToValueAtTime(55, t + .18);
    g.gain.setValueAtTime(.7, t); g.gain.exponentialRampToValueAtTime(.001, t + .22); o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + .25);
    // 왁스 갈라지는 '딱'
    noise(t, .09, 2400, 1.2, .55); noise(t + .03, .06, 4200, 2, .3); noise(t + .07, .05, 1600, 1.5, .25);
    // 반짝임 (위로 올라가는 오르골)
    [81, 86, 88, 93, 98].forEach((m, i) => box(m, t + .28 + i * .075, .12 - i * .012, sfxBus, 2.2));
    bell(74, t + .3, .08, sfxBus);
  }
  // 컨페티 '팡'
  function popSfx(v) {
    if (!init()) return;
    const t = ctx.currentTime + .01;
    noise(t, .12, 1800, .7, .5 * (v || 1)); noise(t, .05, 6000, .5, .35 * (v || 1), 'highpass');
    const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(260, t); o.frequency.exponentialRampToValueAtTime(90, t + .1);
    g.gain.setValueAtTime(.35 * (v || 1), t); g.gain.exponentialRampToValueAtTime(.001, t + .14); o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + .16);
    for (let i = 0; i < 6; i++) box(84 + [0, 4, 7, 12, 16, 19][i], t + .05 + Math.random() * .4, .05, sfxBus, 1.4);
  }

  // ---------- 3. 생일축하 오르골 (1번) ----------
  // Happy Birthday to You (저작권 만료곡), C장조 3/4박자. [음, 박자]
  const MEL = [[67, .75], [67, .25], [69, 1], [67, 1], [72, 1], [71, 2],
               [67, .75], [67, .25], [69, 1], [67, 1], [74, 1], [72, 2],
               [67, .75], [67, .25], [79, 1], [76, 1], [72, 1], [71, 1], [69, 2],
               [77, .75], [77, .25], [76, 1], [72, 1], [74, 1], [72, 3]];
  // 마디별 반주 (첫 박 낮은 음 + 화음 두 박)
  const BASS = [[48, [64, 67]], [43, [62, 65]], [43, [62, 65]], [48, [64, 67]], [48, [64, 67]], [53, [65, 69]], [48, [64, 67]], [43, [62, 65]], [48, [64, 67]]];
  function startBirthday() {
    if (bday || !init()) return;
    const BEAT = .52, bus = ctx.createGain(); bus.gain.value = 1; bus.connect(musicBus);
    let t = ctx.currentTime + .2;
    const start = t;
    // 반주: 못갖춘마디(1박) 다음부터 3박 단위
    BASS.forEach((b, i) => {
      const bt = start + BEAT + i * 3 * BEAT;
      box(b[0], bt, .16, bus, 2.6);
      b[1].forEach(m => { box(m, bt + BEAT, .07, bus, 1.4); box(m, bt + BEAT * 2, .06, bus, 1.4); });
    });
    MEL.forEach(([m, d], i) => { box(m + 12, t, i === MEL.length - 1 ? .26 : .21, bus, d > 1.5 ? 3.2 : 2.2); t += d * BEAT; });
    // 마지막 반짝 마무리
    [84, 88, 91, 96].forEach((m, i) => box(m, t + .1 + i * .09, .08, bus, 2.5));
    bell(60, t + .1, .08, bus);
    bday = { bus, end: t + 4 };
    setTimeout(() => { bday = null; }, (t + 4 - ctx.currentTime) * 1000);
  }
  function stopBirthday() {
    if (!bday) return;
    const b = bday; bday = null; const t = ctx.currentTime;
    b.bus.gain.setValueAtTime(b.bus.gain.value, t); b.bus.gain.linearRampToValueAtTime(0, t + .6);
  }

  // ---------- 켜기/끄기 · 첫 터치 ----------
  function setOn(v) {
    on = v; paint();
    try { localStorage.setItem('hb_sound', v ? 'on' : 'off'); } catch {}
    if (v) { init(); if (ctx.state === 'suspended') ctx.resume(); }
    if (ctx) { const t = ctx.currentTime; master.gain.cancelScheduledValues(t); master.gain.setValueAtTime(master.gain.value, t); master.gain.linearRampToValueAtTime(v ? .9 : 0, t + .25); }
    if (v && !opened) startMystery();
    if (v && gameWantsBgm) bgmStart();
  }
  btns.forEach(btn => btn.addEventListener('click', (e) => { e.stopPropagation(); unlock(); setOn(!on); }));
  btns.forEach(btn => btn.addEventListener('pointerdown', (e) => e.stopPropagation()));

  // 아이폰이 소리 장치를 멈추면(공유창·알림·메모리 등) 다음 터치 때 다시 깨움
  function wake() { if (ctx && on && !document.hidden && ctx.state !== 'running' && ctx.state !== 'closed') { try { const p = ctx.resume(); if (p && p.catch) p.catch(() => {}); } catch {} } }
  let unlocked = false;
  function unlock() {
    wake();
    if (unlocked) return; unlocked = true;
    if (!init()) return;
    if (ctx.state === 'suspended') ctx.resume();
    if (on && !opened) startMystery();
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => addEventListener(ev, unlock, { once: false, passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => { if (!ctx) return; if (document.hidden) ctx.suspend(); else if (on) ctx.resume(); });

  // ================= 게임 사운드 =================
  // 배경음악: 자체 작곡한 경쾌한 레이싱 루프 (C-G-Am-F, 150BPM), 부스터·대시 중엔 빨라지고 음이 올라감
  const LEAD = [
    [76, 79, 84, 79, 81, 79, 76, null], [74, 79, 83, 79, 86, 83, 79, null],
    [84, 83, 81, 76, 81, 84, 88, null], [77, 81, 84, 81, 79, 77, 76, 74],
    [76, 76, 79, 76, 84, null, 79, null], [74, 74, 79, 74, 83, null, 81, 79],
    [81, 84, 88, 84, 89, 88, 86, 84], [86, null, 83, null, 79, 81, 83, null],
  ];
  const ROOT = [48, 43, 45, 41, 48, 43, 45, 43];
  const CHORD = [[64, 67, 72], [62, 67, 71], [64, 69, 72], [65, 69, 72], [64, 67, 72], [62, 67, 71], [65, 69, 72], [62, 67, 71]];
  let bgm = null, gameWantsBgm = false, fast = false;
  function lead(m, t, d, bus) {
    const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    o.type = 'square'; o2.type = 'sawtooth'; o.frequency.value = hz(m); o2.frequency.value = hz(m) * 1.004;
    f.type = 'lowpass'; f.frequency.setValueAtTime(3200, t); f.frequency.exponentialRampToValueAtTime(1400, t + d);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.09, t + .01); g.gain.setValueAtTime(.075, t + d * .6); g.gain.exponentialRampToValueAtTime(.001, t + d * .98);
    o.connect(f); o2.connect(f); f.connect(g); g.connect(bus); o.start(t); o2.start(t); o.stop(t + d); o2.stop(t + d);
  }
  function bass(m, t, d, bus) {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'triangle'; o.frequency.value = hz(m);
    g.gain.setValueAtTime(.32, t); g.gain.exponentialRampToValueAtTime(.001, t + d * .95); o.connect(g); g.connect(bus); o.start(t); o.stop(t + d);
  }
  function stab(ms, t, bus) {
    ms.forEach(m => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'square'; o.frequency.value = hz(m);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1800;
      g.gain.setValueAtTime(.025, t); g.gain.exponentialRampToValueAtTime(.001, t + .12); o.connect(f); f.connect(g); g.connect(bus); o.start(t); o.stop(t + .14); });
  }
  function kick(t, bus, v) {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(45, t + .12);
    g.gain.setValueAtTime(v || .5, t); g.gain.exponentialRampToValueAtTime(.001, t + .16); o.connect(g); g.connect(bus); o.start(t); o.stop(t + .18);
  }
  function bgmStart() {
    gameWantsBgm = true;
    if (!on || !init()) return; wake();
    if (bgm) return;
    const bus = ctx.createGain(); bus.gain.setValueAtTime(0, ctx.currentTime); bus.gain.linearRampToValueAtTime(.62, ctx.currentTime + .4); bus.connect(master);
    const st = { bus, slot: 0, next: ctx.currentTime + .08 };
    const sched = () => {
      while (st.next < ctx.currentTime + .25) {
        const k = fast ? 1.18 : 1, up = fast ? 2 : 0, E = .2 / k, t = st.next;
        const bar = Math.floor(st.slot / 8) % 8, i = st.slot % 8;
        const m = LEAD[bar][i];
        if (m) lead(m + up, t, E * (LEAD[bar][i + 1] === null && i < 7 ? 2 : 1), bus);
        bass(ROOT[bar] + up + (i % 2 ? 12 : 0), t, E, bus);
        if (i % 2 === 1) stab(CHORD[bar].map(x => x + up), t, bus);
        if (i === 0 || i === 4) kick(t, bus);
        if (i === 2 || i === 6) noise(t, .12, 1900, .8, .22, 'bandpass', bus);
        noise(t, .03, 8000, .5, i % 2 ? .05 : .08, 'highpass', bus);
        st.slot++; st.next += E;
      }
    };
    sched(); st.timer = setInterval(sched, 50); bgm = st;
  }
  function bgmStop(fade) {
    gameWantsBgm = false;
    if (!bgm) return;
    const st = bgm; bgm = null; clearInterval(st.timer);
    const t = ctx.currentTime; st.bus.gain.cancelScheduledValues(t); st.bus.gain.setValueAtTime(st.bus.gain.value, t); st.bus.gain.linearRampToValueAtTime(0, t + (fade || .05));
    setTimeout(() => st.bus.disconnect(), 1500);
  }
  function sweep(type, f0, f1, dur, vel, t) {
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vel, t); g.gain.exponentialRampToValueAtTime(.001, t + dur); o.connect(g); g.connect(sfxBus); o.start(t); o.stop(t + dur + .02);
  }
  const G = {
    step() { const t = ctx.currentTime; noise(t, .04, 380, 1.2, .16, 'lowpass'); sweep('sine', 120, 70, .05, .08, t); },
    jump() { const t = ctx.currentTime; sweep('square', 330, 900, .14, .07, t); sweep('sine', 440, 1200, .14, .12, t); },
    boost() { const t = ctx.currentTime; const n = ctx.createBufferSource(); n.buffer = NB;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 2; f.frequency.setValueAtTime(600, t); f.frequency.exponentialRampToValueAtTime(5000, t + .45);
      const g = ctx.createGain(); g.gain.setValueAtTime(.001, t); g.gain.linearRampToValueAtTime(.45, t + .12); g.gain.exponentialRampToValueAtTime(.001, t + .6);
      n.connect(f); f.connect(g); g.connect(sfxBus); n.start(t, Math.random() * 1.3, .6); sweep('sawtooth', 220, 880, .35, .06, t); },
    gift() { const t = ctx.currentTime; box(88, t, .22, sfxBus, 1.2); box(95, t + .07, .2, sfxBus, 1.4); },
    dash() { const t = ctx.currentTime; sweep('sawtooth', 70, 160, .9, .18, t); noise(t, 1.0, 900, .6, .4, 'lowpass'); noise(t + .05, .7, 3000, .8, .2); },
    ready() { const t = ctx.currentTime; box(91, t, .2, sfxBus, 1); box(96, t + .1, .22, sfxBus, 1.4); },
    // ---- 천사 · 악마 ----
    fly() { const t = ctx.currentTime; [76, 79, 84, 88, 91].forEach((m, i) => box(m + 12, t + i * .05, .12, sfxBus, 1.4)); for (let i = 0; i < 6; i++) noise(t + i * .16, .12, 900, .8, .25, 'bandpass'); },
    stomp() { const t = ctx.currentTime; sweep('square', 280, 900, .12, .08, t); kick(t, sfxBus, .4); box(91, t + .05, .12, sfxBus, .9); sweep('sawtooth', 300, 80, .3, .06, t + .08); },
    smash() { const t = ctx.currentTime; noise(t, .18, 1400, .7, .5); kick(t, sfxBus, .35); box(93, t + .02, .08, sfxBus, .8); },
    fight() {
      const t = ctx.currentTime; [84, 88, 91].forEach((m, i) => box(m, t + i * .05, .12, sfxBus, 1.2));
      for (let i = 0; i < 5; i++) { kick(t + .15 + i * .09, sfxBus, .45); noise(t + .15 + i * .09, .07, 2200, 1, .35); }
      bell(72, t + .65, .12, sfxBus); [88, 93, 96].forEach((m, i) => box(m, t + .65 + i * .07, .1, sfxBus, 1.6));
    },
    push() { const t = ctx.currentTime; [84, 88, 91].forEach((m, i) => box(m, t + i * .05, .12, sfxBus, 1.2)); sweep('sawtooth', 160, 60, .7, .08, t + .2); noise(t + .2, .8, 600, .6, .35, 'lowpass'); },
    choir() {
      // 천사 합창 "아~" + 나팔 + 북 (3초)
      const t = ctx.currentTime + .02, chord = [[60, 64, 67, 72], [65, 69, 72, 77], [67, 71, 74, 79], [72, 76, 79, 84]];
      chord.forEach((ch, k) => ch.forEach(m => {
        const o = ctx.createOscillator(), o2 = ctx.createOscillator(), g = ctx.createGain(), tt = t + k * .75;
        o.type = 'sawtooth'; o2.type = 'sawtooth'; o.frequency.value = hz(m); o2.frequency.value = hz(m) * 1.006;
        const vib = ctx.createOscillator(), vg = ctx.createGain(); vib.frequency.value = 5.2; vg.gain.value = 3; vib.connect(vg); vg.connect(o.frequency); vg.connect(o2.frequency);
        g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(.018, tt + .15); g.gain.setValueAtTime(.016, tt + .6); g.gain.linearRampToValueAtTime(0, tt + .85);
        // 모음 "아" 포먼트
        [[800, 6, 1], [1150, 8, .6], [2900, 10, .25]].forEach(([f, q, a]) => { const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q; const ag = ctx.createGain(); ag.gain.value = a * 3; o.connect(bp); o2.connect(bp); bp.connect(ag); ag.connect(g); });
        g.connect(sfxBus); [o, o2, vib].forEach(x => { x.start(tt); x.stop(tt + .9); });
      }));
      // 나팔 팡파레
      const brass = (m, tt, d) => [0, 6].forEach(c => { const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(); o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = c; f.type = 'lowpass'; f.frequency.value = 2600; g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(.035, tt + .03); g.gain.exponentialRampToValueAtTime(.001, tt + d); o.connect(f); f.connect(g); g.connect(sfxBus); o.start(tt); o.stop(tt + d + .05); });
      [[72, 0, .2], [72, .22, .2], [76, .44, .2], [79, .66, .5], [84, 1.5, .25], [79, 1.78, .25], [84, 2.06, .7]].forEach(([m, d, l]) => brass(m, t + d, l));
      // 북
      for (let i = 0; i < 12; i++) { kick(t + i * .25, sfxBus, i % 4 === 0 ? .45 : .25); if (i % 2) noise(t + i * .25, .1, 1800, .8, .15); }
    },
    devil() {
      const t = ctx.currentTime; sweep('sawtooth', 110, 55, .5, .12, t);
      [0, .14, .28].forEach((d, i) => { sweep('square', 520 - i * 60, 380 - i * 60, .1, .05, t + .35 + d); });
    },
    tricked() {
      const t = ctx.currentTime; sweep('sine', 700, 140, .45, .22, t); sweep('triangle', 350, 90, .45, .12, t);
      [0, .12, .24].forEach((d, i) => sweep('square', 620 - i * 70, 460 - i * 70, .09, .05, t + .5 + d));
    },
    crash() {
      bgmStop(.03); const t = ctx.currentTime;
      kick(t, sfxBus, .8); noise(t, .35, 700, .7, .6, 'lowpass'); noise(t, .15, 3000, 1, .3);
      // 빠밤빠~밤 (내려가는 좌절 트롬본)
      [[67, .28], [66, .28], [65, .28], [64, 1.1]].reduce((tt, [m, d], i) => {
        const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = hz(m - 12); f.type = 'lowpass'; f.frequency.value = 1100;
        g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(.16, tt + .04); g.gain.setValueAtTime(.14, tt + d * .7); g.gain.linearRampToValueAtTime(0, tt + d);
        if (i === 3) { lfo.frequency.value = 6; lg.gain.value = 6; lfo.connect(lg); lg.connect(o.frequency); lfo.start(tt); lfo.stop(tt + d); o.frequency.linearRampToValueAtTime(hz(m - 13), tt + d); }
        o.connect(f); f.connect(g); g.connect(sfxBus); o.start(tt); o.stop(tt + d + .05); return tt + d;
      }, t + .35);
    },
    fanfare() {
      bgmStop(.2); const t = ctx.currentTime + .05;
      const brass = (ms, tt, d, v) => ms.forEach(m => { [0, 7].forEach(c => { const o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
        o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = c; f.type = 'lowpass'; f.frequency.setValueAtTime(900, tt); f.frequency.linearRampToValueAtTime(3200, tt + .06);
        g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(v, tt + .03); g.gain.setValueAtTime(v * .85, tt + d * .7); g.gain.exponentialRampToValueAtTime(.001, tt + d);
        o.connect(f); f.connect(g); g.connect(sfxBus); o.start(tt); o.stop(tt + d + .05); }); });
      // 빠바바밤! 빠~밤!
      brass([67, 72], t, .14, .05); brass([67, 72], t + .15, .14, .05); brass([67, 72], t + .3, .14, .05);
      brass([72, 76, 79], t + .45, .55, .05); brass([70, 74, 77], t + 1.0, .3, .045); brass([72, 76, 79, 84], t + 1.32, 1.6, .05);
      kick(t + .45, sfxBus, .5); kick(t + 1.32, sfxBus, .6); noise(t + 1.32, 1.2, 7000, .4, .12, 'highpass');
      [84, 88, 91, 96, 100].forEach((m, i) => box(m, t + 1.4 + i * .08, .1, sfxBus, 2));
    },
  };

  window.HB_SND = {
    seal() { unlock(); opened = true; stopMystery(1.2); if (on) sealSfx(); },
    pop(v) { if (on && ctx) popSfx(v); },
    birthday() { if (on && ctx) startBirthday(); },
    quiet() { stopMystery(.5); stopBirthday(); },   // 게임 열 때
    bgm(v) { if (v) { unlock(); bgmStart(); } else bgmStop(.3); },
    fast(v) { fast = !!v; },
    state() { return ctx ? ctx.state : 'none'; },
    _suspend() { if (ctx) return ctx.suspend(); },
    sfx(name) { if (on && ctx && G[name]) { wake(); G[name](); } else if (name === 'crash' || name === 'fanfare') bgmStop(); },
  };
})();
