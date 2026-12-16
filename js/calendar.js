// js/calendar.js — 황금 시간대 설정 + 럼블 달력
// 의존: timer.js (getNowMs, getRumblesInRange, getCurrentOrNextRumble, getRumbleByIndex), lang.js (i18n)
//
// 황금 시간대 = 플레이어가 "매일 반복"으로 지정하는 시간 구간(자정을 넘겨도 됨).
// 달력에는 그 달의 럼블을 표시하고, 황금 시간대와 겹치는 럼블은 ★ + 금색으로 강조한다.
(function () {
  "use strict";

  const STORAGE_KEY = "rumbleGoldenTime";
  const DEFAULT_GOLD = { start: "20:00", end: "00:00" };
  const MIN_MS = 60 * 1000;

  // lang.js 에 같은 키가 있으면 그것을 우선 사용, 없으면 [한국어, 영어] 기본값
  const FALLBACK = {
    btn_calendar: ["📅 황금 시간대", "📅 Golden Time"],
    cal_title: ["황금 시간대 달력", "Golden Time Calendar"],
    cal_setting: ["나의 황금 시간대", "My golden time"],
    cal_setting_hint: ["시작과 끝을 고르면 매일 같은 시간으로 적용돼요. 끝이 시작보다 이르면 다음날까지로 계산합니다.", "Applies every day. If the end is earlier than the start, it runs into the next day."],
    cal_from: ["시작", "From"],
    cal_to: ["끝", "To"],
    cal_every_day: ["매일", "Every day"],
    cal_next_day: ["다음날", "next day"],
    cal_presets: ["빠른 선택", "Quick pick"],
    cal_p_afternoon: ["오후", "Afternoon"],
    cal_p_evening: ["저녁", "Evening"],
    cal_p_night: ["밤", "Night"],
    cal_p_late: ["심야", "Late night"],
    cal_invalid: ["시작과 종료 시각이 같을 수 없습니다.", "Start and end must differ."],
    cal_next: ["다음 황금 럼블", "Next golden rumble"],
    cal_none: ["없음", "None"],
    cal_legend_gold: ["황금 시간대와 겹치는 럼블", "Overlaps golden time"],
    cal_legend_rumble: ["일반 럼블", "Regular rumble"],
    cal_today: ["오늘", "Today"],
    cal_close: ["닫기", "Close"],
    cal_overlap: ["겹침", "overlap"],
    cal_no_rumble: ["이 날은 럼블이 없습니다.", "No rumble on this day."],
    cal_ongoing: ["진행 중", "in progress"],
  };

  // ---------- i18n ----------
  function getI18n() {
    return typeof i18n !== "undefined" && i18n ? i18n : {};
  }

  function isKorean() {
    const t = getI18n();
    const sample = (t.weekdays && t.weekdays[0]) || t.rumbleTitle || "";
    return /[가-힣]/.test(sample);
  }

  function L(key) {
    const t = getI18n();
    if (typeof t[key] === "string") return t[key];
    const f = FALLBACK[key];
    return f ? f[isKorean() ? 0 : 1] : key;
  }

  function weekdayNames() {
    const w = getI18n().weekdays;
    if (Array.isArray(w) && w.length === 7) return w;
    return isKorean() ? ["일", "월", "화", "수", "목", "금", "토"] : ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  }

  // ---------- 시간 유틸 (모두 로컬 타임존, DST 안전하게 Date 생성자로 계산) ----------
  function pad(n) {
    return n < 10 ? "0" + n : "" + n;
  }

  function toMinutes(str) {
    const m = /^(\d{1,2}):(\d{2})/.exec(str || "");
    if (!m) return null;
    const h = +m[1];
    const mi = +m[2];
    if (h > 23 || mi > 59) return null;
    return h * 60 + mi;
  }

  function fmtClock(ms) {
    const d = new Date(ms);
    return pad(d.getHours()) + ":" + pad(d.getMinutes());
  }

  function startOfDay(ms) {
    const d = new Date(ms);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }

  function addDays(dayStartMs, n) {
    const d = new Date(dayStartMs);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n).getTime();
  }

  function dayAt(dayStartMs, minutes) {
    const d = new Date(dayStartMs);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, minutes).getTime();
  }

  function fmtMD(ms) {
    const t = getI18n();
    const d = new Date(ms);
    if (t.m !== undefined && t.d !== undefined) return `${d.getMonth() + 1}${t.m} ${d.getDate()}${t.d}`;
    return `${pad(d.getMonth() + 1)}/${pad(d.getDate())}`;
  }

  function fmtMonthTitle(y, m) {
    const t = getI18n();
    if (t.y !== undefined && t.m !== undefined) return `${y}${t.y} ${m + 1}${t.m}`;
    return `${y}-${pad(m + 1)}`;
  }

  function fmtDuration(ms) {
    const t = getI18n();
    const totalMin = Math.round(ms / MIN_MS);
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    let s = "";
    if (h > 0) s += h + (t.h || "h");
    if (m > 0 || h === 0) s += (s ? " " : "") + m + (t.min || "m");
    return s;
  }

  function fmtRange(r) {
    const wd = weekdayNames()[new Date(r.start).getDay()];
    const sameDay = startOfDay(r.start) === startOfDay(r.end);
    return `${fmtMD(r.start)} (${wd}) ${fmtClock(r.start)} – ${sameDay ? "" : fmtMD(r.end) + " "}${fmtClock(r.end)}`;
  }

  // ---------- 황금 시간대 저장/불러오기 ----------
  let gold = loadGold();

  function loadGold() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const o = JSON.parse(raw);
        const s = toMinutes(o && o.start);
        const e = toMinutes(o && o.end);
        if (s !== null && e !== null && s !== e) return { start: o.start, end: o.end };
      }
    } catch (err) {
      /* 저장소 접근 불가 시 기본값 */
    }
    return { start: DEFAULT_GOLD.start, end: DEFAULT_GOLD.end };
  }

  function saveGold() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(gold));
    } catch (err) {
      /* 저장 실패는 무시 (이번 세션에는 계속 적용됨) */
    }
  }

  // [a, b) 구간이 황금 시간대와 겹치는 총 ms.
  // 황금 시간대는 매일 [시작, 종료) 이며 시작 >= 종료면 다음날 종료 시각까지로 본다.
  function goldOverlapMs(a, b) {
    const gs = toMinutes(gold.start);
    const ge = toMinutes(gold.end);
    let total = 0;
    for (let day = addDays(startOfDay(a), -1); day <= b; day = addDays(day, 1)) {
      const s = dayAt(day, gs);
      const e = gs < ge ? dayAt(day, ge) : dayAt(addDays(day, 1), ge);
      const o = Math.min(b, e) - Math.max(a, s);
      if (o > 0) total += o;
    }
    return total;
  }

  // 지금 이후(진행 중 포함) 황금 시간대와 겹치는 첫 럼블
  function findNextGolden() {
    const now = getNowMs();
    let r = getCurrentOrNextRumble(now);
    for (let i = 0; i < 30; i++) {
      const ov = goldOverlapMs(Math.max(r.start, now), r.end);
      if (ov > 0) return { r, ov, ongoing: now >= r.start };
      r = getRumbleByIndex(r.index + 1);
    }
    return null;
  }

  // ---------- DOM ----------
  let overlay = null;
  const refs = {};
  let viewYear = 0;
  let viewMonth = 0;
  let selectedDay = 0;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function build() {
    overlay = el("div", "cal-overlay");
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    const panel = el("div", "cal-panel");
    overlay.appendChild(panel);

    // 헤더
    const head = el("div", "cal-head");
    refs.title = el("h2");
    refs.close = el("button", "cal-close", "✕");
    refs.close.type = "button";
    refs.close.addEventListener("click", closeCalendar);
    head.append(refs.title, refs.close);

    // 황금 시간대 설정
    const setting = el("div", "cal-setting");
    refs.settingLabel = el("div", "cal-setting-label");
    const row = el("div", "cal-setting-row");
    refs.fromLabel = el("span", "cal-fieldlabel");
    refs.start = el("select", "cal-time");
    refs.toLabel = el("span", "cal-fieldlabel");
    refs.end = el("select", "cal-time");
    row.append(refs.fromLabel, refs.start, refs.toLabel, refs.end);

    // 설정 결과를 문장 + 24시간 막대로 바로 보여줌
    refs.preview = el("div", "cal-preview");
    refs.bar = el("div", "cal-bar");
    const barLabels = el("div", "cal-bar-labels");
    ["0", "6", "12", "18", "24"].forEach((h) => barLabels.appendChild(el("span", null, h)));

    refs.presetLabel = el("span", "cal-fieldlabel");
    refs.presets = el("div", "cal-presets");
    const presetRow = el("div", "cal-preset-row");
    presetRow.append(refs.presetLabel, refs.presets);

    refs.hint = el("div", "cal-hint");
    refs.error = el("div", "cal-error");
    setting.append(refs.settingLabel, row, refs.preview, refs.bar, barLabels, presetRow, refs.hint, refs.error);
    refs.start.addEventListener("change", onGoldInput);
    refs.end.addEventListener("change", onGoldInput);

    refs.next = el("div", "cal-next");

    // 월 이동
    const nav = el("div", "cal-nav");
    refs.prev = el("button", "cal-navbtn", "◀");
    refs.nextBtn = el("button", "cal-navbtn", "▶");
    refs.prev.type = refs.nextBtn.type = "button";
    refs.monthTitle = el("div", "cal-month");
    refs.todayBtn = el("button", "cal-navbtn cal-today");
    refs.todayBtn.type = "button";
    nav.append(refs.prev, refs.monthTitle, refs.nextBtn, refs.todayBtn);
    refs.prev.addEventListener("click", () => moveMonth(-1));
    refs.nextBtn.addEventListener("click", () => moveMonth(1));
    refs.todayBtn.addEventListener("click", goToday);

    refs.weekRow = el("div", "cal-grid cal-weekrow");
    refs.grid = el("div", "cal-grid");

    // 범례
    const legend = el("div", "cal-legend");
    const lg1 = el("span", "cal-legend-item");
    lg1.append(el("span", "cal-swatch gold"));
    refs.legendGold = el("span");
    lg1.append(refs.legendGold);
    const lg2 = el("span", "cal-legend-item");
    lg2.append(el("span", "cal-swatch"));
    refs.legendRumble = el("span");
    lg2.append(refs.legendRumble);
    legend.append(lg1, lg2);

    refs.detail = el("div", "cal-detail");

    panel.append(head, setting, refs.next, nav, refs.weekRow, refs.grid, legend, refs.detail);
    document.body.appendChild(overlay);

    // 배경 클릭 / Esc 로 닫기
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeCalendar();
    });
    overlay.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closeCalendar();
    });

    // 달력 조작이 뒤쪽의 게임/캔버스 입력으로 새지 않도록 차단
    ["mousedown", "mouseup", "click", "dblclick", "touchstart", "touchend", "pointerdown", "pointerup", "wheel", "keydown", "keyup", "keypress"].forEach((ev) => {
      overlay.addEventListener(ev, (e) => e.stopPropagation());
    });
  }

  // 30분 단위 선택지 (기존에 저장된 값이 목록에 없으면 그 값도 추가)
  function fillSelects() {
    const slots = [];
    for (let m = 0; m < 1440; m += 30) slots.push(pad(Math.floor(m / 60)) + ":" + pad(m % 60));
    [["start", gold.start], ["end", gold.end]].forEach(([key, val]) => {
      const sel = refs[key];
      const list = slots.includes(val) ? slots : slots.concat(val).sort();
      sel.textContent = "";
      list.forEach((v) => {
        const o = el("option", null, v);
        o.value = v;
        sel.appendChild(o);
      });
      sel.value = val;
    });
    updateEndLabels();
  }

  // 끝 시각이 시작 시각 이하이면 "(다음날)" 표시
  function updateEndLabels() {
    const sm = toMinutes(refs.start.value);
    Array.prototype.forEach.call(refs.end.options, (o) => {
      o.textContent = toMinutes(o.value) <= sm ? `${o.value} (${L("cal_next_day")})` : o.value;
    });
  }

  function onGoldInput() {
    updateEndLabels();
    const s = toMinutes(refs.start.value);
    const e = toMinutes(refs.end.value);
    if (s === null || e === null) return;
    if (s === e) {
      refs.error.textContent = L("cal_invalid");
      return;
    }
    refs.error.textContent = "";
    gold = { start: refs.start.value, end: refs.end.value };
    saveGold();
    render();
  }

  function applyPreset(start, end) {
    gold = { start, end };
    saveGold();
    refs.error.textContent = "";
    fillSelects();
    render();
  }

  function renderSetting() {
    const gs = toMinutes(gold.start);
    const ge = toMinutes(gold.end);
    const cross = ge <= gs;
    const lenMin = cross ? ge + 1440 - gs : ge - gs;
    refs.preview.textContent = `${L("cal_every_day")} ${gold.start} ~ ${cross ? L("cal_next_day") + " " : ""}${gold.end} (${fmtDuration(lenMin * MIN_MS)})`;

    refs.bar.textContent = "";
    const seg = (a, b) => {
      const f = el("div", "cal-bar-fill");
      f.style.left = (a / 1440) * 100 + "%";
      f.style.width = ((b - a) / 1440) * 100 + "%";
      refs.bar.appendChild(f);
    };
    if (cross) {
      seg(0, ge);
      seg(gs, 1440);
    } else {
      seg(gs, ge);
    }

    refs.presets.textContent = "";
    [
      ["cal_p_afternoon", "12:00", "18:00"],
      ["cal_p_evening", "18:00", "22:00"],
      ["cal_p_night", "20:00", "00:00"],
      ["cal_p_late", "22:00", "02:00"],
    ].forEach(([key, s, e]) => {
      const active = gold.start === s && gold.end === e;
      const b = el("button", "cal-preset" + (active ? " active" : ""), `${L(key)} ${s}~${e}`);
      b.type = "button";
      b.addEventListener("click", () => applyPreset(s, e));
      refs.presets.appendChild(b);
    });
  }

  function moveMonth(delta) {
    const d = new Date(viewYear, viewMonth + delta, 1);
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
    render();
  }

  function goToday() {
    const now = getNowMs();
    const d = new Date(now);
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
    selectedDay = startOfDay(now);
    render();
  }

  // ---------- 렌더링 ----------
  function render() {
    refs.title.textContent = L("cal_title");
    refs.settingLabel.textContent = L("cal_setting");
    refs.hint.textContent = L("cal_setting_hint");
    refs.fromLabel.textContent = L("cal_from");
    refs.toLabel.textContent = L("cal_to");
    refs.presetLabel.textContent = L("cal_presets");
    updateEndLabels();
    renderSetting();
    refs.todayBtn.textContent = L("cal_today");
    refs.close.title = L("cal_close");
    refs.close.setAttribute("aria-label", L("cal_close"));
    refs.legendGold.textContent = "★ " + L("cal_legend_gold");
    refs.legendRumble.textContent = L("cal_legend_rumble");
    refs.monthTitle.textContent = fmtMonthTitle(viewYear, viewMonth);

    renderNext();
    renderGrid();
    renderDetail();
  }

  function renderNext() {
    const f = findNextGolden();
    refs.next.textContent = "";
    if (!f) {
      refs.next.textContent = `★ ${L("cal_next")}: ${L("cal_none")}`;
      return;
    }
    let text = `★ ${L("cal_next")}: ${fmtRange(f.r)} · ${L("cal_overlap")} ${fmtDuration(f.ov)}`;
    if (f.ongoing) text += ` (${L("cal_ongoing")})`;
    refs.next.textContent = text;
  }

  function renderGrid() {
    const wd = weekdayNames();
    refs.weekRow.textContent = "";
    wd.forEach((name, i) => refs.weekRow.appendChild(el("div", "cal-wd" + (i === 0 ? " sun" : i === 6 ? " sat" : ""), name)));

    const first = new Date(viewYear, viewMonth, 1);
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const lead = first.getDay();
    const cells = Math.ceil((lead + daysInMonth) / 7) * 7;
    const gridStart = new Date(viewYear, viewMonth, 1 - lead).getTime();
    const gridEnd = addDays(gridStart, cells);
    const rumbles = getRumblesInRange(gridStart, gridEnd);
    const todayStart = startOfDay(getNowMs());

    refs.grid.textContent = "";
    for (let i = 0; i < cells; i++) {
      const dayStart = addDays(gridStart, i);
      const dayEnd = addDays(dayStart, 1);
      const d = new Date(dayStart);

      const segs = rumbles
        .filter((r) => r.start < dayEnd && r.end > dayStart)
        .map((r) => {
          const s = Math.max(r.start, dayStart);
          const e = Math.min(r.end, dayEnd);
          return { s, e, ov: goldOverlapMs(s, e), toMidnight: e === dayEnd };
        });
      const hasGold = segs.some((g) => g.ov > 0);

      let cls = "cal-cell";
      if (d.getMonth() !== viewMonth) cls += " out";
      if (dayStart === todayStart) cls += " today";
      if (dayStart === selectedDay) cls += " selected";
      if (hasGold) cls += " has-gold";

      const cell = el("button", cls);
      cell.type = "button";
      cell.appendChild(el("span", "cal-date", String(d.getDate())));

      const tip = [];
      segs.forEach((g) => {
        const chip = el("div", "cal-chip" + (g.ov > 0 ? " gold" : ""));
        chip.append((g.ov > 0 ? "★ " : "") + fmtClock(g.s));
        chip.append(el("span", "cal-chip-end", "–" + (g.toMidnight ? "24:00" : fmtClock(g.e))));
        cell.appendChild(chip);
        tip.push((g.ov > 0 ? "★ " : "") + fmtClock(g.s) + "–" + (g.toMidnight ? "24:00" : fmtClock(g.e)));
      });
      if (tip.length) cell.title = tip.join("\n");

      cell.addEventListener("click", () => {
        selectedDay = dayStart;
        viewYear = d.getFullYear();
        viewMonth = d.getMonth();
        render();
      });
      refs.grid.appendChild(cell);
    }
  }

  function renderDetail() {
    const dayStart = selectedDay;
    const list = getRumblesInRange(dayStart, addDays(dayStart, 1));
    refs.detail.textContent = "";
    refs.detail.appendChild(el("div", "cal-detail-head", `${fmtMD(dayStart)} (${weekdayNames()[new Date(dayStart).getDay()]})`));
    if (!list.length) {
      refs.detail.appendChild(el("div", "cal-detail-line", L("cal_no_rumble")));
      return;
    }
    list.forEach((r) => {
      const ov = goldOverlapMs(r.start, r.end);
      const text = (ov > 0 ? "★ " : "") + fmtRange(r) + (ov > 0 ? ` · ${L("cal_overlap")} ${fmtDuration(ov)}` : "");
      refs.detail.appendChild(el("div", "cal-detail-line" + (ov > 0 ? " gold" : ""), text));
    });
  }

  // ---------- 열기 / 닫기 ----------
  function openCalendar() {
    if (!overlay) build();
    const now = getNowMs();
    const d = new Date(now);
    viewYear = d.getFullYear();
    viewMonth = d.getMonth();
    selectedDay = startOfDay(now);
    fillSelects();
    refs.error.textContent = "";
    render();
    overlay.classList.add("open");
    refs.close.focus();
  }

  function closeCalendar() {
    if (overlay) overlay.classList.remove("open");
  }

  window.openCalendar = openCalendar;
  window.closeCalendar = closeCalendar;

  // ---------- 버튼 라벨 / 언어 변경 동기화 ----------
  function updateButtonLabel() {
    const b = document.getElementById("calBtn");
    if (b) b.textContent = L("btn_calendar");
  }

  let lastSig = null;
  function syncLanguage() {
    const sig = getI18n().rumbleTitle || "";
    if (sig === lastSig) return;
    lastSig = sig;
    updateButtonLabel();
    if (overlay && overlay.classList.contains("open")) render();
  }

  syncLanguage();
  setInterval(syncLanguage, 1000);
})();