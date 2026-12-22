/**
 * 오프라인·빠른 시작 서비스워커
 *  · 앱 껍데기(HTML·CSS·JS·아이콘·계산기 원본)를 미리 담아 둔다.
 *  · 화면 요청은 네트워크 먼저 → 3초 안에 못 받으면 담아 둔 사본(지하철·엘리베이터에서도 열린다).
 *  · Firebase·중계 서버(다른 주소)는 건드리지 않는다 — 데이터는 SDK 가 스스로 캐시한다.
 *
 * v1.5.0(2026-12-12) — 급여계산기 보조 스크립트(`payroll_profile_assist.js`)를 껍데기에 넣는다
 *   (안드로이드 앱이 계산기에 넣는 네 스크립트 — 성명→사번·근속 「N년차」·처우개선비 자동·경고 배너).
 *   껍데기를 새 판으로 다시 담고 예전 판 캐시를 지운다. 판 이름을 올리지 않으면 폰에 옛 JS 가 남는다.
 * v1.4.9(2026-12-11) — 급여명세서 「시간 외 (연장) 근로수당」 줄 깨짐 고침(안드로이드 v3.56 과 같은 파일).
 *   근무표 막대의 `.pw-ot` 규칙을 `#pwScheduleBar .pw-ot` 로 한정했다. 껍데기를 새 판으로
 *   다시 담고 예전 판 캐시를 지운다.
 * v1.4.8(2026-12-11) — 급여계산기 「기타」 배지 표시통일(안드로이드 v3.55 와 같은 파일) — 손으로 넣던
 *   칸을 없애고 1.5배·0.5배·2배와 같은 읽기 전용 배지로, 임원회의·사무실 요청 개인 추가 시간을 모두
 *   `extraHours` 에서 받는다. 껍데기를 새 판으로 다시 담고 예전 판 캐시를 지운다.
 * v1.4.7(2026-12-11) — 급여계산기 「내 근무표 불러오기」 옆 달 칸(안드로이드 v3.54 와 같은 파일). 껍데기를 새 판으로
 *   다시 담고 예전 판 캐시를 지운다.
 * v1.4.6(2026-12-11) — 급여계산기 「내 근무표 불러오기」(안드로이드 v3.53 과 같은 파일). 껍데기를 새 판으로
 *   다시 담고 예전 판 캐시를 지운다.
 * v1.4.5(2026-12-10) — 홈 장 이동을 주소(`#/home/1`)에 남겨 뒤로가기가 안드로이드 v3.51 과 같은 차례로
 *   되감는다. 껍데기(HTML·CSS·JS)를 새 판으로 다시 담고 예전 판 캐시를 지운다.
 * v1.4.4(2026-12-10) — 카톡식 1:1 방 나가기·말 지우기 · 크게 보기 3탭(누적 횟수표). 껍데기를 새 판으로
 *   다시 담고 예전 판 캐시를 지운다(판 이름을 올리지 않으면 폰에 옛 CSS·JS 가 남는다).
 * v1.4.3(2026-12-09) — 「내 근무표」 단추 잘림 · 카드 단추 줄 수정. 껍데기(HTML·CSS·JS)를 새 판으로
 *   다시 담고 예전 판 캐시를 지운다. 판 이름을 올리지 않으면 폰에 옛 CSS 가 남아 수정이 안 보인다.
 * v1.5.1(2026-12-12) — 급여계산기 「4대보험 저장 · 불러오기」(`payroll_deduction_assist.js`, 안드로이드 v3.57 과
 *   같은 파일)를 껍데기에 넣는다. 국민연금·건강보험·장기요양·고용보험 네 금액을 본인 계정
 *   (`members/{uid}/payroll_deductions/insurance`)에 담아 두고 다음 달에 그대로 채운다.
 *   같은 판에서 「내 지난 명세서 저장·불러오기」(`payroll_slip_shelf.js`)도 아이폰에 처음 들어간다 —
 *   안드로이드와 같은 문서(`members/{uid}/payroll_slips/{ym}`)에 담고, 저장 직후 목록을 서버에서 다시 읽는다.
 *   껍데기를 새 판으로 다시 담고 예전 판 캐시를 지운다.
 * v1.5.4(2026-12-22) — 건반식 입체 버튼 눌림(2~3px 하강 · 아래 두께/그림자 납작해짐 · 터치 음영 ·
 *   iOS Safari 탭 하이라이트 제거)을 껍데기 CSS 와 급여계산기 보조 스크립트에 넣는다(안드로이드 v3.61 과 같은 감각).
 *   새 파일은 없다 — `SHELL` 목록은 그대로다. 껍데기를 새 판으로 다시 담고 예전 판 캐시를 지운다.
 *   판 이름을 올리지 않으면 폰에 옛 CSS·JS 가 남는다.
 * v1.5.3(vNext-1 · 2026-12-21) — 관리자 조합원 고르기(가입+미가입) · 「현재 조회 대상」 배지 · 읽기 전용 저장 잠금
 *   (안드로이드 v3.60 과 같은 파일)을 껍데기에 담는다. 새 파일은 없다 — `SHELL` 목록은 그대로다.
 *   껍데기를 새 판으로 다시 담고 예전 판 캐시를 지운다. 판 이름을 올리지 않으면 폰에 옛 JS 가 남는다.
 * v1.5.2(2026-12-13) — 「크게 보기」 위줄의 `↓`·공유 아이콘 자리에 **글자가 보이는 [저장]·[공유] 알약**을
 *   두고(안드로이드 v3.58 과 같은 구도), 저장·공유 결과를 이 창 안에 「사진첩에 저장되었습니다」로 띄운다.
 *   이름은 한 줄 고정(…로 줄임)이라 좁은 폰에서도 꺾이지 않는다. 껍데기를 새 판으로 다시 담는다.
 */
const VERSION = 'asan-union-pwa-v1.5.4-1';
const SHELL = [
  './',
  './index.html',
  './styles.css',
  './config.js',
  './app.js',
  './manifest.webmanifest',
  './payroll_calculator_2026.html',
  './payroll_schedule_assist.js',
  './payroll_profile_assist.js',
  './payroll_deduction_assist.js',
  './payroll_slip_shelf.js',
  './vendor/firebase-app-compat.js',
  './vendor/firebase-auth-compat.js',
  './vendor/firebase-firestore-compat.js',
  './icons/apple-touch-icon.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION).then((cache) =>
      Promise.all(SHELL.map((url) => cache.add(new Request(url, { cache: 'reload' })).catch(() => null)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

function isAppOrigin(url) {
  return url.origin === self.location.origin;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (!isAppOrigin(url)) return; // Firebase·카카오·중계 서버는 그대로 지나간다.

  // 주소창처럼 이동하는 요청 — 네트워크 먼저, 실패하면 담아 둔 화면
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        const fresh = await Promise.race([
          fetch(request),
          new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 3500))
        ]);
        const cache = await caches.open(VERSION);
        cache.put('./index.html', fresh.clone()).catch(() => {});
        return fresh;
      } catch (error) {
        const cache = await caches.open(VERSION);
        return (await cache.match('./index.html')) || (await cache.match('./')) || Response.error();
      }
    })());
    return;
  }

  // 정적 자원 — 담아 둔 것을 바로 주고, 뒤에서 새 사본으로 바꾼다.
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const cached = await cache.match(request, { ignoreSearch: true });
    const network = fetch(request).then((response) => {
      if (response && response.ok) cache.put(request, response.clone()).catch(() => {});
      return response;
    }).catch(() => null);
    return cached || (await network) || Response.error();
  })());
});
