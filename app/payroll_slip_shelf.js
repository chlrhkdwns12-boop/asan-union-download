/*!
 * v1.5.1 — 아이폰 웹앱 「내 지난 명세서 저장 · 불러오기」
 *
 * 광준님 지시(2026-12-12):
 *   · *"현재 명세서 저장을 한 번이라도 누르면 계정에 저장이 돼야 하고, 지금 누르고 불러오기 눌러도
 *      바로 떠야 한다. 연동 잘해놔."*
 *   · *"만약에 지금 명세서를 저장을 여러 번 누르면 제일 마지막에 누른 걸 최신본으로 그것만 저장해라."*
 *
 * 안드로이드 앱은 같은 카드를 Kotlin(`PayrollSlipShelf.kt`)이 넣고 목록은 앱의 별도 페이지(Compose)가
 * 그린다. 아이폰 웹앱에는 그 페이지가 없어, 이 파일이 **계산기 안에서** 카드와 목록을 함께 그린다.
 *
 *  · 저장 곳은 안드로이드와 **같은 문서**: `members/{uid}/payroll_slips/{ym}` (달마다 1건, 덮어쓰기).
 *    그래서 아이폰에서 저장한 명세서를 안드로이드에서도, 그 반대도 그대로 불러온다.
 *  · 저장이 끝나면 목록을 **서버에서 다시 읽어** 바로 세운다(누르고 나서 기다리지 않는다).
 *  · 여러 번 눌러도 달 문서 하나만 남는다(마지막에 누른 값이 최신본).
 *  · 원본 계산기 HTML 은 한 글자도 고치지 않는다 — 화면에 그려진 뒤 이 스크립트가 더한다.
 * vNext-1(2026-12-21) — 관리자 조회 대상: `SS.setTarget(name, readOnly)` 신설 · 타인 조회 중에는
 *    저장 단추 잠금(「본인 계정에만 저장됩니다」)·목록·상태 문구에 대상 이름 · 미가입 안내 ·
 *    단추 `:active` 무반동 눌림.
 */
(function () {
  var SS = window.PayrollSlipShelf || (window.PayrollSlipShelf = {});
  if (SS.installed) return;
  SS.installed = true;

  var CARD_ID = 'pw-shelf';
  var STYLE_ID = 'pw-shelf-style';
  var SAVE_ID = 'pw-shelf-savebtn';
  var OPEN_ID = 'pw-shelf-openbtn';
  var STATUS_ID = 'pw-shelf-status';
  var LIST_ID = 'pw-shelf-list';
  var STORAGE_KEY = 'asan-payroll-2026-project-v1';
  var INPUTS = ['step', 'tenure', 'contractType', 'treatment', 'weighted', 'familyAllowance', 'payMonth',
    'bonusPaid', 'leave', 'dependents', 'children', 'pension', 'health', 'care', 'employment',
    'adjustment', 'slipName', 'slipNumber', 'slipPosition', 'slipDate',
    'detailHours0', 'detailHours1', 'detailHours2', 'detailHours3', 'detailHours4',
    'detailHours5', 'detailHours6'];
  var SAVE_LABEL = '현재 명세서 저장';
  var OPEN_LABEL = '📂 지난 명세서 불러오기';
  var SUB = '지금 계산한 내 명세서가 내 계정에 저장됩니다';
  var READONLY_LOCK = '본인 계정에만 저장됩니다';
  var PENDING_GUIDE = '미가입 조합원은 저장된 명세서 보관함이 없습니다.';

  var host = null;            // window.__pwSlipHost — 웹앱이 넣는다
  var signedIn = true;
  var busy = false;
  var openList = false;
  var items = [];
  var targetName = '';        // vNext-1 — 관리자가 지금 보고 있는 조합원 이름(없으면 본인)
  var readOnly = false;       // vNext-1 — 타인 조회 중이면 true(저장 잠금 · 읽기만)

  function get(id) { return document.getElementById(id); }

  function fire(el) {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function pad(n) { return (n < 10 ? '0' : '') + String(n); }

  function monthLabel(ym) {
    var p = String(ym || '').split('-');
    return (p[0] || '') + '년 ' + Number(p[1] || 0) + '월';
  }

  function money(n) {
    var v = Math.round(Number(n) || 0);
    return String(v).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '원';
  }

  function digits(text) { return String(text || '').replace(/[^0-9]/g, ''); }

  function amount(id) {
    var el = get(id);
    if (!el) return null;
    var d = digits(el.textContent);
    return d === '' ? null : Number(d);
  }

  function status(text, tone) {
    var el = get(STATUS_ID);
    if (!el) return;
    if (el.textContent !== text) el.textContent = text || '';
    el.setAttribute('data-tone', tone || '');
  }

  /* ── 겉모습 — 안드로이드 카드(v3.21 규격)와 같은 흰 카드·네이비·블루 ───────── */
  function ensureStyle() {
    if (get(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent =
      '#' + CARD_ID + '{margin-top:14px;padding:16px 16px 13px;border-radius:16px;background:#FFFFFF;' +
      'border:1px solid #DDE6F5;box-shadow:0 8px 20px rgba(27,100,242,.10);}' +
      '#' + CARD_ID + ' h2{margin:0 0 4px;font-size:15.5px;font-weight:800;color:#14294D;letter-spacing:-.2px;}' +
      '#' + CARD_ID + ' .pw-shelf-sub{margin:0;font-size:11.5px;line-height:1.55;color:#5B6B85;}' +
      '#' + CARD_ID + ' .pw-shelf-actions{display:flex;align-items:stretch;gap:8px;margin-top:12px;}' +
      '#' + CARD_ID + ' button{border:0;cursor:pointer;font-family:inherit;min-height:46px;' +
      'border-radius:12px;font-size:13px;font-weight:800;letter-spacing:-.2px;' +
      'transition:transform 180ms cubic-bezier(.22,1,.36,1),box-shadow 180ms cubic-bezier(.22,1,.36,1);}' +
      '#' + SAVE_ID + '{flex:1;background:#F1F5FD;color:#1B4FA8;border:1px solid #CBD8EC;}' +
      '#' + OPEN_ID + '{flex:1.2;background:#1B64F2;color:#FFFFFF;box-shadow:0 6px 14px rgba(27,100,242,.28);}' +
      '#' + SAVE_ID + ':active,#' + OPEN_ID + ':active{transform:translateY(1.5px) scale(.988);' +
      'transition-duration:90ms;transition-timing-function:cubic-bezier(.2,0,0,1);}' +
      '#' + OPEN_ID + ':active{box-shadow:0 1px 4px rgba(27,100,242,.22);}' +
      '#' + SAVE_ID + ':disabled,#' + OPEN_ID + ':disabled{background:#E6ECF6;color:#8A94A3;border-color:#D6DEEA;' +
      'box-shadow:none;cursor:default;transform:none;}' +
      '@media (prefers-reduced-motion:reduce){#' + CARD_ID + ' button{transition:none;}' +
      '#' + SAVE_ID + ':active,#' + OPEN_ID + ':active{transform:none;}}' +
      '#' + STATUS_ID + '{min-height:15px;margin:9px 0 0;font-size:11.5px;line-height:1.5;color:#4A6488;}' +
      '#' + STATUS_ID + '[data-tone="ok"]{color:#0E6B57;font-weight:700;}' +
      '#' + STATUS_ID + '[data-tone="warn"]{color:#A8560B;font-weight:700;}' +
      '#' + LIST_ID + '{display:none;margin-top:10px;border-top:1px solid #E7EEF9;padding-top:8px;}' +
      '#' + LIST_ID + '.is-shown{display:block;}' +
      '#' + LIST_ID + ' .pw-shelf-row{display:flex;align-items:center;gap:8px;width:100%;min-height:44px;' +
      'padding:8px 10px;margin-top:6px;border-radius:12px;background:#F7FAFF;border:1px solid #DCE7F8;' +
      'text-align:left;}' +
      '#' + LIST_ID + ' .pw-shelf-row b{font-size:13px;font-weight:800;color:#14294D;letter-spacing:-.2px;}' +
      '#' + LIST_ID + ' .pw-shelf-row span{font-size:11px;font-weight:600;color:#5B6B85;}' +
      '#' + LIST_ID + ' .pw-shelf-row em{margin-left:auto;font-style:normal;font-size:12px;font-weight:800;color:#1B4F9C;}' +
      '#' + LIST_ID + ' .pw-shelf-empty{margin:8px 0 0;font-size:11.5px;color:#5B6B85;}';
    (document.head || document.documentElement).appendChild(style);
  }

  function findVerify() {
    var boxes = document.querySelectorAll('details');
    for (var i = 0; i < boxes.length; i++) {
      var summary = boxes[i].querySelector('summary');
      if (summary && summary.textContent.replace(/\s/g, '') === '명세서로계산확인') return boxes[i];
    }
    return null;
  }

  function hideVerify() {
    var verify = findVerify();
    if (!verify) return;
    verify.hidden = true;
    verify.style.display = 'none';
    verify.setAttribute('data-pw-hidden', '1');
  }

  function buildCard() {
    if (get(CARD_ID)) return true;
    var verify = findVerify();
    var hostPage = verify ? verify.parentNode : get('taxPage');
    if (!hostPage) return false;
    var card = document.createElement('section');
    card.id = CARD_ID;
    card.setAttribute('aria-labelledby', 'pw-shelf-title');
    card.innerHTML =
      '<h2 id="pw-shelf-title">📂 내 지난 명세서</h2>' +
      '<p class="pw-shelf-sub">' + SUB + '</p>' +
      '<div class="pw-shelf-actions">' +
        '<button id="' + SAVE_ID + '" type="button">' + SAVE_LABEL + '</button>' +
        '<button id="' + OPEN_ID + '" type="button">' + OPEN_LABEL + '</button>' +
      '</div>' +
      '<p id="' + STATUS_ID + '" role="status" aria-live="polite"></p>' +
      '<div id="' + LIST_ID + '"></div>';
    if (verify && verify.parentNode === hostPage) hostPage.insertBefore(card, verify);
    else hostPage.appendChild(card);
    get(SAVE_ID).addEventListener('click', save);
    get(OPEN_ID).addEventListener('click', toggleList);
    return true;
  }

  /* ── 저장할 달 — 계산기에 이미 골라 둔 급여월 + 지급일의 해 ─────────────── */
  function yearOf() {
    var date = get('slipDate');
    var value = date ? String(date.value || '') : '';
    if (/^\d{4}-\d{2}-\d{2}/.test(value)) return Number(value.slice(0, 4));
    return new Date().getFullYear();
  }

  function selectedMonth() {
    var monthEl = get('payMonth');
    var month = monthEl ? Number(monthEl.value) : 0;
    if (!month) return null;
    var year = yearOf();
    return { year: year, month: month, ym: year + '-' + pad(month) };
  }

  function collect() {
    var values = {};
    for (var i = 0; i < INPUTS.length; i++) {
      var el = get(INPUTS[i]);
      if (el) values[INPUTS[i]] = el.value;
    }
    return values;
  }

  /* ── 저장 ──────────────────────────────────────────────────────────── */
  function save() {
    if (busy) return;
    if (readOnly) { status(READONLY_LOCK, 'warn'); return; }
    if (!host || !signedIn) {
      status('로그인하면 내 계정에 저장하고 불러올 수 있습니다.', 'warn');
      return;
    }
    var target = selectedMonth();
    if (!target) { status('급여월을 먼저 골라 주세요.', 'warn'); return; }
    var net = amount('slip-deposit');
    if (net === null || net === 0) net = amount('netOut');
    if (net === null || net === 0) {
      status('실수령액이 없습니다 — 급여·공제 입력값을 확인해 주세요.', 'warn');
      return;
    }
    var values = collect();
    var nameEl = get('slipName');
    var payload = {
      ym: target.ym,
      title: target.year + '년 ' + target.month + '월 내 명세서',
      empName: nameEl ? String(nameEl.value || '').trim() : '',
      net: net,
      gross: amount('grossOut') || 0,
      deductions: amount('deductionOut') || 0,
      hourly: amount('hourlyOut') || 0,
      snapshot: JSON.stringify({ version: 1, values: values }),
      values: values
    };
    busy = true;
    setButtons(true);
    status(target.year + '년 ' + target.month + '월 명세서를 저장하는 중…');
    try {
      host.save(JSON.stringify(payload), target.ym);
    } catch (error) {
      busy = false;
      setButtons(false);
      status('저장하지 못했습니다 — 잠시 뒤 다시 시도해 주세요.', 'warn');
    }
  }

  function setButtons(saving) {
    var saveBtn = get(SAVE_ID);
    var openBtn = get(OPEN_ID);
    if (saveBtn) { saveBtn.disabled = saving || readOnly; saveBtn.textContent = saving ? '저장하는 중…' : SAVE_LABEL; }
    if (openBtn) openBtn.disabled = saving;
  }

  /** 제목·안내·저장 단추 잠금 표시를 지금 상태(본인/타인 조회)에 맞춘다. */
  function applyTargetChrome() {
    var card = get(CARD_ID);
    if (!card) return;
    var sub = card.querySelector('.pw-shelf-sub');
    if (sub) {
      sub.textContent = readOnly && targetName
        ? targetName + '님의 명세서를 보고 있습니다 · 새로 저장은 ' + READONLY_LOCK
        : SUB;
    }
    var saveBtn = get(SAVE_ID);
    if (saveBtn) {
      saveBtn.disabled = busy || readOnly;
      saveBtn.setAttribute('title', readOnly ? READONLY_LOCK : '');
    }
  }

  /* ── 목록 ──────────────────────────────────────────────────────────── */
  function toggleList() {
    openList = !openList;
    renderList();
    if (openList) {
      status((readOnly && targetName ? targetName + '님 계정' : '내 계정') + '에 저장된 명세서를 불러오는 중…');
      if (host && typeof host.list === 'function') host.list();
      else status('이 화면에서는 지난 명세서를 볼 수 없습니다.', 'warn');
    } else {
      status('');
    }
  }

  function renderList() {
    var box = get(LIST_ID);
    if (!box) return;
    if (!openList) { box.className = ''; box.innerHTML = ''; return; }
    box.innerHTML = '';
    if (!items.length) {
      var empty = document.createElement('p');
      empty.className = 'pw-shelf-empty';
      empty.textContent = readOnly && targetName
        ? targetName + '님은 저장된 명세서가 없습니다.'
        : '아직 저장한 명세서가 없습니다. [현재 명세서 저장]을 눌러 두세요.';
      box.appendChild(empty);
    } else {
      items.forEach(function (item) {
        var row = document.createElement('button');
        row.type = 'button';
        row.className = 'pw-shelf-row';
        row.setAttribute('data-ym', item.ym);
        var left = document.createElement('div');
        var title = document.createElement('b');
        title.textContent = monthLabel(item.ym);
        var sub = document.createElement('span');
        sub.textContent = '실수령 ' + money(item.net) + (item.savedAt ? ' · 저장함' : '');
        left.appendChild(title);
        left.appendChild(document.createElement('br'));
        left.appendChild(sub);
        var arrow = document.createElement('em');
        arrow.textContent = '불러오기 ›';
        row.appendChild(left);
        row.appendChild(arrow);
        row.addEventListener('click', function () { openSlip(item.ym); });
        box.appendChild(row);
      });
    }
    box.className = 'is-shown';
  }

  function openSlip(ym) {
    if (!host || typeof host.open !== 'function') {
      status('이 화면에서는 지난 명세서를 불러올 수 없습니다.', 'warn');
      return;
    }
    status(monthLabel(ym) + ' 명세서를 여는 중…');
    host.open(ym);
  }

  /* ── 웹앱 → 화면 ────────────────────────────────────────────────────── */
  /** 저장 답 — `{ ok:true, savedAt }` · `{ ok:false, message }` */
  SS.saved = function (payload) {
    var data = payload || {};
    busy = false;
    setButtons(false);
    if (!data.ok) {
      status(String(data.message || '저장하지 못했습니다 — 잠시 뒤 다시 시도해 주세요.'), 'warn');
      return;
    }
    status(String(data.message || '내 계정에 저장했습니다.'), 'ok');
    // 저장 직후 목록을 서버에서 다시 읽는다 — 눌러 두고 불러오기를 누르면 바로 뜬다.
    if (host && typeof host.list === 'function') host.list();
  };

  /** 목록 답 — `{ ok:true, items:[{ym,net,savedAt}] }` · `{ ok:false, items:[], notice }` */
  SS.list = function (payload) {
    var data = payload || {};
    items = Array.isArray(data.items) ? data.items : [];
    renderList();
    if (openList) {
      if (data.notice) { status(String(data.notice), 'warn'); return; }
      var who = readOnly && targetName ? targetName + '님 계정의' : '내 계정의';
      status(items.length
        ? who + ' 명세서 ' + items.length + '건 — 누르면 그 달 입력값이 그대로 돌아옵니다.'
        : (readOnly && targetName
          ? targetName + '님은 저장된 명세서가 없습니다.'
          : '아직 저장한 명세서가 없습니다. [현재 명세서 저장]을 눌러 두세요.'),
        items.length ? 'ok' : '');
    }
  };

  /** 그 달 명세서 복원 — 계산기 입력값을 되살리고 명세서 화면을 연다. */
  SS.apply = function (snapshot, ym) {
    var data = null;
    try { data = JSON.parse(snapshot); } catch (error) { data = null; }
    if (!data || !data.values) {
      status('명세서 입력값을 읽지 못했습니다.', 'warn');
      return;
    }
    var values = data.values;
    for (var i = 0; i < INPUTS.length; i++) {
      var id = INPUTS[i];
      if (!Object.prototype.hasOwnProperty.call(values, id)) continue;
      var el = get(id);
      if (!el) continue;
      var next = String(values[id] === null || values[id] === undefined ? '' : values[id]);
      if (el.tagName === 'SELECT') {
        var found = false;
        for (var j = 0; j < el.options.length; j++) {
          if (el.options[j].value === next) { found = true; break; }
        }
        if (!found) continue;
      }
      if (el.value === next) continue;
      el.value = next;
      fire(el);
    }
    try { window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: 1, values: values })); } catch (error) {}
    if (typeof window.render === 'function') window.render();
    if (typeof window.showPage === 'function') {
      window.showPage('slip');
    } else {
      var tab = get('slipTab');
      if (tab) tab.click();
    }
    status(monthLabel(ym) + (readOnly && targetName ? ' · ' + targetName + '님' : '') + ' 명세서를 불러왔습니다.', 'ok');
    openList = false;
    renderList();
  };

  /** 안내만 바꾸는 자리(웹앱이 오류를 알릴 때). */
  SS.status = status;

  /**
   * vNext-1 — 관리자 조회 대상(이름)과 읽기 전용 여부.
   *   readOnly === true(대상이 나와 다름)면: 저장 단추 잠금(「본인 계정에만 저장됩니다」)·안내·목록 초기화.
   *   목록·열기는 대상의 보관함을 읽는다(host.list/open 이 대상 uid 로 읽는다).
   */
  SS.setTarget = function (name, readOnlyFlag) {
    targetName = String(name || '').replace(/\s+/g, '');
    readOnly = readOnlyFlag === true;
    busy = false;
    openList = false;
    items = [];
    ensureStyle();
    setButtons(false);
    renderList();
    applyTargetChrome();
    if (get(CARD_ID)) {
      if (readOnly && targetName) {
        status('현재 조회 대상: ' + targetName + '님 · [📂 지난 명세서 불러오기]를 누르면 그 조합원의 보관함을 봅니다. ' + READONLY_LOCK + '.');
      } else {
        status('');
      }
    }
  };

  /* ── 조립 ──────────────────────────────────────────────────────────── */
  function start() {
    if (!buildCard()) {
      var tries = 0;
      var again = function () {
        if (get(CARD_ID) || tries++ > 20) return;
        if (buildCard()) { ensureStyle(); hideVerify(); applyTargetChrome(); return; }
        window.setTimeout(again, 150);
      };
      window.setTimeout(again, 150);
      return;
    }
    ensureStyle();
    hideVerify();
    applyTargetChrome();
    if (readOnly && targetName) {
      status('현재 조회 대상: ' + targetName + '님 · [📂 지난 명세서 불러오기]를 누르면 그 조합원의 보관함을 봅니다. ' + READONLY_LOCK + '.');
    } else if (!host || !signedIn) {
      status('로그인하면 내 계정에 명세서를 저장하고 불러올 수 있습니다.', 'warn');
    }
  }

  /**
   * 웹앱이 부르는 입구.
   *   options = { signedIn, host } — host 는 `{ save(json, ym), list(), open(ym) }`
   */
  SS.install = function (options) {
    var ctx = options || {};
    signedIn = ctx.signedIn !== false;
    if (ctx.host) host = ctx.host;
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', start);
    } else {
      start();
    }
  };
})();
