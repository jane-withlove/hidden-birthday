/* 한국어 / English 전환
   - 처음: 주소 ?lang=en|ko → 이 기기에 저장된 선택 → 폰 언어(한국어가 아니면 영어)
   - 화면 글자: data-i18n="키" 가 붙은 요소를 EN 사전으로 바꾸고, KO는 원래 HTML로 되돌림
   - 코드 안 문구: window.L('한국어', 'English') 로 현재 언어 문구를 고름
   - 서버 안내 문구: window.HB_trErr(한국어 문구) 로 영어 변환 */
(() => {
  'use strict';
  let lang = 'ko';
  try {
    const q = new URLSearchParams(location.search).get('lang');
    const saved = localStorage.getItem('hb_lang');
    if (q === 'en' || q === 'ko') lang = q;
    else if (saved === 'en' || saved === 'ko') lang = saved;
    else lang = /^ko/i.test(navigator.language || '') ? 'ko' : 'en';
  } catch { lang = /^ko/i.test(navigator.language || '') ? 'ko' : 'en'; }

  const EN = {
    // 봉투
    hint: '✦ <span>Tap the <b>seal</b> to open your invite</span> ✦',
    sndHint: '🔊 Sound on for the full vibe',
    // 초대장
    tSm: 'One day only · Dec 25',
    tLg: 'You’re invited to a secret birthday party',
    ribbon: 'Running Game',
    gcTitle: 'Win 1st, grab a gift!',
    gameNote: '<b>*Gift is for the winner, in person only</b><span>· Leaderboard closes Dec 25, 11 AM</span>',
    secT: 'Party Lineup · Dec 25',
    ev1: '🕰️ Surprise drop at :25 every hour',
    ev2: '🤹🏻‍♀️ Gacha where everyone wins',
    ev3: '🎨 Hands-on art exhibit',
    ev4: '🎯 Mission games',
    ev5: '🎁 Plus mystery boxes &amp; merch!',
    ev6: '🎅🏻 Carol remixes by a live DJ',
    igT: 'Event details',
    igSub: 'Holy Sound · official',
    igFol: 'Follow',
    igMore: 'See more on Instagram →',
    free: 'Free entry',
    rsvpSr: 'RSVP',
    btnYes: 'Count me in!',
    btnNo: 'Can’t make it? <u>Leave a birthday note</u>',
    gbH: 'Online Guestbook',
    gbPickL: 'Pick a message',
    gbNameL: 'Name (optional)',
    gbSubmit: 'Post',
    gbEmpty: 'Be the first to leave a birthday note',
    rsvpH: 'Tell us a little about you',
    ageL: 'Age',
    genderL: 'Gender',
    partyL: 'Party size (incl. you)',
    rsvpSubmit: 'I’m in',
    rsvpDone: '<big>✦</big>You’re on the list!<br><b>See you Dec 25 at separates!</b>',
    mapH: 'Getting there',
    addr: 'separates · 1F, 53 Seoulsup-gil, Seongdong-gu, Seoul<br>3-min walk from Ttukseom Station, Exit 1',
    guideT: 'Step-by-step photos <span>Swipe to see more</span>',
    cap1: '<b>01</b>Head out of <em>Exit 1</em> at Ttukseom Station',
    cap2: '<b>02</b>Walk straight along the path <em>under the railway</em>',
    cap3: '<b>03</b>Keep going past the <em>Musinsa Standard</em> building',
    cap4: '<b>04</b>Follow the street toward the <em>red brick</em> building',
    cap5: '<b>05</b>Ta-da! You made it to <em>separates</em>!',
    kakao: 'KakaoMap',
    naver: 'Naver Map',
    copyAddr: 'Copy address',
    demo: 'Preview mode · responses are only saved on this screen',
    // 게임
    gLblSt: 'Exit 1',
    gDashL: 'Angel',
    gH: 'Birthday Party Rush!',
    gSub: 'The real walk from Ttukseom Exit 1 to the party!',
    gR1: '<span>👆</span><span><b>Tap to jump!</b> <small>(Space on PC)</small></span>',
    gR2: '<span>😇</span><span>Clear 4 obstacles to <b>charge an angel</b> <small>(max 3)</small></span>',
    shareInv: '💌 Send the invite to a friend',
    shareSub: 'More fun together!',
    gR3: '<span>🚧</span><span>Hit an obstacle and <b>you’re out</b> — <b>jump on devils</b> to take them down!</span>',
    gLab: 'Pick a vibe',
    gDay: '☀️ Day',
    gNight: '🌙 Night',
    gHow: '<div><b>⚡</b>2s speed-up</div><div><b>🎁</b>-0.3 sec</div><div><b>😇</b>3 angels</div>',
    gTip: '<b>💡 TIP · Call your angel!</b><span>😈 Devil charging? → angel <em>fights it off</em></span><span>👿 Devil brawl ahead? → angel <em>takes them down</em></span><span>😇 You get <em>3</em> angel calls</span>',
    gStart: 'Go!',
    gLockH: '🔒 Out of runs!',
    gLockTimer: '⏳ <b id="gLockT">05:00</b> till your next run',
    gUnlock: 'Unlock now',
    gMis1: '<b>RSVP or sign the guestbook</b><small>+3 runs instantly</small>',
    gMis2: '<b>Invite a friend</b><small>+3 runs instantly</small>',
    gUnl: 'Do both for <b>unlimited runs!</b>',
    gExit: 'Exit',
    gPhotoCap: 'Here’s what the entrance looks like',
    gSave: 'Save',
    gPinNote: 'New nickname? This sets its PIN · Use the same nickname + PIN on any phone or browser to keep your record',
    gcFindS: '🔑 Show my winner code again',
    gcFGo: 'Check',
    gGoYes: '🎉 Count me in',
    gGoNo: '💌 Guestbook',
    gGoMap: 'Directions',
    gInvite: '👥 Challenge a friend to beat my time',
    gRankH: '🏆 TOP 10 <small>· Ties go to whoever played first</small>',
  };
  const PH = { gbCustom: 'Write your own birthday message', gbName: 'Leave it blank to post as “Anonymous”', gName: 'Nickname', gPin: 'PIN', gcFName: 'Nickname', gcFPin: 'PIN' };
  // 칩·구간 이름 등 짧은 표시 문구 (값은 한국어 그대로 서버에 보냄)
  const WORD = {
    '10대': 'Teens', '20대': '20s', '30대': '30s', '40대': '40s', '50대 이상': '50+',
    '여성': 'Female', '남성': 'Male',
    '1명': 'Just me', '2명': '2', '3명': '3', '4명': '4', '5명 이상': '5+',
    '생일 축하합니다!': 'Happy birthday! 🎉', '행복한 하루 보내세요 🎂': 'Have the best day ever 🎂',
    '다음엔 꼭 갈게요!': 'I’ll be there next time, promise!', '메리 크리스마스 & 해피 버스데이 🎄': 'Merry Christmas & happy birthday 🎄',
    '✏️ 직접 입력': '✏️ Write my own',
    '고가 아래 직진': 'Under the railway', '교차로': 'Intersection', '횡단보도 건너기': 'Crosswalk', '가로수길': 'Tree-lined street', 'separates 도착': 'Arriving at separates',
  };
  const ERR = {
    '잠시 후 다시 시도해 주세요.': 'Something went wrong. Try again in a sec.',
    '잠시 후 다시 남겨 주세요.': 'Slow down a little and try again in a sec.',
    '닉네임을 입력해 주세요.': 'Enter a nickname first.',
    '메시지를 입력해 주세요.': 'Type a message first.',
    '기록을 확인할 수 없어요. 다시 달려 주세요.': 'Couldn’t verify that run. Give it another go!',
    '출발 기록을 확인하지 못했어요. 다시 달려 주세요.': 'We missed your start. Run it again!',
    '이미 다른 분이 쓰는 닉네임이에요. 다른 닉네임을 써 주세요.': 'That nickname’s taken. Try another one!',
    '12/25 오전 11시에 기록이 마감됐어요. 게임은 계속 즐길 수 있어요!': 'The leaderboard closed Dec 25, 11 AM. You can still play for fun!',
    '연령대, 성별, 방문 인원을 골라 주세요.': 'Pick your age, gender, and party size.',
    '비밀번호 숫자 4자리를 입력해 주세요.': 'Enter a 4-digit PIN.',
    '비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 시도해 주세요.': 'Too many wrong PINs. Try again in 10 minutes.',
    '그 닉네임의 기록을 찾지 못했어요.': 'No record found for that nickname.',
    '이미 쓰는 닉네임이에요. 내 닉네임이면 비밀번호를 확인해 주세요.': 'That nickname’s in use. If it’s yours, check your PIN.',
    '비밀번호가 맞지 않아요.': 'Wrong PIN.',
  };

  window.L = (ko, en) => (lang === 'en' ? en : ko);
  window.HB_tw = (w) => (lang === 'en' && WORD[w]) || w;
  window.HB_trErr = (m) => (lang === 'en' && m && ERR[m]) || m;
  window.HB_lang = () => lang;

  const hooks = [];
  window.HB_onLang = (fn) => hooks.push(fn);

  function apply() {
    document.documentElement.lang = lang;
    document.querySelectorAll('[data-i18n]').forEach(el => {
      if (el.dataset.ko === undefined) el.dataset.ko = el.innerHTML;
      const k = el.dataset.i18n;
      const html = lang === 'en' && EN[k] !== undefined ? EN[k] : el.dataset.ko;
      if (el.innerHTML !== html) el.innerHTML = html;
    });
    Object.keys(PH).forEach(id => {
      const el = document.getElementById(id); if (!el) return;
      if (el.dataset.koPh === undefined) el.dataset.koPh = el.placeholder;
      el.placeholder = lang === 'en' ? PH[id] : el.dataset.koPh;
    });
    document.querySelectorAll('.chip[data-v]').forEach(c => { c.textContent = window.HB_tw(c.dataset.v); });
    document.querySelectorAll('.lang-sw button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
    hooks.forEach(fn => { try { fn(lang); } catch {} });
  }
  function set(l) {
    if (l === lang) return;
    lang = l;
    try { localStorage.setItem('hb_lang', l); } catch {}
    apply();
  }
  window.HB_setLang = set;
  function init() {
    document.querySelectorAll('.lang-sw button').forEach(b => {
      b.addEventListener('click', (e) => { e.stopPropagation(); set(b.dataset.lang); });
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
    });
    apply();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
