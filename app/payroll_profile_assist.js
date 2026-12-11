/*!
 * v1.5.0 — 급여계산기 보조 스크립트 (성명 · 사번 · 근속 년차 · 처우개선비 · 경고 배너)
 *
 *  아이폰 웹앱(PWA)의 계산기 iframe 에 **안드로이드 앱과 똑같은** 네 스크립트를 넣는다.
 *  그전까지 웹앱에는 이 스크립트가 없어 처우개선비가 기본 7만 원에 머물고, 근속이 「1년/2년」으로
 *  보이고, 호봉-근속이 어긋난 조합을 알려 주는 경고 배너가 없었다.
 *
 *  ⚠ 이 파일은 **손으로 고치지 않는다.**
 *    `asan-union-box/scripts/build_payroll_profile_assist.py` 가
 *    `PayrollAssist.kt` · `PayrollFirstName.kt` 의 스크립트 본문을 **그대로 꺼내** 만든다.
 *    안드로이드 앱과 한 글자도 다르지 않다(Kotlin 을 고치면 그 스크립트를 다시 돌린다).
 *
 *  넣는 차례도 안드로이드 `PayrollCalculatorScreen.kt` 의 onPageFinished 와 같다.
 *  계산기 원본 HTML 은 한 글자도 고치지 않는다 — 페이지가 열린 뒤 이 스크립트만 더한다.
 */
(function () {
  // 두 번 넣어도 리스너가 겹치지 않는다(iframe 이 다시 열리면 새 문서라 다시 돈다).
  if (window.__pwProfileAssist) return;
  window.__pwProfileAssist = { installed: true };


  /* ── ① 성명 → 사번 · 직급 「운전 주임」 (안드로이드 v3.16) ─────────────────────────────────────────────── */
  /* PAYROLL_ASSIST_SCRIPT */
  (function () {
    var roster = {"정종태":"2112","나명선":"1810","이용일":"0926","이훈주":"1008","이충성":"1944","원정빈":"0035","김정태":"1662","박민재":"0006","윤선호":"2101","김영순":"4041","김영진":"0001","정창식":"0004","이용석":"0302","강종환":"1808","최준철":"5114","이종근":"5113","류보영":"5112","이상길":"0040","이정표":"5111","이영환":"5011","전동렬":"4123","신도영":"4122","김공주":"4121","장용":"4011","방민석":"1742","윤길형":"1710","김석주":"4042","박종호":"0011","박일석":"0012","김건홍":"4041","김지원":"4012","김성문":"0039","배종선":"1691","김규덕":"2111","공영진":"3013","최광준":"0005","김규동":"2601","서동빈":"2602","최준호":"1509"};
    var JOB_TITLE = '운전 주임';
    function attach() {
      var name = document.getElementById('slipName');
      var number = document.getElementById('slipNumber');
      var position = document.getElementById('slipPosition');
      function fill(el, next) {
        if (!el || el.value === next) return false;
        el.value = next;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
        return true;
      }
      function sync() {
        fill(position, JOB_TITLE);
        if (!name || !number) return;
        var key = (name.value || '').replace(/\s+/g, '');
        if (!Object.prototype.hasOwnProperty.call(roster, key)) return;
        fill(number, roster[key]);
      }
      if (name) {
        name.addEventListener('input', sync);
        name.addEventListener('change', sync);
        name.addEventListener('blur', sync);
      }
      if (position) {
        // 손으로 지우거나 다른 값을 넣어도 다시 「운전 주임」 으로 돌아온다.
        position.addEventListener('input', sync);
        position.addEventListener('change', sync);
      }
      // 원본의 「입력 초기화」는 이벤트 없이 값을 지운다 — 누른 직후에 다시 채운다.
      document.addEventListener('click', function (event) {
        var target = event.target;
        if (target && target.id === 'clearDraft') window.setTimeout(sync, 0);
      }, true);
      sync();
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', attach);
    } else {
      attach();
    }
  })();

  /* ── ② 근속 「N년차」 표기 · 호봉-근속 경고 배너 (안드로이드 v3.19) ─────────────────────────────────────────────── */
  /* PAYROLL_TENURE_GUARD_SCRIPT */
  (function () {
    var WARN_ID = 'pw-tenure-warning';
    var writing = false;  // 우리가 값을 넣는 중인가(그때 오는 input/change 는 무시)
    function get(id) { return document.getElementById(id); }
    function fire(el) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function stepValue() { var el = get('step'); return el ? Number(el.value) : 0; }
    function tenureValue() { var el = get('tenure'); return el ? Number(el.value) : 0; }
    function maxTenure(step) { return Math.max(0, Math.min(25, step - 1)); }
    // 근속 선택지 이름 — 시작하는 연차 기준(값 0..25 는 계산기 엔진 그대로).
    function tenureLabel(value) {
      if (value <= 0) return '1년차 (1년 미만)';
      if (value >= 25) return '26년차 이상';
      return (value + 1) + '년차';
    }
    function relabel() {
      var el = get('tenure');
      if (!el || !el.options) return;
      for (var i = 0; i < el.options.length; i++) {
        var option = el.options[i];
        var value = Number(option.value);
        if (isNaN(value)) continue;
        var text = tenureLabel(value);
        if (option.textContent !== text) option.textContent = text;
      }
    }
    function setTenure(next) {
      var el = get('tenure');
      if (!el || el.value === String(next)) return;
      writing = true;
      el.value = String(next);
      // 값이 바뀐 뒤 원본이 듣는 이벤트를 직접 쏜다 — 계산·자동저장·화면 갱신이 따라온다.
      fire(el);
      writing = false;
    }
    function removeWarning() {
      var box = get(WARN_ID);
      if (box && box.parentNode) box.parentNode.removeChild(box);
    }
    function showWarning(step) {
      var el = get('tenure');
      if (!el || !el.parentNode) return;
      var wrapper = el.parentNode;
      var box = get(WARN_ID);
      if (!box) {
        box = document.createElement('div');
        box.id = WARN_ID;
        box.setAttribute('role', 'alert');
        box.style.cssText = 'margin:8px 0 0;padding:9px 11px;border-radius:11px;' +
          'background:#FFF4E5;border:1px solid #F0A44B;color:#7A3E00;' +
          'font-size:12.5px;line-height:1.45;font-weight:700;';
        var button = document.createElement('button');
        button.type = 'button';
        button.id = WARN_ID + '-fix';
        button.style.cssText = 'display:block;margin-top:7px;padding:7px 11px;border:0;' +
          'border-radius:9px;background:#1B64F2;color:#FFFFFF;font-size:12px;font-weight:700;';
        button.addEventListener('click', function () {
          setTenure(maxTenure(stepValue()));
          refresh();
        });
        box.appendChild(document.createElement('div'));
        box.appendChild(button);
        wrapper.parentNode.insertBefore(box, wrapper.nextSibling);
      }
      var textNode = box.firstChild;
      var label = box.lastChild;
      var text = '⚠ ' + step + '호봉은 군호봉이 없어도 최대 ' + step + '년차까지입니다 — ' +
        '근속이 다르면 시급이 달라집니다';
      if (textNode.textContent !== text) textNode.textContent = text;
      var fix = step + '년차로 맞추기';
      if (label.textContent !== fix) label.textContent = fix;
    }
    function refresh() {
      var step = stepValue();
      var tenure = tenureValue();
      // 군호봉이 없어도 최대 (호봉)년차까지 — 그보다 큰 근속만 불가능한 조합이다.
      if (step > 0 && tenure >= step) showWarning(step); else removeWarning();
    }
    function attach() {
      var step = get('step');
      var tenure = get('tenure');
      if (!step || !tenure) return;
      // 호봉을 바꿔도 근속은 건드리지 않는다(군호봉 1~3호봉 때문에 사람마다 다르다) — 경고만 새로 계산.
      step.addEventListener('change', refresh);
      step.addEventListener('input', refresh);
      tenure.addEventListener('change', function () { if (!writing) refresh(); });
      tenure.addEventListener('input', function () { if (!writing) refresh(); });
      // 원본의 「입력 초기화」는 값을 기본값으로 되돌린다 — 누른 직후에 다시 점검한다.
      document.addEventListener('click', function (event) {
        var target = event.target;
        if (target && target.id === 'clearDraft') window.setTimeout(function () {
          relabel();
          refresh();
        }, 0);
      }, true);
      relabel();
      // 저장값이 어긋난 채 복원된 경우 — 값을 몰래 고치지 않고 배너로 알린다.
      refresh();
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', attach);
    } else {
      attach();
    }
  })();

  /* ── ③ 성명 → 실제 근속 · 처우개선비 자동 선택 (안드로이드 v3.30) ─────────────────────────────────────────────── */
  /* PAYROLL_INSERVICE_SCRIPT */
  (function () {
    var HIRED = {"이용일":"2017-10-01","이훈주":"2018-10-08","이충성":"2019-04-01","원정빈":"2020-04-01","김정태":"2020-09-01","박민재":"2023-07-01","윤선호":"2021-01-01","김영순":"2023-08-16","정창식":"2019-10-04","최준철":"2025-11-01","이종근":"2025-11-01","류보영":"2025-11-01","이영환":"2025-01-01","전동렬":"2024-12-01","신도영":"2024-12-01","김공주":"2024-12-01","윤길형":"2017-10-23","김석주":"2024-04-01","박종호":"2012-10-11","박일석":"2012-01-06","김건홍":"2024-04-01","김지원":"2024-01-01","김성문":"2017-07-05","배종선":"2020-09-01","김규덕":"2021-11-01","공영진":"2023-01-01","최광준":"2023-01-01","김규동":"2026-02-02","서동빈":"2026-02-02","최준호":"2015-09-02"};
    var LOW = 50000;
    var MID = 70000;
    var HIGH = 100000;
    var writing = false;        // 우리가 값을 넣는 중인가(그때 오는 input·change 는 손으로 고른 것이 아니다)
    var manualTenure = false;   // 사용자가 근속을 직접 골랐다 — 이름이 바뀌기 전까지 지킨다
    var lastName = null;
    function get(id) { return document.getElementById(id); }
    function fire(el) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function nameOf(el) { return ((el && el.value) || '').replace(/\s+/g, ''); }
    // 급여월 → 기준 연·월. 원본에 연도 칸이 없으므로 「오늘에서 가장 가까운 그 달」로 잡는다.
    function period() {
      var now = new Date();
      var el = get('payMonth');
      var month = el ? Number(el.value) : 0;
      if (!(month >= 1 && month <= 12)) month = now.getMonth() + 1;
      var year = now.getFullYear();
      var diff = month - (now.getMonth() + 1);
      if (diff < -6) year = year + 1;
      else if (diff > 6) year = year - 1;
      return { year: year, month: month };
    }
    function lastDay(year, month) { return new Date(year, month, 0).getDate(); }
    // 만 근속 = 입사일부터 그 달 말일까지 꽉 채운 햇수(0 = 1년 미만).
    function completedYears(joined, year, month) {
      var parts = String(joined).split('-');
      var jy = Number(parts[0]), jm = Number(parts[1]), jd = Number(parts[2]);
      var years = year - jy;
      var day = lastDay(year, month);
      if (month < jm || (month === jm && day < jd)) years = years - 1;
      return Math.max(0, Math.min(25, years));
    }
    // 처우개선비 — 1~3년차 5만 · 4~5년차 7만 · 6년차 이상 10만
    function treatmentFor(tenure) {
      var t = Number(tenure);
      if (!(t >= 0)) t = 0;   // 빈 칸·숫자가 아닌 값은 1년 미만으로 본다
      if (t <= 2) return LOW;
      if (t <= 4) return MID;
      return HIGH;
    }
    function setSelect(el, next) {
      if (!el || el.value === String(next)) return false;
      writing = true;
      el.value = String(next);
      fire(el);
      writing = false;
      return true;
    }
    // 처우개선비는 **근속이 정한다** — 예외 없다(v3.31). 촉탁은 계약 금액 그대로 둔다.
    function applyTreatment() {
      var tenureEl = get('tenure');
      var treatmentEl = get('treatment');
      var contractEl = get('contractType');
      if (!tenureEl || !treatmentEl) return;
      if (contractEl && contractEl.value === '1') return;
      setSelect(treatmentEl, treatmentFor(Number(tenureEl.value)));
    }
    // 근속을 바꾸면(손으로 골랐든 이름으로 채워졌든) 처우개선비가 그 연차 구간을 따라간다.
    function onTenure() {
      if (writing) return;
      manualTenure = true;
      applyTreatment();
    }
    function onContract() {
      if (writing) return;
      applyTreatment();
    }
    function sync() {
      var nameEl = get('slipName');
      if (!nameEl) return;
      var name = nameOf(nameEl);
      // 이름이 바뀌었다 — 새 사람에게는 손으로 고른 근속도 남기지 않는다.
      if (name !== lastName) {
        lastName = name;
        manualTenure = false;
      }
      if (!Object.prototype.hasOwnProperty.call(HIRED, name)) {
        // 명부에 없는 이름이어도 처우개선비는 지금 근속을 따른다(예외 없음).
        applyTreatment();
        return;
      }
      var tenureEl = get('tenure');
      var treatmentEl = get('treatment');
      if (!tenureEl || !treatmentEl) return;
      var when = period();
      var tenure = completedYears(HIRED[name], when.year, when.month);
      if (!manualTenure) setSelect(tenureEl, tenure);
      applyTreatment();
    }
    function attach() {
      var nameEl = get('slipName');
      var tenureEl = get('tenure');
      var treatmentEl = get('treatment');
      var monthEl = get('payMonth');
      var contractEl = get('contractType');
      if (nameEl) {
        nameEl.addEventListener('input', sync);
        nameEl.addEventListener('change', sync);
        nameEl.addEventListener('blur', sync);
      }
      if (tenureEl) {
        tenureEl.addEventListener('input', onTenure);
        tenureEl.addEventListener('change', onTenure);
      }
      if (contractEl) {
        contractEl.addEventListener('input', onContract);
        contractEl.addEventListener('change', onContract);
      }
      if (monthEl) {
        monthEl.addEventListener('input', sync);
        monthEl.addEventListener('change', sync);
      }
      // 원본의 「입력 초기화」는 값을 이벤트 없이 되돌린다 — 누른 직후에 다시 맞춘다.
      document.addEventListener('click', function (event) {
        var target = event.target;
        if (target && target.id === 'clearDraft') window.setTimeout(function () {
          lastName = null;
          manualTenure = false;
          sync();
        }, 0);
      }, true);
      sync();
    }
    // 두 번 넣어도 리스너는 한 번만 — 두 번째는 첫 번째 것을 다시 맞추기만 한다.
    if (window.__pwInService) {
      window.__pwInService.resync();
      return;
    }
    window.__pwInService = { resync: function () { sync(); } };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', attach);
    } else {
      attach();
    }
  })();

  /* ── ④ 첫 페이지 성명 칸 · 명세서와 양방향 (안드로이드 v3.32) ─────────────────────────────────────────────── */
  /* PAYROLL_FIRST_NAME_SCRIPT */
  (function () {
    var FIRST_ID = 'pwFirstName';
    var NOTE_ID = 'pwFirstNameNote';
    var STYLE_ID = 'pw-first-name-style';
    var GUIDE = '이름을 넣으면 실제 근속·처우개선비·연차 일수가 저절로 채워집니다. 호봉은 군호봉 때문에 손으로 넣습니다.';
    var CONTRACT_HINT = '촉탁직입니다 — 「촉탁직 여부」를 「예」로 고르고 근속·처우개선비는 손으로 넣습니다.';
    var UNKNOWN_HINT = '명부에 없는 이름입니다 — 사번·근속·처우개선비는 손으로 넣습니다.';
    var ROSTER = ["정종태","나명선","이용일","이훈주","이충성","원정빈","김정태","박민재","윤선호","김영순","김영진","정창식","이용석","강종환","최준철","이종근","류보영","이상길","이정표","이영환","전동렬","신도영","김공주","장용","방민석","윤길형","김석주","박종호","박일석","김건홍","김지원","김성문","배종선","김규덕","공영진","최광준","김규동","서동빈","최준호"];
    var AUTO = ["이용일","이훈주","이충성","원정빈","김정태","박민재","윤선호","김영순","정창식","최준철","이종근","류보영","이영환","전동렬","신도영","김공주","윤길형","김석주","박종호","박일석","김건홍","김지원","김성문","배종선","김규덕","공영진","최광준","김규동","서동빈","최준호"];
    var writing = false;   // 우리가 값을 넣는 중인가(그때 오는 input·change 는 우리가 쏜 것이다)
    var lastNumber = null; // 우리가 채워 둔 사번 — 이름이 바뀌어 그 값이 남으면 지운다(손으로 쓴 값은 그대로)
    function get(id) { return document.getElementById(id); }
    function fire(el) {
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    function keyOf(text) { return String(text || '').replace(/\s+/g, ''); }
    function has(list, value) {
      for (var i = 0; i < list.length; i++) { if (list[i] === value) return true; }
      return false;
    }
    function textOf(el) {
      if (!el) return '';
      if (el.options && el.selectedIndex >= 0) return String(el.options[el.selectedIndex].text || '').trim();
      return String(el.textContent || '').trim();
    }
    // v3.32 — 「입력 초기화」 단추를 한 줄로. 안내 글은 낱말 단위로만 접는다.
    function ensureStyle() {
      if (get(STYLE_ID)) return;
      var style = document.createElement('style');
      style.id = STYLE_ID;
      style.textContent =
        '.pw-name{padding:0 0 11px;margin:0 0 2px;border-bottom:1px solid #DCE7F9;}' +
        '.pw-name>label{color:#3C4552;}' +
        '#' + FIRST_ID + '{font-weight:700;}' +
        '.pw-name .pw-name-note{margin:5px 0 0;font-size:11.5px;line-height:1.45;' +
        'font-weight:400;color:#6B7686 !important;word-break:keep-all;}' +
        '.pw-name .pw-name-note.is-live{color:#1B64F2 !important;font-weight:700;}' +
        '.pw-name .pw-name-note.is-warn{color:#A45A00 !important;font-weight:700;}' +
        '.draft-bar{flex-wrap:nowrap;}' +
        '.draft-bar #draftStatus{flex:1 1 auto;min-width:0;word-break:keep-all;}' +
        '.draft-bar #clearDraft{flex:0 0 auto;white-space:nowrap;}';
      (document.head || document.documentElement).appendChild(style);
    }
    // 「1. 통상시급 계산」 카드 — 제목으로 찾는다(카드 순서가 바뀌어도 엉뚱한 곳에 넣지 않는다).
    function panelOf() {
      var panels = document.querySelectorAll('#payPage .panel');
      for (var i = 0; i < panels.length; i++) {
        var head = panels[i].querySelector('h2');
        if (head && String(head.textContent || '').indexOf('통상시급') >= 0) return panels[i];
      }
      return panels.length ? panels[0] : null;
    }
    function ensureField() {
      if (get(FIRST_ID)) return;
      var panel = panelOf();
      if (!panel) return;
      var basics = panel.querySelector('.basics') || panel;
      var wrap = document.createElement('div');
      wrap.className = 'span pw-name';
      var label = document.createElement('label');
      label.setAttribute('for', FIRST_ID);
      label.textContent = '성명';
      var input = document.createElement('input');
      input.id = FIRST_ID;
      input.type = 'text';
      input.setAttribute('maxlength', '25');
      input.setAttribute('placeholder', '성명 입력');
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('autocapitalize', 'off');
      input.setAttribute('spellcheck', 'false');
      input.setAttribute('enterkeyhint', 'done');
      var note = document.createElement('p');
      note.className = 'pw-name-note';
      note.id = NOTE_ID;
      note.setAttribute('role', 'status');
      note.setAttribute('aria-live', 'polite');
      note.textContent = GUIDE;
      wrap.appendChild(label);
      wrap.appendChild(input);
      wrap.appendChild(note);
      // 호봉·실제 근속 **위**(카드 맨 위)에 넣는다 — 그리드 한 줄을 다 쓴다(.span).
      if (basics.firstChild) basics.insertBefore(wrap, basics.firstChild); else basics.appendChild(wrap);
    }
    // 사번은 성명을 따라 채워진다(v3.16). 다만 **명부에 없는 이름으로 바뀌면**, 앞사람 사번이
    // 그대로 남아 엉뚱한 명세서가 되지 않게 — 우리가 채워 둔 값일 때만 지운다.
    // (손으로 고친 사번은 값이 다르므로 건드리지 않는다 — v3.16 의 규칙 그대로.)
    function syncNumber() {
      var first = get(FIRST_ID);
      var numberEl = get('slipNumber');
      if (!first || !numberEl) return;
      if (has(ROSTER, keyOf(first.value))) {
        lastNumber = keyOf(numberEl.value);
        return;
      }
      if (lastNumber && keyOf(numberEl.value) === lastNumber) {
        writing = true;
        numberEl.value = '';
        fire(numberEl);
        writing = false;
      }
      lastNumber = null;
    }
    // 첫 페이지 → 명세서. 원본이 듣는 input·change 를 쏘아 자동저장·사번·근속·처우개선비까지 잇는다.
    function toSlip() {
      var first = get(FIRST_ID);
      var slip = get('slipName');
      if (first && slip && slip.value !== first.value) {
        writing = true;
        slip.value = first.value;
        fire(slip);
        writing = false;
      }
      // 사번·근속·처우개선비가 다 채워진 **뒤**에 한 줄 요약을 다시 그린다.
      syncNumber();
      refreshNote();
    }
    // 명세서 → 첫 페이지. 명세서에서 고치거나 지난 명세서를 불러오거나 초기화하면 첫 페이지도 따라온다.
    function toFirst() {
      var first = get(FIRST_ID);
      var slip = get('slipName');
      if (first && slip && first.value !== slip.value) {
        writing = true;
        first.value = slip.value;
        writing = false;
      }
      refreshNote();
    }
    // 칸 아래 한 줄 — 이름이 있으면 「사번 0005 · 실제 근속 4년차 · 처우개선비 7만 원 · 연차 16일」.
    // 명부에 없는 이름·촉탁직은 **채워지지 않는 까닭**을 그 자리에서 말해 준다(엉뚱한 근속을 읽어 주지 않는다).
    function refreshNote() {
      var note = get(NOTE_ID);
      var first = get(FIRST_ID);
      if (!note || !first) return;
      var name = keyOf(first.value);
      if (!name) {
        note.className = 'pw-name-note';
        if (note.textContent !== GUIDE) note.textContent = GUIDE;
        return;
      }
      if (!has(ROSTER, name)) {
        note.className = 'pw-name-note is-warn';
        if (note.textContent !== UNKNOWN_HINT) note.textContent = UNKNOWN_HINT;
        return;
      }
      if (!has(AUTO, name)) {
        note.className = 'pw-name-note is-warn';
        if (note.textContent !== CONTRACT_HINT) note.textContent = CONTRACT_HINT;
        return;
      }
      var parts = [];
      var numberEl = get('slipNumber');
      var number = numberEl ? keyOf(numberEl.value) : '';
      if (number) parts.push('사번 ' + number);
      var tenure = textOf(get('tenure'));
      if (tenure) parts.push('실제 근속 ' + tenure);
      var treatment = textOf(get('treatment'));
      if (treatment) parts.push('처우개선비 ' + treatment);
      var annual = textOf(get('annualOut'));
      if (annual) parts.push('연차 ' + annual);
      note.className = 'pw-name-note is-live';
      var next = parts.join(' · ');
      if (note.textContent !== next) note.textContent = next;
    }
    function attach() {
      ensureStyle();
      ensureField();
      var first = get(FIRST_ID);
      var slip = get('slipName');
      if (first) {
        first.addEventListener('input', toSlip);
        first.addEventListener('change', toSlip);
        first.addEventListener('blur', toSlip);
      }
      if (slip) {
        ['input', 'change', 'blur'].forEach(function (type) {
          slip.addEventListener(type, function () { if (!writing) toFirst(); });
        });
      }
      // 근속·처우개선비·급여월·촉탁 여부가 바뀌면 아래 한 줄도 함께 바뀐다.
      ['tenure', 'treatment', 'payMonth', 'contractType'].forEach(function (id) {
        var el = get(id);
        if (!el) return;
        el.addEventListener('input', refreshNote);
        el.addEventListener('change', refreshNote);
      });
      // 원본의 「입력 초기화」는 값을 이벤트 없이 지운다 — 누른 직후에 다시 맞춘다(칸도 함께 비운다).
      document.addEventListener('click', function (event) {
        var target = event.target;
        if (target && target.id === 'clearDraft') window.setTimeout(function () {
          lastNumber = null;
          toFirst();
        }, 0);
      }, true);
      // 기기에 저장된 이름(#slipName ← localStorage)을 첫 페이지 칸에 그대로 보여 준다.
      toFirst();
    }
    // 두 번 넣어도 칸·리스너는 한 번만 — 두 번째는 첫 번째 것을 다시 맞추기만 한다.
    if (window.__pwFirstName) {
      window.__pwFirstName.resync();
      return;
    }
    window.__pwFirstName = {
      resync: function () { ensureStyle(); ensureField(); toFirst(); }
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', attach);
    } else {
      attach();
    }
  })();

})();
