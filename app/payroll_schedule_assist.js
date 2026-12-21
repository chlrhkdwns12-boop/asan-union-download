/*!
 * v3.53 — 급여계산기 「내 근무표 불러오기」
 * v3.55 — **기타 표시통일** (광준님 지시 2026-12-11):
 *   · *"저 임원회라고 쓰지 말고, 그냥 기타 항목으로 놓고"*
 *   · *"각자가 나뿐만 아니라 임원회의뿐만 아니라 기존 근무표나 배차표에 배정된 거 외에 사무실에서
 *      요청으로 추가로 하거나, 뭐 추가가 생기는 것들은 … 그 기타로 불러오게 해야지, 연동을."*
 *   · *"오늘 누구 연장 추가로 사무실에서 요청해서 했으니까 1시간, 0.5 추가시켜 … 다 기타로."*
 *   세부 칸 옆의 `기타` 는 **1.5배·0.5배·2배와 똑같은 읽기 전용 배지**다(`기타 2시간` / `기타 -`).
 *   손으로 넣던 칸은 없어졌다 — 임원회의든 사무실 요청 개인 연장이든 **개인 근무표 서버 값**에서만 온다.
 * v3.54 — **불러올 달 고르기**:
 *   · *"근데 내 근무표 불러오기는 달을 선택할 수 있게 해줘야 원하는 달 거를 계산하지."*
 *   단추 옆에 달 칸(`2026년 12월` …)을 세우고, 서버에 올라와 있는 달(`app_config/personal_months`)을
 *   최신 달까지 늘어놓는다. 목록을 못 받아도 이번 달 앞뒤는 고를 수 있다. 불러온 달에 맞춰
 *   원본 계산기의 「급여월」도 그 달로 맞춘다(1월·7월 정근수당 지급월이 어긋나지 않게).
 *
 * 광준님 지시(2026-12-11):
 *   · *"급여계산기에는 값을 저장할 필요가 없지 … 들어갔을 때 들어가서 확인 버튼을 하나 만들자고.
 *      자동으로 이름이 들어가 버리니까 그대로 쭉 나오게 하면 안 되니까, 연장 계산 같은 조그만 버튼을
 *      하나 만들어 놓으면 그거를 눌렀을 때 쫘라락 개인 근무표가 연동이 돼서 계산하게."*
 *   · *"항목만, 세부 항목에만 임원회의처럼 그런 특수한 경우들이 있으니까, 기타 항목을 하나 넣어 놓고 …
 *      배차표나 근무표에 해당이 안 되는 연장이나 그런 것들은 거기다가 넣으면 되지. 연동되게."*
 *   · *"개인근무표가 변경이 되면 그것도 바로바로 반영될 수 있도록 연결해 놓고."*
 *
 * 이 파일은 **안드로이드 앱과 아이폰 웹앱이 같은 파일을 쓴다**(`app/src/main/assets/` 와
 * `asan-union-download/app/` 에 같은 내용). 계산기 원본 HTML 은 한 글자도 고치지 않는다 —
 * 페이지가 열린 뒤 이 스크립트가 칸·단추를 더하고, 원본이 듣는 input·change 를 쏘아 계산을 잇는다.
 *
 *  · **진입할 때는 아무것도 채우지 않는다.** 단추를 눌렀을 때만 서버의 최신 개인 근무표로 채운다
 *    (직접 시급·연장만 넣어 보는 사람을 방해하지 않는다).
 *  · 일반 조합원은 **본인 이름으로 잠근다**(다른 사람 근무표를 조회할 수 없게).
 *  · 「기타」는 1.5배 칸과 **따로** 센다 — 이중 합산하지 않는다(서버 `extraHours` 하나로 온다).
 *  · 「연장·특근 수당」은 `#weighted`·호봉·근속·처우개선비가 바뀔 때마다 원본 계산 결과(`#otOut`)를
 *    그대로 읽어 한 줄로 비춘다(다른 계산식을 만들지 않는다).
 * vNext-1(2026-12-21) — 관리자 조회 대상: `PW.setName(name)`·`PW.reset()` 신설 · 문구 정리
 *    (unknown→「…인 조합원을 찾지 못했습니다.」, nohours→「해당 월 근무표 시간 데이터 준비 중입니다.」) ·
 *    성공 줄에 `· OOO님 기준`(관리자이고 내가 아닐 때만) · 단추 `:active` 무반동 눌림.
 */
(function () {
  var PW = window.__pwScheduleAssist || (window.__pwScheduleAssist = {});
  if (PW.installed) return;
  PW.installed = true;

  /* ── 이름들 ─────────────────────────────────────────────────────────── */
  var BAR_ID = 'pwScheduleBar';
  var BTN_ID = 'pwScheduleBtn';
  var MONTH_ID = 'pwScheduleMonth';
  var STATUS_ID = 'pwScheduleStatus';
  var EXTRA_CHIP_ID = 'pwChipEx';
  var OT_ID = 'pwOtLive';
  var STYLE_ID = 'pw-schedule-style';
  var HOUR_IDS = ['detailHours0', 'detailHours1', 'detailHours2', 'detailHours3',
                  'detailHours4', 'detailHours5', 'detailHours6'];
  var RATIOS = [1.5, 0.5, 0.5, 1.5, 2.0, 2.5, 2.0];
  var EXTRA_RATIO = 1.5;                  // 기타(임원회의·개인 추가)도 연장이라 1.5배
  var BTN_LABEL = '내 근무표 불러오기';
  var BUSY_LABEL = '불러오는 중…';
  var GUIDE = '달을 고르고 단추를 누르면 1.5배·0.5배·2배·기타 시간이 그대로 들어갑니다.';
  var LOCK_HINT = '로그인한 본인 이름으로 고정됩니다.';

  /* ── 상태 ───────────────────────────────────────────────────────────── */
  var MY_NAME = '';
  var IS_ADMIN = false;
  var AVAILABLE = true;
  var BRIDGE = 'AndroidPayrollSchedule';
  var busy = false;
  var timer = null;
  var nameLocked = false;
  var serverMonths = [];        // 서버 달 목록 색인(app_config/personal_months)이 알려 준 달
  var chosen = '';              // 사용자가 고른 달(`2026-12`) — 없으면 이번 달
  var extraNow = 0;             // 지금 화면의 기타 시간 — 개인 근무표 서버 값에서만 온다

  function get(id) { return document.getElementById(id); }

  function fire(el) {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function keyOf(text) { return String(text || '').replace(/\s+/g, ''); }

  /** 130.5 → `130.5시간` · 87 → `87시간` */
  function hoursText(value) {
    var v = Math.round((Number(value) || 0) * 100) / 100;
    return (Math.abs(v - Math.round(v)) < 0.001 ? String(Math.round(v)) : String(v)) + '시간';
  }

  /** `2026-12` → `12월` — 상태 줄에서 달만 짧게 쓸 때. */
  function shortYm(ym) {
    var m = Number(String(ym || '').slice(5, 7));
    return m ? m + '월' : '';
  }

  /** `2026-12` → `2026년 12월` */
  function ymLabel(ym) {
    var y = String(ym || '').slice(0, 4);
    var m = Number(String(ym || '').slice(5, 7));
    return (y ? y + '년 ' : '') + (m ? m + '월' : '');
  }

  /**
   * 급여월(`#payMonth` 1~12) → 개인 근무표 달(`2026-12`).
   * 원본 계산기에는 연도 칸이 없으므로 **오늘에서 가장 가까운 그 달**로 잡는다 —
   * 앱의 `payrollPayPeriod` 와 같은 규칙(6개월을 넘는 쪽은 반대 해).
   */
  function ymOf(month) {
    var now = new Date();
    var m = Number(month);
    if (!(m >= 1 && m <= 12)) m = now.getMonth() + 1;
    var year = now.getFullYear();
    var diff = m - (now.getMonth() + 1);
    if (diff < -6) year = year + 1;
    else if (diff > 6) year = year - 1;
    return year + '-' + (m < 10 ? '0' : '') + m;
  }

  /* ── 달 고르기 (v3.54) ─────────────────────────────────────────────── */

  /** 오늘에서 delta 달 떨어진 달 — `2026-12`. */
  function shiftYm(delta) {
    var now = new Date();
    var base = now.getFullYear() * 12 + now.getMonth() + (Number(delta) || 0);
    var month = base % 12 + 1;
    return Math.floor(base / 12) + '-' + (month < 10 ? '0' : '') + month;
  }

  function isYm(value) {
    return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(value || ''));
  }

  /**
   * 달 칸에 올릴 달들 — **서버에 올라와 있는 달**(색인 문서) + 앞뒤 달.
   *
   * 목록을 아직 못 받았거나(오프라인) 색인이 없어도 이번 달·지난 두 달·다음 달은 늘 고를 수 있다.
   * 오래된 달부터 차례대로 놓아 아래로 내려가면 다음 달이 보이게 한다.
   */
  function monthKeys() {
    var keys = {};
    var i;
    for (i = 0; i < serverMonths.length; i++) {
      var key = String(serverMonths[i] || '').trim();
      if (isYm(key)) keys[key] = true;
    }
    for (i = -2; i <= 1; i++) keys[shiftYm(i)] = true;
    return Object.keys(keys).sort();
  }

  /** 기본 달 — 이번 달(있으면), 없으면 목록의 가장 최근 달. */
  function defaultYm() {
    var keys = monthKeys();
    var thisMonth = shiftYm(0);
    if (keys.indexOf(thisMonth) >= 0) return thisMonth;
    return keys.length ? keys[keys.length - 1] : thisMonth;
  }

  /** 달 칸을 지금 목록으로 다시 그린다 — 고른 달이 사라졌으면 기본 달로 돌아간다. */
  function renderMonths() {
    var el = get(MONTH_ID);
    if (!el) return;
    var keys = monthKeys();
    if (keys.indexOf(chosen) < 0) chosen = defaultYm();
    var want = keys.join('|');
    if (el.__pwKeys !== want) {
      el.textContent = '';
      for (var i = 0; i < keys.length; i++) {
        var option = document.createElement('option');
        option.value = keys[i];
        option.textContent = ymLabel(keys[i]);
        el.appendChild(option);
      }
      el.__pwKeys = want;
    }
    if (el.value !== chosen) el.value = chosen;
  }

  /** 화면이 지금 고른 달 — 달 칸이 없으면 급여월에서 잡는다(예전 길). */
  function selectedYm() {
    renderMonths();
    var el = get(MONTH_ID);
    var value = el ? String(el.value || '') : '';
    if (isYm(value)) { chosen = value; return value; }
    var monthEl = get('payMonth');
    return chosen || ymOf(monthEl ? monthEl.value : 0);
  }

  /** 달을 바꾸면 무슨 일이 남았는지 알려 준다(값은 단추를 눌러야 바뀐다). */
  function onMonthChange() {
    var el = get(MONTH_ID);
    var value = el ? String(el.value || '') : '';
    if (!isYm(value)) return;
    chosen = value;
    if (busy) return;
    setStatus(targetBanner() + ymLabel(value) + ' 근무표를 불러오려면 단추를 누르세요.', 'idle');
  }

  /**
   * 서버에 어느 달이 올라와 있는지 다리에 묻는다.
   * 목록이 늦게 와도 달 칸은 이미 서 있으므로 기다리지 않는다 — 오면 그때 칸을 늘린다.
   */
  function requestMonths() {
    if (!AVAILABLE) return;
    var bridge = window[BRIDGE];
    var host = window.__pwScheduleHost;
    try {
      if (bridge && typeof bridge.months === 'function') bridge.months();
      else if (host && typeof host.months === 'function') host.months();
    } catch (error) {
      /* 목록이 없어도 앞뒤 달은 고를 수 있다 */
    }
  }

  /**
   * 원본 계산기의 「급여월」을 불러온 달에 맞춘다.
   *
   * 1월·7월은 정근수당 지급월이라, 2027년 1월 근무표를 불러오고 급여월이 12월로 남아 있으면
   * 수당·세금·실수령이 그 달 기준으로 어긋난다. 원본이 듣는 input·change 를 쏘아 다시 계산시킨다.
   * (원본 HTML 은 그대로 — 칸의 값만 바꾼다.)
   */
  function syncPayMonth(ym) {
    var el = get('payMonth');
    var month = Number(String(ym || '').slice(5, 7));
    if (!el || !(month >= 1 && month <= 12)) return false;
    if (String(el.value) === String(month)) return false;
    el.value = String(month);
    fire(el);
    return true;
  }

  /* ── 스타일 ─────────────────────────────────────────────────────────── */
  function ensureStyle() {
    if (get(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent =
      // 환산시간 칸 바로 아래에 붙는 한 덩이 — 카드 안에서 튀지 않게 옅은 유리 톤.
      '#' + BAR_ID + '{margin:10px 0 2px;padding:11px 12px;border-radius:14px;' +
      'background:linear-gradient(180deg,#F7FAFF 0%,#EDF4FF 100%);border:1px solid #D6E4FA;}' +
      // v3.56 — 막대 안으로만 한정한다. 명세서 표의 「시간 외 (연장) 근로수당」 줄이 같은 `pw-ot`
      // 클래스를 쓰므로, 여기서 전역으로 잡으면 그 <tr> 이 display:flex 가 되어 줄이 깨진다.
      '#' + BAR_ID + ' .pw-ot{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:0;}' +
      '#' + BAR_ID + ' .pw-ot dt{font-size:12.5px;font-weight:700;color:#3C4A5C;letter-spacing:-0.2px;}' +
      '#' + BAR_ID + ' .pw-ot dd{margin:0;font-size:17px;font-weight:800;color:#1565C0;letter-spacing:-0.3px;}' +
      '#' + BAR_ID + ' .pw-ot dd.is-blank{font-size:13px;font-weight:600;color:#8A94A3;}' +
      '.pw-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:9px;}' +
      '#' + MONTH_ID + '{flex:0 0 auto;width:auto;max-width:150px;height:34px;min-height:34px;margin:0;padding:0 6px;' +
      'border:1px solid #CBD8EC;border-radius:999px;background:#FFFFFF;color:#1B4F9C;font-size:12.5px;' +
      'font-weight:700;letter-spacing:-0.2px;text-overflow:ellipsis;}' +
      '#' + MONTH_ID + ':disabled{color:#8A94A3;background:#F1F4F9;}' +
      '#' + BTN_ID + '{flex:0 0 auto;min-height:34px;padding:0 13px;border:0;border-radius:999px;' +
      'background:#1B64F2;color:#FFFFFF;font-size:12.5px;font-weight:700;letter-spacing:-0.2px;' +
      'box-shadow:0 3px 9px rgba(27,100,242,0.28);cursor:pointer;white-space:nowrap;' +
      'transition:transform 180ms cubic-bezier(.22,1,.36,1),box-shadow 180ms cubic-bezier(.22,1,.36,1);}' +
      '#' + BTN_ID + ':active{transform:translateY(1.5px) scale(.988);box-shadow:0 1px 4px rgba(27,100,242,.22);' +
      'transition-duration:90ms;transition-timing-function:cubic-bezier(.2,0,0,1);}' +
      '#' + BTN_ID + ':disabled{background:#9DB4D8;box-shadow:none;cursor:default;transform:none;}' +
      '@media (prefers-reduced-motion:reduce){#' + BTN_ID + '{transition:none;}#' + BTN_ID + ':active{transform:none;}}' +
      '#' + STATUS_ID + '{flex:1 1 120px;min-width:0;font-size:11.5px;line-height:1.4;' +
      'color:#5B6675;font-weight:600;word-break:keep-all;}' +
      '#' + STATUS_ID + '.is-live{color:#1565C0;}' +
      '#' + STATUS_ID + '.is-warn{color:#A45A00;}' +
      '.pw-chips{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:9px;}' +
      '.pw-chip{display:inline-flex;align-items:baseline;gap:4px;padding:4px 9px;border-radius:999px;' +
      'background:#FFFFFF;border:1px solid #D6E4FA;font-size:11px;font-weight:700;color:#5B6675;' +
      'white-space:nowrap;}' +
      '.pw-chip b{font-size:12px;font-weight:800;color:#1B4F9C;}' +
      '.pw-locked{background:#F1F4F9 !important;color:#5B6675 !important;}';
    (document.head || document.documentElement).appendChild(style);
  }

  /** 제목으로 카드를 찾는다(카드 순서가 바뀌어도 엉뚱한 곳에 넣지 않는다). */
  function panelOf(keyword) {
    var panels = document.querySelectorAll('#payPage .panel');
    for (var i = 0; i < panels.length; i++) {
      var head = panels[i].querySelector('h2');
      if (head && String(head.textContent || '').indexOf(keyword) >= 0) return panels[i];
    }
    return null;
  }

  /** 단추 한 번 — 조그맣게, 「근무표 환산시간」 바로 아래. */
  function ensureBar() {
    if (get(BAR_ID)) return;
    var weighted = get('weighted');
    if (!weighted || !weighted.parentNode) return;
    var panel = panelOf('이번 달 급여') || weighted.parentNode;

    var bar = document.createElement('div');
    bar.id = BAR_ID;

    // ① 연장·특근 수당 — 원본 계산 결과(#otOut)를 그대로 비추는 한 줄.
    var ot = document.createElement('dl');
    ot.className = 'pw-ot';
    var otLabel = document.createElement('dt');
    otLabel.textContent = '연장·특근 수당';
    var otValue = document.createElement('dd');
    otValue.id = OT_ID;
    otValue.className = 'is-blank';
    otValue.textContent = '—';
    ot.appendChild(otLabel);
    ot.appendChild(otValue);

    // ② 불러오기 단추 + 한 줄 안내.
    var row = document.createElement('div');
    row.className = 'pw-bar';
    // v3.54 — 달 칸: 단추 바로 앞에 선다(폭이 모자라면 단추와 함께 다음 줄로 내려간다).
    var month = document.createElement('select');
    month.id = MONTH_ID;
    month.setAttribute('aria-label', '개인 근무표를 불러올 달');
    month.setAttribute('title', '불러올 달');
    month.addEventListener('change', onMonthChange);
    var button = document.createElement('button');
    button.type = 'button';
    button.id = BTN_ID;
    button.textContent = BTN_LABEL;
    button.setAttribute('aria-label', '로그인한 본인 개인 근무표를 서버에서 불러와 채웁니다');
    button.addEventListener('click', load);
    var status = document.createElement('span');
    status.id = STATUS_ID;
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.textContent = GUIDE;
    row.appendChild(month);
    row.appendChild(button);
    row.appendChild(status);

    // ③ 네 항목 — 1.5배 · 0.5배 · 2배 · 기타. 모두 **개인 근무표 서버 값**에서 온 읽기 전용 배지다.
    var chips = document.createElement('div');
    chips.className = 'pw-chips';
    chips.appendChild(chip('1.5배', 'pwChip15'));
    chips.appendChild(chip('0.5배', 'pwChip05'));
    chips.appendChild(chip('2배', 'pwChip20'));
    var extraChip = chip('기타', EXTRA_CHIP_ID);
    extraChip.setAttribute('title', '개인 근무표에서 자동으로 채워집니다 — 임원회의·사무실 요청 추가 연장');
    extraChip.setAttribute('aria-label', '기타 시간 (개인 근무표에서 자동)');
    chips.appendChild(extraChip);

    bar.appendChild(ot);
    bar.appendChild(row);
    bar.appendChild(chips);

    // 환산시간 칸 바로 밑(안내 한 줄 다음)에 넣는다 — 입력·안내를 가리지 않는다.
    var anchor = weighted;
    while (anchor.nextSibling && anchor.nextSibling.nodeType === 1 &&
           anchor.nextSibling.tagName === 'P') {
      anchor = anchor.nextSibling;
    }
    if (anchor.parentNode === panel) panel.insertBefore(bar, anchor.nextSibling);
    else weighted.parentNode.insertBefore(bar, weighted.nextSibling);
    setExtraChip(0);                     // 아직 안 불러왔으면 `기타 -`(bar 가 문서에 붙은 뒤에 세운다)

    // 원본의 「개인 근무표 맨 아래의 환산시간을 그대로 입력하세요」는 손으로 넣는 때의 안내다.
    // 지금은 단추를 누르면 자동으로 채워지므로, 광준님이 「내가 넣어야 하나」로 읽지 않게 그 줄만 바꾼다.
    // (원본 HTML 파일은 그대로 — 화면에 그려진 글자만 바꾼다.)
    var notes = panel.querySelectorAll ? panel.querySelectorAll('p.note') : [];
    for (var n = 0; n < notes.length; n++) {
      if (String(notes[n].textContent || '').indexOf('개인 근무표 맨 아래') >= 0) {
        notes[n].textContent = '「내 근무표 불러오기」를 누르면 위 시간이 개인 근무표에서 자동으로 들어갑니다. 직접 넣어도 됩니다.';
      }
    }

    if (!AVAILABLE) {
      button.disabled = true;
      month.disabled = true;
      setStatus('서버에 연결되면 내 근무표를 불러올 수 있습니다.', 'warn');
    }
    // 달 칸을 이번 달(또는 목록의 가장 최근 달)로 세운다 — 서버 목록은 오면 늘어난다.
    renderMonths();
  }

  function chip(label, id) {
    var el = document.createElement('span');
    el.className = 'pw-chip';
    el.appendChild(document.createTextNode(label));
    var value = document.createElement('b');
    value.id = id;
    value.textContent = '–';
    el.appendChild(value);
    return el;
  }

  /**
   * 기타 배지 — `기타 2시간` / `기타 0.5시간` / 0이면 `기타 -`. 소수 시간도 그대로 보인다.
   */
  function setExtraChip(hours) {
    var el = get(EXTRA_CHIP_ID);
    if (!el) return;
    var value = Math.round((Number(hours) || 0) * 100) / 100;
    var next = Math.abs(value) < 0.001 ? '-' : hoursText(value);
    if (el.textContent !== next) el.textContent = next;
  }

  function setChip(id, hours) {
    var el = get(id);
    if (!el) return;
    var next = (Math.abs(Number(hours) || 0) < 0.001) ? '–' : hoursText(hours);
    if (el.textContent !== next) el.textContent = next;
  }

  function setStatus(text, tone) {
    var el = get(STATUS_ID);
    if (!el) return;
    var cls = 'is-' + (tone || 'idle');
    if (el.className !== cls) el.className = tone ? cls : '';
    if (el.textContent !== text) el.textContent = text;
  }

  /* ── 이름 잠금 ──────────────────────────────────────────────────────── */
  /**
   * 일반 조합원은 **본인 이름으로 잠근다**. 첫 페이지 성명 칸과 명세서 성명 칸을 모두 잠가,
   * 다른 사람 이름을 넣어 남의 근무표·근속을 들여다보는 길을 막는다(관리자는 그대로 둔다).
   */
  function lockName() {
    if (IS_ADMIN || !MY_NAME || nameLocked) return;
    var first = get('pwFirstName');
    var slip = get('slipName');
    if (first) {
      if (first.value !== MY_NAME) {
        first.value = MY_NAME;
        fire(first);              // 사번·근속·처우개선비·연차가 그 자리에서 따라온다
      }
      first.readOnly = true;
      first.setAttribute('aria-readonly', 'true');
      first.setAttribute('title', LOCK_HINT);
      first.classList.add('pw-locked');
    }
    if (slip) {
      if (slip.value !== MY_NAME) {
        slip.value = MY_NAME;
        fire(slip);
      }
      slip.readOnly = true;
      slip.setAttribute('aria-readonly', 'true');
      slip.setAttribute('title', LOCK_HINT);
      slip.classList.add('pw-locked');
    }
    nameLocked = true;
  }

  /* ── 불러오기 ───────────────────────────────────────────────────────── */
  function currentName() {
    if (!IS_ADMIN) return MY_NAME;
    var first = get('pwFirstName');
    var typed = keyOf(first ? first.value : '');
    // 성명 칸이 없거나 비었으면 본인 이름으로 — 빈 이름으로 서버를 부르지 않는다.
    return typed || MY_NAME;
  }

  /* ── 관리자 조회 대상 (vNext-1) ─────────────────────────────────────── */
  /** 관리자이고 지금 성명 칸이 본인 이름과 다르면 — 그 사람이 「현재 조회 대상」이다. */
  function targetKey() {
    if (!IS_ADMIN) return '';
    var first = get('pwFirstName');
    var typed = keyOf(first ? first.value : '');
    if (!typed || typed === MY_NAME) return '';
    return typed;
  }

  /** 상태 줄 머리 — 관리자·타 대상일 때만 `현재 조회 대상: OOO님 · ` (아니면 빈 글자). */
  function targetBanner() {
    var who = targetKey();
    return who ? '현재 조회 대상: ' + who + '님 · ' : '';
  }

  /** 성공 줄 꼬리 — 관리자이고 내가 아닐 때만 ` · OOO님 기준`. */
  function targetSuffix(name) {
    var who = keyOf(name || '') || targetKey();
    if (!IS_ADMIN || !who || who === MY_NAME) return '';
    return ' · ' + who + '님 기준';
  }

  function load() {
    if (busy) return;
    ensureStyle();
    ensureBar();
    var name = currentName();
    if (!name) {
      setStatus('성명을 먼저 넣어 주세요.', 'warn');
      return;
    }
    // v3.54 — 달 칸에서 고른 달. 단추를 누르면 **고른 달** 하나만 서버에서 읽는다.
    var ym = selectedYm();
    busy = true;
    var button = get(BTN_ID);
    if (button) { button.disabled = true; button.textContent = BUSY_LABEL; }
    var pick = get(MONTH_ID);
    if (pick) pick.disabled = true;
    setStatus(ymLabel(ym) + ' 개인 근무표를 서버에서 불러오는 중…', 'idle');
    var bridge = window[BRIDGE];
    var host = window.__pwScheduleHost;
    try {
      if (bridge && typeof bridge.load === 'function') bridge.load(ym, name);
      else if (host && typeof host.load === 'function') host.load(ym, name);
      else throw new Error('no bridge');
    } catch (error) {
      finish();
      setStatus('이 화면에서는 개인 근무표를 불러올 수 없습니다.', 'warn');
      return;
    }
    // 서버가 조용하면 20초 뒤에 손을 뗀다(단추가 영영 잠기지 않게).
    if (timer) window.clearTimeout(timer);
    timer = window.setTimeout(function () {
      if (!busy) return;
      finish();
      setStatus('응답이 없습니다. 잠시 뒤 다시 눌러 주세요.', 'warn');
    }, 20000);
  }

  function finish() {
    busy = false;
    if (timer) { window.clearTimeout(timer); timer = null; }
    var button = get(BTN_ID);
    if (button) {
      button.textContent = BTN_LABEL;
      button.disabled = !AVAILABLE;
    }
    var pick = get(MONTH_ID);
    if (pick) pick.disabled = !AVAILABLE;
  }

  /** 세부 7칸 + 기타 → 환산시간. 원본 계산기와 같은 비중(1.5·0.5·0.5·1.5·2·2.5·2 + 기타 1.5). */
  function weightedOf(detail, extra) {
    var total = 0;
    for (var i = 0; i < HOUR_IDS.length; i++) {
      total += (Number(detail[i]) || 0) * RATIOS[i];
    }
    total += (Number(extra) || 0) * EXTRA_RATIO;
    return Math.round((total + Number.EPSILON) * 1000) / 1000;
  }

  /**
   * 다리(안드로이드·웹앱)가 서버에서 읽은 결과를 넣는 자리.
   *
   *  `{ ok:true, ym, name, version, detail:[7], extra, weighted }`
   *  `{ ok:false, ym, name, reason:'missing'|'forbidden'|'offline'|'unknown'|'nohours'|'unavailable' }`
   */
  PW.apply = function (payload) {
    var data = payload || {};
    var ym = String(data.ym || '');
    var reason = String(data.reason || '');
    if (!data.ok) {
      finish();
      if (reason === 'missing') setStatus(ymLabel(ym) + ' 개인 근무표가 아직 서버에 없습니다.', 'warn');
      else if (reason === 'forbidden') setStatus(IS_ADMIN ? '그 조합원의 근무표를 볼 수 없습니다.' : '본인 근무표만 불러올 수 있습니다.', 'warn');
      else if (reason === 'unknown') setStatus('「' + String(data.name || '') + '」인 조합원을 찾지 못했습니다.', 'warn');
      else if (reason === 'nohours') setStatus('해당 월 근무표 시간 데이터 준비 중입니다. 사무국에서 시간 값을 정리하면 이 달도 바로 불러올 수 있어요.', 'warn');
      else if (reason === 'offline') setStatus('서버에 닿지 못했습니다. 잠시 뒤 다시 눌러 주세요.', 'warn');
      else if (reason === 'unavailable') setStatus('서버에 연결되면 내 근무표를 불러올 수 있습니다.', 'warn');
      else setStatus('개인 근무표를 불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.', 'warn');
      return;
    }
    var detail = data.detail || [];
    // v3.54 — 불러온 달을 달 칸에 맞추고, 원본 「급여월」도 그 달로 맞춘다(1월·7월 정근수당).
    if (isYm(ym)) {
      chosen = ym;
      renderMonths();
    }
    var monthFit = syncPayMonth(ym);
    for (var i = 0; i < HOUR_IDS.length; i++) {
      var el = get(HOUR_IDS[i]);
      if (!el) continue;
      var value = Number(detail[i]) || 0;
      var next = Math.abs(value) < 0.001 ? '' : String(value);
      if (el.value !== next) {
        el.value = next;
        fire(el);                       // 원본의 세부시간 미리보기·자동저장이 따라온다
      }
    }
    // v3.55 — 기타는 읽기 전용 배지. `extraHours`(기타 합계)를 먼저 쓰고, 없는 옛 다리는 `exec` 로 물러선다.
    var extra = Number(data.extra !== undefined && data.extra !== null ? data.extra : data.exec) || 0;
    extraNow = extra;
    setExtraChip(extra);
    setChip('pwChip15', data.h1 !== undefined ? data.h1 : (Number(detail[0]) || 0) + (Number(detail[3]) || 0) + extra);
    setChip('pwChip05', data.h05 !== undefined ? data.h05 : (Number(detail[1]) || 0) + (Number(detail[2]) || 0));
    setChip('pwChip20', data.h20 !== undefined ? data.h20 : (Number(detail[4]) || 0) + (Number(detail[5]) || 0) + (Number(detail[6]) || 0));
    var weightedEl = get('weighted');
    var weighted = data.weighted !== undefined && data.weighted !== null
      ? Number(data.weighted)
      : weightedOf(detail, extra);
    if (weightedEl) {
      var nextWeighted = Math.abs(weighted) < 0.001 ? '' : String(weighted);
      if (weightedEl.value !== nextWeighted) {
        weightedEl.value = nextWeighted;
        fire(weightedEl);               // 시급×환산시간 → 연장·특근 수당·명세서까지 다시 계산
      }
    }
    finish();
    var suffix = data.version ? '(v' + data.version + ')' : '';
    var fit = monthFit ? ' · 급여월 ' + Number(ym.slice(5, 7)) + '월' : '';
    setStatus(ymLabel(ym) + ' 근무표' + suffix + ' 최신 반영' + fit + targetSuffix(data.name), 'live');
    reconcileNote();
  };

  /**
   * vNext-1 — 관리자 조회 대상 이름을 계산기 첫 페이지 성명 칸에 넣는다.
   *   `#pwFirstName` 에 값을 넣고 input·change 를 쏘아 `payroll_profile_assist.js`(사번·근속·처우개선비·연차)가
   *   그 자리에서 따라오게 한다. **시간 값은 채우지 않는다**(불러오기는 단추를 눌렀을 때만).
   */
  PW.setName = function (name) {
    var key = keyOf(name);
    if (!key) return;
    ensureStyle();
    ensureBar();
    var first = get('pwFirstName');
    if (!first) return;
    if (first.value !== key) {
      first.value = key;
      fire(first);
    }
    setStatus(targetBanner() + ymLabel(selectedYm()) + ' 근무표를 불러오려면 단추를 누르세요.', 'idle');
  };

  /**
   * vNext-1 — 조회 대상 전환 때 직전 대상에서 파생된 계산기 입력값을 전부 비운다.
   *   세부 7칸 · 기타 배지 · 1.5배/0.5배/2배 배지 · 환산시간 · 상태 줄 · 연장·특근 수당 줄.
   *   이름·사번·근속·처우개선비는 건드리지 않는다 — 바로 뒤 `PW.setName` 이 다시 채운다.
   */
  PW.reset = function () {
    ensureStyle();
    ensureBar();
    if (timer) { window.clearTimeout(timer); timer = null; }
    busy = false;
    for (var i = 0; i < HOUR_IDS.length; i++) {
      var el = get(HOUR_IDS[i]);
      if (!el) continue;
      if (String(el.value || '') !== '') {
        el.value = '';
        fire(el);
      }
    }
    var weightedEl = get('weighted');
    if (weightedEl && String(weightedEl.value || '') !== '') {
      weightedEl.value = '';
      fire(weightedEl);
    }
    extraNow = 0;
    setExtraChip(0);
    setChip('pwChip15', 0);
    setChip('pwChip05', 0);
    setChip('pwChip20', 0);
    syncOt();
    finish();
    setStatus(targetBanner() + ymLabel(selectedYm()) + ' 근무표를 불러오려면 단추를 누르세요.', 'idle');
  };

  /**
   * 다리가 서버의 달 목록(`app_config/personal_months`)을 알려 주는 자리 (v3.54).
   * `{ ok:true, months:['2027-01','2026-12', …] }` — 달 칸에 그 달들을 더한다.
   */
  PW.months = function (payload) {
    var data = payload || {};
    var list = data.months || [];
    serverMonths = [];
    for (var i = 0; i < list.length; i++) serverMonths.push(String(list[i] || ''));
    renderMonths();
  };

  /**
   * 원본의 「⚠ 계산용 환산시간과 다릅니다」 안내는 기타를 모르고 7칸만 센다.
   * 기타가 있으면 그 줄을 우리 말(기타 포함)로 바꿔, 단추를 다시 누르라는 오해를 남기지 않는다.
   * 안내 줄이 다시 그려지면(세부 칸을 고칠 때) 다시 바뀐다 — 계산기와 명세서 두 줄 모두.
   * v3.55 — 기타는 배지 값(`extraNow`)을 쓴다(손으로 넣던 칸이 없어졌다). 소수 시간도 그대로 적는다.
   */
  function reconcileNote() {
    var value = Number(extraNow) || 0;
    if (Math.abs(value) < 0.001) return;
    var say = '기타 ' + hoursText(value) + '은(는) 환산시간에 이미 더해져 있습니다.';
    var slipSay = '시간대별 입력값 기준 · 기타 ' + hoursText(value) + ' 포함';
    var note = get('hoursFeedback');
    if (note) {
      var text = String(note.textContent || '');
      if ((text.indexOf('다릅니다') >= 0 || text.indexOf('확인') >= 0) && text !== say) note.textContent = say;
    }
    var slip = get('slip-hours-note');
    if (slip) {
      var slipText = String(slip.textContent || '');
      if ((slipText.indexOf('다릅니다') >= 0 || slipText.indexOf('확인') >= 0) && slipText !== slipSay) {
        slip.textContent = slipSay;
      }
    }
  }

  /** 안내 두 줄을 지켜본다 — 원본이 다시 그려도 우리 말로 돌아온다. */
  function watchNotes() {
    reconcileNote();
    if (typeof MutationObserver === 'undefined') return;
    ['hoursFeedback', 'slip-hours-note'].forEach(function (id) {
      var el = get(id);
      if (!el || el.__pwNoteWatched) return;
      el.__pwNoteWatched = true;
      new MutationObserver(reconcileNote).observe(el, { childList: true, characterData: true, subtree: true });
    });
  }

  /* ── 연장·특근 수당 한 줄 ───────────────────────────────────────────── */
  function syncOt() {
    var out = get('otOut');
    var row = get(OT_ID);
    if (!out || !row) return;
    var text = String(out.textContent || '').trim();
    var hours = get('weighted');
    // 아직 환산시간을 넣지 않았으면 0원이 아니라 「—」 — 계산 전이라는 뜻.
    var blank = !text || text.indexOf('필요') >= 0 || text.indexOf('확인') >= 0 ||
      !hours || String(hours.value || '').trim() === '';
    var next = blank ? '—' : text;
    if (row.textContent !== next) row.textContent = next;
    var cls = blank ? 'is-blank' : '';
    if (row.className !== cls) row.className = cls;
  }

  function watchOt() {
    syncOt();
    if (typeof MutationObserver === 'undefined') return;
    var out = get('otOut');
    if (!out || out.__pwWatched) return;
    out.__pwWatched = true;
    new MutationObserver(syncOt).observe(out, { subtree: true, childList: true, characterData: true });
  }

  /* ── 조립 ───────────────────────────────────────────────────────────── */
  function start() {
    ensureStyle();
    ensureBar();
    lockName();
    watchOt();
    watchNotes();
    requestMonths();
  }

  /**
   * 안드로이드 앱과 아이폰 웹앱이 부르는 유일한 입구.
   *   options = { name, admin, available, bridge, loader }
   *     name      로그인한 본인 이름(일반 조합원은 이 이름으로 잠근다)
   *     admin     관리자면 이름을 잠그지 않는다(다른 조합원 선택 가능)
   *     available 서버에 닿는가(false 면 단추를 잠근다 — 시연 모드)
   *     bridge    다리 이름(`AndroidPayrollSchedule` 등). 없으면 `loader` 함수를 쓴다.
   *     loader    function(ym, name) — 웹앱이 자기 Firestore 로 읽어 `apply` 로 돌려준다.
   */
  PW.install = function (options) {
    var ctx = options || {};
    MY_NAME = keyOf(ctx.name || '');
    IS_ADMIN = ctx.admin === true;
    AVAILABLE = ctx.available !== false;
    if (typeof ctx.bridge === 'string' && ctx.bridge) BRIDGE = ctx.bridge;
    if (typeof ctx.loader === 'function') {
      window.__pwScheduleHost = { load: ctx.loader };
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start);
    } else {
      start();
    }
  };
})();
