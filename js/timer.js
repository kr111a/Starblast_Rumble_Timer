// js/timer.js 전체 코드

// [신규] 타이머 창 토글 시스템
function toggleContainer() {
  const container = document.getElementById("mainContainer");
  const openBtn = document.getElementById("openBtn");

  if (!container || !openBtn) return;

  if (container.style.display === "none") {
    container.style.display = "inline-block";
    openBtn.style.display = "none";
  } else {
    container.style.display = "none";
    openBtn.style.display = "block";
  }
}

// ==========================================
// 1. 럼블 스케줄 (타이머 + 달력 공용)
// ==========================================

const isDebug = false;
const debugTimeStr = "2026-05-18T00:00+09:00";

const HOUR_MS = 60 * 60 * 1000;
const RUMBLE_BASE_START = Date.UTC(2026, 11, 27, 8, 0, 0); // 2026-12-27 17:00 KST (업데이트 후 게임에서 확인한 시작)
const RUMBLE_DURATION = 8 * HOUR_MS; // 럼블 지속 시간
const RUMBLE_CYCLE = 64 * HOUR_MS; // 시작~시작 주기

// 다른 스크립트가 참조하고 있을 수 있어 기존 이름 유지
const BASE_START_TIME = RUMBLE_BASE_START;

// 디버그 모드: 고정 시각에서 "흐르는" 시계 (기존에는 시각이 멈춰 있었음)
const DEBUG_OFFSET = isDebug ? new Date(debugTimeStr).getTime() - Date.now() : 0;

function getNowMs() {
  return Date.now() + DEBUG_OFFSET;
}

// n번째 럼블 (n = 0 이 기준 시작). 구간은 [start, end) 반열린 구간
function getRumbleByIndex(n) {
  const start = RUMBLE_BASE_START + n * RUMBLE_CYCLE;
  return { index: n, start, end: start + RUMBLE_DURATION };
}

// 아직 끝나지 않은 가장 이른 럼블 (진행 중이면 그 럼블, 아니면 다음 럼블)
// 기존: while 루프로 매초 기준점부터 반복 → 산술 계산으로 대체
function getCurrentOrNextRumble(nowMs) {
  const n = Math.max(0, Math.floor((nowMs - RUMBLE_BASE_START - RUMBLE_DURATION) / RUMBLE_CYCLE) + 1);
  return getRumbleByIndex(n);
}

// [fromMs, toMs) 와 겹치는 모든 럼블
function getRumblesInRange(fromMs, toMs) {
  const list = [];
  let n = Math.max(0, Math.floor((fromMs - RUMBLE_BASE_START - RUMBLE_DURATION) / RUMBLE_CYCLE) + 1);
  for (;; n++) {
    const r = getRumbleByIndex(n);
    if (r.start >= toMs) break;
    list.push(r);
  }
  return list;
}

function updateTimer() {
  // 💡 i18n 데이터가 아직 안 들어왔으면 대기 (선언 자체가 없을 때 ReferenceError 방지용 typeof)
  if (typeof i18n === "undefined" || !i18n || !i18n.rumbleTitle) return;

  const t = i18n;
  const nowMs = getNowMs();
  const { start: targetStart, end: targetEnd } = getCurrentOrNextRumble(nowMs);
  const isRumbleActive = nowMs >= targetStart && nowMs < targetEnd;

  let displayTitle = "";
  let displayInfo = "";
  let displayCountdown = "";

  if (isRumbleActive) {
    displayTitle = t.rumbleTitle;
    displayInfo = t.rumbleInfo;
    displayCountdown = formatTime(targetEnd - nowMs) + (t.end || "");
  } else {
    const nextDate = new Date(targetStart);

    displayTitle = t.waitInfo;
    // 💡 보내주신 JSON의 y, m, d 키로 한국어/영어 날짜 포맷팅 반영
    displayInfo = `${t.start || ""}: ${nextDate.getFullYear()}${t.y || ""} ${nextDate.getMonth() + 1}${t.m || ""} ${nextDate.getDate()}${t.d || ""} (${getWeekday(nextDate)}) ${formatAMPM(nextDate)}`;
    displayCountdown = formatLongTime(nowMs, targetStart);
  }

  // 무지개 LED 로직
  const timerElement = document.getElementById("countdown");
  if (!timerElement) return;

  const timeLeftMs = targetStart - nowMs;
  const isLessToOneHour = !isRumbleActive && timeLeftMs > 0 && timeLeftMs < HOUR_MS;

  timerElement.classList.remove("rumble", "rainbow");

  if (isRumbleActive) {
    timerElement.classList.add("rumble");
  } else if (isLessToOneHour) {
    timerElement.classList.add("rainbow");
    const minutesLeft = timeLeftMs / (1000 * 60);
    const speed = 0.2 + (minutesLeft / 60) * 1.8;
    timerElement.style.setProperty("--speed", `${speed}s`);
  } else {
    timerElement.style.removeProperty("--speed");
  }

  const h1Element = document.querySelector("h1");
  const infoElement = document.querySelector(".info");

  if (h1Element) h1Element.innerHTML = displayTitle;
  if (infoElement) infoElement.innerHTML = displayInfo;
  timerElement.innerHTML = displayCountdown;
}

// ------------ 시간 포맷 보조 함수들 (보내주신 JSON 키값 완전 매칭) ------------

// 남은 시간은 "올림" 초 단위로 표시 (내림이면 0.x초가 남아도 0초로 보이고 1초 늦게 바뀜)
function splitSeconds(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return {
    days: Math.floor(total / 86400),
    hours: Math.floor((total % 86400) / 3600),
    minutes: Math.floor((total % 3600) / 60),
    seconds: total % 60,
    totalHours: Math.floor(total / 3600),
  };
}

function formatTime(ms) {
  const t = (typeof i18n !== "undefined" && i18n) || {};
  const p = splitSeconds(ms);

  return `${p.totalHours}${t.h || ""} ${p.minutes}${t.min || ""} ${p.seconds}${t.s || ""}`;
}

// setMonth 는 1/31 + 1개월 = 3/3 처럼 넘치므로 말일로 보정
function addMonthsClamped(date, n) {
  const d = new Date(date.getTime());
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() + n);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

function formatLongTime(nowMs, targetMs) {
  const t = (typeof i18n !== "undefined" && i18n) || {};
  const now = new Date(nowMs);
  const target = new Date(targetMs);

  let months = 0;
  while (addMonthsClamped(now, months + 1) <= target) months++;

  const remainTime = targetMs - addMonthsClamped(now, months).getTime();
  const p = splitSeconds(remainTime);

  let res = "";
  if (months > 0) res += `${months}${t.mo || ""}`;
  if (p.days > 0 || months > 0) res += `${p.days}${t.dayLabel || ""}`;

  return res + `${p.hours}${t.h || ""} ${p.minutes}${t.min || ""} ${p.seconds}${t.s || ""}${t.remain || ""}`;
}

function getWeekday(date) {
  return typeof i18n !== "undefined" && i18n && i18n.weekdays ? i18n.weekdays[date.getDay()] : "";
}

function formatAMPM(date) {
  const t = (typeof i18n !== "undefined" && i18n) || {};
  let hours = date.getHours();
  let minutes = date.getMinutes();
  const ampm = hours >= 12 ? t.pm || "오후" : t.am || "오전";

  hours = hours % 12;
  hours = hours ? hours : 12;
  minutes = minutes < 10 ? "0" + minutes : minutes;

  return `${ampm} ${hours}:${minutes}`;
}

// 💡 즉시 1회 갱신(첫 1초 동안 "계산 중..."이 보이던 문제) + 1초마다 갱신
updateTimer();
setInterval(updateTimer, 1000);