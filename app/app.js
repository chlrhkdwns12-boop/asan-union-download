/**
 * 아산 교통약자 이동지원센터 노동조합 — 아이폰용 웹앱(PWA)
 * 안드로이드 앱(v3.27)과 같은 Firebase(Auth·Firestore)를 그대로 쓴다.
 * 화면은 안드로이드 앱의 1·2·3페이지 구성을 아이폰 화면에 맞춰 옮겼다.
 */
(function () {
  'use strict';

  const CFG = window.APP_CONFIG || {};
  const $ = (sel, root) => (root || document).querySelector(sel);
  const view = $('#view');
  const topbar = $('#topbar');
  const tabbar = $('#tabbar');

  /* ------------------------------------------------------------------ 상태 */
  const S = {
    uid: null,
    name: '',
    email: '',
    isAdmin: false,
    ready: false,
    data: {},
    media: new Map(),
    mediaPending: new Map(),
    route: '',
    homePage: 0,
    unsubMessages: null,
    unsubThreads: null,
    zoom: { scale: 1, x: 0, y: 0, startDist: 0, startScale: 1, startX: 0, startY: 0, startPX: 0, startPY: 0, items: [], index: 0 },
    boardMode: 'group',  // 'group' = 단체 근무표·배차표(기본) · 'mine' = 내 근무표
    /* vNext-1 — 관리자 조합원 디렉터리 색인·조회 대상(관리자 세션 안에서만 · 저장하지 않음) */
    adminDirectory: { loading: false, loaded: false, entries: [], months: [], ym: '', error: null },
    adminMember: null,          // null = 나 · { key, name, uid, pending }
    adminMemberPickerOpen: false
  };

  const RECIPIENTS = [
    { code: 'DISPATCH', label: '배차·근무표', emoji: '🚌' },
    { code: 'SAFETY', label: '차량·정비', emoji: '🛠️' },
    { code: 'WELFARE', label: '근무환경·복지', emoji: '🍊' },
    { code: 'OFFICE', label: '규정·기타', emoji: '🗂️' },
    { code: 'CHAIR', label: '기타', emoji: '🙌' }
  ];
  const STATUS = {
    RECEIVED: { label: '접수', cls: 'received' },
    IN_REVIEW: { label: '검토 중', cls: 'review' },
    ANSWERED: { label: '답변 완료', cls: 'answered' }
  };
  const NEWS_CATEGORY = {
    NOTICE: { label: '공지', cls: 'notice' },
    EVENT: { label: '행사·일정', cls: '' },
    BENEFIT: { label: '복지·혜택', cls: 'benefit' }
  };

  /* --------------------------------------------------------------- 공통 도구 */
  function esc(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function toDate(value) {
    if (!value) return null;
    if (value instanceof Date) return value;
    if (typeof value.toDate === 'function') return value.toDate();
    if (typeof value === 'object' && typeof value.seconds === 'number') return new Date(value.seconds * 1000);
    if (typeof value === 'string') { const d = new Date(value); return isNaN(d) ? null : d; }
    return null;
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function dayLabel(value) {
    const d = toDate(value);
    if (!d) return '';
    const days = ['일', '월', '화', '수', '목', '금', '토'];
    return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${days[d.getDay()]}요일`;
  }
  function dateLabel(value) {
    const d = toDate(value);
    if (!d) return '';
    const now = new Date();
    const sameYear = d.getFullYear() === now.getFullYear();
    return `${sameYear ? '' : d.getFullYear() + '년 '}${d.getMonth() + 1}월 ${d.getDate()}일`;
  }
  function timeAgo(value) {
    const d = toDate(value);
    if (!d) return '';
    const diff = (Date.now() - d.getTime()) / 1000;
    if (diff < 60) return '방금';
    if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
    if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
    if (diff < 86400 * 7) return `${Math.floor(diff / 86400)}일 전`;
    return dateLabel(d);
  }
  function clockLabel(value) {
    const d = toDate(value);
    if (!d) return '';
    return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }
  function toast(message, ms) {
    const el = $('#toast');
    el.textContent = message;
    el.hidden = false;
    clearTimeout(el._timer);
    el._timer = setTimeout(() => { el.hidden = true; }, ms || 2400);
  }
  function spinner() { return '<div class="center"><div class="spinner"></div></div>'; }
  function go(hash) { location.hash = hash; }

  /* ------------------------------------------------------------- 파이어베이스 */
  let app, auth, db;
  function initFirebase() {
    app = firebase.initializeApp(CFG.firebase);
    auth = firebase.auth();
    auth.languageCode = 'ko';
    try { auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(() => {}); } catch (e) {}
    db = firebase.firestore();
    try { db.enablePersistence({ synchronizeTabs: true }).catch(() => {}); } catch (e) {}
  }

  /* --------------------------------------------------------------- 데이터 읽기 */
  function docData(snap) {
    if (!snap || !snap.exists) return null;
    return Object.assign({ id: snap.id }, snap.data());
  }
  async function getDoc(path) {
    try {
      const snap = await db.doc(path).get({ source: 'default' });
      return docData(snap);
    } catch (error) {
      return null;
    }
  }
  async function getCollection(path) {
    try {
      const snap = await db.collection(path).get();
      return snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
    } catch (error) {
      return [];
    }
  }

  async function loadAll() {
    if (!S.uid) return;
    const jobs = [
      getDoc('notices/home').then((v) => { S.data.notice = v; }),
      getDoc('app_config/schedules').then((v) => { S.data.schedules = v; }),
      getDoc('app_config/home_media').then((v) => { S.data.shortcuts = v; }),
      getDoc('app_config/member_stats').then((v) => { S.data.memberStats = v; }),
      getDoc('app_config/release').then((v) => { S.data.release = v; }),
      // v1.4.4 — 크게 보기 세 번째 탭 「누적 횟수표」(안드로이드 v3.50 과 같은 문서)
      getDoc('app_config/schedule_count').then((v) => { S.data.scheduleCount = v; }),
      getCollection('news').then((v) => { S.data.news = sortNews(v); }),
      getCollection('industry_news').then((v) => { S.data.industry = sortIndustry(v); }),
      getCollection('system_notices').then((v) => { S.data.systemNotices = sortSystem(v); }),
      getCollection('union_guides').then((v) => { S.data.guides = v.sort((a, b) => (a.order || 0) - (b.order || 0)); }),
      getCollection('name_claims').then((v) => { S.data.claims = v; }),
      loadAdminDirectory(),
      loadPresence(),
      loadSuggestions(),
      loadThreads()
    ];
    await Promise.allSettled(jobs);
  }

  /** 접속 신호(presence) — 읽지 못하면 `null` 로 둔다.
      `[]`(아무도 안 켜 있다)와 `null`(못 읽었다)을 구분해야 배지가 거짓말을 안 한다:
      못 읽었을 때는 점·접속 줄을 빼고 가입 줄만 그린다. */
  async function loadPresence() {
    try {
      const snap = await db.collection('presence').get();
      S.data.presence = snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data()));
    } catch (error) {
      S.data.presence = null;
    }
  }

  function sortNews(items) {
    return items.slice().sort((a, b) => (toDate(b.createdAt) || 0) - (toDate(a.createdAt) || 0));
  }
  function sortIndustry(items) {
    return items.slice().sort((a, b) => {
      const da = toDate(a.publishedAt) || toDate(a.createdAt) || 0;
      const dbb = toDate(b.publishedAt) || toDate(b.createdAt) || 0;
      return new Date(dbb) - new Date(da);
    });
  }
  function sortSystem(items) {
    return items.slice().sort((a, b) => new Date(toDate(b.publishedAt) || 0) - new Date(toDate(a.publishedAt) || 0));
  }

  async function loadSuggestions() {
    try {
      const query = S.isAdmin ? db.collection('suggestions') : db.collection('suggestions').where('authorUid', '==', S.uid);
      const snap = await query.get();
      S.data.suggestions = snap.docs
        .map((doc) => Object.assign({ id: doc.id }, doc.data()))
        .sort((a, b) => (toDate(b.createdAt) || 0) - (toDate(a.createdAt) || 0));
    } catch (error) {
      S.data.suggestions = [];
      S.data.suggestionsError = error;
    }
  }

  async function loadThreads() {
    try {
      const snap = await db.collection('dm_threads').where('participants', 'array-contains', S.uid).get();
      S.data.threads = snap.docs
        .map((doc) => Object.assign({ id: doc.id }, doc.data()))
        .sort((a, b) => (toDate(b.lastMessageAt) || 0) - (toDate(a.lastMessageAt) || 0));
    } catch (error) {
      S.data.threads = [];
    }
  }

  /* ------------------------------------------------------------------ 사진 */
  function thumbSrc(item) {
    const list = (item && item.photoThumbs) || [];
    const one = list[0] || (item && item.photoThumb);
    if (one) return String(one).startsWith('data:') ? one : 'data:image/jpeg;base64,' + one;
    const url = item && item.imageUrl;
    if (url) return String(url).replace(/^http:\/\//i, 'https://');
    return '';
  }
  function thumbsSrc(item) {
    const out = [];
    const list = (item && item.photoThumbs) || [];
    list.forEach((t) => out.push(String(t).startsWith('data:') ? t : 'data:image/jpeg;base64,' + t));
    if (!out.length && item && item.photoThumb) {
      const t = String(item.photoThumb);
      out.push(t.startsWith('data:') ? t : 'data:image/jpeg;base64,' + t);
    }
    const url = item && item.imageUrl;
    if (!out.length && url) out.push(String(url).replace(/^http:\/\//i, 'https://'));
    return out;
  }
  function mediaIdsOf(item) {
    // 서버 문서는 `mediaIds`(앱 뉴스 저장소가 쓰는 이름)를 쓰고, 화면 모델은 `photoMediaIds` 다.
    // v1.2 — 둘 다 읽는다(여러 장 소식의 둘째 장부터도 원본으로 열리게).
    const ids = (item && item.photoMediaIds) || (item && item.mediaIds) || [];
    if (ids && ids.length) return Array.prototype.slice.call(ids);
    if (item && item.photoMediaId) return [item.photoMediaId];
    return [];
  }

  /** media 문서(사진 바이트)를 화면용 주소로. 읽은 사본은 앱이 살아 있는 동안 재사용한다. */
  async function mediaUrl(id) {
    if (!id) return '';
    if (S.media.has(id)) return S.media.get(id);
    if (S.mediaPending.has(id)) return S.mediaPending.get(id);
    const promise = (async () => {
      try {
        const snap = await db.collection('media').doc(id).get();
        const blob = snap.get('photo');
        if (!blob) return '';
        const bytes = typeof blob.toUint8Array === 'function' ? blob.toUint8Array() : blob;
        const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
        S.media.set(id, url);
        return url;
      } catch (error) {
        return '';
      } finally {
        S.mediaPending.delete(id);
      }
    })();
    S.mediaPending.set(id, promise);
    return promise;
  }

  /* --------------------------------------------------------- 내 근무표(개인) 2026-12-09 */
  /* 「배차표 · 근무표」 카드 안 인라인 「단체 | 내 근무표」 전환.
     한 사람 · 한 달 = members/{uid}/personal_schedules/{ym} 문서 1장.
     v1.4.2 — 달 칸을 날짜로 만들지 않는다. 단체 배차표·근무표처럼 **서버에 실제로 올라와 있는 달**을
     최신 달부터 보여 준다(11월처럼 없는 달은 칸이 없고, 2월·3월이 쌓이면 칸도 늘어난다).
     달 목록은 `app_config/personal_months`(업로드가 남기는 색인) 한 문서만 읽는다 — 앱이 문서를
     `list` 로 훑으면 문서마다 사진(약 450KB)까지 와서 12개월이면 6MB 가 넘는다.
     보관은 **계속 누적**(v3.47 광준님 확정 — 업로드 스크립트도 지우지 않는다).
     · 개인 근무표는 **언제나 서버에서만** 읽는다(source:'server').
       기기에 남은 캐시로 남의 근무표가 뜨는 일(공용 기기)을 막는다.
     · 4상태를 구분한다: loading / ok / missing(그 달 없음) / forbidden·offline(못 불러옴).
       예전 getDoc() 은 모든 오류를 null 로 삼켜 403 과 '없음'을 구분하지 못했다. */
  const PS = {
    mode: 'group',
    index: 0,            // 0 = 가장 최신 달
    months: [],
    monthsLoading: false,
    status: 'idle',      // idle | loading | ok | missing | forbidden | offline | error
    error: '',
    doc: null,
    url: '',
    /* PS.member 는 아래 접근자로 S.adminMember 를 비춘다(이중 상태 금지 · vNext-1)
       — { key, name, uid, pending } · null 이면 나 */
    cache: new Map(),    // 'targetId|ym|version' → {url, blob}
    attempts: 0,
    token: 0
  };

  /* --------------------------------------------------- 관리자 조회 대상·디렉터리 (vNext-1)
     `admin_index/member_directory` 한 문서 — 가입(name_claims) + 미가입(pending_schedules) 통합 색인.
     담기는 것은 이름·uid·key·state·기준 월 ym·months{ym:{photo,hours 불리언}} 뿐(관리자만 읽는다).
     · 관리자가 아니면 읽지 않는다. 못 읽으면 name_claims(가입자)로 물러선다.
     · 선택 상태(S.adminMember)는 저장하지 않는다 — 새로고침·로그아웃·사용자 변경이면 null. */
  Object.defineProperty(PS, 'member', {
    get() { return adminTarget(); },
    set(value) { S.adminMember = value || null; },
    enumerable: true,
    configurable: true
  });
  function emptyAdminDirectory() {
    return { loading: false, loaded: false, entries: [], months: [], ym: '', error: null };
  }
  function resetAdminDirectory() { S.adminDirectory = emptyAdminDirectory(); }
  function adminKeyOf(name) { return String(name || '').replace(/\s+/g, ''); }
  function adminTarget() { return (S.isAdmin && S.adminMember) ? S.adminMember : null; }
  function adminTargetIsOther() {
    const target = adminTarget();
    if (!target) return false;
    if (target.uid && String(target.uid) === String(S.uid)) return false;
    return adminKeyOf(target.name) !== adminKeyOf(S.name);
  }
  function normalizeAdminTarget(raw) {
    if (!raw) return null;
    const name = String(raw.name || '').trim();
    const key = adminKeyOf(raw.key || name);
    if (!name || !key) return null;
    const uid = raw.uid ? String(raw.uid) : '';
    const pending = raw.pending === true || raw.state === 'pending' || !uid;
    return { key: key, name: name, uid: pending ? null : uid, pending: pending };
  }
  function normalizeAdminEntry(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const name = String(raw.name || '').trim();
    const key = adminKeyOf(raw.key || name);
    if (!name || !key) return null;
    const uid = raw.uid ? String(raw.uid) : '';
    const state = (!uid || raw.state === 'pending') ? 'pending' : 'joined';
    const months = {};
    const src = raw.months && typeof raw.months === 'object' ? raw.months : {};
    Object.keys(src).forEach((ym) => {
      if (!YM_RE.test(ym)) return;
      const one = src[ym] || {};
      months[ym] = { photo: one.photo === true, hours: one.hours === true };
    });
    return { key: key, name: name, uid: uid || null, pending: state === 'pending', state: state, months: months };
  }
  async function loadAdminDirectory() {
    if (!S.isAdmin) return;
    S.adminDirectory = { loading: true, loaded: false, entries: [], months: [], ym: '', error: null };
    try {
      const snap = await db.doc('admin_index/member_directory').get({ source: 'server' });
      if (!snap.exists) {
        S.adminDirectory = { loading: false, loaded: false, entries: [], months: [], ym: '', error: 'missing' };
        return;
      }
      const data = snap.data() || {};
      const ym = YM_RE.test(String(data.ym || '')) ? String(data.ym) : '';
      const months = (Array.isArray(data.months) ? data.months : [])
        .map((m) => String(m || '').trim()).filter((m) => YM_RE.test(m)).sort().reverse();
      const entries = (Array.isArray(data.members) ? data.members : [])
        .map(normalizeAdminEntry).filter(Boolean)
        .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
      S.adminDirectory = { loading: false, loaded: true, entries: entries, months: months, ym: ym, error: null };
    } catch (error) {
      S.adminDirectory = { loading: false, loaded: false, entries: [], months: [], ym: '', error: 'failed' };
    }
  }
  /** picker 목록 — 색인이 없거나 못 읽으면 가입자(name_claims)만 보여 준다(폴백). */
  function adminPickerList() {
    const dir = S.adminDirectory || emptyAdminDirectory();
    if (dir.loaded) {
      return { entries: dir.entries || [], months: dir.months || [], ym: dir.ym || '', fallback: false };
    }
    const claims = scheduleMembers().map((item) => normalizeAdminEntry({
      key: adminKeyOf(item.name), name: String(item.name), uid: String(item.uid), state: 'joined', months: {}
    })).filter(Boolean);
    return { entries: claims, months: [], ym: '', fallback: true };
  }
  function findAdminEntryByName(nameKey) {
    const dir = S.adminDirectory || {};
    if (!dir.loaded) return null;
    return (dir.entries || []).find((item) => adminKeyOf(item.name) === nameKey) || null;
  }

  function ymOf(date) {
    const d = date || new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1);
  }
  function ymShift(ym, delta) {
    const y = Number(String(ym).slice(0, 4));
    const m = Number(String(ym).slice(5, 7));
    const d = new Date(y, m - 1 + delta, 1);
    return ymOf(d);
  }
  function ymLabel(ym) {
    if (!ym) return '';
    return Number(String(ym).slice(0, 4)) + '년 ' + Number(String(ym).slice(5, 7)) + '월';
  }
  function ymShort(ym) {
    if (!ym) return '';
    return Number(String(ym).slice(5, 7)) + '월';
  }
  const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

  /** 달 이름표 — 오늘 기준 「이번 달·지난달·다음 달」, 그 밖의 달은 「2026년」. */
  function psTagFor(ym) {
    const thisMonth = ymOf(new Date());
    if (ym === thisMonth) return '이번 달';
    if (ym === ymShift(thisMonth, -1)) return '지난달';
    if (ym === ymShift(thisMonth, 1)) return '다음 달';
    return String(ym).slice(0, 4) + '년';
  }

  /** 달 키 목록 → 화면의 달 칸(최신 달 먼저 · 겹침·이상값은 버린다). */
  function psMonthsFrom(keys) {
    const set = new Set();
    (keys || []).forEach((key) => {
      const value = String(key || '').trim();
      if (YM_RE.test(value)) set.add(value);
    });
    return [...set].sort().reverse().map((ym) => ({ ym: ym, tag: psTagFor(ym) }));
  }

  /**
   * 서버에 올라와 있는 개인 근무표 달 목록.
   *  ① `app_config/personal_months` 색인(작은 문서 하나).
   *  ② 못 읽으면 **단체 표의 달 목록**으로 물러선다(그래도 가진 달은 보여 준다).
   */
  async function psLoadMonths() {
    const keys = [];
    try {
      const snap = await db.doc('app_config/personal_months').get();
      if (snap.exists) {
        const list = snap.get('months');
        (Array.isArray(list) ? list : []).forEach((m) => keys.push(m));
      }
    } catch (error) {
      // 권한·오프라인 — 아래 단체 표 달 목록으로 물러선다.
    }
    scheduleMonths().forEach((m) => keys.push(m.month));
    return psMonthsFrom(keys);
  }
  function psCacheId() {
    const member = PS.member;
    if (!member) return String(S.uid || '');
    return member.pending ? ('pending:' + member.key) : String(member.uid || '');
  }
  function psUid() { const member = PS.member; return member ? (member.uid || '') : S.uid; }
  function psWho() { return PS.member ? PS.member.name : S.name; }
  function psPath(uid, ym) { return 'members/' + uid + '/personal_schedules/' + ym; }
  function psPendingPath(key, ym) { return 'pending_schedules/' + key + '/months/' + ym; }
  function psKey(uid, ym, version) { return uid + '|' + ym + '|' + version; }
  function psCurrentMonth() {
    if (PS.months.length && PS.months[PS.index]) return PS.months[PS.index];
    const fallback = psMonthsFrom([ymOf(new Date())]);
    return fallback[0];
  }

  /** 서버에서만 읽고, 결과를 상태로 나눠 돌려준다(403 과 '문서 없음'을 구분). */
  async function readSchedule(uid, ym) {
    try {
      const snap = await db.doc(psPath(uid, ym)).get({ source: 'server' });
      if (!snap.exists) return { state: 'missing' };
      const data = snap.data() || {};
      return {
        state: 'ok',
        ym: data.ym || ym,
        version: Number(data.version || 1),
        sha256: data.sha256 || '',
        width: Number(data.width || 0),
        height: Number(data.height || 0),
        bytes: Number(data.bytes || 0),
        updatedAt: data.updatedAt || null,
        photo: snap.get('photo')
      };
    } catch (error) {
      const code = (error && error.code) || '';
      if (code === 'permission-denied') return { state: 'forbidden' };
      if (code === 'unavailable' || code === 'deadline-exceeded') return { state: 'offline' };
      return { state: 'error', message: (error && error.message) || '' };
    }
  }

  /** 미가입자 대기함 — 관리자만 읽는다(규칙: pending_schedules/{key}/months/{ym} get, list: isAdmin()). */
  async function readPendingSchedule(key, ym) {
    try {
      const snap = await db.doc(psPendingPath(key, ym)).get({ source: 'server' });
      if (!snap.exists) return { state: 'missing' };
      const data = snap.data() || {};
      return {
        state: 'ok',
        ym: data.ym || ym,
        version: Number(data.version || 1),
        sha256: data.sha256 || '',
        width: Number(data.width || 0),
        height: Number(data.height || 0),
        bytes: Number(data.bytes || 0),
        updatedAt: data.updatedAt || null,
        photo: snap.get('photo')
      };
    } catch (error) {
      const code = (error && error.code) || '';
      if (code === 'permission-denied') return { state: 'forbidden' };
      if (code === 'unavailable' || code === 'deadline-exceeded') return { state: 'offline' };
      return { state: 'error', message: (error && error.message) || '' };
    }
  }

  /** 조회 대상(가입 uid / 미가입 key / 나)에 맞는 개인 근무표를 서버에서 읽는다. */
  async function readScheduleFor(member, ym) {
    if (member && member.pending) return readPendingSchedule(member.key, ym);
    return readSchedule(member ? member.uid : S.uid, ym);
  }

  function psBytes(photo) {
    if (!photo) return null;
    try {
      const bytes = typeof photo.toUint8Array === 'function' ? photo.toUint8Array() : photo;
      if (bytes instanceof Uint8Array) return bytes;
      return new Uint8Array(bytes);
    } catch (error) {
      return null;
    }
  }

  /** 사진 바이트 → 화면 주소(같은 사진은 한 번만 만든다 · 로그아웃 때 해제). */
  function psUrl(uid, ym, version, bytes) {
    const key = psKey(uid, ym, version);
    const hit = PS.cache.get(key);
    if (hit) return hit.url;
    const blob = new Blob([bytes], { type: 'image/png' });
    const url = URL.createObjectURL(blob);
    PS.cache.set(key, { url: url, blob: blob });
    return url;
  }

  function psBlob() {
    // 크게 보기 중이면 **지금 보고 있는 달**의 사진이다(달을 넘겨도 저장·공유가 그 달을 따른다).
    if (zoom.ps) {
      const month = zoom.ps.months[zoom.ps.index];
      const hit = month ? zoom.ps.cache.get(month.ym) : null;
      if (hit) return hit.blob;
    }
    if (!PS.doc) return null;
    const id = psCacheId();
    const ym = PS.doc.ym || psCurrentMonth().ym;
    const hit = PS.cache.get(psKey(id, ym, PS.doc.version));
    return hit ? hit.blob : null;
  }

  /** 기기에 남은 개인 근무표 캐시를 지운다(로그아웃·사람 바꿈). */
  function clearScheduleCache() {
    PS.cache.forEach((item) => { try { URL.revokeObjectURL(item.url); } catch (error) {} });
    PS.cache.clear();
    PS.doc = null; PS.url = ''; PS.status = 'idle'; PS.error = ''; PS.attempts = 0;
  }

  /** 로그아웃·사람 바꿈 — 이 기기에 남은 Firestore 캐시와 사진 주소를 지운다(공용 기기 보호).
      개인 근무표는 언제나 서버에서만 읽으므로, 캐시가 남아도 규칙이 막지만
      기기 안에 남는 흔적 자체를 지운다. 지운 뒤 화면을 새로 연다. */
  async function wipeLocalData() {
    clearScheduleCache();
    PS.months = []; PS.monthsLoading = false; PS.member = null; PS.mode = 'group';
    S.adminMember = null; S.adminMemberPickerOpen = false; resetAdminDirectory();
    S.media.forEach((url) => { try { URL.revokeObjectURL(url); } catch (error) {} });
    S.media.clear();
    S.mediaPending.clear();
    try { await db.terminate(); } catch (error) {}
    try { if (db.clearPersistence) await db.clearPersistence(); } catch (error) {}
  }

  async function loadSchedule(reloadMonths) {
    if (!S.uid) return;
    const token = ++PS.token;
    if (reloadMonths || !PS.months.length) {
      PS.monthsLoading = true;
      PS.status = 'idle';
      renderScheduleBody();
      const months = await psLoadMonths();
      if (token !== PS.token || !S.ready) return;   // 그새 꺼졌거나 다른 요청이 왔으면 버린다
      PS.monthsLoading = false;
      PS.months = months;
      PS.index = Math.max(0, Math.min(PS.index, months.length - 1));
      if (!months.length) {
        PS.status = 'missing';
        renderHome();
        renderScheduleBody();
        return;
      }
      renderHome();
    }
    if (PS.index >= PS.months.length) PS.index = 0;
    const target = PS.member;
    const cacheId = psCacheId();
    const month = PS.months[PS.index];
    if (!month) return;
    PS.status = 'loading'; PS.error = ''; PS.doc = null; PS.url = '';
    renderScheduleBody();
    const result = await readScheduleFor(target, month.ym);
    if (token !== PS.token || !S.ready) return;   // 그새 다른 달·다른 사람으로 바뀌었으면 버린다
    if (result.state === 'ok') {
      const bytes = psBytes(result.photo);
      if (!bytes) {
        PS.status = 'error'; PS.error = '사진을 읽지 못했어요.';
      } else {
        PS.doc = result;
        PS.url = psUrl(cacheId, result.ym || month.ym, result.version, bytes);
        PS.status = 'ok';
        PS.attempts = 0;
      }
    } else if (result.state === 'forbidden') {
      PS.attempts += 1;
      PS.status = 'forbidden';
    } else if (result.state === 'offline') {
      PS.status = 'offline';
    } else if (result.state === 'missing') {
      PS.status = 'missing';
    } else {
      PS.status = 'error'; PS.error = result.message || '';
    }
    renderScheduleBody();
  }

  /* 「내 근무표」 아이콘 — A팀 디자인(2026-12-09, icons/ic_myschedule_{off,sel}.svg).
     24 격자 · 선 1.7, 사람 + 달력. 비선택은 **선**, 선택은 **채움**이라 색 없이도 구분된다.
     아이콘은 `내 근무표` 쪽에만 붙는다(가이드 §1). */
  const ICON_MY_OFF = '<svg class="seg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    + '<circle cx="5.75" cy="9.30" r="2.75"/>'
    + '<path d="M2.00,21.40 L2.00,17.70 A3.80,3.80 0 0,1 9.60,17.70 L9.60,21.40" stroke-linecap="butt"/>'
    + '<path d="M15.30,3.15 V6.60 M19.60,3.15 V6.60" stroke-width="1.95"/>'
    + '<path d="M14.45,5.10 H20.45 A1.80,1.80 0 0,1 22.25,6.90 V19.60 A1.80,1.80 0 0,1 20.45,21.40 H14.45 A1.80,1.80 0 0,1 12.65,19.60 V6.90 A1.80,1.80 0 0,1 14.45,5.10 Z"/>'
    + '<path d="M13.50,8.69 H21.40 M13.50,12.92 H21.40 M13.50,17.16 H21.40"/></svg>';
  const ICON_MY_SEL = '<svg class="seg-ico" viewBox="0 0 24 24" fill="currentColor" stroke="none" aria-hidden="true">'
    + '<path d="M2.15,9.30 a3.60,3.60 0 1,0 7.20,0 a3.60,3.60 0 1,0 -7.20,0 Z"/>'
    + '<path d="M1.15,21.40 L1.15,17.70 A4.65,4.65 0 0,1 10.45,17.70 L10.45,21.40 Z"/>'
    + '<path d="M15.30,3.15 V6.60 M19.60,3.15 V6.60" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round"/>'
    + '<path fill-rule="evenodd" d="M14.45,4.25 H20.45 A2.65,2.65 0 0,1 23.10,6.90 V19.60 A2.65,2.65 0 0,1 20.45,22.25 H14.45 A2.65,2.65 0 0,1 11.80,19.60 V6.90 A2.65,2.65 0 0,1 14.45,4.25 Z M13.50,8.11 H21.40 V9.26 H13.50 Z M13.50,12.35 H21.40 V13.50 H13.50 Z M13.50,16.59 H21.40 V17.74 H13.50 Z"/></svg>';

  /* 2026-12-09 최광준 님 확정 — 양쪽 세그먼트가 아니라 **단일 토글 버튼 하나**.
       · 비선택(기본) = 단체 배차표·근무표.  아이콘은 파란 **선**, 알약은 흰 바탕.
       · 누르면 선택 = 내 근무표.          아이콘은 흰 **채움**, 알약은 파란 그라디언트.
       · 다시 누르면 단체 화면으로 돌아온다. 터치 44px·글자 12.5px 는 그대로. */
  function boardModeSwitch() {
    const on = S.boardMode === 'mine';
    return `
      <button type="button" class="seg-toggle ${on ? 'on' : ''}" id="btnBoardMode" data-board-mode="toggle"
              role="switch" aria-checked="${on ? 'true' : 'false'}" aria-label="내 근무표 보기">
        <span class="seg-pill">${on ? ICON_MY_SEL : ICON_MY_OFF}<span>내 근무표</span></span>
      </button>`;
  }

  /* ------------------------------------------------- 「접속 · 가입」 유리 배지(A안) 2026-12-09
     광준님 확정 — 흰 유리 알약 · 숫자 11.5px · 라벨 10px · 높이 36px(두 줄) / 30px(가입만).
     규격은 A팀 `presence-badge.css`(BADGE_GUIDE.md 와 1:1) 그대로이고, HTML 구조도 그 문서의
     예시와 같다 — 아이콘 없이 점 · 두 줄 · `›` 만.
     v1.4.1(2026-12-09 A팀 결정) — **터치 영역만 44px** 로 넓혔다. 보이는 알약은 그대로 36px(가입만
     30px)이고, 그 알약을 `.p-glass` 로 한 겹 감싸 버튼(`.presence`)이 위아래 4px 씩 투명하게 더 받는다.
       · 접속 = 3분 창 안의 접속 신호(presence), 가입 = `app_config/member_stats.registeredCount`.
       · 접속을 못 읽었으면(아직 안 왔거나 권한 오류) 점과 접속 줄을 빼고 가입 줄 하나(30px)만.
       · 접속 0명이면 점이 회색 테두리로 바뀌고 **가입 수가 파랑**이 된다(0명은 회색).
       · 숫자를 하나도 못 읽으면 배지 자체를 그리지 않는다(0명으로 잘못 말하지 않는다). */
  function presenceCounts() {
    const uids = onlineUids();
    const online = uids === null ? null : uids.size;

    let total = null;
    const stats = S.data.memberStats || {};
    const statCount = Number(stats.registeredCount);
    if (Number.isFinite(statCount) && statCount > 0) {
      total = statCount;
    } else if (Array.isArray(S.data.claims) && S.data.claims.length) {
      // 서버 숫자(member_stats)를 못 읽었을 때만 — 이름 명단으로 센다(내가 없으면 +1).
      const named = new Set(S.data.claims
        .filter((item) => item && item.uid)
        .map((item) => String(item.uid)));
      if (named.size && S.uid && !named.has(String(S.uid))) named.add(String(S.uid));
      total = named.size || null;
    }
    return { online: online, total: total };
  }

  /** 배지만 **자리에서** 다시 그린다 — 홈 전체를 다시 그리지 않아 스크롤·시트가 흔들리지 않는다. */
  function paintPresenceBadge() {
    const el = $('#presenceBadge');
    if (!el) return;
    const holder = document.createElement('div');
    holder.innerHTML = presenceBadge().trim();
    const next = holder.firstElementChild;
    if (!next) { el.remove(); return; }
    el.replaceWith(next);
    next.addEventListener('click', openPresenceSheet);
  }

  function presenceBadge() {
    const counts = presenceCounts();
    if (counts.online === null && counts.total === null) return '';
    const rows = [];
    if (counts.online !== null) {
      rows.push(`<span class="p-row"><b class="p-lab">접속</b><b class="p-num" id="pOnline">${counts.online}명</b></span>`);
    }
    if (counts.total !== null) {
      rows.push(`<span class="p-row"><b class="p-lab">가입</b><b class="p-num" id="pTotal">${counts.total}명</b></span>`);
    }
    const offline = counts.online === 0;
    const totalOnly = counts.online === null;
    const label = (counts.online !== null ? '접속 ' + counts.online + '명' : '')
      + (counts.online !== null && counts.total !== null ? ' · ' : '')
      + (counts.total !== null ? '가입 ' + counts.total + '명' : '');
    // 버튼(터치 44px) 안에 보이는 알약 `.p-glass`(36px / 30px) — 손가락이 닿는 자리와
    // 보이는 유리 알약을 분리한다(알약 모양·높이는 A팀 시안 그대로).
    return `
      <button type="button" class="presence ${offline ? 'is-offline' : ''} ${totalOnly ? 'is-total-only' : ''}"
              id="presenceBadge" aria-label="${label} · 명단 보기">
        <span class="p-glass">
          ${counts.online === null ? '' : '<span class="p-dot" aria-hidden="true"></span>'}
          <span class="p-rows">${rows.join('')}</span>
          <span class="p-chev" aria-hidden="true"></span>
        </span>
      </button>`;
  }

  /** 배지를 누르면 명단 시트 — 접속 중인 이름 먼저, 이어서 가입한 이름 전부(누르면 1:1 톡). */
  function openPresenceSheet() {
    const counts = presenceCounts();
    const online = onlineUids() || new Set();
    const claims = (S.data.claims || []).filter((item) => item && item.uid && item.name);
    const seen = new Set();
    const people = [];
    claims.forEach((item) => {
      const uid = String(item.uid);
      if (uid === String(S.uid)) {
        if (seen.has(uid)) return;
        seen.add(uid);
        people.push({ uid: uid, name: String(item.name), me: true, online: online.has(uid) });
        return;
      }
      if (seen.has(uid)) return;
      seen.add(uid);
      people.push({ uid: uid, name: String(item.name), me: false, online: online.has(uid) });
    });
    // 내 이름이 명단에 아직 없어도(이름 잠금 전) 맨 위에 나로 선다.
    if (S.uid && !seen.has(String(S.uid))) {
      people.unshift({ uid: String(S.uid), name: S.name, me: true, online: online.has(String(S.uid)) });
    }
    people.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return String(a.name).localeCompare(String(b.name), 'ko');
    });
    const rows = people.map((person) => {
      const tag = person.me ? '<span class="pill mine">나</span>' : '';
      const live = person.online ? '<span class="presence-tag">접속 중</span>' : '';
      if (person.me) {
        return `<div class="row"><span class="left"><h3>${esc(person.name)} ${tag}</h3><p>지금 이 기기</p></span>${live}</div>`;
      }
      return `<button type="button" class="row" data-presence-chat="${esc(person.uid)}" data-name="${esc(person.name)}">
        <span class="left"><h3>${esc(person.name)}</h3><p>${person.online ? '지금 접속 중 · 눌러서 1:1 톡' : '눌러서 1:1 톡'}</p></span>
        <span class="right">${live}<span class="arrow">›</span></span>
      </button>`;
    }).join('');
    openSheet(`
      <div class="grabber"></div>
      <h2>조합원 명단</h2>
      <p>${counts.online !== null ? '지금 접속 ' + counts.online + '명 · ' : ''}${counts.total !== null ? '가입 ' + counts.total + '명' : ''}</p>
      <div class="ps-pick-list">${rows || '<div class="empty-note">아직 이름이 올라온 조합원이 없어요</div>'}</div>
      <p class="hint" style="margin-top:10px">3분 안에 앱을 연 조합원을 「접속 중」으로 세요. 이름을 누르면 1:1 톡이 열립니다.</p>`, (sheet) => {
      sheet.querySelectorAll('[data-presence-chat]').forEach((button) => {
        button.addEventListener('click', () => {
          closeSheet();
          openThreadWith(button.dataset.presenceChat, button.dataset.name);
        });
      });
    });
  }

  function groupBoardBody() {
    const months = scheduleMonths();
    if (!months.length) return '<div class="empty-note">이번 달 배차표·근무표가 아직 올라오지 않았어요</div>';
    return `
      <div class="month-chips" id="monthChips">
        ${months.map((m, index) => `<button class="chip ${index === months.length - 1 ? 'on' : ''}" data-month="${esc(m.month)}">${esc(m.label || m.month)}</button>`).join('')}
      </div>
      <div class="board-grid" id="boardGrid">${boardTiles(months[months.length - 1])}</div>
      <p class="board-hint">${months.length > 1 ? '좌우로 밀면 달 넘김 · 두 손가락으로 크게 보기' : '손가락 두 개로 벌려 크게 보기'}</p>`;
  }

  function myScheduleBody() {
    const months = PS.months;
    const chips = months.map((m, index) => `
            <button type="button" class="chip ${index === PS.index ? 'on' : ''}" data-ps-month="${index}">
              ${esc(m.tag)} <b>${esc(ymShort(m.ym))}</b>
            </button>`).join('');
    return `
      <div class="ps-bar">
        <div class="ps-months ${months.length > 3 ? 'is-scroll' : ''}" role="tablist" aria-label="달 고르기">
          ${chips || (PS.monthsLoading ? '<span class="ps-months-note">달 목록을 불러오는 중…</span>' : '')}
        </div>
        ${S.isAdmin ? `<button class="ps-pick" id="psPick" type="button" aria-label="조회 대상 조합원 고르기">
            <span>${esc(PS.member ? PS.member.name : '조합원 고르기')}</span><span class="caret">▾</span>
          </button>` : ''}
      </div>
      ${adminTargetBadge()}
      <div class="ps-body" id="psBody">${schedulePanel()}</div>`;
  }

  function schedulePanel() {
    const month = psCurrentMonth();
    const tag = month ? month.tag : '이번 달';
    const who = PS.member ? psWho() + '님' : '내';
    if (PS.status === 'idle' || PS.status === 'loading') {
      return `<div class="ps-state"><div class="spinner"></div><p>근무표를 불러오는 중…</p></div>`;
    }
    if (PS.status === 'ok' && PS.doc) {
      return `
        <div class="ps-actions">
          <button class="btn ghost small" id="psSave" type="button">↓ 사진으로 저장</button>
          <button class="btn ghost small" id="psRetry" type="button">↻ 새로 고침</button>
        </div>
        <button class="ps-photo" id="psOpen" type="button" aria-label="${esc(ymLabel(month.ym))} 근무표 크게 보기">
          <img src="${esc(PS.url)}" alt="${esc(psWho())} ${esc(ymLabel(month.ym))} 근무표" decoding="async">
          <span class="ps-zoom">⤢ 크게 보기</span>
        </button>
        <p class="ps-note">${esc(ymLabel(PS.doc.ym || month.ym))} 근무표${PS.member ? ' · ' + esc(PS.member.name) + (PS.member.pending ? ' (미가입)' : '') : ''} · v${esc(PS.doc.version)}</p>`;
    }
    if (PS.status === 'missing') {
      const pendingNote = PS.member && PS.member.pending ? '<p>가입 전 보관함에만 있는 달입니다.</p>' : '';
      return `<div class="ps-state">
          <b>${esc(ymLabel(month.ym))} 근무표가 아직 올라오지 않았어요</b>
          <p>${esc(ymLabel(month.ym))} 근무표가 올라오면 여기 바로 보여요.</p>${pendingNote}
          <button class="btn ghost small" id="psRetry" type="button">↻ 다시 시도</button>
        </div>`;
    }
    if (PS.status === 'forbidden') {
      return `<div class="ps-state">
          <b>${esc(who)} 근무표를 열 수 없어요</b>
          <p>${PS.member ? '관리자 계정으로 다시 들어와 주세요.' : '이 계정에는 근무표 열람 권한이 없어요.'}${PS.attempts >= 3 ? '<br>계속 그렇다면 사무국(041-546-1503)에 알려 주세요.' : ''}</p>
          <button class="btn ghost small" id="psRetry" type="button">↻ 다시 시도</button>
        </div>`;
    }
    return `<div class="ps-state">
        <b>근무표를 불러오지 못했어요</b>
        <p>${PS.status === 'offline' ? '인터넷 연결을 확인해 주세요.' : '잠시 뒤 다시 시도해 주세요.'}</p>
        <button class="btn ghost small" id="psRetry" type="button">↻ 다시 시도</button>
      </div>`;
  }

  /** 패널만 다시 그린다(카드 전체를 다시 그리면 스크롤·포커스가 튄다). */
  function renderScheduleBody() {
    const body = $('#psBody');
    if (body) body.innerHTML = schedulePanel();
    const bar = view.querySelector('.ps-months');
    if (bar) {
      bar.querySelectorAll('[data-ps-month]').forEach((button) => {
        button.classList.toggle('on', Number(button.dataset.psMonth) === PS.index);
      });
    }
  }

  function setBoardMode(mode) {
    if (mode !== 'group' && mode !== 'mine') return;
    if (mode === PS.mode) return;
    PS.mode = mode;
    S.boardMode = mode;
    if (mode === 'mine') {
      PS.months = [];
      PS.monthsLoading = true;
      PS.status = 'idle';
    }
    renderHome();
    if (mode === 'mine') loadSchedule(true);
  }

  /** 관리자 — 조합원 이름 목록(가입 · name_claims 폴백용). */
  function scheduleMembers() {
    return (S.data.claims || [])
      .filter((item) => item && item.uid && item.name)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
  }

  /** 「현재 조회 대상」 배지 — 관리자 화면(「내 근무표」 머리 · 급여계산기 위)에 항상. */
  function adminTargetBadge() {
    if (!S.isAdmin) return '';
    const target = adminTarget();
    const label = target ? esc(target.name) + '님' : '나(' + esc(S.name) + ')';
    const tag = target && target.pending ? '<span class="ps-badge pending">미가입</span>' : '';
    const back = target
      ? '<button type="button" class="ps-target-me" id="psBackToMe" aria-label="내 조회 대상으로 돌아가기">내 것으로 ↩</button>'
      : '';
    return `<div class="ps-target" id="psTarget" role="status" aria-live="polite">
        <span class="ps-target-label">현재 조회 대상</span>
        <b class="ps-target-name">· ${label}</b>${tag}${back}
      </div>`;
  }

  /** 고르기 시트의 배지가 기준으로 삼는 달 — 색인의 기준 월(ym) → 지금 보는 달 → 오늘. */
  function adminFocusYm() {
    const dir = S.adminDirectory || {};
    if (dir.ym && YM_RE.test(String(dir.ym))) return String(dir.ym);
    const month = psCurrentMonth();
    if (month && month.ym) return month.ym;
    if (dir.months && dir.months.length) return dir.months[0];
    return ymOf(new Date());
  }

  /** 행 오른쪽 배지 — `표 ✓` · `시간 ✓` · `시간 준비 중`(표만 있고 시간 없음). */
  function adminRowBadges(entry, focusYm) {
    const m = entry && entry.months ? entry.months[focusYm] : null;
    if (!m) return '';
    const out = [];
    if (m.photo) out.push('<span class="ps-badge ok">표 ✓</span>');
    if (m.hours) out.push('<span class="ps-badge ok">시간 ✓</span>');
    else if (m.photo) out.push('<span class="ps-badge">시간 준비 중</span>');
    return out.join('');
  }

  function adminPickerSectionsHtml(list, target, focusYm) {
    const selfName = adminKeyOf(S.name);
    const joined = list.entries.filter((item) => !item.pending
      && !(item.uid && String(item.uid) === String(S.uid)) && adminKeyOf(item.name) !== selfName);
    const pending = list.entries.filter((item) => item.pending && adminKeyOf(item.name) !== selfName);
    const rowFor = (entry) => {
      const on = target && target.key === entry.key && (!!target.pending === !!entry.pending);
      const tags = (entry.pending ? '<span class="ps-badge pending">미가입</span>' : '') + adminRowBadges(entry, focusYm);
      return `<button type="button" class="ps-pick-row ${on ? 'on' : ''}" data-ps-key="${esc(entry.key)}"
            data-ps-name="${esc(entry.name)}" data-ps-uid="${esc(entry.uid || '')}"
            data-ps-pending="${entry.pending ? '1' : '0'}" data-ps-search="${esc(adminKeyOf(entry.name))}">
            <span class="ps-row-name">${esc(entry.name)}</span>
            <span class="ps-row-tags">${tags}</span>
          </button>`;
    };
    const parts = [];
    if (joined.length) {
      parts.push(`<div class="ps-sec">가입 조합원 (${joined.length}명)</div>` + joined.map(rowFor).join(''));
    }
    if (pending.length) {
      parts.push(`<div class="ps-sec">미가입 · 표 보관 중 (${pending.length}명)</div>` + pending.map(rowFor).join(''));
    }
    if (!joined.length && !pending.length) {
      parts.push('<div class="empty-note">고를 수 있는 조합원이 없어요</div>');
    }
    return parts.join('');
  }

  /** 관리자 — 조합원 고르기 시트(가입+미가입 통합 · 「현재 조회 대상」 배지 · 검색). */
  function openAdminMemberPicker() {
    if (!S.isAdmin) return;
    const list = adminPickerList();
    const focusYm = adminFocusYm();
    const target = adminTarget();
    S.adminMemberPickerOpen = true;
    openSheet(`
      <div class="grabber"></div>
      <h2>조합원 고르기 — 관리자</h2>
      <p>한 사람을 고르면 그 사람 것만 서버에서 불러옵니다. · ${esc(ymLabel(focusYm))} 기준</p>
      <input id="psSearch" class="ps-search" type="search" inputmode="search" autocomplete="off"
             placeholder="이름 검색 (2글자 이상)" aria-label="조합원 이름 검색">
      <div class="ps-pick-list" id="psPickList">
        <button type="button" class="ps-pick-row ${target ? '' : 'on'}" data-ps-me="1" data-ps-uid="" data-ps-name="${esc(S.name)}">
          <span class="ps-row-name">내 것 · ${esc(S.name)}</span>
        </button>
        ${adminPickerSectionsHtml(list, target, focusYm)}
      </div>
      ${list.fallback ? '<p class="hint" style="margin-top:10px">미가입자 목록 색인이 아직 없어 가입 조합원만 보입니다.</p>' : ''}
      <p class="hint" style="margin-top:10px">미가입 조합원은 그분이 처음 로그인할 때 계정 근무표로 자동 연결됩니다.</p>
      <div class="sheet-actions">
        <button type="button" class="btn ghost" id="psPickerClose">닫기</button>
      </div>`, (sheet) => {
      const closeBtn = sheet.querySelector('#psPickerClose');
      if (closeBtn) closeBtn.addEventListener('click', closeSheet);
      sheet.querySelectorAll('[data-ps-me]').forEach((button) => {
        button.addEventListener('click', () => pickAdminMember(null));
      });
      sheet.querySelectorAll('[data-ps-key]').forEach((button) => {
        button.addEventListener('click', () => {
          pickAdminMember({
            key: button.dataset.psKey,
            name: button.dataset.psName,
            uid: button.dataset.psUid || null,
            pending: button.dataset.psPending === '1'
          });
        });
      });
      const search = sheet.querySelector('#psSearch');
      if (search) {
        search.addEventListener('input', () => {
          const q = adminKeyOf(search.value);
          const filterOn = q.length >= 2;
          sheet.querySelectorAll('[data-ps-search]').forEach((row) => {
            row.hidden = filterOn && String(row.dataset.psSearch || '').indexOf(q) < 0;
          });
          sheet.querySelectorAll('.ps-sec').forEach((sec) => { sec.hidden = filterOn; });
        });
      }
    });
  }

  /** 급여계산기 iframe 창 — 없으면 null. */
  function payrollFrameWindow() {
    const frame = document.getElementById('payrollFrame');
    return frame ? frame.contentWindow : null;
  }

  /**
   * 급여계산기 iframe 에 현재 조회 대상을 반영한다 — **자동 불러오기는 금지**(단추를 눌렀을 때만).
   *   · PW.reset() + PW.setName(대상 이름) → 시간 칸·배지는 비우고 성명 칸만 채운다.
   *   · PD.setTarget / SS.setTarget → 이전 금액·목록을 비우고, 타인 조회면 저장 잠금.
   */
  function applyPayrollTargetToFrame(win, setNameForSelf) {
    if (!win) return;
    const target = adminTarget();
    if (win.__pwScheduleAssist) {
      win.__pwScheduleAssist.reset();
      if (target) win.__pwScheduleAssist.setName(target.name);
      else if (setNameForSelf) win.__pwScheduleAssist.setName(S.name);
    }
    if (win.PayrollDeductions) {
      win.PayrollDeductions.setTarget(target ? target.name : S.name, adminTargetIsOther());
    }
    if (win.PayrollSlipShelf) {
      win.PayrollSlipShelf.setTarget(target ? target.name : S.name, adminTargetIsOther());
    }
  }

  /** 급여계산기 위의 대상 배지·칩을 다시 그린다(renderPayroll 의 #pwTargetBar). */
  function paintPayrollTargetBar() {
    const bar = document.getElementById('pwTargetBar');
    if (!bar) return;
    if (!S.isAdmin) { bar.innerHTML = ''; return; }
    bar.innerHTML = `${adminTargetBadge()}
      <button class="ps-pick" id="pwTargetPick" type="button" aria-label="조회 대상 조합원 고르기">
        <span>${esc(PS.member ? PS.member.name : '조합원 고르기')}</span><span class="caret">▾</span>
      </button>`;
    const pick = bar.querySelector('#pwTargetPick');
    if (pick) pick.addEventListener('click', openAdminMemberPicker);
    const back = bar.querySelector('#psBackToMe');
    if (back) back.addEventListener('click', backToMe);
  }

  /** 배지·화면·계산기를 새 대상에 맞춰 갱신한다(③). */
  function paintAdminTarget(setNameForSelf) {
    if (S.route === 'home' || !S.route) renderHome();
    paintPayrollTargetBar();
    applyPayrollTargetToFrame(payrollFrameWindow(), setNameForSelf === true);
  }

  /** 이전 대상에서 파생된 값(사진·확대 보기)을 먼저 비운다(①). */
  function clearScheduleDerived() {
    clearScheduleCache();
    PS.attempts = 0;
    if (zoom.ps) {
      zoom.ps = null;
      zoom.schedule = null;
      const z = $('#zoom');
      if (z && !z.hidden) { z.hidden = true; document.body.style.overflow = ''; }
    }
  }

  /**
   * vNext-1 — 관리자 조회 대상 전환: ① 파생 값 비움 → ② 대상 변경 → ③ 배지·화면 갱신.
   *   이전 대상의 이름·사진·금액이 새 대상 화면에 1프레임도 남지 않게 한 호출 안에서 끝낸다.
   */
  function pickAdminMember(raw) {
    if (!S.isAdmin) return;
    const next = raw ? normalizeAdminTarget(raw) : null;
    if (!next) { backToMe(); return; }
    clearScheduleDerived();
    S.adminMember = next;
    S.adminMemberPickerOpen = false;
    closeSheet();
    paintAdminTarget(false);
    if (S.route === 'home' || !S.route) loadSchedule();
  }

  /** 「내 것으로 ↩」 — 대상 null · 계산기 초기화 · 관리자 본인 이름으로. */
  function backToMe() {
    if (!S.isAdmin) return;
    clearScheduleDerived();
    S.adminMember = null;
    S.adminMemberPickerOpen = false;
    closeSheet();
    paintAdminTarget(true);
    if (S.route === 'home' || !S.route) loadSchedule();
  }

  /*
   * v1.4.2 — 개인 근무표 크게 보기도 **단체 배차표·근무표와 같은 뷰어**를 쓴다
   * (광준님 지시 2026-12-09: *"슬라이드도 그렇고 확대할 때… 우리 근무표랑 배차표에 했던 기술 다 적용하란 얘기야"*).
   *   · 좌우로 밀면 달이 넘어간다(1배율일 때만 — 확대 중에는 표를 미는 데 쓴다).
   *   · 두 손가락 1~6배 확대·이동 · 두 번 탭 2.5배 · 위아래 화살표 — 모두 같은 뷰어 코드다.
   *   · 사진은 그 달을 처음 볼 때 1 read 로 받는다(모든 달을 미리 받지 않는다).
   */
  function openScheduleZoom() {
    if (!PS.doc) return;
    const months = PS.months.length ? PS.months : psMonthsFrom([(PS.doc && PS.doc.ym) || ymOf(new Date())]);
    const index = Math.max(0, Math.min(PS.index, months.length - 1));
    zoom.board = null;
    zoom.photo = null;
    zoom.ps = { months: months, index: index, cache: new Map(), token: 0 };
    // 지금 카드에 떠 있는 달의 사진은 이미 받아 두었다 — 그대로 쓴다.
    const current = months[index];
    if (current && PS.url && PS.doc) {
      zoom.ps.cache.set(current.ym, { url: PS.url, blob: psBlob(), doc: PS.doc });
    }
    zoom.schedule = { url: PS.url, blob: null, ym: current ? current.ym : '', name: psWho() };
    zoom.items = [{ src: '', label: '불러오는 중…' }];
    zoom.index = 0;
    $('#zoom').hidden = false;
    $('#zoomNote').hidden = true;
    document.body.style.overflow = 'hidden';
    const tabs = $('#zoomTabs');
    if (tabs) tabs.hidden = true;
    paintZoomTitle();
    paintScheduleSave(false);
    psShow();
  }

  function psZoomLabel() {
    const ps = zoom.ps;
    if (!ps) return '';
    const month = ps.months[ps.index];
    if (!month) return '';
    const pos = ps.months.length > 1 ? `  ${ps.index + 1}/${ps.months.length}` : '';
    return '내 근무표 · ' + ymLabel(month.ym) + pos;
  }

  /** 그 달의 사진을 보여 준다 — 처음 보는 달이면 서버에서 1 read 로 받는다. */
  async function psShow() {
    const ps = zoom.ps;
    if (!ps) return;
    const token = ++ps.token;
    const month = ps.months[ps.index];
    if (!month) return;
    const label = psZoomLabel();
    $('#zoomLabel').textContent = label;
    $('#zoomPrev').disabled = ps.months.length < 2;
    $('#zoomNext').disabled = ps.months.length < 2;
    paintScheduleSave(false);
    let hit = ps.cache.get(month.ym);
    if (!hit) {
      const target = PS.member;
      const cacheId = psCacheId();
      $('#zoomLabel').textContent = label + ' · 불러오는 중…';
      const result = await readScheduleFor(target, month.ym);
      if (token !== ps.token || !zoom.ps) return;   // 그새 다른 달로 넘어갔으면 버린다
      if (result.state !== 'ok') {
        zoom.schedule = { url: '', blob: null, ym: month.ym, name: psWho() };
        zoom.img.removeAttribute('src');
        $('#zoomLabel').textContent = label + ' · ' + (result.state === 'missing' ? '아직 올라오지 않았어요'
          : result.state === 'forbidden' ? '볼 권한이 없어요'
          : result.state === 'offline' ? '서버에 닿지 못했어요' : '불러오지 못했어요');
        return;
      }
      const bytes = psBytes(result.photo);
      if (!bytes) {
        $('#zoomLabel').textContent = label + ' · 사진을 읽지 못했어요';
        zoom.img.removeAttribute('src');
        return;
      }
      const ym = result.ym || month.ym;
      const url = psUrl(cacheId, ym, result.version, bytes);
      const cached = PS.cache.get(psKey(cacheId, ym, result.version));
      hit = { url: url, blob: cached ? cached.blob : null, doc: result };
      ps.cache.set(month.ym, hit);
    }
    zoom.schedule = { url: hit.url, blob: hit.blob, ym: month.ym, name: psWho() };
    fitZoomImage(hit.url);
    paintZoomTitle();
    paintScheduleSave(true);
    if (token === ps.token) $('#zoomLabel').textContent = label;
  }

  function psStep(direction) {
    const ps = zoom.ps;
    if (!ps || ps.months.length < 2) return;
    const next = ps.index + direction;
    if (next < 0 || next >= ps.months.length) return;   // 없는 달로는 넘어가지 않는다
    ps.index = next;
    psShow();
  }

  function paintScheduleSave(on) {
    // v1.5.2 — 위줄의 [저장]·[공유] 알약 두 개(개인 근무표·누적 횟수표가 떠 있을 때만)
    ['#zoomSave', '#zoomShare'].forEach((selector) => {
      const button = $(selector);
      if (button) button.hidden = !on;
    });
  }

  /**
   * v1.5.2 — 저장·공유 결과는 **이 창 안**에 띄운다(2.8초 뒤 스스로 걷힌다).
   * 예전처럼 화면 아래 토스트에만 맡기지 않아 크게 보기 중에도 바로 보인다.
   */
  function showZoomNote(text, ms) {
    const note = $('#zoomNote');
    const label = $('#zoomNoteText');
    if (!note || !label) return;
    label.textContent = text;
    note.hidden = false;
    clearTimeout(note._timer);
    note._timer = setTimeout(() => { note.hidden = true; }, ms || 2800);
  }

  /** 크게 보기 위줄의 이름 — 개인 근무표면 「내 근무표 · 이름」, 누적 횟수표면 그 이름. */
  function paintZoomTitle() {
    const title = $('#zoomTitle');
    if (!title) return;
    if (zoom.ps) title.textContent = '내 근무표 · ' + psWho();
    else if (zoom.board && zoom.board.kind === 'count') title.textContent = '누적 횟수표';
    else title.textContent = '크게 보기';
  }

  /** 사진 저장 — 아이폰·안드로이드는 공유 시트(「사진에 저장」), PC 는 파일 내려받기. */
  async function shareOrDownload(files, title, text) {
    if (!files.length) return 'failed';
    if (navigator.canShare && navigator.canShare({ files: files })) {
      try {
        const payload = { files: files, title: title || '근무표' };
        if (text) payload.text = text;
        await navigator.share(payload);
        return 'shared';
      } catch (error) {
        if (error && error.name === 'AbortError') return 'canceled';
      }
    }
    files.forEach((file, order) => {
      setTimeout(() => {
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = file.name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, order * 260);
    });
    return 'downloaded';
  }

  function psFileName() {
    const who = PS.member ? PS.member.name : S.name;
    let ym = (PS.doc && PS.doc.ym) || psCurrentMonth().ym;
    if (zoom.ps) {
      const month = zoom.ps.months[zoom.ps.index];
      if (month) ym = month.ym;
    }
    return '개인근무표_' + who + '_' + ym + '.png';
  }

  /* v1.4.4 — 누적 횟수표(서버 PNG 한 장)를 공유·저장한다. 안드로이드 v3.49 3탭과 같은 자리. */
  let countBlob = null;
  async function saveCountImage(button) {
    const item = countItem();
    if (!item) { toast('누적 횟수표가 아직 없어요.'); return; }
    if (button) button.disabled = true;
    try {
      if (!countBlob) {
        const res = await fetch(item.countUrl, { cache: 'reload' });
        if (!res.ok) throw new Error('fetch');
        countBlob = await res.blob();
      }
      const name = '누적횟수표_' + String(item.label || '2027-01').replace(/[\\/:*?"<>|\s]/g, '') + '.png';
      const result = await shareOrDownload([new File([countBlob], name, { type: 'image/png' })], '누적 횟수표');
      toast(saveResultMessage(result, 1));
    } catch (error) {
      toast('사진을 불러오지 못했어요.');
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function saveScheduleImage(button) {
    if (zoom.board && zoom.board.kind === 'count') { saveCountImage(button); return; }
    const blob = psBlob();
    if (!blob) { showZoomNote('사진을 불러오지 못했어요.'); return; }
    if (button) button.disabled = true;
    const result = await shareOrDownload([new File([blob], psFileName(), { type: 'image/png' })], '내 근무표');
    if (button) button.disabled = false;
    // v1.5.2 — 「사진첩에 저장되었습니다」를 이 창 안에 또렷하게.
    showZoomNote(
      result === 'failed' ? '사진을 저장하지 못했어요.'
        : result === 'canceled' ? '저장을 취소했어요.'
        : '사진첩에 저장되었습니다',
    );
  }

  /** v1.5.2 — [공유]는 같은 사진을 카톡·문자 등으로 보낸다(설명 글도 함께). */
  async function shareScheduleImage(button) {
    const blob = psBlob();
    if (!blob) { showZoomNote('사진을 불러오지 못했어요.'); return; }
    if (button) button.disabled = true;
    const result = await shareOrDownload(
      [new File([blob], psFileName(), { type: 'image/png' })],
      '내 근무표',
      '아산교통약자노조 앱에서 저장한 내 근무표입니다.',
    );
    if (button) button.disabled = false;
    showZoomNote(
      result === 'failed' ? '공유하지 못했어요.'
        : result === 'canceled' ? '공유를 취소했어요.'
        : '공유되었습니다',
    );
  }

  /* ------------------------------------------------------------------ 로그인 */
  /* ------------------------------------------------------------------ 로그인 */
  /* 광준님 지시(2026-11-26): "아이폰은 그냥 이름만 쓰고 로그인하게" — 카카오 콘솔 설정 없이
     이름 → 커스텀 토큰(중계 서버) → 같은 조합원 계정(uid)으로 입장한다. */
  const LOCK_KEY = 'union.web.lock';

  function readLock() {
    try { return JSON.parse(localStorage.getItem(LOCK_KEY) || 'null'); } catch (error) { return null; }
  }
  function writeLock(session) {
    const payload = { uid: session.uid, name: session.name, role: session.role, at: Date.now() };
    try { localStorage.setItem(LOCK_KEY, JSON.stringify(payload)); } catch (error) {}
    idbPut('session', payload);
  }
  function clearLock() {
    try { localStorage.removeItem(LOCK_KEY); } catch (error) {}
    idbDelete('session');
  }

  function renderLogin(message) {
    topbar.classList.remove('hidden');
    tabbar.classList.add('hidden');
    view.classList.add('no-tab');
    $('#btnShare').classList.add('hidden');
    $('#btnRefresh').classList.add('hidden');
    $('#btnMe').classList.add('hidden');
    const lock = readLock();
    view.innerHTML = `
      <section class="login">
        <div class="login-hero">
          <div class="car"><img src="icons/icon-192.png" alt=""></div>
          <div class="eyebrow">ASAN UNION BOX</div>
          <h1>조합원 앱에<br>오신 것을 환영합니다</h1>
          <p>건의 접수부터 답변 확인까지, 한 곳에서.</p>
        </div>

        <div class="card login-card">
          <h2>이름만 적으면<br>바로 입장</h2>
          <p class="lead">조합원 명단에 있는 실명을 적으면 끝나요. 비밀번호를 만들 필요가 없습니다.</p>
          <div class="field">
            <label for="loginName">이름</label>
            <input id="loginName" type="text" autocomplete="name" enterkeyhint="go"
                   placeholder="예) 홍길동" value="${esc(lock ? lock.name : '')}" ${lock ? 'readonly' : ''}>
            <p class="hint">${lock ? '이 기기에 잠긴 이름이에요 · 바꾸려면 잠금을 풀어 주세요' : '조합원 명단에 있는 실명을 적어 주세요.'}</p>
          </div>
          <div id="pinField" class="field" hidden>
            <label for="loginPin">휴대폰 뒷 4자리</label>
            <input id="loginPin" type="tel" inputmode="numeric" maxlength="4" placeholder="0000">
          </div>
          <div style="margin-top:14px">
            <button class="btn" id="btnNameLogin">입장하기</button>
          </div>
          <div class="form-error" id="loginError">${message ? esc(message) : ''}</div>

          ${lock ? `
            <div class="notice-soft" style="display:flex;align-items:center;gap:8px">
              <span style="font-size:15px">🔒</span>
              <span style="flex:1">이 기기에서는 <b>${esc(lock.name)}</b>님으로 잠겨 있어요.</span>
              <button class="btn ghost small" id="btnUnlock">잠금 풀기</button>
            </div>` : ''}

          <div class="steps">
            <div class="s"><b>1</b>이름 적기</div>
            <div class="s"><b>2</b>입장하기</div>
            <div class="s"><b>3</b>홈 화면에 추가(선택)</div>
          </div>

          <div style="text-align:center;margin-top:14px">
            <button class="hint" id="btnToggleEmail" style="color:#2E6BE0;font-weight:700">이메일 계정으로 로그인</button>
          </div>

          <div id="emailLogin" hidden>
            <div class="field">
              <label for="emailId">이메일</label>
              <input id="emailId" type="email" inputmode="email" autocomplete="username" placeholder="name@example.com">
            </div>
            <div class="field">
              <label for="emailPw">비밀번호</label>
              <input id="emailPw" type="password" autocomplete="current-password" placeholder="6자 이상">
            </div>
            <div style="margin-top:12px"><button class="btn ghost" id="btnEmailLogin">이메일로 로그인</button></div>
            <button class="hint" id="btnReset" style="margin-top:10px;color:#2E6BE0;font-weight:700">비밀번호 찾기</button>
          </div>
        </div>

        <p class="hint" style="text-align:center;margin:16px 0 0;line-height:1.7">
          모든 건의는 익명으로 접수됩니다.<br>작성자는 관리자에게도 공개되지 않아요.
        </p>
      </section>`;

    const err = (msg) => {
      const box = $('#loginError');
      box.textContent = msg;
      if (msg) box.scrollIntoView({ block: 'center', behavior: 'smooth' });
    };

    $('#btnNameLogin').addEventListener('click', async () => {
      const name = $('#loginName').value.trim();
      const pin = $('#loginPin') ? $('#loginPin').value.trim() : '';
      if (!name) { err('이름을 적어 주세요.'); return; }
      const button = $('#btnNameLogin');
      button.disabled = true; button.textContent = '들어가는 중…';
      try {
        await nameLogin(name, pin);
      } catch (error) {
        if (error && error.code === 'PIN') {
          $('#pinField').hidden = false;
          err(error.message);
        } else {
          err((error && error.message) || '입장하지 못했어요. 다시 시도해 주세요.');
        }
      } finally {
        button.disabled = false; button.textContent = '입장하기';
      }
    });
    $('#loginName').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') $('#btnNameLogin').click();
    });

    const unlock = $('#btnUnlock');
    if (unlock) {
      unlock.addEventListener('click', async () => {
        const lock = readLock();
        openSheet(`
          <div class="grabber"></div>
          <h2>이 기기의 잠금을 풀까요?</h2>
          <p>${esc(lock ? lock.name : '')}님으로 잠긴 이 기기를 풀고, 다른 이름으로 들어갈 수 있게 됩니다.</p>
          <div class="sheet-actions">
            <button class="btn ghost" data-cancel>그대로 두기</button>
            <button class="btn danger" data-confirm>잠금 풀기</button>
          </div>`, (sheet) => {
          sheet.querySelector('[data-cancel]').addEventListener('click', closeSheet);
          sheet.querySelector('[data-confirm]').addEventListener('click', async () => {
            closeSheet();
            clearLock();
            await auth.signOut().catch(() => {});
            await wipeLocalData();          /* 다음 사람에게 내 근무표 캐시가 넘어가지 않게 */
            location.reload();
          });
        });
      });
    }

    $('#btnToggleEmail').addEventListener('click', () => {
      const box = $('#emailLogin');
      box.hidden = !box.hidden;
    });
    $('#btnEmailLogin').addEventListener('click', async () => {
      const email = $('#emailId').value.trim();
      const password = $('#emailPw').value;
      if (!email || !password) { err('이메일과 비밀번호를 모두 적어 주세요.'); return; }
      const button = $('#btnEmailLogin');
      button.disabled = true; button.textContent = '들어가는 중…';
      try {
        await auth.signInWithEmailAndPassword(email, password);
      } catch (error) {
        err(authMessage(error));
      } finally {
        button.disabled = false; button.textContent = '이메일로 로그인';
      }
    });
    $('#btnReset').addEventListener('click', async () => {
      const email = ($('#emailId').value || '').trim();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { err('비밀번호를 찾을 이메일을 먼저 적어 주세요.'); return; }
      try {
        await auth.sendPasswordResetEmail(email);
        err('');
        toast('비밀번호 재설정 메일을 보냈어요. 메일함을 확인해 주세요.', 3600);
      } catch (error) {
        err(authMessage(error));
      }
    });
  }

  /** 이름 → 중계 서버가 서명한 커스텀 토큰 → 그 조합원 계정으로 입장. */
  async function nameLogin(name, pin) {
    const url = CFG.nameAuthUrl || CFG.relayUrl;
    let data;
    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'nameAuth', name: name, pin: pin || '' })
      });
      const raw = await response.text();
      try { data = JSON.parse(raw); } catch (error) { throw new Error('로그인 서버 응답을 읽지 못했어요. 잠시 뒤 다시 시도해 주세요.'); }
    } catch (error) {
      if (error && error.message && error.message.indexOf('로그인 서버 응답') >= 0) throw error;
      throw new Error('로그인 서버에 연결하지 못했어요. 인터넷을 확인하고 다시 시도해 주세요.');
    }
    if (!data || !data.ok) {
      const code = data && data.code;
      const message = code === 'NO_ACTION' || code === 'ACTION'
        ? '이름 로그인 서버가 아직 준비 중이에요. 사무국에서 조금만 기다려 주세요.'
        : (data && data.message) || '이름을 확인하지 못했어요.';
      const failure = new Error(message);
      failure.code = code;
      throw failure;
    }
    try {
      await auth.signInWithCustomToken(data.customToken);
    } catch (error) {
      throw new Error('입장을 마치지 못했어요. 다시 시도해 주세요.');
    }
  }

  function authMessage(error) {
    const code = (error && error.code) || '';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials') return '비밀번호가 맞지 않아요.';
    if (code === 'auth/user-not-found') return '이 이메일로 가입된 계정이 없어요.';
    if (code === 'auth/invalid-email') return '이메일 형식을 확인해 주세요.';
    if (code === 'auth/too-many-requests') return '잠시 뒤 다시 시도해 주세요.';
    if (code === 'auth/network-request-failed') return '서버에 연결할 수 없어요. 잠시 뒤 다시 시도해 주세요.';
    if (code === 'auth/operation-not-allowed') return '이 로그인 방식이 아직 열려 있지 않아요. 사무국에 문의해 주세요.';
    return '로그인하지 못했어요. 다시 시도해 주세요.';
  }
  /* --------------------------------------------- 기기 잠금 저장소(localStorage + IndexedDB) */
  function idbOpen() {
    return new Promise((resolve, reject) => {
      if (!('indexedDB' in window)) { reject(new Error('no-idb')); return; }
      const request = indexedDB.open('asan-union-web', 1);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains('session')) database.createObjectStore('session');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  async function idbPut(key, value) {
    try {
      const database = await idbOpen();
      await new Promise((resolve, reject) => {
        const tx = database.transaction('session', 'readwrite');
        tx.objectStore('session').put(value, key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
    } catch (error) { /* 잠금은 localStorage 로도 남는다 */ }
  }
  async function idbGet(key) {
    try {
      const database = await idbOpen();
      return await new Promise((resolve) => {
        const tx = database.transaction('session', 'readonly');
        const request = tx.objectStore('session').get(key);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => resolve(null);
      });
    } catch (error) { return null; }
  }
  async function idbDelete(key) {
    try {
      const database = await idbOpen();
      await new Promise((resolve) => {
        const tx = database.transaction('session', 'readwrite');
        tx.objectStore('session').delete(key);
        tx.oncomplete = resolve;
        tx.onerror = resolve;
      });
    } catch (error) { /* 지울 것이 없으면 그만 */ }
  }
  /** 사파리가 localStorage 를 비워도 IndexedDB 사본으로 잠금을 되살린다. */
  async function restoreLock() {
    if (readLock()) return;
    const saved = await idbGet('session');
    if (saved && saved.name) {
      try { localStorage.setItem(LOCK_KEY, JSON.stringify(saved)); } catch (error) {}
    }
  }

  /* ------------------------------------------------------ 다시 열었을 때 자동 로그인 */
  /* 광준님 지시(2026-11-29): "그담부터도 링크 누르면 자동 로그인으로 들어가게" —
     카톡 인앱브라우저를 닫았다 다시 열면 Firebase 세션이 비는 경우가 있어,
     이 기기에 잠긴 이름(union.web.lock)이 남아 있으면 이름 로그인을 조용히 다시 태우고 홈으로 들어간다.
     내 정보에서 「잠금 풀고 나가기」를 누르면 잠금이 지워지므로 그때는 로그인 화면이 뜬다. */
  let autoLoginTried = false;

  function showAutoLogin(name) {
    topbar.classList.remove('hidden');
    tabbar.classList.add('hidden');
    view.classList.add('no-tab');
    $('#btnShare').classList.add('hidden');
    $('#btnRefresh').classList.add('hidden');
    $('#btnMe').classList.add('hidden');
    view.innerHTML = `
      <section class="login">
        <div class="login-hero">
          <div class="car"><img src="icons/icon-192.png" alt=""></div>
          <div class="eyebrow">ASAN UNION BOX</div>
          <h1>${esc(name || '조합원')}님,<br>들어가는 중…</h1>
          <p>잠시만 기다려 주세요.</p>
        </div>
        ${spinner()}
      </section>`;
  }

  async function autoRelogin() {
    if (autoLoginTried) return;
    autoLoginTried = true;
    await restoreLock();
    const lock = readLock();
    if (!lock || !lock.name) { renderLogin(); return; }
    showAutoLogin(lock.name);
    /* Firebase 가 저장된 세션을 되살리는 중일 수 있어 잠깐 기다린다(곧바로 로그인하면 겹친다). */
    await new Promise((resolve) => setTimeout(resolve, 700));
    if (auth.currentUser) return;  /* 그새 세션이 살아났으면 onAuthStateChanged 가 이어받는다 */
    try {
      await nameLogin(lock.name, '');
    } catch (error) {
      if (error && error.code === 'PIN') {
        renderLogin(error.message);
        const field = $('#pinField');
        if (field) field.hidden = false;
        return;
      }
      renderLogin((error && error.message) || '입장하지 못했어요. 다시 시도해 주세요.');
    }
  }

  /* ------------------------------------------------------------- 로그인 후 시작 */
  async function startSession(user) {
    const member = await getDoc('members/' + user.uid);
    if (!member) {
      await auth.signOut().catch(() => {});
      S.uid = null; S.ready = false;
      renderLogin('조합원 명단에서 계정을 찾지 못했어요. 사무국(041-546-1503)에 문의해 주세요.');
      return;
    }
    if (S.uid && S.uid !== user.uid) {
      clearScheduleCache(); PS.member = null;
      S.adminMember = null; S.adminMemberPickerOpen = false; resetAdminDirectory();
    }
    S.uid = user.uid;
    S.name = member.name || (user.displayName || '조합원');
    S.email = member.email || user.email || '';
    S.isAdmin = member.role === 'ADMIN' && (S.name === '최광준' || S.name === '최준호');
    S.ready = true;
    // 한 번 들어온 이름은 이 기기에 잠근다(광준님 지시 2026-11-26).
    writeLock({ uid: S.uid, name: S.name, role: S.isAdmin ? 'ADMIN' : 'MEMBER' });
    document.body.classList.remove('logged-out');
    topbar.classList.remove('hidden');
    tabbar.classList.remove('hidden');
    view.classList.remove('no-tab');
    $('#btnShare').classList.remove('hidden');
    $('#btnRefresh').classList.remove('hidden');
    $('#btnMe').classList.remove('hidden');
    $('#btnMe').textContent = S.name.slice(-1) || '조';
    await loadAll();
    logAccess('login');
    startPresence();
    if (!location.hash || location.hash === '#/' || location.hash === '#') renderRoute();
    else renderRoute();
  }

  async function logAccess(action) {
    try {
      const now = new Date();
      const day = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
      await db.collection('access_logs').doc(`${S.uid}_${action}_${day}`).set({
        uid: S.uid, name: S.name, action: action, at: firebase.firestore.FieldValue.serverTimestamp()
      });
    } catch (error) { /* 기록은 실패해도 앱을 막지 않는다 */ }
  }

  let presenceTimer = null;
  let presenceRefreshTimer = null;
  function startPresence() {
    const beat = () => {
      if (!S.uid) return Promise.resolve();
      return db.collection('presence').doc(S.uid).set({
        online: document.visibilityState === 'visible',
        lastSeenAt: firebase.firestore.FieldValue.serverTimestamp()
      }).catch(() => {});
    };
    // 내 신호를 먼저 남기고 → 접속 명단을 다시 읽어 배지 숫자만 갈아 끼운다.
    const refresh = () => beat().then(() => loadPresence()).then(paintPresenceBadge).catch(() => {});
    beat().then(loadPresence).then(paintPresenceBadge).catch(() => {});
    clearInterval(presenceTimer);
    clearInterval(presenceRefreshTimer);
    presenceTimer = setInterval(beat, 60 * 1000);
    // 3분마다 — 접속 인원은 3분 창으로 세므로 이보다 자주 읽을 이유가 없다(무료 요금제 읽기 절약).
    presenceRefreshTimer = setInterval(refresh, 3 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') refresh();
      else beat();
    });
  }

  /* ------------------------------------------------------------------- 라우터 */
  function renderRoute() {
    if (!S.ready) {
      if (!auth || !auth.currentUser) return;
      return;
    }
    const hash = location.hash.replace(/^#\/?/, '');
    const [path, param] = hash.split('/');
    S.route = path || 'home';
    /*
     * v1.4.5 — 홈 안의 장(오늘·소식 / 건의·시스템 / 관리자 처리함)도 **주소에 남긴다**(`#/home/1`).
     * 그래야 아이폰·사파리의 뒤로가기가 안드로이드 v3.51 과 같은 차례로 되감는다
     * (광준님 2026-12-10: "보통 웹페이지에서 뒤로 가기 하는 순서 있잖아").
     */
    if (S.route === 'home') S.homePage = param ? Math.max(0, Number(param) || 0) : 0;
    document.querySelectorAll('.tabbar a').forEach((link) => link.classList.remove('on'));
    $('#view').scrollTop = 0;
    window.scrollTo(0, 0);

    const tabOf = { home: 'home', news: 'home', industry: 'home', system: 'home', board: 'home', s: 'home', guides: 'home', members: 'home', chat: 'home', admin: 'home', payroll: 'payroll', write: 'write', account: 'account' };
    const tab = tabOf[S.route] || 'home';
    const link = document.querySelector(`.tabbar a[data-tab="${tab}"]`);
    if (link) link.classList.add('on');

    switch (S.route) {
      case 'home': return renderHome();
      case 'news': return param ? renderNewsDetail(param) : renderNewsList();
      case 'industry': return param ? renderIndustryDetail(param) : renderIndustryList();
      case 'system': return param ? renderSystemDetail(param) : renderSystemList();
      case 'board': return renderBoard();
      case 's': return renderSuggestion(param);
      case 'write': return renderWrite(param);
      case 'payroll': return renderPayroll();
      case 'members': return renderMembers();
      case 'chat': return renderChat(param);
      case 'guides': return renderGuides();
      case 'account': return renderAccount();
      case 'admin': return renderAdmin();
      default: return renderHome();
    }
  }

  /* --------------------------------------------------------------------- 홈 */
  function activeNotice() {
    const notice = S.data.notice;
    return notice && notice.active ? notice : null;
  }

  function renderHome() {
    const pages = S.isAdmin ? ['오늘·소식', '건의·시스템', '관리자 처리함'] : ['오늘·소식', '건의·시스템'];
    if (S.homePage >= pages.length) S.homePage = 0;
    view.innerHTML = `
      <section class="greet">
        <div class="greet-row">
          <div>
            <h1>${esc(S.name)}님,<br>안녕하세요</h1>
            <p>오늘도 안전 운행하세요 · ${dayLabel(new Date())}</p>
            <p style="margin-top:8px"><span class="pill mine" style="font-size:10.5px">🔒 이름 잠금</span> <span style="font-size:11px;color:#7C8CA6">이 기기에서는 이름을 바꿀 수 없어요</span></p>
          </div>
          <div class="weather" id="weatherChip" hidden></div>
        </div>
      </section>
      ${pages.length > 1 ? `<div class="page-tabs" id="pageTabs">${pages.map((label, index) => `<button data-page="${index}" class="${index === S.homePage ? 'on' : ''}">${label}</button>`).join('')}</div>` : ''}
      <div id="homeBody">${S.homePage === 0 ? homePageOne() : S.homePage === 1 ? homePageTwo() : homePageAdmin()}</div>
      <div class="dots" id="homeDots">${pages.map((_, index) => `<i class="${index === S.homePage ? 'on' : ''}"></i>`).join('')}</div>`;

    const tabs = $('#pageTabs');
    if (tabs) {
      tabs.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-page]');
        if (!button) return;
        // v1.4.5 — 장을 옮긴 것도 브라우저 히스토리에 한 칸으로 남긴다(뒤로가기로 앞 장에 온다).
        go('#/home/' + button.dataset.page);
      });
    }
    bindHome();
    loadWeather();
  }

  function homePageOne() {
    const notice = activeNotice();
    const news = (S.data.news || []).slice(0, 8);
    const industry = (S.data.industry || []).slice(0, 3);
    const shortcuts = shortcutItems();

    return `
      ${notice ? `
      <button class="notice-pill" data-go="#/system" style="margin-bottom:14px">
        <span class="bar"></span>
        <span class="tag">최신 공지</span>
        <span class="txt">${esc(notice.title || '공지')}</span>
        <span class="arrow">›</span>
      </button>` : ''}

      <div class="card card-pad">
        <div class="board-head">
          <div class="board-head-text">
            <div class="board-title">배차표 · 근무표</div>
            <div class="board-sub">${S.boardMode === 'mine' ? '올라온 달 최신순' : '이번 달 표'}</div>
          </div>
          ${boardModeSwitch()}
          ${presenceBadge()}
        </div>
        <div id="boardCardBody">${S.boardMode === 'mine' ? myScheduleBody() : groupBoardBody()}</div>
      </div>

      <div class="sec-head">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M4 9.5V19a1 1 0 0 0 1 1h3v-6h8v6h3a1 1 0 0 0 1-1V9.5L12 3.5z"/></svg></span>
        <span class="t"><h2>우리 조합 소식</h2><p>사진으로 보는 조합 소식</p></span>
        <a class="more" href="#/news">소식 전체</a>
      </div>
      ${news.length ? `
        <div class="carousel" id="newsCarousel">
          ${news.map((item) => newsCard(item)).join('')}
        </div>` : '<div class="card card-pad empty-note">아직 올라온 소식이 없어요</div>'}

      <div class="sec-head">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M4 6h11v9H8l-4 4z"/><path d="M9 3h11v9h-2"/></svg></span>
        <span class="t"><h2>업계·정책 뉴스</h2><p>이동지원·이동권 소식</p></span>
        <a class="more" href="#/industry">전체 보기</a>
      </div>
      ${industry.length ? industry.map((item) => industryRow(item)).join('') : '<div class="card card-pad empty-note">아직 올라온 뉴스가 없어요</div>'}

      <div class="sec-head">
        <span class="badge"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.4"/><path d="M10 9l5 3-5 3z"/></svg></span>
        <span class="t"><h2>바로 시청·정책</h2><p>로그인 없이 앱에서 바로 열려요</p></span>
      </div>
      <div class="shortcuts">
        ${shortcuts.map((item) => `
          <button class="shortcut" data-shortcut="${esc(item.id)}">
            <span class="ic" style="background:${esc(item.badge || '#3B82F6')}">${shortcutGlyph(item.icon)}</span>
            <b>${esc(item.label)}</b>
          </button>`).join('')}
      </div>
      <p class="hint" style="text-align:center;margin-top:14px">아산시 교통약자이동지원센터 · 노동조합 공식 앱</p>
    `;
  }

  function homePageTwo() {
    const mine = S.data.suggestions || [];
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const thisMonth = mine.filter((item) => { const d = toDate(item.createdAt); return d && d >= monthStart; });
    const answered = mine.filter((item) => item.status === 'ANSWERED');
    const notices = (S.data.systemNotices || []).slice(0, 5);
    const online = onlineCount();

    return `
      <div class="stat-row">
        <div class="stat"><b>${thisMonth.length}</b><small>이번 달 내 건의</small></div>
        <div class="stat"><b>${answered.length}</b><small>답변 완료</small></div>
        <div class="stat"><b>${online}</b><small>지금 접속</small></div>
      </div>

      <div class="card card-pad">
        <div style="display:flex;align-items:center;justify-content:space-between">
          <div>
            <div style="font-size:16px;font-weight:780;letter-spacing:-.03em">익명 건의함</div>
            <div style="font-size:11.5px;color:#6C7B95;margin-top:2px">작성자는 관리자에게도 공개되지 않아요</div>
          </div>
          <a class="more" href="#/write" style="padding:8px 13px;border-radius:999px;font-size:12px;font-weight:700;color:#1B5BDF;background:rgba(255,255,255,.9);border:1px solid #fff">건의하기</a>
        </div>
        <div class="list-card" style="margin-top:8px">
          ${mine.length ? mine.slice(0, 6).map((item) => suggestionRow(item)).join('') : '<div class="empty-note">아직 남긴 건의가 없어요</div>'}
        </div>
        <a class="btn ghost small" href="#/board" style="margin-top:10px;width:100%">내 건의 전체 보기</a>
      </div>

      <div class="sec-head">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M6 4h9l3 3v13H6z"/><path d="M9 9h6M9 13h6M9 17h4"/></svg></span>
        <span class="t"><h2>시스템 공지</h2><p>앱 업데이트·점검 안내</p></span>
        <a class="more" href="#/system">전체</a>
      </div>
      <div class="card list-card">
        ${notices.length ? notices.map((item) => `
          <a class="row" href="#/system/${esc(item.id)}">
            <span class="left"><h3>${esc(item.title)}</h3><p>${esc(dateLabel(item.publishedAt))} · ${esc(item.category === 'UPDATE' ? '업데이트' : item.category === 'MAINTENANCE' ? '점검' : '안내')}</p></span>
            <span class="arrow">›</span>
          </a>`).join('') : '<div class="empty-note">아직 올라온 공지가 없어요</div>'}
      </div>

      <div class="sec-head">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M4 5h16v14H4z"/><path d="M8 9h8M8 13h5"/></svg></span>
        <span class="t"><h2>조합 규정·안내</h2><p>한 번에 확인하는 조합 안내</p></span>
        <a class="more" href="#/guides">열기</a>
      </div>
    `;
  }

  function homePageAdmin() {
    const all = S.data.suggestions || [];
    const counts = { RECEIVED: 0, IN_REVIEW: 0, ANSWERED: 0 };
    all.forEach((item) => { counts[item.status] = (counts[item.status] || 0) + 1; });
    const open = all.filter((item) => item.status !== 'ANSWERED');
    return `
      <div class="stat-row">
        <div class="stat"><b>${counts.RECEIVED || 0}</b><small>접수</small></div>
        <div class="stat"><b>${counts.IN_REVIEW || 0}</b><small>검토 중</small></div>
        <div class="stat"><b>${counts.ANSWERED || 0}</b><small>답변 완료</small></div>
      </div>
      <div class="card card-pad">
        <div style="font-size:16px;font-weight:780;letter-spacing:-.03em">관리자 처리함</div>
        <p style="margin:4px 0 0;font-size:11.5px;color:#6C7B95;line-height:1.6">답변·상태 변경은 안드로이드 앱에서 하시면 됩니다. 여기서는 접수 현황과 내용을 바로 확인할 수 있어요.</p>
        <div class="list-card" style="margin-top:8px">
          ${open.length ? open.slice(0, 8).map((item) => suggestionRow(item)).join('') : '<div class="empty-note">처리할 건의가 없어요</div>'}
        </div>
        <a class="btn ghost small" href="#/admin" style="margin-top:10px;width:100%">처리함 전체 보기</a>
      </div>
      <div class="sec-head">
        <span class="badge"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg></span>
        <span class="t"><h2>관리자 페이지</h2><p>소식·공지·근무표 관리</p></span>
      </div>
      <div class="card card-pad" style="font-size:12.5px;color:#5C6C86;line-height:1.75">
        소식·사진·근무표 올리기와 수정은 <b>안드로이드 앱 &gt; 관리자 페이지</b>에서 하시면 됩니다.
        여기 아이폰 앱은 조합원이 보는 화면과 급여 계산기를 그대로 담았어요.
      </div>`;
  }

  function newsCard(item) {
    const src = thumbSrc(item);
    const cat = NEWS_CATEGORY[item.category] || NEWS_CATEGORY.NOTICE;
    return `
      <a class="news-card" href="#/news/${esc(item.id)}">
        <div class="photo">
          ${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''}
          <span class="badge ${cat.cls}">${esc(cat.label)}</span>
        </div>
        <div class="body">
          <h3>${esc(item.title)}</h3>
          <p>${esc(item.summary || '')}</p>
          <div class="meta"><span>${esc(item.schedule || dateLabel(item.createdAt))}</span><span class="go">자세히 보기 →</span></div>
        </div>
      </a>`;
  }

  function industryRow(item) {
    const src = thumbSrc(item);
    const date = item.publishedLabel || dateLabel(item.publishedAt || item.createdAt);
    return `
      <a class="news-row" href="#/industry/${esc(item.id)}">
        ${src ? `<span class="thumb"><img src="${esc(src)}" alt="" loading="lazy"></span>` : ''}
        <span class="txt">
          <span class="src">${esc(item.sourceName || (item.guide ? '이동지원 안내' : '업계 뉴스'))}</span>
          <h3>${esc(item.title)}</h3>
          <span class="date">${esc(date)}</span>
        </span>
      </a>`;
  }

  function suggestionRow(item) {
    const status = STATUS[item.status] || STATUS.RECEIVED;
    const recipient = RECIPIENTS.find((r) => r.code === item.recipient);
    return `
      <a class="row" href="#/s/${esc(item.id)}">
        <span class="left">
          <h3>${esc(item.title)}</h3>
          <p>${esc(recipient ? recipient.emoji + ' ' + recipient.label : '건의')} · ${esc(timeAgo(item.createdAt))}</p>
        </span>
        <span class="right"><span class="pill ${status.cls}">${status.label}</span><span class="arrow">›</span></span>
      </a>`;
  }

  function scheduleMonths() {
    const doc = S.data.schedules;
    const months = (doc && Array.isArray(doc.months)) ? doc.months : [];
    return months
      .filter((m) => m && m.month && (m.scheduleUrl || m.dispatchUrl || m.scheduleMedia || m.dispatchMedia || m.scheduleThumb || m.dispatchThumb))
      .sort((a, b) => String(a.month).localeCompare(String(b.month)));
  }

  function boardTiles(month) {
    if (!month) return '';
    const tiles = [
      { doc: 'schedule', label: '근무표', thumb: month.scheduleThumb, url: month.scheduleUrl, media: month.scheduleMedia },
      { doc: 'dispatch', label: '배차표', thumb: month.dispatchThumb, url: month.dispatchUrl, media: month.dispatchMedia }
    ];
    return tiles.map((tile) => {
      const src = tile.thumb
        ? (String(tile.thumb).startsWith('data:') ? tile.thumb : 'data:image/jpeg;base64,' + tile.thumb)
        : (tile.url ? String(tile.url).replace(/^http:\/\//i, 'https://') : '');
      return `
        <button class="board-tile" data-board="${tile.doc}" data-month="${esc(month.month)}">
          <span class="thumb">${src ? `<img src="${esc(src)}" alt="${esc(tile.label)}" loading="lazy">` : `<span class="empty">${esc(tile.label)}가<br>아직 없어요</span>`}</span>
          <span class="cap"><span><b>${esc(tile.label)}</b><small>${esc(month.label || month.month)}</small></span><span class="zoom-in">⤢</span></span>
        </button>`;
    }).join('');
  }

  function shortcutItems() {
    const doc = S.data.shortcuts;
    const items = (doc && Array.isArray(doc.items)) ? doc.items : [];
    const fallback = [
      { id: 'youtube', label: '유튜브', url: 'https://m.youtube.com', badge: '#FF2E3E', icon: 'video' },
      { id: 'naver', label: '네이버', url: 'https://m.naver.com', badge: '#03C75A', icon: 'play' },
      { id: 'kakao', label: '카카오톡', url: 'app://com.kakao.talk', badge: '#FEE500', icon: 'kakao' },
      { id: 'asan', label: '아산시', url: 'https://www.asan.go.kr', badge: '#1B64F2', icon: 'doc' }
    ];
    return (items.length ? items : fallback).slice(0, 8);
  }

  function shortcutGlyph(icon) {
    const glyphs = {
      video: '▶', music: '♪', equalizer: '≋', play: '▶', kakao: '💬', carrot: '🥕', doc: '📄', link: '↗'
    };
    return glyphs[icon] || '↗';
  }

  /** 지금 접속 중인 조합원의 uid — **접속 신호를 못 읽었으면 `null`**(0명과 다르다). */
  function onlineUids() {
    if (!Array.isArray(S.data.presence)) return null;
    const now = Date.now();
    return new Set(S.data.presence
      .filter((item) => {
        const at = toDate(item.lastSeenAt);
        return item.online === true && at && now - at.getTime() < 3 * 60 * 1000;
      })
      .map((item) => String(item.uid || item.id)));
  }

  function onlineCount() {
    const uids = onlineUids();
    return uids === null ? 0 : uids.size;
  }

  // v1.1 — 표 카드의 달 고르기(칩을 눌러도, 카드를 좌우로 밀어도 이 함수 하나로 바뀐다).
  let boardSwipeAt = 0;
  function selectBoardMonth(monthKey) {
    const chips = $('#monthChips');
    if (!chips) return;
    const button = chips.querySelector(`button[data-month="${monthKey}"]`);
    if (!button) return;
    chips.querySelectorAll('.chip').forEach((chip) => chip.classList.toggle('on', chip === button));
    const month = scheduleMonths().find((m) => m.month === monthKey);
    const grid = $('#boardGrid');
    if (grid && month) grid.innerHTML = boardTiles(month);
    if (chips.scrollWidth > chips.clientWidth) {
      button.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
    }
  }

  function bindHome() {
    // 「내 근무표」 단일 토글(2026-12-09 확정 · 제목 오른쪽 빈 자리)
    view.querySelectorAll('[data-board-mode="toggle"]').forEach((button) => {
      button.addEventListener('click', () => setBoardMode(S.boardMode === 'mine' ? 'group' : 'mine'));
    });
    // 「접속 · 가입」 유리 배지 — 누르면 조합원 명단 시트(접속 중 먼저).
    const presence = $('#presenceBadge');
    if (presence) presence.addEventListener('click', openPresenceSheet);
    // 개인 근무표 카드 — 내용이 다시 그려져도 살아 있게 위임으로 받는다
    const cardBody = $('#boardCardBody');
    if (cardBody) {
      cardBody.addEventListener('click', (event) => {
        if (event.target.closest('#psPick')) { openAdminMemberPicker(); return; }
        if (event.target.closest('#psBackToMe')) { backToMe(); return; }
        if (event.target.closest('#psOpen')) { openScheduleZoom(); return; }
        const save = event.target.closest('#psSave');
        if (save) { saveScheduleImage(save); return; }
        if (event.target.closest('#psRetry')) { loadSchedule(!PS.months.length); return; }
        const monthButton = event.target.closest('[data-ps-month]');
        if (monthButton) {
          const index = Number(monthButton.dataset.psMonth);
          if (index !== PS.index) { PS.index = index; loadSchedule(); }
        }
      });
    }
    const chips = $('#monthChips');
    if (chips) {
      chips.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-month]');
        if (!button) return;
        selectBoardMonth(button.dataset.month);
      });
    }
    const grid = $('#boardGrid');
    if (grid) {
      grid.addEventListener('click', (event) => {
        if (Date.now() - boardSwipeAt < 400) return; // 방금 좌우로 밀어 달을 넘겼으면 타일 누름은 무시
        const tile = event.target.closest('button[data-board]');
        if (!tile) return;
        openBoard(tile.dataset.month, tile.dataset.board);
      });
      // v1.1 — 표 카드를 좌우로 밀면 달이 바뀐다(2026년 12월 ↔ 2027년 1월).
      let touchX = 0;
      let touchY = 0;
      let touching = false;
      grid.addEventListener('touchstart', (event) => {
        if (event.touches.length !== 1) { touching = false; return; }
        touching = true;
        touchX = event.touches[0].clientX;
        touchY = event.touches[0].clientY;
      }, { passive: true });
      grid.addEventListener('touchend', (event) => {
        if (!touching) return;
        touching = false;
        const touch = event.changedTouches && event.changedTouches[0];
        if (!touch) return;
        const dx = touch.clientX - touchX;
        const dy = touch.clientY - touchY;
        if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.4) return;
        const months = scheduleMonths();
        if (months.length < 2) return;
        const on = $('#monthChips .chip.on');
        const current = on ? months.findIndex((m) => m.month === on.dataset.month) : months.length - 1;
        const next = months[(current + (dx < 0 ? 1 : -1) + months.length) % months.length];
        if (!next) return;
        boardSwipeAt = Date.now();
        selectBoardMonth(next.month);
      }, { passive: true });
    }
    view.querySelectorAll('[data-shortcut]').forEach((button) => {
      button.addEventListener('click', () => {
        const id = button.dataset.shortcut;
        const item = shortcutItems().find((x) => x.id === id);
        if (item) openShortcut(item);
      });
    });
  }

  function openShortcut(item) {
    let url = String(item.url || '');
    if (/^app:\/\//i.test(url)) {
      const appUrl = url;
      const map = {
        'app://com.kakao.talk': 'kakaotalk://',
        'app://com.towneers.www': 'carrotmarket://'
      };
      const scheme = map[appUrl];
      if (scheme) {
        location.href = scheme;
        setTimeout(() => {
          toast(`${item.label} 앱이 없으면 아래 주소로 열어 주세요`, 2600);
        }, 900);
        return;
      }
      toast('이 기기에서는 바로 열 수 없어요');
      return;
    }
    if (!url) return;
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    window.open(url, '_blank', 'noopener');
  }

  /* 실제 날씨(Open-Meteo) — 아산 온양동 기준, 실패하면 칩을 숨긴다 */
  async function loadWeather() {
    const chip = $('#weatherChip');
    if (!chip) return;
    const cached = sessionStorage.getItem('union-weather');
    if (cached) {
      try {
        const data = JSON.parse(cached);
        if (Date.now() - data.at < 30 * 60 * 1000) {
          chip.innerHTML = `${data.icon} ${data.temp}° ${data.label}`;
          chip.hidden = false;
          return;
        }
      } catch (error) {}
    }
    try {
      const url = 'https://api.open-meteo.com/v1/forecast?latitude=36.78&longitude=127.01&current=temperature_2m,weather_code&timezone=Asia%2FSeoul';
      const response = await fetch(url);
      if (!response.ok) return;
      const json = await response.json();
      const temp = Math.round(json.current.temperature_2m);
      const code = json.current.weather_code;
      const label = weatherLabel(code);
      const icon = weatherIcon(code);
      chip.innerHTML = `${icon} ${temp}° ${label}`;
      chip.hidden = false;
      sessionStorage.setItem('union-weather', JSON.stringify({ at: Date.now(), temp: temp, label: label, icon: icon }));
    } catch (error) { /* 날씨는 없어도 된다 */ }
  }
  function weatherLabel(code) {
    if (code === 0) return '맑음';
    if (code <= 3) return '구름 조금';
    if (code <= 48) return '흐림';
    if (code <= 67) return '비';
    if (code <= 77) return '눈';
    if (code <= 82) return '소나기';
    return '흐림';
  }
  function weatherIcon(code) {
    if (code === 0) return '☀️';
    if (code <= 3) return '🌤️';
    if (code <= 48) return '☁️';
    if (code <= 67) return '🌧️';
    if (code <= 77) return '❄️';
    return '🌦️';
  }

  /* -------------------------------------------------------------- 소식 목록·상세 */
  /* ------------------------------------------------- v1.2 글 사진 슬라이드·저장·복사 */
  /* 광준님 지시(2026-12-05): 소식·뉴스 사진을 **좌우로 넘기고**, 폰에 저장(다운로드)하고,
     본문을 길게 눌러 고르거나 한 번에 복사. 안드로이드 v3.44 와 같은 동작이다. */
  function articleGallery(item) {
    const thumbs = thumbsSrc(item);
    if (!thumbs.length) return '';
    const many = thumbs.length > 1;
    return `
        <div class="hero-slider" id="heroSlider">
          <div class="track" id="heroTrack">
            ${thumbs.map((src, i) => `<div class="slide" data-index="${i}"><img src="${esc(src)}" alt="${esc(item.title)} ${i + 1}번째 사진" loading="${i ? 'lazy' : 'eager'}" decoding="async"></div>`).join('')}
          </div>
          <span class="hs-count" id="heroCount" ${many ? '' : 'hidden'}>1 / ${thumbs.length}</span>
          ${many ? `<button class="hs-nav prev" id="heroPrev" type="button" aria-label="이전 사진">‹</button>
          <button class="hs-nav next" id="heroNext" type="button" aria-label="다음 사진">›</button>
          <span class="hs-dots" id="heroDots">${thumbs.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('')}</span>` : ''}
        </div>
        <div class="photo-actions">
          <button class="btn ghost small" id="btnSavePhoto" type="button">↓ 이 사진 저장</button>
          ${many ? `<button class="btn ghost small" id="btnSavePhotos" type="button">↓ ${thumbs.length}장 모두 저장</button>` : ''}
          <button class="btn ghost small" id="btnCopyBody" type="button">⧉ 본문 복사</button>
        </div>`;
  }

  function currentSlide() {
    const track = $('#heroTrack');
    if (!track) return 0;
    const width = track.clientWidth || 1;
    return Math.max(0, Math.min(track.children.length - 1, Math.round(track.scrollLeft / width)));
  }

  function paintSlide() {
    const track = $('#heroTrack');
    if (!track) return;
    const index = currentSlide();
    const count = track.children.length;
    const label = $('#heroCount');
    if (label) label.textContent = `${index + 1} / ${count}`;
    const dots = $('#heroDots');
    if (dots) Array.from(dots.children).forEach((dot, i) => dot.classList.toggle('on', i === index));
    return index;
  }

  /** 보이는 장을 고해상도(media 원본)로 바꿔 준다 — 넘겨 보는 동안만, 잠깐 멈추면. */
  async function upgradeSlide(item, index) {
    const track = $('#heroTrack');
    const img = track && track.children[index] && track.children[index].querySelector('img');
    if (!img || img.dataset.full === '1') return;
    const src = await articlePhotoSrc(item, index);
    if (!src) return;
    const probe = new Image();
    probe.onload = () => { img.src = src; img.dataset.full = '1'; };
    probe.src = src;
  }

  function wireArticleGallery(item, body) {
    const track = $('#heroTrack');
    if (!track) return;
    let raf = 0;
    let settle = 0;
    track.addEventListener('scroll', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const index = paintSlide();
        clearTimeout(settle);
        settle = setTimeout(() => upgradeSlide(item, index || 0), 520);
      });
    }, { passive: true });
    paintSlide();

    const step = (direction) => {
      const width = track.clientWidth || 1;
      const target = Math.max(0, Math.min(track.children.length - 1, currentSlide() + direction));
      track.scrollTo({ left: target * width, behavior: 'smooth' });
    };
    const prev = $('#heroPrev');
    if (prev) prev.addEventListener('click', () => step(-1));
    const next = $('#heroNext');
    if (next) next.addEventListener('click', () => step(1));
    Array.from(track.children).forEach((slide, index) => {
      slide.addEventListener('click', () => openArticleZoom(item, index));
    });

    const save = $('#btnSavePhoto');
    if (save) save.addEventListener('click', async () => {
      save.disabled = true;
      const result = await saveArticlePhotos(item, [currentSlide()]);
      save.disabled = false;
      toast(saveResultMessage(result, 1));
    });
    const saveAll = $('#btnSavePhotos');
    if (saveAll) saveAll.addEventListener('click', async () => {
      saveAll.disabled = true;
      const count = track.children.length;
      const result = await saveArticlePhotos(item, Array.from({ length: count }, (_, i) => i));
      saveAll.disabled = false;
      toast(saveResultMessage(result, count));
    });
    const copy = $('#btnCopyBody');
    if (copy) copy.addEventListener('click', () => copyArticleBody(item, body));
    // 처음 보이는 장도 잠시 뒤 고해상도로 바꿔 준다(글씨가 선명하게).
    setTimeout(() => upgradeSlide(item, 0), 700);
  }

  /** 그 장의 원본 주소 — 서버 사진(media)이 있으면 그것, 없으면 카드 사진. */
  async function articlePhotoSrc(item, index) {
    const ids = mediaIdsOf(item);
    const id = ids[index];
    const media = id ? await mediaUrl(id) : '';
    if (media) return media;
    return thumbsSrc(item)[index] || '';
  }

  function safeFileName(title, index) {
    const base = String(title || '조합소식')
      .replace(/[\\/:*?"<>|\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 36)
      .replace(/\s/g, '_') || '조합소식';
    return `${base}_${index + 1}`;
  }

  /** 사진을 파일로 — 서버 사진(media) 바이트를 그대로 받는다(다시 굽지 않는다). */
  async function articlePhotoFile(item, index) {
    try {
      const src = await articlePhotoSrc(item, index);
      if (!src) return null;
      const response = await fetch(src);
      if (!response.ok) return null;
      let blob = await response.blob();
      if (!blob.type || blob.type === 'application/octet-stream') {
        blob = new Blob([blob], { type: 'image/jpeg' });
      }
      const ext = (blob.type || '').includes('png') ? 'png' : 'jpg';
      return new File([blob], `${safeFileName(item.title, index)}.${ext}`, { type: blob.type });
    } catch (error) {
      return null;
    }
  }

  /** 저장 결과에 따른 안내문 — `shared`(공유 시트) · `downloaded` · `canceled` · `failed`. */
  function saveResultMessage(result, count) {
    if (result === 'failed') return '사진을 불러오지 못했어요.';
    if (result === 'canceled') return '사진 저장을 취소했어요.';
    if (result === 'shared') {
      return isIOS()
        ? '공유 시트에서 「사진에 저장」을 고르면 사진 앱에 저장됩니다'
        : '공유 시트에서 저장할 곳을 골라 주세요';
    }
    return count > 1 ? `사진 ${count}장을 내려받았어요` : '사진을 내려받았어요';
  }

  /**
   * 사진 저장 — 아이폰·안드로이드는 **공유 시트**로 넘겨 「사진에 저장」을 고르게 하고,
   * 공유 시트가 없는 곳(PC 크롬 등)은 파일로 내려받는다.
   */
  async function saveArticlePhotos(item, indexes) {
    const files = [];
    for (const index of indexes) {
      const file = await articlePhotoFile(item, index);
      if (file) files.push(file);
    }
    if (!files.length) return 'failed';
    if (navigator.canShare && navigator.canShare({ files })) {
      try {
        await navigator.share({ files, title: item.title });
        return 'shared';
      } catch (error) {
        if (error && error.name === 'AbortError') return 'canceled';
      }
    }
    files.forEach((file, order) => {
      setTimeout(() => {
        const url = URL.createObjectURL(file);
        const link = document.createElement('a');
        link.href = url;
        link.download = file.name;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, order * 260);
    });
    return 'downloaded';
  }

  async function copyPlainText(text) {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (error) { /* 아래 예전 방식으로 */ }
    try {
      const area = document.createElement('textarea');
      area.value = text;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.left = '-9999px';
      document.body.appendChild(area);
      area.select();
      area.setSelectionRange(0, area.value.length);
      const done = document.execCommand('copy');
      area.remove();
      return done;
    } catch (error) {
      return false;
    }
  }

  async function copyArticleBody(item, body) {
    const text = [String(item.title || '').trim(), String(body || '').trim()].filter(Boolean).join('\n\n').trim();
    if (!text) { toast('복사할 글이 없어요.'); return; }
    const ok = await copyPlainText(text);
    toast(ok ? '본문을 복사했어요 · 붙여넣기 하세요' : '복사가 안 돼요 — 본문을 길게 눌러 골라 주세요');
  }

  /* 글 사진 크게 보기 — 좌우로 넘기며 핀치 줌(표 크게 보기와 같은 판을 쓴다). */
  async function openArticleZoom(item, index) {
    const thumbs = thumbsSrc(item);
    if (!thumbs.length) return;
    const items = thumbs.map((src, i) => ({ src, label: `${i + 1} / ${thumbs.length}`, full: false }));
    zoom.board = null;
    zoom.photo = { item };
    zoom.items = items;
    zoom.index = Math.max(0, Math.min(items.length - 1, index));
    $('#zoom').hidden = false;
    document.body.style.overflow = 'hidden';
    const tabs = $('#zoomTabs');
    if (tabs) tabs.hidden = true;
    $('#zoomPrev').disabled = items.length < 2;
    $('#zoomNext').disabled = items.length < 2;
    showZoomItem();
    hydratePhotoZoom(zoom.index);
  }

  async function hydratePhotoZoom(index) {
    if (!zoom.photo) return;
    const entry = zoom.items[index];
    if (!entry || entry.full) return;
    const src = await articlePhotoSrc(zoom.photo.item, index);
    if (!src) return;
    entry.src = src;
    entry.full = true;
    if (zoom.index === index && !$('#zoom').hidden) showZoomItem();
  }

  function renderNewsList() {
    const items = S.data.news || [];
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M4 9.5V19a1 1 0 0 0 1 1h3v-6h8v6h3a1 1 0 0 0 1-1V9.5L12 3.5z"/></svg></span>
        <span class="t"><h2>우리 조합 소식</h2><p>사진과 함께 보는 조합 소식</p></span>
      </div>
      ${items.length ? items.map((item) => `
        <a class="news-row" href="#/news/${esc(item.id)}" style="margin-bottom:10px">
          ${thumbSrc(item) ? `<span class="thumb" style="width:92px;height:78px"><img src="${esc(thumbSrc(item))}" alt="" loading="lazy"></span>` : ''}
          <span class="txt">
            <span class="src">${esc((NEWS_CATEGORY[item.category] || NEWS_CATEGORY.NOTICE).label)}</span>
            <h3>${esc(item.title)}</h3>
            <span class="date">${esc(item.schedule || dateLabel(item.createdAt))}</span>
          </span>
        </a>`).join('') : '<div class="card card-pad empty-note">아직 올라온 소식이 없어요</div>'}
      <div style="height:8px"></div>`;
  }

  async function renderNewsDetail(id) {
    const item = (S.data.news || []).find((x) => x.id === id);
    if (!item) { view.innerHTML = '<div class="center">소식을 찾지 못했어요</div>'; return; }
    const body = item.body || item.summary || '';
    view.innerHTML = `
      <article class="card article" style="margin-top:6px">
        ${articleGallery(item)}
        <div class="inner">
          <div class="meta">
            <span class="pill ${(NEWS_CATEGORY[item.category] || NEWS_CATEGORY.NOTICE).cls}">${esc((NEWS_CATEGORY[item.category] || NEWS_CATEGORY.NOTICE).label)}</span>
            ${item.schedule ? `<span>${esc(item.schedule)}</span>` : ''}
            ${item.place ? `<span>· ${esc(item.place)}</span>` : ''}
          </div>
          <h1>${esc(item.title)}</h1>
          ${item.summary ? `<p class="summary">${esc(item.summary)}</p>` : ''}
          <div class="body">${esc(body)}</div>
          <p class="hint" style="margin-top:16px">${esc(item.authorName || '노동조합')} · ${esc(dateLabel(item.createdAt))}</p>
        </div>
      </article>`;
    wireArticleGallery(item, body);
  }

  function renderIndustryList() {
    const items = S.data.industry || [];
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M4 6h11v9H8l-4 4z"/><path d="M9 3h11v9h-2"/></svg></span>
        <span class="t"><h2>업계·정책 뉴스</h2><p>이동지원·이동권·정책 브리핑</p></span>
      </div>
      ${items.length ? items.map((item) => industryRow(item)).join('') : '<div class="card card-pad empty-note">아직 올라온 뉴스가 없어요</div>'}
      <div style="height:8px"></div>`;
  }

  async function renderIndustryDetail(id) {
    const item = (S.data.industry || []).find((x) => x.id === id);
    if (!item) { view.innerHTML = '<div class="center">뉴스를 찾지 못했어요</div>'; return; }
    const body = item.body || item.summary || '';
    view.innerHTML = `
      <article class="card article" style="margin-top:6px">
        ${articleGallery(item)}
        <div class="inner">
          <div class="meta"><span class="src" style="font-weight:750;color:#2E6BE0">${esc(item.sourceName || (item.guide ? '이동지원 안내' : '업계 뉴스'))}</span>${item.publishedLabel ? `<span>· ${esc(item.publishedLabel)}</span>` : ''}</div>
          <h1>${esc(item.title)}</h1>
          ${item.summary ? `<p class="summary">${esc(item.summary)}</p>` : ''}
          <div class="body">${esc(body)}</div>
          ${item.articleUrl ? `<a class="link" href="${esc(String(item.articleUrl).replace(/^http:\/\//i, 'https://'))}" target="_blank" rel="noopener">원문 기사 보기 ↗</a>` : ''}
        </div>
      </article>`;
    wireArticleGallery(item, body);
  }

  /* ------------------------------------------------------------- 시스템 공지 */
  function renderSystemList() {
    const items = S.data.systemNotices || [];
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M6 4h9l3 3v13H6z"/><path d="M9 9h6M9 13h6M9 17h4"/></svg></span>
        <span class="t"><h2>시스템 공지</h2><p>앱 업데이트·점검 안내</p></span>
      </div>
      <div class="card list-card">
        ${items.length ? items.map((item) => `
          <a class="row" href="#/system/${esc(item.id)}">
            <span class="left"><h3>${esc(item.title)}</h3><p>${esc(dateLabel(item.publishedAt))} · v${esc(item.versionName || '')}</p></span>
            <span class="arrow">›</span>
          </a>`).join('') : '<div class="empty-note">아직 올라온 공지가 없어요</div>'}
      </div>`;
  }

  function renderSystemDetail(id) {
    const item = (S.data.systemNotices || []).find((x) => x.id === id);
    if (!item) { view.innerHTML = '<div class="center">공지를 찾지 못했어요</div>'; return; }
    view.innerHTML = `
      <article class="card article" style="margin-top:6px">
        <div class="inner">
          <div class="meta"><span class="pill received">${esc(item.category === 'UPDATE' ? '업데이트' : item.category === 'MAINTENANCE' ? '점검' : '안내')}</span><span>${esc(dateLabel(item.publishedAt))}</span></div>
          <h1>${esc(item.title)}</h1>
          ${item.summary ? `<p style="margin:0;font-size:13.5px;color:#54658A;line-height:1.7">${esc(item.summary)}</p>` : ''}
          <div class="body">${esc(item.body || item.summary)}</div>
          ${item.versionName ? `<p class="hint" style="margin-top:14px">앱 버전 v${esc(item.versionName)}</p>` : ''}
        </div>
      </article>
      <div class="card card-pad" style="margin-top:12px;font-size:12.5px;color:#5C6C86;line-height:1.7">
        안드로이드 앱은 <a href="${esc(CFG.androiddownloadUrl || '#')}" target="_blank" rel="noopener" style="color:#1B5BDF;font-weight:700">다운로드 페이지</a>에서 받으실 수 있어요.
      </div>`;
  }

  /* --------------------------------------------------------------- 건의함 */
  function renderBoard() {
    const items = S.data.suggestions || [];
    const counts = { RECEIVED: 0, IN_REVIEW: 0, ANSWERED: 0 };
    items.forEach((item) => { counts[item.status] = (counts[item.status] || 0) + 1; });
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M4 5h16v11H9l-5 4z"/></svg></span>
        <span class="t"><h2>${S.isAdmin ? '처리함' : '내 건의'}</h2><p>${S.isAdmin ? '조합원이 남긴 모든 건의' : '내가 남긴 건의와 답변'}</p></span>
        <a class="more" href="#/write">건의하기</a>
      </div>
      <div class="stat-row">
        <div class="stat"><b>${counts.RECEIVED || 0}</b><small>접수</small></div>
        <div class="stat"><b>${counts.IN_REVIEW || 0}</b><small>검토 중</small></div>
        <div class="stat"><b>${counts.ANSWERED || 0}</b><small>답변 완료</small></div>
      </div>
      <div class="card list-card">
        ${items.length ? items.map((item) => suggestionRow(item)).join('') : '<div class="empty-note">아직 남긴 건의가 없어요</div>'}
      </div>`;
  }

  function renderWrite() {
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M4 20h4L19 9a2.5 2.5 0 0 0-3.5-3.5L4.5 16.5z"/></svg></span>
        <span class="t"><h2>건의 남기기</h2><p>보내신 건의는 노조 회의 안건으로 검토됩니다</p></span>
      </div>
      <div class="card card-pad">
        <div class="field">
          <label>이야기 주제</label>
          <div id="topics" style="display:flex;flex-wrap:wrap;gap:7px">
            ${RECIPIENTS.filter((r) => r.code !== 'CHAIR').map((r) => `<button class="chip" data-topic="${r.code}">${r.emoji} ${r.label}</button>`).join('')}
          </div>
        </div>
        <div class="field">
          <label for="writeTitle">한 줄 요약</label>
          <input id="writeTitle" maxlength="60" placeholder="개선이 필요한 점을 한 줄로">
          <p class="hint"><span id="titleCount">0</span> / 60자</p>
        </div>
        <div class="field">
          <label for="writeBody">자세한 내용</label>
          <textarea id="writeBody" maxlength="1500" placeholder="상황과 원하는 조치를 적어 주세요"></textarea>
          <p class="hint"><span id="bodyCount">0</span> / 1500자</p>
        </div>
        <div class="notice-soft">
          작성자 이름과 호차는 <b>어디에도 저장되지 않아요.</b> 목록에는 「익명 조합원」으로만 보이고, 내가 쓴 글은 이 계정으로 로그인하면 언제든 다시 열 수 있습니다.
        </div>
        <div class="form-error" id="writeError"></div>
        <div style="margin-top:14px"><button class="btn" id="btnSubmit">건의 등록하기</button></div>
      </div>`;

    let topic = '';
    $('#topics').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-topic]');
      if (!button) return;
      topic = button.dataset.topic;
      $('#topics').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === button));
    });
    $('#writeTitle').addEventListener('input', (event) => { $('#titleCount').textContent = event.target.value.length; });
    $('#writeBody').addEventListener('input', (event) => { $('#bodyCount').textContent = event.target.value.length; });

    $('#btnSubmit').addEventListener('click', async () => {
      const title = $('#writeTitle').value.trim();
      const body = $('#writeBody').value.trim();
      const error = $('#writeError');
      error.textContent = '';
      if (!topic) { error.textContent = '이야기 주제를 골라 주세요.'; return; }
      if (!title) { error.textContent = '한 줄 요약을 적어 주세요.'; return; }
      if (!body) { error.textContent = '자세한 내용을 적어 주세요.'; return; }
      const button = $('#btnSubmit');
      button.disabled = true; button.textContent = '등록하는 중…';
      try {
        await createSuggestion(topic, title, body);
        toast('건의를 접수했어요.');
        go('#/board');
      } catch (error2) {
        console.error('건의 등록 실패', error2);
        $('#writeError').textContent = '등록하지 못했어요. 잠시 뒤 다시 시도해 주세요.';
      } finally {
        button.disabled = false; button.textContent = '건의 등록하기';
      }
    });
  }

  async function createSuggestion(topic, title, body) {
    const ref = db.collection('suggestions').doc();
    const now = firebase.firestore.FieldValue.serverTimestamp();
    await ref.set({
      authorUid: S.uid,
      authorName: '',
      authorVehicle: -1,
      anonymous: true,
      recipient: topic,
      title: title,
      status: 'RECEIVED',
      adminAnswer: null,
      replyBy: '',
      createdAt: now,
      updatedAt: now,
      revision: 1,
      demo: false,
      // history 배열 안에는 serverTimestamp() 를 넣을 수 없다(Firestore 제한) — 그 자리 시각으로 남긴다.
      history: [{ action: 'CREATED', actorName: '익명 조합원', at: firebase.firestore.Timestamp.now() }]
    });
    await ref.collection('private').doc('content').set({
      body: body,
      authorUid: S.uid,
      revision: 1,
      updatedAt: now
    });
    await loadSuggestions();
  }

  async function renderSuggestion(id) {
    if (!id) { go('#/board'); return; }
    view.innerHTML = spinner();
    let head;
    try {
      const snap = await db.collection('suggestions').doc(id).get();
      if (!snap.exists) throw new Error('not found');
      head = Object.assign({ id: snap.id }, snap.data());
    } catch (error) {
      view.innerHTML = '<div class="center">건의를 찾을 수 없어요</div>';
      return;
    }
    let content = null;
    try {
      const snap = await db.collection('suggestions').doc(id).collection('private').doc('content').get();
      content = snap.exists ? snap.data() : null;
    } catch (error) {
      content = null;
    }
    const status = STATUS[head.status] || STATUS.RECEIVED;
    const recipient = RECIPIENTS.find((r) => r.code === head.recipient);
    const mine = head.authorUid === S.uid;

    view.innerHTML = `
      <div class="card card-pad" style="margin-top:6px">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <span class="pill ${status.cls}">${status.label}</span>
          <span class="pill mine">${esc(recipient ? recipient.emoji + ' ' + recipient.label : '건의')}</span>
          ${mine ? '<span class="pill mine">내 글</span>' : ''}
        </div>
        <h1 style="margin:10px 0 6px;font-size:20px;line-height:1.36;letter-spacing:-.04em;font-weight:800">${esc(head.title)}</h1>
        <p class="hint">익명 조합원 · ${esc(dateLabel(head.createdAt))}</p>
        <div class="body" style="margin-top:12px;font-size:14.5px;line-height:1.85;color:#22304A;white-space:pre-wrap">${content ? esc(content.body) : '<span style="color:#8994A8">내용은 작성자 본인과 관리자만 볼 수 있어요.</span>'}</div>

        ${head.adminAnswer ? `
          <div class="answer">
            <div class="who">사무국 답변 · ${esc(head.replyBy || '노동조합')}</div>
            <div class="what">${esc(head.adminAnswer)}</div>
          </div>` : `
          <div class="answer" style="background:rgba(255,255,255,.72)">
            <div class="who" style="color:#7C8CA6">답변 준비 중</div>
            <div class="what" style="color:#5C6C86">담당 관리자가 확인하면 여기에 답변이 도착해요.</div>
          </div>`}

        ${Array.isArray(head.history) && head.history.length ? `
          <div class="history">
            ${head.history.slice().reverse().map((entry) => `<div>· ${esc(historyLabel(entry.action))} · ${esc(entry.actorName || '익명 조합원')} · ${esc(dateLabel(entry.at))}</div>`).join('')}
          </div>` : ''}
      </div>
      ${mine && head.status !== 'ANSWERED' ? '<div style="margin-top:12px"><button class="btn danger" id="btnDelete">건의 삭제</button></div>' : ''}
      <div style="height:10px"></div>`;

    const del = $('#btnDelete');
    if (del) {
      let armed = false;
      del.addEventListener('click', async () => {
        if (!armed) { armed = true; del.textContent = '한 번 더 누르면 삭제됩니다'; setTimeout(() => { armed = false; del.textContent = '건의 삭제'; }, 3000); return; }
        del.disabled = true;
        try {
          await db.collection('suggestions').doc(id).collection('private').doc('content').delete().catch(() => {});
          await db.collection('suggestions').doc(id).delete();
          await loadSuggestions();
          toast('건의를 삭제했어요.');
          go('#/board');
        } catch (error) {
          toast('삭제하지 못했어요.');
          del.disabled = false;
        }
      });
    }
  }

  function historyLabel(action) {
    return ({ CREATED: '건의 접수', CONTENT_UPDATED: '본문 수정', STATUS_CHANGED: '처리 상태 변경', ANSWER_UPDATED: '답변 등록' })[action] || action;
  }

  /* --------------------------------------------------------------- 관리자 처리함 */
  function renderAdmin() {
    const all = S.data.suggestions || [];
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3"/></svg></span>
        <span class="t"><h2>관리자 처리함</h2><p>${esc(S.name)} · 전체 ${all.length}건</p></span>
      </div>
      <div class="card list-card">
        ${all.length ? all.map((item) => suggestionRow(item)).join('') : '<div class="empty-note">접수된 건의가 없어요</div>'}
      </div>
      <div class="card card-pad" style="margin-top:12px;font-size:12px;color:#5C6C86;line-height:1.75">
        답변 작성·상태 변경·PDF 인쇄는 <b>안드로이드 앱</b>의 관리자 처리함에서 하실 수 있어요.
      </div>`;
  }

  /* --------------------------------------------------------------- 급여 계산기 */
  function renderPayroll() {
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.2"/><path d="M8.4 9.2h7.2M8.4 12h7.2M12 12v5.2m-2.2 0h4.4"/></svg></span>
        <span class="t"><h2>급여 계산기</h2><p>2026년 확정 기준 · 안드로이드 앱과 같은 계산기</p></span>
      </div>
      ${S.isAdmin ? `<div class="pw-target-bar" id="pwTargetBar">${adminTargetBadge()}
        <button class="ps-pick" id="pwTargetPick" type="button" aria-label="조회 대상 조합원 고르기">
          <span>${esc(PS.member ? PS.member.name : '조합원 고르기')}</span><span class="caret">▾</span>
        </button>
      </div>` : ''}
      <div class="payroll-wrap">
        <iframe id="payrollFrame" src="payroll_calculator_2026.html" title="2026 급여 계산기" loading="lazy"></iframe>
      </div>
      <div class="payroll-note">
        <span>인쇄·PDF 저장이 안 되면 <a href="payroll_calculator_2026.html" target="_blank" rel="noopener" style="color:#12489A;font-weight:700">계산기를 새 창으로 열기</a>를 눌러 주세요.</span>
      </div>`;
    // vNext-1 — 관리자 조회 대상 칩·배지(계산기 바 위) + 같은 고르기 시트
    const targetPick = $('#pwTargetPick');
    if (targetPick) targetPick.addEventListener('click', openAdminMemberPicker);
    const targetBack = $('#psBackToMe');
    if (targetBack) targetBack.addEventListener('click', backToMe);
    // v1.4.6 — 안드로이드 v3.53 과 같은 「내 근무표 불러오기」를 계산기 안에 붙인다.
    // v1.5.0 — 그 **앞에** 안드로이드 보조 스크립트(성명·사번·년차·처우개선비·경고 배너)를 넣는다.
    wirePayrollSchedule();
  }

  /* ------------------------------------------- 급여 계산기 · 보조 스크립트 (v1.5.0)
     광준님 지시(2026-12-12): *"아이폰 웹앱에는 이 스크립트가 빠져 있어 처우개선비가 기본 7만 원에
     머물고 1년/2년 표기·경고 배너가 없는 상태"* — 안드로이드 앱이 계산기에 넣는 네 스크립트를
     웹앱에도 **똑같이** 넣는다.
     · 파일은 안드로이드 Kotlin 원본에서 그대로 만든 `payroll_profile_assist.js` 하나다
       (`asan-union-box/scripts/build_payroll_profile_assist.py`).
     · 넣는 차례도 안드로이드 onPageFinished 와 같다 — 보조 스크립트가 **먼저**, 그 뒤에
       「내 근무표 불러오기」가 성명 칸을 본인 이름으로 잠근다. */
  function attachPayrollProfile(frame, done) {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc) { done(); return; }
    if (win.__pwProfileAssist) { done(); return; }
    const script = doc.createElement('script');
    script.src = 'payroll_profile_assist.js';
    // 보조 스크립트가 못 와도 계산기·근무표 연동은 그대로 쓴다(예전 판과 같은 화면).
    script.onload = () => done();
    script.onerror = () => done();
    doc.head.appendChild(script);
  }

  /* ------------------------------------------------- 급여 계산기 · 내 근무표 연동 (v1.4.6)
     광준님 지시(2026-12-11): *"급여계산기에는 값을 저장할 필요가 없지 … 들어갔을 때 들어가서 확인
     버튼을 하나 만들자고 … 그거를 눌렀을 때 쫘라락 개인 근무표가 연동이 돼서 계산하게."*
     *"개인근무표가 변경이 되면 그것도 바로바로 반영될 수 있도록 연결해 놓고."*
     · 계산기(iframe)는 안드로이드 앱과 **같은 파일**(`payroll_schedule_assist.js`)을 쓴다.
     · 단추를 눌렀을 때만 서버에서 읽는다(source:'server') — 진입할 때 채우지 않는다.
     · 일반 조합원은 본인 이름으로 잠기고, 관리자만 다른 조합원을 골라 불러온다. */
  function wirePayrollSchedule() {
    const frame = document.getElementById('payrollFrame');
    if (!frame) return;
    const schedule = () => { try { attachPayrollSchedule(frame); } catch (error) { /* 계산기는 그대로 */ } };
    // v1.5.1 — 4대보험 저장·불러오기(안드로이드 v3.57 과 같은 파일).
    const deductions = () => { try { attachPayrollDeductions(frame); } catch (error) { /* 계산기는 그대로 */ } };
    // v1.5.1 — 「내 지난 명세서 저장·불러오기」. 아이폰에는 앱의 별도 페이지가 없어 카드가 목록까지 그린다.
    const shelf = () => { try { attachPayrollSlipShelf(frame); } catch (error) { /* 계산기는 그대로 */ } };
    const attach = () => {
      // vNext-1 — 빈 문서(about:blank)에 먼저 붙으면 스크립트가 그 창에만 실려 실제 계산기 문서엔 안 붙는다
      //   (해시로 급여 탭에 들어올 때 `#pwFirstName`·보조 스크립트가 빠지던 기존 타이밍 결함).
      //   실제 계산기 문서(payroll_calculator_2026.html)가 준비됐을 때만 붙인다.
      try {
        const doc = frame.contentDocument;
        if (!doc || doc.URL === 'about:blank' || !doc.body) return;
      } catch (error) { return; }
      // v1.5.0 — 보조 스크립트를 먼저 넣고, 끝나면(못 와도) 근무표 연동을 붙인다.
      // v1.5.1 — 그 뒤에 4대보험 단추를 붙인다(개인 공제 칸은 서로 겹치지 않는다).
      const both = () => { schedule(); deductions(); shelf(); };
      try { attachPayrollProfile(frame, both); } catch (error) { both(); }
    };
    if (frame.contentDocument && frame.contentDocument.readyState === 'complete') attach();
    frame.addEventListener('load', attach);
  }

  function attachPayrollSchedule(frame) {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc) return;
    const boot = () => {
      if (!win.__pwScheduleAssist) return;
      win.__pwScheduleHost = {
        load: (ym, name) => { loadPayrollSchedule(win, ym, name); },
        months: () => { loadPayrollMonths(win); }
      };
      win.__pwScheduleAssist.install({
        name: S.name,
        admin: S.isAdmin,
        available: true,
        bridge: '__pwScheduleHost'
      });
      // vNext-1 — 관리자가 고른 대상이 있으면 이름 칸·상태 줄만 맞춘다(시간 값은 버튼을 눌러야).
      const target = adminTarget();
      if (target) {
        win.__pwScheduleAssist.reset();
        win.__pwScheduleAssist.setName(target.name);
      }
    };
    if (win.__pwScheduleAssist) { boot(); return; }
    const script = doc.createElement('script');
    script.src = 'payroll_schedule_assist.js';
    script.onload = boot;
    doc.head.appendChild(script);
  }

  /* ---------------------------------------- 급여 계산기 · 4대보험 저장·불러오기 (v1.5.1)
     광준님 지시(2026-12-12): *"국민연금 4대보험 공제 있잖아 … 그 4개 보험을 … 입력을 한 다음에 저장할
     수 있게, 옆에 자기 계정에. … 다음에 계산할 때 불러오기 해버리면 또 명세서 보고 안 적어도 그거
     금액 그대로 세금에 공제 액수에 4대보험에 넣으면 되잖아."*
     · 계산기(iframe)는 안드로이드 앱과 **같은 파일**(`payroll_deduction_assist.js`)을 쓴다.
     · 저장 곳은 본인 계정 한 곳 — `members/{uid}/payroll_deductions/insurance`(규칙이 본인만 연다).
     · 단추를 눌렀을 때만 서버를 읽고 쓴다. 로그인 전에는 화면이 이 기기에 저장한다. */
  function attachPayrollDeductions(frame) {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc) return;
    const boot = () => {
      if (!win.PayrollDeductions) return;
      win.__pwDeductionHost = {
        save: (payload) => {
          let values = {};
          try { values = JSON.parse(payload || '{}'); } catch (error) { values = {}; }
          savePayrollDeduction(win, values);
        },
        load: () => { loadPayrollDeduction(win); }
      };
      win.PayrollDeductions.install({
        name: S.name,
        admin: S.isAdmin,
        available: true,
        signedIn: !!S.uid,
        bridge: '__pwDeductionHost'
      });
      // vNext-1 — 대상 이름·읽기 전용(타인 조회면 저장 잠금)을 맞춘다.
      const target = adminTarget();
      win.PayrollDeductions.setTarget(target ? target.name : S.name, adminTargetIsOther());
    };
    if (win.PayrollDeductions) { boot(); return; }
    const script = doc.createElement('script');
    script.src = 'payroll_deduction_assist.js';
    script.onload = boot;
    doc.head.appendChild(script);
  }

  function dedFail(win, reason) {
    if (win.PayrollDeductions) win.PayrollDeductions.apply({ ok: false, reason: reason });
  }

  /** 네 금액을 본인 계정에 담는다 — 규칙이 보는 모양 그대로(정수·ownerUid·서버 시각). */
  async function savePayrollDeduction(win, payload) {
    const values = {
      pension: Math.round(Number(payload.pension) || 0),
      health: Math.round(Number(payload.health) || 0),
      care: Math.round(Number(payload.care) || 0),
      employment: Math.round(Number(payload.employment) || 0)
    };
    if (!S.uid) {
      win.PayrollDeductions.saved({ ok: false, reason: 'unavailable' });
      return;
    }
    // vNext-1 — 저장은 언제나 본인 계정(S.uid)으로만. 타인 조회 중이면 여기서도 막는다(이중 가드).
    if (adminTargetIsOther()) {
      win.PayrollDeductions.saved({ ok: false, message: '본인 계정에만 저장됩니다.' });
      return;
    }
    const total = values.pension + values.health + values.care + values.employment;
    if (!total) {
      win.PayrollDeductions.saved({ ok: false, reason: 'empty', message: '국민연금·건강보험·장기요양·고용보험 금액을 먼저 넣어 주세요.' });
      return;
    }
    try {
      await db.doc('members/' + S.uid + '/payroll_deductions/insurance').set({
        pension: values.pension,
        health: values.health,
        care: values.care,
        employment: values.employment,
        ownerUid: S.uid,
        savedAt: firebase.firestore.FieldValue.serverTimestamp(),
        updatedAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      win.PayrollDeductions.saved({ ok: true, savedAt: Date.now(), values: values });
    } catch (error) {
      const code = (error && error.code) || '';
      const reason = code === 'permission-denied' ? 'forbidden'
        : (code === 'unavailable' || code === 'deadline-exceeded') ? 'offline' : 'failed';
      win.PayrollDeductions.saved({ ok: false, reason: reason });
    }
  }

  /** 서버에서만 읽는다 — 저장해 둔 금액이 다음에 바로 온다. */
  async function loadPayrollDeduction(win) {
    if (!S.uid) { dedFail(win, 'unavailable'); return; }
    const target = adminTarget();
    if (target && target.pending) { dedFail(win, 'pending'); return; }
    const targetUid = (target && target.uid) ? target.uid : S.uid;
    let snap;
    try {
      snap = await db.doc('members/' + targetUid + '/payroll_deductions/insurance').get({ source: 'server' });
    } catch (error) {
      const code = (error && error.code) || '';
      const reason = code === 'permission-denied' ? 'forbidden'
        : (code === 'unavailable' || code === 'deadline-exceeded') ? 'offline' : 'failed';
      dedFail(win, reason);
      return;
    }
    if (!snap.exists) { dedFail(win, 'missing'); return; }
    const data = snap.data() || {};
    const at = toDate(data.savedAt) || toDate(data.updatedAt);
    if (!win.PayrollDeductions) return;
    win.PayrollDeductions.apply({
      ok: true,
      pension: Number(data.pension || 0),
      health: Number(data.health || 0),
      care: Number(data.care || 0),
      employment: Number(data.employment || 0),
      savedAt: at ? at.getTime() : 0
    });
  }

  /* -------------------------------- 급여 계산기 · 내 지난 명세서 저장·불러오기 (v1.5.1)
     광준님 지시(2026-12-12): *"현재 명세서 저장을 한 번이라도 누르면 계정에 저장이 돼야 하고, 지금 누르고
     불러오기 눌러도 바로 떠야 한다."* · *"여러 번 누르면 제일 마지막에 누른 걸 최신본으로 그것만 저장해라."*
     · 안드로이드 앱과 **같은 문서**(`members/{uid}/payroll_slips/{ym}`)에 담는다 — 서로 불러올 수 있다.
     · 문서 id 가 달(`ym`)이라 여러 번 눌러도 한 건만 남고 마지막 값이 최신본이 된다(set = 덮어쓰기).
     · 저장이 끝나면 목록을 곧바로 **서버에서** 다시 읽어 세운다(기다리지 않는다). */
  function attachPayrollSlipShelf(frame) {
    const win = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!win || !doc) return;
    const boot = () => {
      if (!win.PayrollSlipShelf) return;
      win.PayrollSlipShelf.install({
        signedIn: !!S.uid,
        host: {
          save: (payload) => { savePayrollSlip(win, payload); },
          list: () => { listPayrollSlips(win); },
          open: (ym) => { openPayrollSlip(win, ym); }
        }
      });
      // vNext-1 — 대상 이름·읽기 전용(타인 조회면 저장 잠금)을 맞춘다.
      const target = adminTarget();
      win.PayrollSlipShelf.setTarget(target ? target.name : S.name, adminTargetIsOther());
    };
    if (win.PayrollSlipShelf) { boot(); return; }
    const script = doc.createElement('script');
    script.src = 'payroll_slip_shelf.js';
    script.onload = boot;
    doc.head.appendChild(script);
  }

  /** 현재 명세서를 본인 계정에 담는다 — 규칙이 보는 모양 그대로(값은 문자열 map, 시각은 서버). */
  async function savePayrollSlip(win, payloadText) {
    const say = (ok, message) => {
      if (win.PayrollSlipShelf) win.PayrollSlipShelf.saved({ ok: ok, message: message });
    };
    if (!S.uid) { say(false, '로그인하면 내 계정에 명세서를 저장할 수 있습니다.'); return; }
    // vNext-1 — 저장은 언제나 본인 계정(S.uid)으로만. 타인 조회 중이면 여기서도 막는다(이중 가드).
    if (adminTargetIsOther()) { say(false, '본인 계정에만 저장됩니다.'); return; }
    let data = null;
    try { data = JSON.parse(payloadText || '{}'); } catch (error) { data = null; }
    if (!data || !data.ym) { say(false, '저장할 값을 읽지 못했습니다.'); return; }
    const values = {};
    const source = data.values || {};
    Object.keys(source).slice(0, 40).forEach((key) => {
      values[key] = String(source[key] === null || source[key] === undefined ? '' : source[key]);
    });
    const now = firebase.firestore.FieldValue.serverTimestamp();
    try {
      await db.doc('members/' + S.uid + '/payroll_slips/' + data.ym).set({
        ym: String(data.ym),
        title: String(data.title || '').slice(0, 60),
        net: Math.round(Number(data.net) || 0),
        gross: Math.round(Number(data.gross) || 0),
        deductions: Math.round(Number(data.deductions) || 0),
        hourly: Math.round(Number(data.hourly) || 0),
        snapshot: String(data.snapshot || '').slice(0, 20000),
        values: values,
        ownerUid: S.uid,
        savedAt: now,
        updatedAt: now
      });
      const p = String(data.ym).split('-');
      say(true, (p[0] || '') + '년 ' + Number(p[1] || 0) + '월 명세서를 내 계정에 저장했습니다.');
    } catch (error) {
      const code = (error && error.code) || '';
      say(false, code === 'permission-denied'
        ? '저장 권한이 없습니다 — 다시 로그인해 주세요.'
        : (code === 'unavailable' || code === 'deadline-exceeded')
          ? '인터넷이 연결되지 않아 저장하지 못했습니다.'
          : '저장하지 못했습니다 — 잠시 뒤 다시 시도해 주세요.');
    }
  }

  /** 내가 저장한 명세서 — 서버에서 최신 월이 앞으로. */
  async function listPayrollSlips(win) {
    if (!win.PayrollSlipShelf) return;
    if (!S.uid) { win.PayrollSlipShelf.list({ ok: false, items: [] }); return; }
    const target = adminTarget();
    if (target && target.pending) {
      win.PayrollSlipShelf.list({ ok: false, items: [], notice: '미가입 조합원은 저장된 명세서 보관함이 없습니다.' });
      return;
    }
    const targetUid = (target && target.uid) ? target.uid : S.uid;
    try {
      const snap = await db.collection('members/' + targetUid + '/payroll_slips')
        .orderBy('ym', 'desc').get({ source: 'server' });
      const items = snap.docs.map((doc) => {
        const at = toDate(doc.get('savedAt')) || toDate(doc.get('updatedAt'));
        return { ym: doc.id, net: Number(doc.get('net') || 0), savedAt: at ? at.getTime() : 0 };
      });
      win.PayrollSlipShelf.list({ ok: true, items: items });
    } catch (error) {
      win.PayrollSlipShelf.list({ ok: false, items: [] });
    }
  }

  /** 그 달 명세서의 입력값을 계산기에 되살린다. */
  async function openPayrollSlip(win, ym) {
    if (!win.PayrollSlipShelf) return;
    if (!S.uid) { win.PayrollSlipShelf.status('로그인하면 지난 명세서를 볼 수 있습니다.', 'warn'); return; }
    const target = adminTarget();
    if (target && target.pending) {
      win.PayrollSlipShelf.status('미가입 조합원은 저장된 명세서 보관함이 없습니다.', 'warn');
      return;
    }
    const targetUid = (target && target.uid) ? target.uid : S.uid;
    try {
      const snap = await db.doc('members/' + targetUid + '/payroll_slips/' + ym).get({ source: 'server' });
      if (!snap.exists) {
        win.PayrollSlipShelf.status('그 달 명세서를 찾지 못했습니다 — 목록을 다시 열어 주세요.', 'warn');
        return;
      }
      win.PayrollSlipShelf.apply(String(snap.get('snapshot') || ''), ym);
    } catch (error) {
      win.PayrollSlipShelf.status('명세서를 불러오지 못했습니다 — 잠시 뒤 다시 시도해 주세요.', 'warn');
    }
  }

  function psFail(win, ym, name, reason) {
    if (win.__pwScheduleAssist) win.__pwScheduleAssist.apply({ ok: false, ym: ym, name: name, reason: reason });
  }

  /**
   * v1.4.7 — 계산기 달 칸에 **서버에 올라와 있는 달**을 알려 준다(안드로이드 v3.54 와 같은 길).
   *  ① `app_config/personal_months` 색인(작은 문서 하나)을 서버에서 읽는다.
   *  ② 못 읽으면 단체 표의 달 목록으로 물러선다(그래도 가진 달은 고를 수 있다).
   * 화면은 이 답을 기다리지 않는다 — 이번 달 앞뒤는 이미 세워 두었다가, 답이 오면 달을 늘린다.
   */
  async function loadPayrollMonths(win) {
    const keys = [];
    try {
      const snap = await db.doc('app_config/personal_months').get({ source: 'server' });
      if (snap.exists) {
        const list = snap.get('months');
        (Array.isArray(list) ? list : []).forEach((m) => keys.push(m));
      }
    } catch (error) {
      // 권한·오프라인 — 아래 단체 표 달 목록으로 물러선다.
    }
    try { scheduleMonths().forEach((m) => keys.push(m.month)); } catch (error) { /* 단체 표가 없어도 된다 */ }
    if (!win.__pwScheduleAssist) return;
    win.__pwScheduleAssist.months({ ok: keys.length > 0, months: keys });
  }

  /** 서버에서만 읽는다 — 개인 근무표가 바뀌면 다음에 누를 때 바로 새 값이 들어온다. */
  async function loadPayrollSchedule(win, ym, name) {
    const mine = String(S.name || '').replace(/\s+/g, '');
    const who = String(name || '').replace(/\s+/g, '');
    if (!who) { psFail(win, ym, name, 'unknown'); return; }
    if (!S.isAdmin && who !== mine) { psFail(win, ym, name, 'forbidden'); return; }
    const target = adminTarget();
    let uid = '';
    let pendingKey = '';
    if (who === mine) {
      uid = S.uid;
    } else if (target && adminKeyOf(target.name) === who) {
      // 관리자가 고른 대상이면 그 대상의 uid / pending key 를 우선한다(vNext-1).
      if (target.pending) pendingKey = target.key; else uid = target.uid || '';
    } else if (S.isAdmin) {
      // 성명 칸 이름이 바뀌면 — 디렉터리 색인 → name_claims → 미가입 대기함 순으로 푼다.
      const entry = findAdminEntryByName(who);
      if (entry) { if (entry.pending) pendingKey = entry.key; else uid = entry.uid || ''; }
      if (!uid && !pendingKey) {
        try {
          const claim = await db.doc('name_claims/' + who).get({ source: 'server' });
          uid = claim.exists ? String(claim.get('uid') || '') : '';
        } catch (error) {
          uid = '';
        }
      }
      if (!uid && !pendingKey) pendingKey = who;   // 미가입 대기함은 이름키로만 찾는다(관리자 권한)
    }
    if (!uid && !pendingKey) { psFail(win, ym, name, 'unknown'); return; }
    let snap;
    try {
      snap = await db.doc(pendingKey
        ? ('pending_schedules/' + pendingKey + '/months/' + ym)
        : ('members/' + uid + '/personal_schedules/' + ym)).get({ source: 'server' });
    } catch (error) {
      const code = (error && error.code) || '';
      const reason = code === 'permission-denied' ? 'forbidden'
        : (code === 'unavailable' || code === 'deadline-exceeded') ? 'offline' : 'failed';
      psFail(win, ym, name, reason);
      return;
    }
    if (!snap.exists) { psFail(win, ym, name, 'missing'); return; }
    const data = snap.data() || {};
    if (data.weightedHours === null || data.weightedHours === undefined) { psFail(win, ym, name, 'nohours'); return; }
    const ext15 = Number(data.ext15Hours || 0);
    const holiday = Number(data.holidayDayHours || 0);
    // v1.4.8 — 기타 합계(`extraHours` = 임원회의 + 사무실 요청 개인 추가)를 먼저 읽고,
    //   옛 문서는 `execHours` 로 물러선다. 배지에도 소수 시간이 그대로 간다.
    const exec = Number((data.extraHours === null || data.extraHours === undefined)
      ? (data.execHours || 0) : data.extraHours);
    const weekday = (data.weekdayExtHours === null || data.weekdayExtHours === undefined)
      ? Math.max(0, ext15 - holiday - exec) : Number(data.weekdayExtHours);
    const night05 = Number(data.night05Hours || 0);
    const night20 = Number(data.night20Hours || 0);
    if (!win.__pwScheduleAssist) return;
    win.__pwScheduleAssist.apply({
      ok: true,
      ym: ym,
      name: name,
      version: Number(data.version || 1),
      detail: [weekday, night05, 0, holiday, night20, 0, 0],
      extra: exec,
      weighted: Number(data.weightedHours),
      h1: ext15,
      h05: night05,
      h20: night20
    });
  }

  /* ------------------------------------------------------------------ 조합원 명단 */
  function renderMembers() {
    const claims = (S.data.claims || [])
      .filter((item) => item.uid && item.name && item.uid !== S.uid)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), 'ko'));
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><circle cx="9" cy="8" r="3.2"/><path d="M3.5 19c.5-3.4 2.9-5.2 5.5-5.2s5 1.8 5.5 5.2"/><path d="M16 8.2a3 3 0 0 1 0 5.6M17.5 19c-.2-1.6-.7-2.9-1.5-3.9"/></svg></span>
        <span class="t"><h2>조합원 명단</h2><p>${claims.length + 1}명 · 눌러서 1:1 톡</p></span>
      </div>
      <div class="card list-card">
        <div class="row"><span class="left"><h3>${esc(S.name)} <span class="pill mine">나</span></h3><p>${esc(S.email || '')}</p></span></div>
        ${claims.map((item) => `
          <button class="row" data-chat="${esc(item.uid)}" data-name="${esc(item.name)}">
            <span class="left"><h3>${esc(item.name)}</h3><p>1:1 톡 보내기</p></span>
            <span class="right"><span class="arrow">›</span></span>
          </button>`).join('')}
      </div>`;
    view.querySelectorAll('[data-chat]').forEach((button) => {
      button.addEventListener('click', () => openThreadWith(button.dataset.chat, button.dataset.name));
    });
  }

  /* -------------------------------------------------------------------- 1:1 톡 */
  function threadTitle(thread) {
    const names = thread.participantNames || {};
    const otherUid = (thread.participants || []).find((uid) => uid !== S.uid);
    return names[otherUid] || '조합원';
  }
  function isUnread(thread) {
    const reads = thread.reads || {};
    const myRead = toDate(reads[S.uid]);
    const last = toDate(thread.lastMessageAt);
    if (!thread.lastMessage || !last) return false;
    if (thread.lastSenderUid === S.uid) return false;
    if (!myRead) return true;
    return last.getTime() > myRead.getTime() + 1000;
  }

  /* v1.4.4 — 카톡식 「방 나가기 · 말 지우기」. 안드로이드 v3.50 과 **같은 서버 칸**을 쓴다.
     · clearedAt{내 uid} = 내가 나간 시각 — 내 화면에서만 방이 사라진다(상대 칸은 그대로).
     · hidden{내 uid}    = 내 화면에서만 지운 말 id.
     · messages.deletedForAll = 보낸 사람이 모두에게서 지운 말(본문은 서버에서 비운다). */
  const DM_DELETED_TEXT = '삭제된 메시지입니다.';
  function myClearedAt(thread) {
    const map = thread && thread.clearedAt;
    const at = map ? toDate(map[S.uid]) : null;
    return at ? at.getTime() : 0;
  }
  function myHiddenIds(thread) {
    const map = thread && thread.hidden;
    const list = map ? map[S.uid] : null;
    return Array.isArray(list) ? list.map(String) : [];
  }
  /** 내 「최근 대화」에 서는 방인가 — 나간 뒤로 새 말이 있어야 다시 선다. */
  function threadVisibleForMe(thread) {
    const cleared = myClearedAt(thread);
    if (!cleared) return true;
    const last = toDate(thread.lastMessageAt);
    return !!last && last.getTime() > cleared;
  }
  /** 내 화면에 그릴 말만 — 나간 시각 이전의 말과 내가 지운 말은 뺀다. */
  function visibleMessages(messages, thread) {
    const cleared = myClearedAt(thread);
    const hidden = myHiddenIds(thread);
    return messages.filter((message) => {
      if (hidden.indexOf(String(message.id)) >= 0) return false;
      const at = toDate(message.createdAt);
      if (cleared && at && at.getTime() <= cleared) return false;
      return true;
    });
  }

  /** 방 나가기 — 내 칸 두 개만 쓴다(규칙도 내 칸만 허용한다). */
  async function leaveThread(threadId) {
    try {
      await db.collection('dm_threads').doc(threadId).update({
        ['clearedAt.' + S.uid]: firebase.firestore.FieldValue.serverTimestamp(),
        ['hidden.' + S.uid]: []
      });
      await loadThreads();
      go('#/chat');
      toast('대화방에서 나왔어요');
    } catch (error) {
      toast('나가지 못했어요. 잠시 뒤 다시 해 주세요.');
    }
  }

  /** 내 화면에서만 지우기 — 내 숨김 목록에 말 id 만 더한다(최대 200개). */
  async function hideMessage(thread, threadId, messageId, after) {
    const next = myHiddenIds(thread).concat([String(messageId)])
      .filter((value, index, all) => all.indexOf(value) === index)
      .slice(-200);
    try {
      await db.collection('dm_threads').doc(threadId).update({ ['hidden.' + S.uid]: next });
      // 같은 화면이 바로 감추도록 내가 든 방 정보에도 적어 둔다(서버 응답을 기다리지 않는다).
      if (thread) thread.hidden = Object.assign({}, thread.hidden, { [S.uid]: next });
      if (after) after();
      toast('내 화면에서 지웠어요');
    } catch (error) {
      toast('지우지 못했어요. 잠시 뒤 다시 해 주세요.');
    }
  }

  /** 모두에게서 지우기 — 내가 보낸 말만. 본문을 비우고 deletedForAll 을 세운다. */
  async function deleteForAll(threadId, message, isLastMine) {
    try {
      const batch = db.batch();
      batch.update(db.collection('dm_threads').doc(threadId).collection('messages').doc(message.id), {
        text: '', deletedForAll: true
      });
      if (isLastMine) {
        batch.update(db.collection('dm_threads').doc(threadId), { lastMessage: DM_DELETED_TEXT });
      }
      await batch.commit();
      loadThreads();
      toast('모두에게서 지웠어요');
    } catch (error) {
      toast('지우지 못했어요. 잠시 뒤 다시 해 주세요.');
    }
  }

  /** 말 하나를 지우는 창 — 내가 보낸 말이면 「모두에게서」까지, 상대 말은 「내 화면에서만」만. */
  function openMessageMenu(threadId, thread, message, isLastMine, repaint) {
    const mine = message.senderUid === S.uid;
    openSheet(`
      <div class="grabber"></div>
      <h2>이 메시지를 지울까요?</h2>
      <div class="msg-actions">
        <button type="button" class="action-row" id="sheetDeleteMe">
          <b>내 화면에서만 삭제</b><span>내 폰에서만 사라지고 상대방 화면은 그대로예요.</span>
        </button>
        ${mine ? `<button type="button" class="action-row" id="sheetDeleteAll">
          <b>모두에게서 삭제</b><span>상대방 화면에서도 「삭제된 메시지입니다.」로 바뀝니다.</span>
        </button>` : '<p class="hint">상대가 보낸 말은 내 화면에서만 지울 수 있어요.</p>'}
      </div>
      <p class="hint">${esc(String(message.text || '').slice(0, 60))}</p>
      <div class="sheet-actions"><button type="button" class="btn ghost" id="sheetDeleteCancel">취소</button></div>`, (sheet) => {
      sheet.querySelector('#sheetDeleteCancel').addEventListener('click', closeSheet);
      sheet.querySelector('#sheetDeleteMe').addEventListener('click', () => {
        closeSheet();
        hideMessage(thread, threadId, message.id, repaint);
      });
      const all = sheet.querySelector('#sheetDeleteAll');
      if (all) {
        all.addEventListener('click', () => {
          closeSheet();
          deleteForAll(threadId, message, isLastMine);
        });
      }
    });
  }

  function renderChat(threadId) {
    if (threadId) return renderChatRoom(threadId);
    const threads = (S.data.threads || []).filter(threadVisibleForMe);
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M4 6h11v9H8l-4 4z"/><path d="M9 3h11v9h-2"/></svg></span>
        <span class="t"><h2>1:1 톡</h2><p>조합원끼리 나누는 대화</p></span>
        <a class="more" href="#/members">명단</a>
      </div>
      <div class="card list-card">
        ${threads.length ? threads.map((thread) => `
          <div class="row">
            <a class="left" href="#/chat/${esc(thread.id)}" style="display:block;color:inherit;text-decoration:none">
              <h3>${esc(threadTitle(thread))} ${isUnread(thread) ? '<span class="pill received">새 톡</span>' : ''}</h3>
              <p>${esc(thread.lastMessage || '대화를 시작해 보세요')}</p>
            </a>
            <span class="right">
              <button type="button" class="thread-menu" data-leave-thread="${esc(thread.id)}"
                      data-leave-name="${esc(threadTitle(thread))}" aria-label="방 나가기">⋮</button>
              <span class="arrow">›</span>
            </span>
          </div>`).join('') : '<div class="empty-note">아직 대화가 없어요. 조합원 명단에서 1:1 톡을 보내 보세요.</div>'}
      </div>`;

    // v1.4.4 — 최근 대화의 ⋮ → 방 나가기 확인(카톡처럼 내 화면에서만 사라진다).
    view.querySelectorAll('[data-leave-thread]').forEach((button) => {
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const id = button.dataset.leaveThread;
        const name = button.dataset.leaveName || '조합원';
        openSheet(`
          <div class="grabber"></div>
          <h2>이 대화방에서 나갈까요?</h2>
          <p>${esc(name)} 님과의 대화</p>
          <p class="hint">내 화면에서만 사라지고 상대방 화면은 그대로 남아요. 상대가 새 메시지를 보내면 다시 나타나고, 그 전 대화는 보이지 않아요.</p>
          <div class="sheet-actions">
            <button type="button" class="btn danger" id="sheetLeaveGo">나가기</button>
            <button type="button" class="btn ghost" id="sheetLeaveCancel">취소</button>
          </div>`, (sheet) => {
          sheet.querySelector('#sheetLeaveCancel').addEventListener('click', closeSheet);
          sheet.querySelector('#sheetLeaveGo').addEventListener('click', () => {
            closeSheet();
            leaveThread(id);
          });
        });
      });
    });
  }

  async function openThreadWith(uid, name) {
    if (!uid || uid === S.uid) return;
    const participants = [S.uid, uid].sort();
    const id = participants[0] + '__' + participants[1];
    // 규칙이 '방의 두 사람만 읽기'라서, 없는 방은 get 이 거절된다(그게 곧 '아직 없음'이다).
    let exists = false;
    try {
      const snap = await db.collection('dm_threads').doc(id).get();
      exists = snap.exists;
    } catch (error) {
      exists = false;
    }
    if (!exists) {
      try {
        await db.collection('dm_threads').doc(id).set({
          participants: participants,
          participantNames: { [S.uid]: S.name, [uid]: name || '조합원' },
          lastMessage: '',
          lastSenderUid: '',
          lastMessageAt: firebase.firestore.FieldValue.serverTimestamp(),
          reads: {},
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        });
        await loadThreads();
      } catch (error) {
        // 이미 있던 방이면(생성 규칙 거절) 그대로 열면 된다.
        if (error && error.code !== 'permission-denied' && error.code !== 'already-exists') {
          console.error('대화방 만들기 실패', error);
          toast('대화방을 열지 못했어요.');
          return;
        }
      }
    }
    go('#/chat/' + id);
  }

  async function renderChatRoom(threadId) {
    const known = (S.data.threads || []).find((t) => t.id === threadId);
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><circle cx="12" cy="8.2" r="3.6"/><path d="M4.8 20c.6-3.9 3.6-6 7.2-6s6.6 2.1 7.2 6"/></svg></span>
        <span class="t"><h2>${esc(known ? threadTitle(known) : '1:1 톡')}</h2><p>대화는 두 사람만 볼 수 있어요</p></span>
        <button type="button" class="chat-menu-btn" id="chatMenu" aria-label="대화방 메뉴">⋮</button>
      </div>
      <div class="chat-room" id="chatRoom"><div class="center"><div class="spinner"></div></div></div>
      <p class="hint chat-hint">말풍선을 길게 누르면 지울 수 있어요</p>
      <div class="chat-input">
        <input id="chatText" placeholder="메시지를 적어 주세요" maxlength="1000" enterkeyhint="send">
        <button id="chatSend" aria-label="보내기"><svg viewBox="0 0 24 24"><path d="M4 12 20 5l-6 15-3-6z"/></svg></button>
      </div>`;

    if (S.unsubMessages) { try { S.unsubMessages(); } catch (e) {} S.unsubMessages = null; }

    let thread = known;
    const room = $('#chatRoom');
    const title = view.querySelector('.sec-head h2');
    let lastShown = [];

    /* v1.4.4 — 말풍선 길게 누르기(터치·마우스 모두) → 「내 화면에서만 삭제」·「모두에게서 삭제」. */
    const bindBubbles = () => {
      room.querySelectorAll('[data-msg-id]').forEach((node) => {
        let timer = null;
        const longPress = () => {
          const id = node.dataset.msgId;
          const message = lastShown.find((item) => String(item.id) === String(id));
          if (!message || message.deletedForAll) return;
          openMessageMenu(threadId, thread, message, isLastMine(message), paint);
        };
        const start = () => { clearTimeout(timer); timer = setTimeout(longPress, 480); };
        const stop = () => { clearTimeout(timer); };
        node.addEventListener('pointerdown', start);
        node.addEventListener('pointerup', stop);
        node.addEventListener('pointerleave', stop);
        node.addEventListener('pointercancel', stop);
        node.addEventListener('contextmenu', (event) => { event.preventDefault(); longPress(); });
      });
    };

    const messagesRef = db.collection('dm_threads').doc(threadId).collection('messages');
    let lastAll = [];
    /* 화면 다시 그리기 — 내가 지운 말을 서버 응답을 기다리지 않고 바로 감춘다. */
    const paint = () => {
      const messages = visibleMessages(lastAll, thread);
      lastShown = messages;
      if (!messages.length) {
        room.innerHTML = '<div class="empty-note">첫 인사를 건네 보세요.</div>';
        return;
      }
      room.innerHTML = messages.map((message) => {
        const mine = message.senderUid === S.uid;
        const body = message.deletedForAll ? DM_DELETED_TEXT : (message.text || '');
        const note = message.deletedForAll ? ' note' : '';
        return `<div class="bubble ${mine ? 'me' : 'you'}${note}" data-msg-id="${esc(message.id)}">${esc(body)}<time>${esc(clockLabel(message.createdAt))}</time></div>`;
      }).join('');
      bindBubbles();
      window.scrollTo(0, document.body.scrollHeight);
    };
    const unsubscribe = messagesRef
      .orderBy('createdAt', 'desc').limit(60)
      .onSnapshot((snap) => {
        lastAll = snap.docs.map((doc) => Object.assign({ id: doc.id }, doc.data())).reverse();
        paint();
      });
    S.unsubMessages = unsubscribe;

    /** 방의 마지막 말이 내 말인가 — 내가 지운 말이 미리보기에 남지 않게. */
    const isLastMine = (message) => {
      const last = lastShown.length ? lastShown[lastShown.length - 1] : null;
      return !!last && String(last.id) === String(message.id) && message.senderUid === S.uid;
    };

    /* v1.4.4 — 머리 ⋮ → 방 나가기. */
    const menu = $('#chatMenu');
    if (menu) {
      menu.addEventListener('click', () => {
        const name = thread ? threadTitle(thread) : '조합원';
        openSheet(`
          <div class="grabber"></div>
          <h2>대화방 메뉴</h2>
          <p class="hint">내 화면에서만 사라져요. 상대방 화면은 그대로 남습니다.</p>
          <div class="sheet-actions">
            <button type="button" class="btn danger" id="sheetLeaveGo">방 나가기</button>
            <button type="button" class="btn ghost" id="sheetLeaveCancel">닫기</button>
          </div>`, (sheet) => {
          sheet.querySelector('#sheetLeaveCancel').addEventListener('click', closeSheet);
          sheet.querySelector('#sheetLeaveGo').addEventListener('click', () => {
            closeSheet();
            leaveThread(threadId);
          });
        });
      });
    }

    try {
      await db.collection('dm_threads').doc(threadId).update(new firebase.firestore.FieldPath('reads', S.uid), firebase.firestore.FieldValue.serverTimestamp());
    } catch (error) {}
    if (!thread) {
      try {
        const snap = await db.collection('dm_threads').doc(threadId).get();
        if (snap.exists) {
          thread = Object.assign({ id: snap.id }, snap.data());
          if (title) title.textContent = threadTitle(thread);
          /* v1.4.4 — 내 칸(나간 시각·숨김)을 뒤늦게 받았으니 그 기준으로 다시 그린다. */
          paint();
        }
      } catch (error) {}
    } else if (title) {
      title.textContent = threadTitle(thread);
    }

    const input = $('#chatText');
    const send = async () => {
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      try {
        const batch = db.batch();
        const now = firebase.firestore.FieldValue.serverTimestamp();
        const messageRef = db.collection('dm_threads').doc(threadId).collection('messages').doc();
        batch.set(messageRef, { senderUid: S.uid, senderName: S.name, text: text, createdAt: now });
        const threadRef = db.collection('dm_threads').doc(threadId);
        batch.set(threadRef, {
          lastMessage: text,
          lastSenderUid: S.uid,
          lastMessageAt: now,
          reads: { [S.uid]: now }
        }, { merge: true });
        await batch.commit();
        loadThreads();
      } catch (error) {
        toast('메시지를 보내지 못했어요.');
        input.value = text;
      }
    };
    $('#chatSend').addEventListener('click', send);
    input.addEventListener('keydown', (event) => { if (event.key === 'Enter') { event.preventDefault(); send(); } });
  }

  /* ------------------------------------------------------------- 조합 규정·안내 */
  function renderGuides() {
    const guides = S.data.guides || [];
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><path d="M5 4h11l3 3v13H5z"/><path d="M9 8h7M9 12h7M9 16h4"/></svg></span>
        <span class="t"><h2>조합 규정·안내</h2><p>관리자가 직접 고치는 조합 안내</p></span>
      </div>
      ${guides.length ? guides.map((item) => `
        <div class="guide-item">
          <h3>${esc(item.title)}</h3>
          <p>${esc(item.body)}</p>
        </div>`).join('') : '<div class="card card-pad empty-note">아직 올라온 안내가 없어요</div>'}
      <div style="height:10px"></div>`;
  }

  /* ------------------------------------------------------------------ 내 정보 */
  function renderAccount() {
    const installed = isStandalone();
    view.innerHTML = `
      <div class="sec-head" style="margin-top:6px">
        <span class="badge"><svg viewBox="0 0 24 24"><circle cx="12" cy="8.2" r="3.6"/><path d="M4.8 20c.6-3.9 3.6-6 7.2-6s6.6 2.1 7.2 6"/></svg></span>
        <span class="t"><h2>내 정보</h2><p>${esc(S.name)} · ${S.isAdmin ? '관리자' : '조합원'}</p></span>
      </div>
      <div class="card card-pad">
        <div class="account-row"><span>이름</span><b>${esc(S.name)}</b></div>
        <div class="account-row"><span>역할</span><b>${S.isAdmin ? '관리자' : '조합원'}</b></div>
        <div class="account-row"><span>이메일</span><b>${esc(S.email && !/@asan-web\.test$/i.test(S.email) ? S.email : '이름 인증 계정')}</b></div>
        <div class="account-row"><span>이름 잠금</span><b>🔒 잠김 · 변경 불가</b></div>
        <div class="account-row"><span>설치 상태</span><b>${installed ? '홈 화면 앱으로 실행 중' : (isKakaoTalk() ? '카카오톡에서 열림' : '브라우저에서 열림')}</b></div>
        <div class="account-row"><span>버전</span><b>v${esc(CFG.version || '1.0')} (웹앱)</b></div>
      </div>

      <div class="card card-pad" style="margin-top:12px">
        <div style="font-size:14px;font-weight:750;letter-spacing:-.03em">조합원과 함께 쓰기</div>
        <p class="hint" style="margin:6px 0 12px">링크 하나만 카카오톡으로 보내면 바로 들어와요. 홈 화면 아이콘으로 쓰고 싶을 때만 「홈 화면에 추가하는 방법」을 보세요.</p>
        <button class="btn" id="btnShare2">카카오톡·메시지로 링크 보내기</button>
        <button class="btn ghost" id="btnCopy" style="margin-top:8px">설치 주소 복사</button>
        <button class="btn ghost" id="btnInstallHelp" style="margin-top:8px">홈 화면에 추가하는 방법</button>
      </div>

      <div class="card card-pad" style="margin-top:12px">
        <div style="font-size:14px;font-weight:750;letter-spacing:-.03em">안드로이드 앱</div>
        <p class="hint" style="margin:6px 0 12px">안드로이드 폰은 설치 파일(APK)로 받으시는 게 더 편해요.</p>
        <a class="btn ghost" href="${esc(CFG.androiddownloadUrl)}" target="_blank" rel="noopener">안드로이드 설치 안내 열기</a>
      </div>

      ${S.isAdmin ? '<a class="btn ghost" href="#/admin" style="margin-top:12px">관리자 처리함 열기</a>' : ''}
      <button class="btn danger" id="btnLogout" style="margin-top:12px">로그아웃</button>
      <p class="hint" style="text-align:center;margin-top:14px">다시 들어오려면 카카오톡 또는 이메일로 로그인해 주세요.</p>`;

    const share = () => shareApp();
    $('#btnShare2').addEventListener('click', share);
    $('#btnInstallHelp').addEventListener('click', openInstallHelp);
    $('#btnCopy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(CFG.shareUrl); toast('설치 주소를 복사했어요.'); }
      catch (error) { toast(CFG.shareUrl, 4000); }
    });
    $('#btnLogout').addEventListener('click', () => {
      openSheet(`
        <div class="grabber"></div>
        <h2>이 기기의 잠금을 풀까요?</h2>
        <p>${esc(S.name)}님으로 잠근 이 기기를 풀고 나갑니다. 다시 들어오려면 이름을 적어 주세요.</p>
        <div class="sheet-actions">
          <button class="btn ghost" data-cancel>그대로 두기</button>
          <button class="btn danger" data-confirm>잠금 풀고 나가기</button>
        </div>`, (sheet) => {
        sheet.querySelector('[data-cancel]').addEventListener('click', closeSheet);
        sheet.querySelector('[data-confirm]').addEventListener('click', async () => {
          closeSheet();
          if (S.unsubMessages) { try { S.unsubMessages(); } catch (e) {} }
          if (presenceTimer) clearInterval(presenceTimer);
          if (presenceRefreshTimer) clearInterval(presenceRefreshTimer);
          if (S.uid) db.collection('presence').doc(S.uid).set({ online: false, lastSeenAt: firebase.firestore.FieldValue.serverTimestamp() }).catch(() => {});
          if (S.uid) logAccess('logout');
          clearLock();                       /* 먼저 지운다 — 자동 로그인이 되살리지 않게 */
          S.uid = null; S.ready = false; S.data = {};
          S.boardMode = 'group'; PS.mode = 'group';
          S.adminMember = null; S.adminMemberPickerOpen = false; resetAdminDirectory();
          await auth.signOut().catch(() => {});
          await wipeLocalData();             /* 공용 기기 — 남의 근무표가 기기에 남지 않게 */
          location.reload();
        });
      });
    });
  }

  /* ------------------------------------------------------------------ 시트·토스트 */
  function openSheet(html, after) {
    const wrap = $('#sheetWrap');
    const sheet = $('#sheet');
    sheet.innerHTML = html;
    wrap.hidden = false;
    $('#sheetBackdrop').onclick = closeSheet;
    if (after) after(sheet);
  }
  function closeSheet() { $('#sheetWrap').hidden = true; $('#sheet').innerHTML = ''; S.adminMemberPickerOpen = false; }

  /* --------------------------------------------------------------- 확대 보기 */
  const zoom = {
    stage: null, img: null,
    state: { scale: 1, min: 1, max: 6, x: 0, y: 0 },
    items: [], index: 0, label: '',
    /* v1.1 — 표 전용 상태. 종류(근무표/배차표)는 탭으로만 바꾸고,
       그 안에서 좌우로 밀면 그 종류의 달(2026년 12월 ↔ 2027년 1월)을 넘긴다. */
    board: null,
    photo: null,
    schedule: null,        // 개인 근무표 크게 보기 — 이때만 저장 버튼이 보인다
    ps: null,              // v1.4.2 — 개인 근무표 달 넘기기 {months, index, cache, token}
    srcCache: new Map()
  };

  function initZoom() {
    zoom.stage = $('#zoomStage');
    zoom.img = $('#zoomImg');
    const stage = zoom.stage;

    stage.addEventListener('touchstart', (event) => {
      if (event.touches.length === 2) {
        zoom.state.startDist = distance(event.touches[0], event.touches[1]);
        zoom.state.startScale = zoom.state.scale;
        const mid = midpoint(event.touches[0], event.touches[1]);
        zoom.state.startX = zoom.state.x;
        zoom.state.startY = zoom.state.y;
        zoom.state.startPX = mid.x;
        zoom.state.startPY = mid.y;
      } else if (event.touches.length === 1) {
        zoom.state.startX = zoom.state.x;
        zoom.state.startY = zoom.state.y;
        zoom.state.startPX = event.touches[0].clientX;
        zoom.state.startPY = event.touches[0].clientY;
        zoom.state.startDist = 0;
      }
    }, { passive: true });

    stage.addEventListener('touchmove', (event) => {
      event.preventDefault();
      if (event.touches.length === 2) {
        const dist = distance(event.touches[0], event.touches[1]);
        if (zoom.state.startDist > 0) {
          const next = Math.min(zoom.state.max, Math.max(zoom.state.min, zoom.state.startScale * (dist / zoom.state.startDist)));
          zoom.state.scale = next;
          clampPan();
          applyZoom();
        }
      } else if (event.touches.length === 1 && zoom.state.scale > 1) {
        zoom.state.x = zoom.state.startX + (event.touches[0].clientX - zoom.state.startPX);
        zoom.state.y = zoom.state.startY + (event.touches[0].clientY - zoom.state.startPY);
        clampPan();
        applyZoom();
      }
    }, { passive: false });

    let lastTap = 0;
    stage.addEventListener('touchend', (event) => {
      const now = Date.now();
      const touch = event.changedTouches && event.changedTouches[0];
      // 표는 1배율에서 좌우로 밀면 그 종류의 앞/뒤 달로 넘어간다(두 손가락 확대 중에는 넘기지 않는다).
      if ((zoom.board || zoom.ps) && touch && zoom.state.scale <= 1.02 && zoom.state.startDist === 0) {
        const dx = touch.clientX - zoom.state.startPX;
        const dy = touch.clientY - zoom.state.startPY;
        if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.3) {
          lastTap = 0;
          if (zoom.board) boardStep(dx < 0 ? 1 : -1);
          else psStep(dx < 0 ? 1 : -1);
          return;
        }
      }
      if (event.touches.length === 0 && now - lastTap < 280 && zoom.state.startDist === 0) {
        zoom.state.scale = zoom.state.scale > 1.4 ? 1 : 2.6;
        zoom.state.x = 0; zoom.state.y = 0;
        applyPanBounds();
        applyZoom();
        lastTap = 0;
        return;
      }
      lastTap = now;
    }, { passive: true });

    stage.addEventListener('wheel', (event) => {
      event.preventDefault();
      const next = Math.min(zoom.state.max, Math.max(zoom.state.min, zoom.state.scale * (event.deltaY < 0 ? 1.12 : 0.89)));
      zoom.state.scale = next;
      clampPan();
      applyZoom();
    }, { passive: false });

    $('#zoomClose').addEventListener('click', closeZoom);
    const zoomSave = $('#zoomSave');
    if (zoomSave) {
      zoomSave.addEventListener('click', () => saveScheduleImage(zoomSave));
    }
    // v1.5.2 — [공유] 알약(같은 사진을 카톡·문자로)
    const zoomShare = $('#zoomShare');
    if (zoomShare) {
      zoomShare.addEventListener('click', () => shareScheduleImage(zoomShare));
    }
    $('#zoomPrev').addEventListener('click', () => stepZoom(-1));
    $('#zoomNext').addEventListener('click', () => stepZoom(1));
    const tabs = $('#zoomTabs');
    if (tabs) {
      tabs.addEventListener('click', (event) => {
        const button = event.target.closest('button[data-kind]');
        if (!button || button.disabled) return;
        boardSwitch(button.dataset.kind);
      });
    }
  }

  function distance(a, b) { return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); }
  function midpoint(a, b) { return { x: (a.clientX + b.clientX) / 2, y: (a.clientY + b.clientY) / 2 }; }

  function applyPanBounds() {
    const rect = zoom.stage.getBoundingClientRect();
    const maxX = Math.max(0, (zoom.img.naturalWidth * zoom.state.scale - rect.width) / 2);
    const maxY = Math.max(0, (zoom.img.naturalHeight * zoom.state.scale - rect.height) / 2);
    zoom.state.maxX = maxX; zoom.state.maxY = maxY;
  }
  function clampPan() {
    applyPanBounds();
    zoom.state.x = Math.max(-zoom.state.maxX, Math.min(zoom.state.maxX, zoom.state.x));
    zoom.state.y = Math.max(-zoom.state.maxY, Math.min(zoom.state.maxY, zoom.state.y));
  }
  function applyZoom() {
    zoom.img.style.transform = `translate(-50%,-50%) translate(${zoom.state.x}px, ${zoom.state.y}px) scale(${zoom.state.scale})`;
  }
  function fitZoomImage(src) {
    zoom.img.onload = () => {
      const rect = zoom.stage.getBoundingClientRect();
      const ratio = Math.min(rect.width / zoom.img.naturalWidth, rect.height / zoom.img.naturalHeight);
      zoom.img.style.width = (zoom.img.naturalWidth * ratio) + 'px';
      zoom.img.style.height = (zoom.img.naturalHeight * ratio) + 'px';
      zoom.state.scale = 1; zoom.state.x = 0; zoom.state.y = 0;
      applyPanBounds();
      applyZoom();
    };
    zoom.img.src = src;
  }
  function showZoomItem() {
    const item = zoom.items[zoom.index];
    if (!item) return;
    fitZoomImage(item.src);
    $('#zoomLabel').textContent = item.label || `${zoom.index + 1} / ${zoom.items.length}`;
  }
  function stepZoom(direction) {
    if (zoom.board) { boardStep(direction); return; }
    if (zoom.ps) { psStep(direction); return; }
    if (zoom.items.length < 2) return;
    zoom.index = (zoom.index + direction + zoom.items.length) % zoom.items.length;
    showZoomItem();
    if (zoom.photo) hydratePhotoZoom(zoom.index);
  }

  function closeZoom() {
    $('#zoom').hidden = true;
    zoom.board = null;
    zoom.ps = null;
    zoom.photo = null;
    zoom.schedule = null;
    paintScheduleSave(false);
    const tabs = $('#zoomTabs');
    if (tabs) tabs.hidden = true;
    document.body.style.overflow = '';
    zoom.img.removeAttribute('src');
  }

  /* v1.1 — 표 크게 보기: 근무표 탭은 근무표끼리, 배차표 탭은 배차표끼리 달을 넘긴다.
     v1.4.4 — 세 번째 탭 「누적 횟수표」는 서버 한 문서(app_config/schedule_count)의 **한 장 고정**이다. */
  function boardHasKind(item, kind) {
    return kind === 'dispatch'
      ? !!(item.dispatchMedia || item.dispatchUrl || item.dispatchThumb)
      : !!(item.scheduleMedia || item.scheduleUrl || item.scheduleThumb);
  }
  /** 누적 횟수표 한 장 — 서버 문서가 없으면 null(탭이 꺼진다). */
  function countItem() {
    const doc = S.data.scheduleCount;
    if (!doc || !doc.url) return null;
    return {
      month: 'count',
      label: doc.label || '누적 횟수표',
      range: doc.range || '',
      summary: doc.summary || '',
      countUrl: String(doc.url).replace(/^http:\/\//i, 'https://')
    };
  }
  function boardMonthsFor(kind) {
    if (kind === 'count') {
      const one = countItem();
      return one ? [one] : [];
    }
    return scheduleMonths().filter((item) => boardHasKind(item, kind));
  }
  async function boardSrc(item, kind) {
    const key = `${kind}|${item.month}`;
    if (zoom.srcCache.has(key)) return zoom.srcCache.get(key);
    const src = await scheduleSource(item, kind);
    zoom.srcCache.set(key, src || '');
    return src || '';
  }
  function boardLabel() {
    const board = zoom.board;
    if (!board) return '';
    const item = board.months[board.monthIndex];
    if (board.kind === 'count') {
      const range = item && item.range ? ' · ' + item.range : '';
      return '누적 횟수표 · ' + ((item && (item.label || item.month)) || '') + range;
    }
    const name = board.kind === 'dispatch' ? '배차표' : '근무표';
    const pos = board.months.length > 1 ? `  ${board.monthIndex + 1}/${board.months.length}` : '';
    return `${name} · ${(item && (item.label || item.month)) || ''}${pos}`;
  }
  function paintBoardTabs() {
    const bar = $('#zoomTabs');
    if (!bar) return;
    const board = zoom.board;
    if (!board) { bar.hidden = true; return; }
    bar.hidden = false;
    bar.querySelectorAll('button[data-kind]').forEach((button) => {
      const kind = button.dataset.kind;
      const on = kind === board.kind;
      button.classList.toggle('on', on);
      button.setAttribute('aria-selected', on ? 'true' : 'false');
      // v1.4.4 — 누적 횟수표는 서버 문서가 없으면 꺼 둔다(안드로이드와 같은 규칙).
      button.disabled = boardMonthsFor(kind).length === 0;
    });
  }
  async function boardShow() {
    const board = zoom.board;
    if (!board) return;
    const item = board.months[board.monthIndex];
    if (!item) return;
    const label = boardLabel();
    $('#zoomLabel').textContent = label;
    $('#zoomPrev').disabled = board.months.length < 2;
    $('#zoomNext').disabled = board.months.length < 2;
    const src = await boardSrc(item, board.kind);
    if (zoom.board !== board || board.months[board.monthIndex] !== item) return; // 그새 다른 달로 넘어갔으면 버린다
    if (!src) { zoom.img.removeAttribute('src'); $('#zoomLabel').textContent = `${label} · 사진 없음`; return; }
    zoom.items = [{ src, label }];
    zoom.index = 0;
    showZoomItem();
    // v1.4.4 — 횟수표는 「↓ 저장」이 살아 있고, 기준 줄(범위·합계)을 라벨 옆에 남긴다.
    if (board.kind === 'count') {
      if (item && item.summary) $('#zoomLabel').textContent = `${label} · ${item.summary}`;
      paintZoomTitle();
      paintScheduleSave(true);
    } else {
      paintScheduleSave(false);
    }
  }
  function boardStep(direction) {
    const board = zoom.board;
    if (!board || board.months.length < 2) return;
    board.monthIndex = (board.monthIndex + direction + board.months.length) % board.months.length;
    boardShow();
  }
  function boardSwitch(kind) {
    const board = zoom.board;
    if (!board || board.kind === kind) return;
    const months = boardMonthsFor(kind);
    if (!months.length) return;
    const current = board.months[board.monthIndex];
    const keep = months.findIndex((m) => current && m.month === current.month);
    zoom.board = { kind, months, monthIndex: keep >= 0 ? keep : 0 };
    paintBoardTabs();
    boardShow();
  }

  async function openBoard(month, doc) {
    const target = scheduleMonths().find((m) => m.month === month);
    if (target && !boardHasKind(target, doc)) {
      toast(`${target.label || month} ${doc === 'dispatch' ? '배차표' : '근무표'}는 아직 없어요.`);
      return;
    }
    const kind = doc === 'dispatch' && boardMonthsFor('dispatch').length ? 'dispatch' : 'schedule';
    const months = boardMonthsFor(kind);
    if (!months.length) { toast('표 사진을 불러오지 못했어요.'); return; }
    const found = months.findIndex((m) => m.month === month);
    zoom.board = { kind, months, monthIndex: found >= 0 ? found : 0 };
    zoom.items = [{ src: '', label: '불러오는 중…' }];
    zoom.index = 0;
    $('#zoom').hidden = false;
    $('#zoomNote').hidden = true;
    document.body.style.overflow = 'hidden';
    paintBoardTabs();
    paintZoomTitle();
    $('#zoomLabel').textContent = '불러오는 중…';
    await boardShow();
  }

  async function scheduleSource(item, kind) {
    if (kind === 'count') return item && item.countUrl ? item.countUrl : '';
    if (kind === 'schedule') {
      const media = item.scheduleMedia ? await mediaUrl(item.scheduleMedia) : '';
      if (media) return media;
      return item.scheduleUrl ? String(item.scheduleUrl).replace(/^http:\/\//i, 'https://') : '';
    }
    const media = item.dispatchMedia ? await mediaUrl(item.dispatchMedia) : '';
    if (media) return media;
    return item.dispatchUrl ? String(item.dispatchUrl).replace(/^http:\/\//i, 'https://') : '';
  }

  /* --------------------------------------------------------------- 설치·공유 */
  function isStandalone() {
    return (window.navigator.standalone === true) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
      (window.matchMedia && window.matchMedia('(display-mode: fullscreen)').matches);
  }
  function isIOS() {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }
  function isAndroid() { return /Android/i.test(navigator.userAgent || ''); }
  function isKakaoTalk() { return /KAKAOTALK/i.test(navigator.userAgent || ''); }

  /** 홈 화면에 추가 안내 카드 — 저절로 뜨지 않는다. 원할 때(내 정보 → 「홈 화면에 추가하는 방법」)만 연다.
   *  광준님 지시(2026-11-29): 카톡 링크만 눌러도 막히지 않고 이름만 적어 바로 들어오게 한다. */
  function buildInstallHelp() {
    const notice = $('#ktNotice');
    if (!notice) return null;
    if (notice.dataset.ready === '1') return notice;
    notice.dataset.ready = '1';
    const title = $('#ktTitle');
    const body = $('#ktBody');
    const urlBox = $('#ktUrl');
    const hint = $('#ktHint');
    const copyBtn = $('#ktCopy');
    const ios = isIOS();

    if (urlBox) urlBox.textContent = CFG.shareUrl;

    /* 아이폰 카카오톡에는 「오른쪽 위 ⋯ → 다른 브라우저로 열기」가 없다(안드로이드 카톡 기준).
       광준님 확인(2026-11-29): 아이폰 카톡 링크에는 점 3개도 「다른 브라우저로 열기」도 없어서
       조합원이 사파리로 넘어가는 길을 못 찾았다 → 주소를 보여 주고 복사해 사파리에서 여는 길을 안내한다. */
    if (ios) {
      title.textContent = '아이폰 홈 화면에 추가';
      body.innerHTML = `
        <p>카카오톡으로 열었어도 <b>이름만 적으면 그냥 들어와요</b>. 홈 화면 아이콘으로 쓰고 싶을 때만 아래대로 해 보세요.</p>
        <ol class="kt-steps">
          <li>아래 주소를 <b>길게 눌러 「복사」</b> — 또는 <b>「주소 복사하기」</b></li>
          <li>아이폰 기본 앱 <b>Safari(파란 나침반)</b>를 열고 <b>주소창을 길게 눌러 붙여넣기</b></li>
          <li>사파리 화면 <b>아래 가운데 □↑</b>(공유) — 최신 iOS는 <b>오른쪽 아래 ⋯ → 공유</b></li>
          <li><b>「홈 화면에 추가」</b> → <b>「추가」</b></li>
        </ol>`;
    } else {
      title.textContent = '안드로이드 홈 화면에 추가';
      body.innerHTML = '<p>카카오톡으로 열었어도 <b>이름만 적으면 그냥 들어와요</b>. 홈 화면에 앱으로 두려면 크롬으로 열어 주세요.</p>'
        + '<p><b>①</b> 오른쪽 위 <b>⋮</b> → <b>다른 브라우저로 열기</b> → <b>크롬(Chrome)</b><br><b>②</b> 또는 아래 <b>주소 복사</b> 후 크롬 주소창에 붙여넣기</p>';
    }

    /* 주소 전체를 골라 준다 — 그대로 길게 눌러 복사해도 되고, 단추로 복사해도 되게. */
    const selectUrl = () => {
      if (!urlBox) return false;
      try {
        const range = document.createRange();
        range.selectNodeContents(urlBox);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        urlBox.focus({ preventScroll: true });
        return true;
      } catch (error) { return false; }
    };
    if (urlBox) {
      urlBox.addEventListener('focus', selectUrl);
      urlBox.addEventListener('click', selectUrl);
    }
    if (copyBtn) {
      copyBtn.addEventListener('click', async () => {
        selectUrl();
        if (hint) hint.hidden = true;
        let done = false;
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(CFG.shareUrl);
            done = true;
          }
        } catch (error) { /* 카톡 인앱 브라우저는 클립보드 API 를 막는 경우가 있다 */ }
        if (!done) {
          try { done = document.execCommand('copy'); } catch (error) { done = false; }
        }
        if (done) {
          copyBtn.textContent = '복사했어요 ✓';
          setTimeout(() => { copyBtn.textContent = '주소 복사하기'; }, 3000);
          if (hint) {
            hint.style.color = '#12489A';
            hint.textContent = ios
              ? '복사했어요. 이제 Safari(파란 나침반)를 열어 주소창에 붙여 넣으세요.'
              : '복사했어요. 이제 크롬을 열어 주소창에 붙여 넣으세요.';
            hint.hidden = false;
          }
        } else if (hint) {
          hint.style.color = '#B23B3B';
          hint.textContent = '복사가 안 되면 위 주소를 길게 눌러 「복사」를 골라 주세요.';
          hint.hidden = false;
        }
      });
    }
    $('#ktClose').addEventListener('click', () => { notice.hidden = true; });
    return notice;
  }

  function openInstallHelp() {
    const notice = buildInstallHelp();
    if (notice) notice.hidden = false;
  }
  /* 시험·안내용 연결점 — 로그인 화면에서도 필요하면 부를 수 있게 열어 둔다. */
  window.__unionInstallHelp = openInstallHelp;

  function setupInstall() {
    const banner = $('#installBanner');
    const text = $('#installText');

    buildInstallHelp();  /* 내용만 준비해 두고 화면에는 띄우지 않는다. */

    /* 카카오톡 인앱 브라우저에서도 화면을 막지 않는다 — 링크만 눌러도 이름만 적고 바로 들어온다.
       (설치 안내는 내 정보 → 「홈 화면에 추가하는 방법」에서만 연다.) */
    if (isKakaoTalk()) return;

    if (isStandalone() || localStorage.getItem('union-install-dismissed') === '1') return;

    if (isIOS()) {
      text.innerHTML = '사파리 <b>아래 가운데 □↑</b>를 눌러 <b>「홈 화면에 추가」</b> → <b>「추가」</b><br><span class="dim">최신 iOS는 오른쪽 아래 <b>⋯ → 공유</b></span>';
      banner.hidden = false;
      document.body.classList.add('has-install-banner');
    } else if (isAndroid()) {
      text.innerHTML = '크롬 오른쪽 위 <b>⋮</b> → <b>「앱 설치」</b>를 누르면 홈 화면에 앱으로 설치돼요.';
      banner.hidden = false;
      document.body.classList.add('has-install-banner');
    }
    $('#installClose').addEventListener('click', () => {
      banner.hidden = true;
      document.body.classList.remove('has-install-banner');
      localStorage.setItem('union-install-dismissed', '1');
    });
  }

  async function shareApp() {
    const text = '아산 교통약자 이동지원센터 노동조합 공식 앱\n아이폰은 이 주소를 복사해 Safari(파란 나침반)에서 열고 「홈 화면에 추가」를 누르면 앱처럼 설치됩니다.';
    try {
      if (navigator.share) {
        await navigator.share({ title: '아산 교통약자 이동지원센터 노동조합', text: text, url: CFG.shareUrl });
        return;
      }
    } catch (error) { /* 사용자가 취소 */ return; }
    try {
      await navigator.clipboard.writeText(CFG.shareUrl);
      toast('설치 주소를 복사했어요. 카카오톡에 붙여 넣어 보내 주세요.');
    } catch (error) {
      toast(CFG.shareUrl, 5000);
    }
  }

  /* ------------------------------------------------------------------ 시작 */
  function bindChrome() {
    $('#btnRefresh').addEventListener('click', async () => {
      const button = $('#btnRefresh');
      button.style.transform = 'rotate(320deg)';
      button.style.transition = 'transform .5s';
      await loadAll();
      renderRoute();
      setTimeout(() => { button.style.transform = ''; }, 520);
      toast('새로고침했어요.');
    });
    $('#btnMe').addEventListener('click', () => go('#/account'));
    $('#btnShare').addEventListener('click', shareApp);

    document.addEventListener('click', (event) => {
      const target = event.target.closest('[data-go]');
      if (target) { event.preventDefault(); go(target.dataset.go); }
    });

    window.addEventListener('hashchange', renderRoute);
  }

  function boot() {
    initFirebase();
    initZoom();
    bindChrome();
    setupInstall();

    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
      });
    }

    const params = new URLSearchParams(location.search);
    if (params.get('go') === 'payroll') location.hash = '#/payroll';
    if (params.get('go') === 'write') location.hash = '#/write';

    auth.onAuthStateChanged(async (user) => {
      if (!user) {
        S.uid = null; S.ready = false;
        autoRelogin();
        return;
      }
      if (S.uid === user.uid) return;
      try {
        await startSession(user);
      } catch (error) {
        toast('앱을 여는 중 문제가 생겼어요. 새로고침해 주세요.');
      }
    });

    // 저장된 세션으로 곧바로 여는 동안 잠깐 보여 주는 화면(잠금 사본을 먼저 되살린다)
    if (!auth.currentUser) restoreLock().then(() => { if (!S.ready) autoRelogin(); });
  }

  boot();
})();
