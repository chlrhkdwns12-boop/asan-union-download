/*!
 * v3.57 — 급여계산기 「4대보험 저장 · 불러오기」
 *
 * 광준님 지시(2026-12-12 16:30):
 *   · *"세금계산 입력하는데 옆에다가 버튼 하나 만들자. … 공제, 국민연금 4대보험 공제 있잖아.
 *      국민연금, 건강보험, 그다음에 고용보험, 그다음에 또 하나 … 그 4개 보험을 이제 기존 근무표,
 *      기존 명세서 보고 입력하라고 해놨잖아. 입력을 한 다음에 저장할 수 있게, 옆에 자기 계정에.
 *      우리가 저장해 주자고. 그 계정에. 그러면은 다음에 계산할 때 불러오기 해버리면 또 명세서 보고
 *      안 적어도 그거 금액 그대로 세금에 공제 액수에 4대보험에 넣으면 되잖아."*
 *
 * 이 파일은 **안드로이드 앱과 아이폰 웹앱이 같은 파일을 쓴다**(`app/src/main/assets/` 와
 * `asan-union-download/app/` 에 같은 내용). 계산기 원본 HTML(`payroll_calculator_2026.html`)은
 * 한 글자도 고치지 않는다 — 페이지가 열린 뒤 이 스크립트가 **개인 공제 칸(국민연금·건강보험·
 * 장기요양보험·고용보험) 바로 아래**에 단추 두 개와 안내 한 줄을 더한다.
 *
 *  · [4대보험 저장] — 지금 칸에 있는 네 금액을 **내 계정**(`members/{uid}/payroll_deductions/insurance`)에
 *    담는다. 로그인하지 않았거나 기기 저장 모드면 **이 기기**(localStorage)에 담고 그렇게 알린다.
 *  · [4대보험 불러오기] — 저장해 둔 네 금액을 그대로 채운다. 원본이 듣는 input·change 를 쏘아
 *    전체 공제 합계·실수령액·명세서까지 그 자리에서 다시 계산된다.
 *  · 진입할 때는 **아무것도 채우지 않는다** — 단추를 눌렀을 때만 채운다(직접 넣어 보는 사람을
 *    방해하지 않는다). 원본 계산기의 자동저장(localStorage)은 그대로 둔다.
 *  · 저장한 값은 네 항목 배지로도 보여 준다 — 무엇이 저장돼 있는지 한눈에.
 * vNext-1(2026-12-21) — 관리자 조회 대상: `PD.setTarget(name, readOnly)` 신설 · 타인 조회 중에는
 *    저장 단추 잠금(「본인 계정에만 저장됩니다」)·제목·안내 변경, 이전 대상의 네 금액·배지 초기화 ·
 *    미가입 대상 안내 · 단추 `:active` 무반동 눌림.
 */
(function () {
  var PD = window.PayrollDeductions || (window.PayrollDeductions = {});
  if (PD.installed) return;
  PD.installed = true;

  /* ── 이름들 ─────────────────────────────────────────────────────────── */
  var BAR_ID = 'pwDedBar';
  var SAVE_ID = 'pwDedSaveBtn';
  var LOAD_ID = 'pwDedLoadBtn';
  var STATUS_ID = 'pwDedStatus';
  var CHIPS_ID = 'pwDedChips';
  var STYLE_ID = 'pw-ded-style';
  var STORAGE_KEY = 'asan-payroll-deductions-v1';
  var FIELDS = [
    { id: 'pension', label: '국민연금' },
    { id: 'health', label: '건강보험' },
    { id: 'care', label: '장기요양' },
    { id: 'employment', label: '고용보험' }
  ];
  var SAVE_LABEL = '4대보험 저장';
  var LOAD_LABEL = '4대보험 불러오기';
  var GUIDE = '한 번 저장해 두면 다음 달에 불러오기만 누르면 됩니다.';
  var LOCAL_GUIDE = '로그인 전에는 이 기기에만 저장됩니다.';
  var READONLY_LOCK = '본인 계정에만 저장됩니다';
  var PENDING_GUIDE = '미가입 조합원은 4대보험 정보가 없습니다(가입 후 본인 저장).';

  /* ── 상태 ───────────────────────────────────────────────────────────── */
  var MY_NAME = '';
  var IS_ADMIN = false;
  var AVAILABLE = true;
  var SIGNED_IN = true;
  var BRIDGE = 'AndroidPayrollDeductions';
  var TARGET_NAME = '';            // vNext-1 — 관리자가 지금 보고 있는 조합원 이름(없으면 본인)
  var READ_ONLY = false;           // vNext-1 — 타인 조회 중이면 true(저장 잠금 · 읽기만)
  var busy = false;
  var timer = null;
  var savedAt = 0;                 // 마지막으로 저장된 시각(ms) — 화면에 「저장함」으로 보인다
  var lastValues = null;           // 마지막으로 저장·불러온 네 금액

  function get(id) { return document.getElementById(id); }

  function fire(el) {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  /** 143140 → `143,140원` · 0 → `0원` */
  function money(value) {
    var n = Math.round(Number(value) || 0);
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원';
  }

  /** `2026-12-12` → `2026년 12월 12일` · 없으면 빈 글자. */
  function dateText(ms) {
    var t = Number(ms) || 0;
    if (t <= 0) return '';
    var d = new Date(t);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '년 ' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }

  /** 지금 화면의 네 칸 값 — 빈 칸은 0. */
  function readFields() {
    var values = {};
    for (var i = 0; i < FIELDS.length; i++) {
      var el = get(FIELDS[i].id);
      var raw = el ? String(el.value || '').replace(/[^0-9-]/g, '') : '';
      var n = raw === '' ? 0 : Number(raw);
      values[FIELDS[i].id] = (isFinite(n) && n > 0) ? Math.round(n) : 0;
    }
    return values;
  }

  function totalOf(values) {
    var sum = 0;
    for (var i = 0; i < FIELDS.length; i++) sum += Number(values && values[FIELDS[i].id]) || 0;
    return sum;
  }

  /** 저장 요청에 함께 보내는 이름 — 서버는 로그인한 본인 uid 로만 쓰므로 참고용이다. */
  function nameOf() { return MY_NAME; }

  /* ── 스타일 ─────────────────────────────────────────────────────────── */
  /*
   * v3.61 / v1.5.4 — 계산기 원본 HTML 은 한 바이트도 고치지 않는다(자산 SHA-256 테스트 보호).
   *   대신 이 스크립트가 페이지에 작은 <style> 한 장을 넣어, 계산기 안의 모든 버튼·링크·펼침 단추에
   *   앱·웹앱과 같은 건반식 눌림(2~3px 하강 · 그림자 축소 · 살짝 어두워지는 터치 음영)을 준다.
   */
  function ensureTactileStyle() {
    if (get('pw-tactile-style')) return;
    var style = document.createElement('style');
    style.id = 'pw-tactile-style';
    style.textContent =
      'html{-webkit-tap-highlight-color:transparent;}' +
      'button,a,summary{-webkit-tap-highlight-color:transparent;touch-action:manipulation;}' +
      'button,a,summary{-webkit-transition:transform 190ms cubic-bezier(.22,1,.36,1),box-shadow 190ms cubic-bezier(.22,1,.36,1),filter 190ms ease;' +
      'transition:transform 190ms cubic-bezier(.22,1,.36,1),box-shadow 190ms cubic-bezier(.22,1,.36,1),filter 190ms ease;}' +
      'button:active,.page-switch button:active,.page-next:active,a:active,summary:active{' +
      '-webkit-transform:translateY(2px);transform:translateY(2px);filter:brightness(.94);' +
      'box-shadow:0 1px 2px rgba(16,62,52,.18),inset 0 1px 0 rgba(255,255,255,.25);' +
      'transition-duration:70ms;transition-timing-function:cubic-bezier(.2,0,0,1);}' +
      '.page-next:active,.slip-actions button:active{transform:translateY(3px) scale(.99);}' +
      '@media (prefers-reduced-motion:reduce){button,a,summary{transition:none!important}' +
      'button:active,.page-switch button:active,.page-next:active,a:active,summary:active{transform:none!important;filter:none!important;}}';
    (document.head || document.documentElement).appendChild(style);
  }

  function ensureStyle() {
    ensureTactileStyle();
    if (get(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent =
      // 개인 공제 칸 바로 아래에 붙는 한 덩이 — 페이지의 다른 카드와 같은 옅은 유리 톤.
      '#' + BAR_ID + '{margin:10px 0 2px;padding:11px 12px 10px;border-radius:14px;' +
      'background:linear-gradient(180deg,#F7FAFF 0%,#EDF4FF 100%);border:1px solid #D6E4FA;}' +
      '#' + BAR_ID + ' .pw-ded-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;}' +
      '#' + BAR_ID + ' .pw-ded-title{flex:1 1 100%;margin:0 0 2px;font-size:12.5px;font-weight:800;' +
      'color:#20456F;letter-spacing:-0.2px;}' +
      '#' + SAVE_ID + ',#' + LOAD_ID + '{flex:1 1 0;min-width:0;min-height:40px;padding:0 12px;border-radius:12px;' +
      'font-size:12.5px;font-weight:800;letter-spacing:-0.3px;cursor:pointer;white-space:nowrap;' +
      'font-family:inherit;' +
      'transition:transform 180ms cubic-bezier(.22,1,.36,1),box-shadow 180ms cubic-bezier(.22,1,.36,1);}' +
      '#' + SAVE_ID + '{background:#FFFFFF;color:#1B4FA8;border:1px solid #C3D4EE;}' +
      '#' + LOAD_ID + '{background:#1B64F2;color:#FFFFFF;border:1px solid #1B64F2;' +
      'box-shadow:0 4px 11px rgba(27,100,242,0.26);}' +
      '#' + SAVE_ID + ':active,#' + LOAD_ID + ':active{transform:translateY(1.5px) scale(.988);' +
      'transition-duration:90ms;transition-timing-function:cubic-bezier(.2,0,0,1);}' +
      '#' + LOAD_ID + ':active{box-shadow:0 1px 4px rgba(27,100,242,.22);}' +
      '#' + SAVE_ID + ':disabled,#' + LOAD_ID + ':disabled{background:#E6ECF6;color:#8A94A3;' +
      'border-color:#D6DEEA;box-shadow:none;cursor:default;transform:none;}' +
      '@media (prefers-reduced-motion:reduce){#' + SAVE_ID + ',#' + LOAD_ID + '{transition:none;}' +
      '#' + SAVE_ID + ':active,#' + LOAD_ID + ':active{transform:none;}}' +
      '#' + STATUS_ID + '{margin:8px 0 0;font-size:11.5px;line-height:1.45;color:#5B6675;font-weight:600;' +
      'word-break:keep-all;}' +
      '#' + STATUS_ID + '.is-live{color:#1565C0;}' +
      '#' + STATUS_ID + '.is-ok{color:#0E6B57;}' +
      '#' + STATUS_ID + '.is-warn{color:#A45A00;}' +
      '#' + CHIPS_ID + '{display:none;align-items:center;gap:5px;flex-wrap:wrap;margin-top:8px;}' +
      '#' + CHIPS_ID + '.is-shown{display:flex;}' +
      '#' + CHIPS_ID + ' .pw-ded-chip{display:inline-flex;align-items:baseline;gap:4px;padding:3px 8px;' +
      'border-radius:999px;background:#FFFFFF;border:1px solid #D6E4FA;font-size:10.5px;font-weight:700;' +
      'color:#5B6675;white-space:nowrap;}' +
      '#' + CHIPS_ID + ' .pw-ded-chip b{font-size:11.5px;font-weight:800;color:#1B4F9C;}';
    (document.head || document.documentElement).appendChild(style);
  }

  /* ── 안내 ───────────────────────────────────────────────────────────── */
  function setStatus(text, tone) {
    var el = get(STATUS_ID);
    if (!el) return;
    var cls = tone ? 'is-' + tone : '';
    if (el.className !== cls) el.className = cls;
    if (el.textContent !== text) el.textContent = text;
  }

  /** 네 항목 배지 — 저장·불러오기 뒤에 무엇이 담겨 있는지 그대로 보인다. */
  function showChips(values) {
    var box = get(CHIPS_ID);
    if (!box) return;
    if (!values || totalOf(values) <= 0) {
      box.className = '';
      box.textContent = '';
      return;
    }
    box.textContent = '';
    for (var i = 0; i < FIELDS.length; i++) {
      var chip = document.createElement('span');
      chip.className = 'pw-ded-chip';
      chip.appendChild(document.createTextNode(FIELDS[i].label));
      var b = document.createElement('b');
      b.textContent = money(values[FIELDS[i].id]);
      chip.appendChild(b);
      box.appendChild(chip);
    }
    box.className = 'is-shown';
  }

  /* ── 기기 저장(로그인 전·기기 저장 모드) ─────────────────────────────── */
  function readLocal() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      var data = JSON.parse(raw);
      if (!data || !data.values) return null;
      return data;
    } catch (error) {
      return null;
    }
  }

  function writeLocal(values) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
        version: 1,
        savedAt: Date.now(),
        values: values
      }));
      return true;
    } catch (error) {
      return false;
    }
  }

  /* ── 단추 자리 ──────────────────────────────────────────────────────── */
  function targetGuide() {
    var who = TARGET_NAME ? TARGET_NAME + '님' : '대상';
    return '현재 조회 대상: ' + who + ' · [4대보험 불러오기]를 누르면 그 조합원의 4대보험을 불러옵니다. ' + READONLY_LOCK + '.';
  }

  /** 제목·단추 잠금 표시를 지금 상태(본인/타인 조회)에 맞춘다. */
  function applyTargetChrome() {
    var bar = get(BAR_ID);
    var title = bar ? bar.querySelector('.pw-ded-title') : null;
    if (title) {
      if (READ_ONLY && TARGET_NAME) title.textContent = TARGET_NAME + '님 · 4대보험 불러오기 (저장은 본인만)';
      else title.textContent = SIGNED_IN ? '4대보험 · 내 계정에 저장' : '4대보험 · 이 기기에 저장';
    }
    var saveBtn = get(SAVE_ID);
    if (saveBtn) {
      saveBtn.disabled = !AVAILABLE || READ_ONLY;
      saveBtn.setAttribute('title', READ_ONLY ? READONLY_LOCK : '');
      saveBtn.setAttribute('aria-label', READ_ONLY ? READONLY_LOCK : '지금 넣은 4대보험 금액을 내 계정에 저장합니다');
    }
    var loadBtn = get(LOAD_ID);
    if (loadBtn) {
      loadBtn.disabled = !AVAILABLE;
      loadBtn.setAttribute('aria-label', READ_ONLY && TARGET_NAME
        ? TARGET_NAME + '님의 4대보험을 불러와 채웁니다'
        : '저장해 둔 4대보험 금액을 불러와 채웁니다');
    }
  }

  function ensureBar() {
    if (get(BAR_ID)) return true;
    var pension = get('pension');
    var employment = get('employment');
    if (!pension || !pension.parentNode) return false;
    // 네 칸을 **함께 담은 상자**(원본의 `.grid`) 바로 다음에 세운다.
    // 칸마다 <label> 로 감싸여 있어, 칸의 부모가 아니라 네 칸을 모두 품은 상자를 찾아야
    // 첫 칸과 둘째 칸 사이에 끼어들지 않는다. 「빈칸은 0원으로 계산합니다.」 안내보다 위.
    var grid = pension.parentNode;
    while (grid && grid !== document.body && !(grid.contains(pension) && grid.contains(employment))) {
      grid = grid.parentNode;
    }
    if (!grid || grid === document.body) grid = pension.parentNode;
    var host = grid.parentNode;
    if (!host) return false;

    var bar = document.createElement('div');
    bar.id = BAR_ID;

    var title = document.createElement('p');
    title.className = 'pw-ded-title';
    // 로그인 전에는 계정이 아니라 **이 기기**에 담기므로 제목도 그렇게 적는다.
    title.textContent = SIGNED_IN ? '4대보험 · 내 계정에 저장' : '4대보험 · 이 기기에 저장';

    var row = document.createElement('div');
    row.className = 'pw-ded-row';
    var saveBtn = document.createElement('button');
    saveBtn.type = 'button';
    saveBtn.id = SAVE_ID;
    saveBtn.textContent = SAVE_LABEL;
    saveBtn.setAttribute('aria-label', '지금 넣은 4대보험 금액을 내 계정에 저장합니다');
    saveBtn.addEventListener('click', save);
    var loadBtn = document.createElement('button');
    loadBtn.type = 'button';
    loadBtn.id = LOAD_ID;
    loadBtn.textContent = LOAD_LABEL;
    loadBtn.setAttribute('aria-label', '저장해 둔 4대보험 금액을 불러와 채웁니다');
    loadBtn.addEventListener('click', load);
    row.appendChild(saveBtn);
    row.appendChild(loadBtn);

    var status = document.createElement('p');
    status.id = STATUS_ID;
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.textContent = GUIDE;

    var chips = document.createElement('div');
    chips.id = CHIPS_ID;

    bar.appendChild(title);
    bar.appendChild(row);
    bar.appendChild(status);
    bar.appendChild(chips);

    if (grid.nextSibling) host.insertBefore(bar, grid.nextSibling);
    else host.appendChild(bar);

    if (!AVAILABLE) {
      saveBtn.disabled = true;
      loadBtn.disabled = true;
      setStatus('서버에 연결되면 4대보험을 계정에 저장할 수 있습니다.', 'warn');
    } else if (!SIGNED_IN) {
      setStatus(LOCAL_GUIDE, 'idle');
    }
    applyTargetChrome();
    return true;
  }

  /* ── 저장 ───────────────────────────────────────────────────────────── */
  function save() {
    if (busy) return;
    if (READ_ONLY) { setStatus(READONLY_LOCK, 'warn'); return; }
    if (!ensureBar()) return;
    var values = readFields();
    if (totalOf(values) <= 0) {
      setStatus('국민연금·건강보험·장기요양·고용보험 금액을 먼저 넣어 주세요.', 'warn');
      return;
    }
    // 로그인하지 않았거나 기기 저장 모드 — 이 기기에 담고 그렇게 알린다.
    var bridge = window[BRIDGE];
    var host = window.__pwDeductionHost;
    var remote = AVAILABLE && SIGNED_IN &&
      ((bridge && typeof bridge.save === 'function') || (host && typeof host.save === 'function'));
    if (!remote) {
      if (writeLocal(values)) {
        savedAt = Date.now();
        lastValues = values;
        showChips(values);
        setStatus('이 기기에 저장했습니다. ' + LOCAL_GUIDE, 'ok');
      } else {
        setStatus('저장하지 못했습니다 — 잠시 뒤 다시 눌러 주세요.', 'warn');
      }
      return;
    }
    busy = true;
    var saveBtn = get(SAVE_ID);
    var loadBtn = get(LOAD_ID);
    if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '저장하는 중…'; }
    // 저장이 끝나기 전에 불러오면 옛 값이 올 수 있다 — 그동안 단추를 잠근다.
    if (loadBtn) loadBtn.disabled = true;
    setStatus('내 계정에 저장하는 중…', 'idle');
    var payload = {
      pension: values.pension,
      health: values.health,
      care: values.care,
      employment: values.employment,
      name: nameOf()
    };
    try {
      if (bridge && typeof bridge.save === 'function') bridge.save(JSON.stringify(payload));
      else host.save(JSON.stringify(payload));
    } catch (error) {
      finish();
      setStatus('저장하지 못했습니다 — 잠시 뒤 다시 눌러 주세요.', 'warn');
      return;
    }
    startTimer();
  }

  /* ── 불러오기 ───────────────────────────────────────────────────────── */
  function load() {
    if (busy) return;
    if (!ensureBar()) return;
    var bridge = window[BRIDGE];
    var host = window.__pwDeductionHost;
    var remote = AVAILABLE && SIGNED_IN &&
      ((bridge && typeof bridge.load === 'function') || (host && typeof host.load === 'function'));
    if (!remote) {
      var local = readLocal();
      if (!local || totalOf(local.values) <= 0) {
        setStatus('이 기기에 저장된 4대보험이 없습니다. 지금 금액을 저장해 두세요.', 'warn');
        return;
      }
      applyValues(local.values);
      savedAt = Number(local.savedAt) || 0;
      lastValues = local.values;
      showChips(local.values);
      var when = dateText(savedAt);
      setStatus('이 기기에 저장된 4대보험을 불러왔습니다' + (when ? ' (' + when + ')' : '') + '.', 'ok');
      return;
    }
    busy = true;
    var saveBtn = get(SAVE_ID);
    var loadBtn = get(LOAD_ID);
    if (loadBtn) { loadBtn.disabled = true; loadBtn.textContent = '불러오는 중…'; }
    if (saveBtn) saveBtn.disabled = true;
    setStatus('저장해 둔 4대보험을 불러오는 중…', 'idle');
    try {
      if (bridge && typeof bridge.load === 'function') bridge.load();
      else host.load();
    } catch (error) {
      finish();
      setStatus('불러오지 못했습니다 — 잠시 뒤 다시 눌러 주세요.', 'warn');
      return;
    }
    startTimer();
  }

  function startTimer() {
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
    var saveBtn = get(SAVE_ID);
    if (saveBtn) { saveBtn.textContent = SAVE_LABEL; saveBtn.disabled = !AVAILABLE || READ_ONLY; }
    var loadBtn = get(LOAD_ID);
    if (loadBtn) { loadBtn.textContent = LOAD_LABEL; loadBtn.disabled = !AVAILABLE; }
  }

  /** 네 칸을 채운다 — 원본이 듣는 input·change 를 쏘아 전체 공제·실수령·명세서를 다시 계산. */
  function applyValues(values) {
    for (var i = 0; i < FIELDS.length; i++) {
      var el = get(FIELDS[i].id);
      if (!el) continue;
      var n = Math.round(Number(values && values[FIELDS[i].id]) || 0);
      var next = n > 0 ? String(n) : '';
      if (el.value === next) continue;
      el.value = next;
      fire(el);
    }
  }

  /* ── 다리 → 화면 ────────────────────────────────────────────────────── */
  /**
   * 불러오기 답.
   *   `{ ok:true, pension, health, care, employment, savedAt }`
   *   `{ ok:false, reason:'missing'|'forbidden'|'offline'|'unavailable'|'failed' }`
   */
  PD.apply = function (payload) {
    var data = payload || {};
    var reason = String(data.reason || '');
    if (!data.ok) {
      finish();
      if (reason === 'missing') setStatus(READ_ONLY && TARGET_NAME
        ? TARGET_NAME + '님은 저장된 4대보험이 없습니다.'
        : '저장된 4대보험이 없습니다. 지금 금액을 저장해 두세요.', 'warn');
      else if (reason === 'pending') setStatus(PENDING_GUIDE, 'warn');
      else if (reason === 'forbidden') setStatus(READ_ONLY ? '그 조합원의 4대보험을 불러올 수 없습니다.' : '본인 계정의 4대보험만 불러올 수 있습니다.', 'warn');
      else if (reason === 'offline') setStatus('서버에 닿지 못했습니다. 잠시 뒤 다시 눌러 주세요.', 'warn');
      else if (reason === 'unavailable') setStatus('서버에 연결되면 계정의 4대보험을 불러올 수 있습니다.', 'warn');
      else setStatus('4대보험을 불러오지 못했습니다. 잠시 뒤 다시 눌러 주세요.', 'warn');
      return;
    }
    var values = {
      pension: Math.round(Number(data.pension) || 0),
      health: Math.round(Number(data.health) || 0),
      care: Math.round(Number(data.care) || 0),
      employment: Math.round(Number(data.employment) || 0)
    };
    if (totalOf(values) <= 0) {
      finish();
      setStatus('저장된 4대보험이 없습니다. 지금 금액을 저장해 두세요.', 'warn');
      return;
    }
    applyValues(values);
    savedAt = Number(data.savedAt) || 0;
    lastValues = values;
    showChips(values);
    finish();
    var when = dateText(savedAt);
    setStatus((READ_ONLY && TARGET_NAME ? TARGET_NAME + '님 계정에 저장된 4대보험을 불러왔습니다' : '내 계정에 저장된 4대보험을 불러왔습니다') +
      (when ? ' (' + when + ' 저장)' : '') + ' · 합계 ' + money(totalOf(values)), 'ok');
  };

  /**
   * 저장 답.
   *   `{ ok:true, savedAt }`   `{ ok:false, reason, message }`
   */
  PD.saved = function (payload) {
    var data = payload || {};
    finish();
    if (!data.ok) {
      var say = String(data.message || '');
      if (!say) {
        if (data.reason === 'forbidden') say = '본인 계정에만 저장할 수 있습니다.';
        else if (data.reason === 'offline') say = '서버에 닿지 못했습니다 — 잠시 뒤 다시 눌러 주세요.';
        else say = '저장하지 못했습니다 — 잠시 뒤 다시 눌러 주세요.';
      }
      setStatus(say, 'warn');
      return;
    }
    // 저장 답에는 보통 방금 보낸 값이 함께 온다 — 없으면 지금 칸의 값을 쓴다(방금 저장한 그 값).
    var values = data.values || readFields();
    savedAt = Number(data.savedAt) || Date.now();
    lastValues = values;
    showChips(values);
    var when = dateText(savedAt);
    setStatus('내 계정에 저장했습니다' + (when ? ' (' + when + ')' : '') +
      ' · 합계 ' + money(totalOf(values)), 'ok');
  };

  /** 안내만 바꾸는 자리(다른 스크립트·호스트가 쓴다). */
  PD.status = function (text, tone) { setStatus(String(text || ''), tone); };

  /**
   * vNext-1 — 관리자 조회 대상(이름)과 읽기 전용 여부.
   *   readOnly === true(대상이 나와 다름)면: 저장 단추 잠금(「본인 계정에만 저장됩니다」)·제목·안내를 바꾸고
   *   이전 대상에서 불러온 네 금액·배지·상태를 먼저 비운다. 불러오기는 그대로 할 수 있다.
   */
  PD.setTarget = function (name, readOnly) {
    TARGET_NAME = String(name || '').replace(/\s+/g, '');
    READ_ONLY = readOnly === true;
    ensureStyle();
    if (!ensureBar()) return;
    if (timer) { window.clearTimeout(timer); timer = null; }
    busy = false;
    var saveBtn = get(SAVE_ID);
    var loadBtn = get(LOAD_ID);
    if (saveBtn) saveBtn.textContent = SAVE_LABEL;
    if (loadBtn) loadBtn.textContent = LOAD_LABEL;
    applyValues({ pension: 0, health: 0, care: 0, employment: 0 });
    savedAt = 0;
    lastValues = null;
    showChips(null);
    applyTargetChrome();
    if (!AVAILABLE) { setStatus('서버에 연결되면 4대보험을 계정에 저장할 수 있습니다.', 'warn'); return; }
    if (!SIGNED_IN) { setStatus(LOCAL_GUIDE, 'idle'); return; }
    setStatus(READ_ONLY ? targetGuide() : GUIDE, 'idle');
  };

  /* ── 조립 ───────────────────────────────────────────────────────────── */
  function start() {
    ensureStyle();
    if (!ensureBar()) {
      // 원본이 화면을 다 그린 뒤에 붙는다 — 잠깐 기다렸다 다시 시도한다.
      var tries = 0;
      var again = function () {
        if (get(BAR_ID) || tries++ > 20) return;
        ensureStyle();
        if (ensureBar()) return;
        window.setTimeout(again, 150);
      };
      window.setTimeout(again, 150);
    }
  }

  /**
   * 안드로이드 앱과 아이폰 웹앱이 부르는 유일한 입구.
   *   options = { name, admin, available, signedIn, bridge }
   *     name      로그인한 본인 이름(표시·감사용)
   *     admin     관리자 여부(지금은 저장·불러오기가 본인 것만이라 표시에만 쓴다)
   *     available 서버에 닿는가(false 면 단추를 잠근다)
   *     signedIn  로그인했는가(false 면 이 기기에 저장·불러오기)
   *     bridge    다리 이름(`AndroidPayrollDeductions`). 없으면 `window.__pwDeductionHost` 를 쓴다.
   */
  PD.install = function (options) {
    var ctx = options || {};
    MY_NAME = String(ctx.name || '').replace(/\s+/g, '');
    IS_ADMIN = ctx.admin === true;
    AVAILABLE = ctx.available !== false;
    SIGNED_IN = ctx.signedIn !== false;
    if (typeof ctx.bridge === 'string' && ctx.bridge) BRIDGE = ctx.bridge;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start);
    } else {
      start();
    }
  };
})();
