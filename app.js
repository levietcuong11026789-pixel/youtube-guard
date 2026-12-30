// Nhắc Con • YouTube Guard — Parent Web PWA
// Chỉ đọc/ghi trong nhánh gốc `youtube_guard/` của dự án cham-cong-be-yeu

firebase.initializeApp(firebaseConfig);
const db = firebase.database();
const rootRef = db.ref(YG_ROOT);

// Khớp với Calendar.DAY_OF_WEEK của Android: CN=1, T2=2 .. T7=7
const DAYS_META = [
  { key: 'day_2', label: 'Thứ 2', jsDay: 1 },
  { key: 'day_3', label: 'Thứ 3', jsDay: 2 },
  { key: 'day_4', label: 'Thứ 4', jsDay: 3 },
  { key: 'day_5', label: 'Thứ 5', jsDay: 4 },
  { key: 'day_6', label: 'Thứ 6', jsDay: 5 },
  { key: 'day_7', label: 'Thứ 7', jsDay: 6 },
  { key: 'day_1', label: 'Chủ nhật', jsDay: 0 },
  { key: 'holiday', label: 'Ngày lễ', jsDay: -1 }
];

const WINDOWS_META = [
  { key: 'BED', label: 'Giờ đi ngủ', defStart: 21 * 60, defEnd: 7 * 60, defSkip: false },
  { key: 'NOON', label: 'Nghỉ trưa', defStart: 12 * 60, defEnd: 13 * 60 + 30, defSkip: false },
  { key: 'STUDY', label: 'Giờ học tối', defStart: 19 * 60, defEnd: 20 * 60 + 30, defSkip: true }
];

const LIMIT_OPTIONS = [];
for (let m = 0; m <= 360; m += 15) LIMIT_OPTIONS.push(m);

const HOLIDAY_MODES = ['Tắt', 'Chỉ hôm nay', 'Bật dài ngày'];

let state = {
  unlocked: sessionStorage.getItem('yg_unlocked') === '1',
  pinInput: '',
  config: defaultConfig(),
  daily: {},
  devices: {},
  history: {}
};

function defaultConfig() {
  return {
    parentPin: '1234',
    holidayMode: 0,
    holidayDate: null,
    manualLockDate: null,
    limits: {
      day_2: 90, day_3: 90, day_4: 90, day_5: 90, day_6: 90,
      day_7: 120, day_1: 120, holiday: 120
    },
    windows: {
      BED: { enabled: false, start: 1260, end: 420, skipHoliday: false },
      NOON: { enabled: false, start: 720, end: 810, skipHoliday: false },
      STUDY: { enabled: false, start: 1140, end: 1230, skipHoliday: true }
    },
    sessionMinutes: 0,
    restMinutes: 5,
    endBreakEpoch: 0
  };
}

function todayKey(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function androidDayKey(d = new Date()) {
  // JS getDay(): Sun=0..Sat=6 -> Android Calendar: Sun=1, Mon=2..Sat=7
  return `day_${d.getDay() + 1}`;
}

function formatDuration(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatMinutesText(min) {
  if (min === 0) return 'Không giới hạn';
  if (min < 60) return `${min} phút`;
  const h = Math.floor(min / 60);
  const rem = min % 60;
  return rem === 0 ? `${h} giờ` : `${h}g ${rem}p`;
}

function minToTimeStr(min) {
  const h = Math.floor(((min % 1440) + 1440) % 1440 / 60);
  const m = ((min % 1440) + 1440) % 1440 % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function timeStrToMin(str) {
  const [h, m] = (str || '00:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 2400);
}

function friendlyAppName(pkg) {
  if (!pkg) return 'Không xem YouTube';
  if (pkg.includes('youtube.tvkids') || pkg.includes('youtube.kids')) return 'YouTube Kids';
  if (pkg.includes('youtube.tvmusic') || pkg.includes('youtube.music')) return 'YouTube Music';
  if (pkg.includes('youtube')) return 'YouTube';
  return pkg;
}

function isHolidayToday() {
  const c = state.config;
  return c.holidayMode === 2 || (c.holidayMode === 1 && c.holidayDate === todayKey());
}

function effectiveLimitMinutes() {
  const limits = state.config.limits || {};
  const key = isHolidayToday() ? 'holiday' : androidDayKey();
  const val = limits[key];
  return typeof val === 'number' ? val : 90;
}

function totalUsedTodayMs() {
  const byDev = (state.daily && state.daily.byDevice) || {};
  return Object.values(byDev).reduce((sum, v) => sum + (Number(v) || 0), 0);
}

// ===== PIN SCREEN =====
function updatePinDots() {
  const spans = document.querySelectorAll('#pin-dots span');
  spans.forEach((sp, i) => sp.classList.toggle('filled', i < state.pinInput.length));
}

function unlockApp() {
  state.unlocked = true;
  sessionStorage.setItem('yg_unlocked', '1');
  document.getElementById('pin-screen').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  renderAll();
}

function lockAppScreen() {
  state.unlocked = false;
  state.pinInput = '';
  sessionStorage.removeItem('yg_unlocked');
  updatePinDots();
  document.getElementById('pin-error').textContent = 'Nhập mã PIN 4 số';
  document.getElementById('pin-error').classList.remove('err');
  document.getElementById('app').classList.add('hidden');
  document.getElementById('pin-screen').classList.remove('hidden');
}

document.querySelectorAll('.pin-keypad button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const k = btn.dataset.key;
    const errEl = document.getElementById('pin-error');
    errEl.classList.remove('err');
    if (k === 'C') {
      state.pinInput = state.pinInput.slice(0, -1);
      updatePinDots();
      return;
    }
    if (k === 'OK') {
      verifyPin();
      return;
    }
    if (state.pinInput.length < 4) {
      state.pinInput += k;
      updatePinDots();
      if (state.pinInput.length === 4) setTimeout(verifyPin, 120);
    }
  });
});

function verifyPin() {
  const expected = state.config.parentPin || '1234';
  if (state.pinInput === expected) {
    state.pinInput = '';
    updatePinDots();
    unlockApp();
  } else {
    state.pinInput = '';
    updatePinDots();
    const errEl = document.getElementById('pin-error');
    errEl.textContent = 'Sai mã PIN! Thử lại nhé.';
    errEl.classList.add('err');
  }
}

// ===== FIREBASE LISTENERS =====
let currentDayStr = todayKey();
let dailyRef = null;

function subscribeDaily(dayStr) {
  if (dailyRef) dailyRef.off();
  currentDayStr = dayStr;
  dailyRef = rootRef.child(`daily/${dayStr}`);
  dailyRef.on('value', (snap) => {
    state.daily = snap.val() || {};
    if (state.unlocked) renderHome();
  });
}

function initFirebaseListeners() {
  db.ref('.info/connected').on('value', (snap) => {
    const online = snap.val() === true;
    const el = document.getElementById('conn-status');
    el.textContent = online ? 'Đã kết nối thời gian thực ✓' : 'Mất kết nối mạng…';
    el.style.color = online ? '#70edcb' : '#f3d37a';
  });

  rootRef.child('config').on('value', (snap) => {
    const val = snap.val();
    if (!val) {
      const initCfg = { ...defaultConfig(), updatedAt: Date.now(), updatedBy: 'parent-web' };
      rootRef.child('config').set(initCfg);
      state.config = initCfg;
    } else {
      const def = defaultConfig();
      state.config = {
        ...def,
        ...val,
        limits: { ...def.limits, ...(val.limits || {}) },
        windows: {
          BED: { ...def.windows.BED, ...((val.windows && val.windows.BED) || {}) },
          NOON: { ...def.windows.NOON, ...((val.windows && val.windows.NOON) || {}) },
          STUDY: { ...def.windows.STUDY, ...((val.windows && val.windows.STUDY) || {}) }
        }
      };
    }
    if (state.unlocked) renderAll();
  });

  subscribeDaily(todayKey());

  rootRef.child('devices').on('value', (snap) => {
    state.devices = snap.val() || {};
    if (state.unlocked) renderDevices();
  });

  // Load 7-day history
  rootRef.child('daily').orderByKey().limitToLast(7).on('value', (snap) => {
    state.history = snap.val() || {};
    if (state.unlocked) renderHistory();
  });

  // Midnight check
  setInterval(() => {
    const d = todayKey();
    if (d !== currentDayStr) subscribeDaily(d);
  }, 30000);
}

// ===== WRITE HELPERS =====
function updateConfig(patch) {
  return rootRef.child('config').update({
    ...patch,
    updatedAt: Date.now(),
    updatedBy: 'parent-web'
  });
}

// ===== ACTIONS =====
document.getElementById('btn-lock-app').addEventListener('click', lockAppScreen);

document.getElementById('btn-toggle-lock').addEventListener('click', async () => {
  const today = todayKey();
  const isLocked = state.config.manualLockDate === today;
  await updateConfig({ manualLockDate: isLocked ? null : today });
  showToast(isLocked ? 'Đã MỞ KHÓA YouTube trên TV & điện thoại!' : 'Đã KHÓA YouTube ngay lập tức!');
});

document.querySelectorAll('[data-grant]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const minutes = Number(btn.dataset.grant);
    const today = todayKey();
    const ref = rootRef.child(`daily/${today}`);
    if (minutes < 0) {
      await ref.update({ free: true });
      await updateConfig({ manualLockDate: null });
      showToast('Đã mở Tự do xem hôm nay!');
    } else {
      const usedMs = totalUsedTodayMs();
      const limit = effectiveLimitMinutes();
      const curBonus = Number(state.daily.bonusMinutes) || 0;
      const base = Math.max(curBonus, Math.ceil(usedMs / 60000) - limit);
      await ref.update({ bonusMinutes: base + minutes });
      await updateConfig({ manualLockDate: null });
      showToast(`Đã thưởng thêm +${minutes} phút!`);
    }
  });
});

document.getElementById('btn-holiday-toggle').addEventListener('click', async () => {
  const next = ((state.config.holidayMode || 0) + 1) % 3;
  await updateConfig({
    holidayMode: next,
    holidayDate: next === 1 ? todayKey() : null
  });
  showToast(`Chế độ Ngày lễ: ${HOLIDAY_MODES[next]}`);
});

document.getElementById('btn-reset-today').addEventListener('click', async () => {
  if (!confirm('Đặt lại toàn bộ thời gian xem hôm nay trên TV và điện thoại về 0?')) return;
  const today = todayKey();
  const nextEpoch = (Number(state.daily.resetEpoch) || 0) + 1;
  await rootRef.child(`daily/${today}`).update({
    byDevice: null,
    bonusMinutes: 0,
    free: false,
    resetEpoch: nextEpoch
  });
  showToast('Đã đặt lại thời gian xem hôm nay về 0!');
});

document.getElementById('sel-session-min').addEventListener('change', async (e) => {
  await updateConfig({ sessionMinutes: Number(e.target.value) });
  showToast('Đã cập nhật lịch nghỉ mắt');
});

document.getElementById('sel-rest-min').addEventListener('change', async (e) => {
  await updateConfig({ restMinutes: Number(e.target.value) });
  showToast('Đã cập nhật thời gian nghỉ mắt');
});

document.getElementById('btn-end-break').addEventListener('click', async () => {
  await updateConfig({ endBreakEpoch: Date.now() });
  showToast('Đã kết thúc nghỉ mắt trên các thiết bị!');
});

document.getElementById('btn-save-pin').addEventListener('click', async () => {
  const input = document.getElementById('input-new-pin');
  const pin = input.value.trim();
  if (!/^\d{4}$/.test(pin)) {
    showToast('PIN phải gồm đúng 4 chữ số!');
    return;
  }
  await updateConfig({ parentPin: pin });
  input.value = '';
  showToast('Đã đổi mã PIN thành công!');
});

// ===== TABS =====
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tab}`));
  });
});

// ===== RENDER =====
function renderAll() {
  renderHome();
  renderDevices();
  renderSchedule();
  renderHistory();
}

function renderHome() {
  const today = todayKey();
  const limit = effectiveLimitMinutes();
  const bonus = Number(state.daily.bonusMinutes) || 0;
  const free = state.daily.free === true || limit === 0;
  const usedMs = totalUsedTodayMs();
  const totalMin = limit + bonus;
  const remainingMs = free ? 0 : Math.max(0, totalMin * 60000 - usedMs);
  const isManualLocked = state.config.manualLockDate === today;

  document.getElementById('today-date-pill').textContent = `Hôm nay • ${today}`;

  const badge = document.getElementById('global-status-badge');
  if (isManualLocked) {
    badge.textContent = 'Đang tạm khóa';
    badge.classList.add('locked');
  } else if (!free && remainingMs === 0) {
    badge.textContent = 'Đã hết giờ';
    badge.classList.add('locked');
  } else if (free) {
    badge.textContent = 'Tự do hôm nay';
    badge.classList.remove('locked');
  } else {
    badge.textContent = 'Đang hoạt động';
    badge.classList.remove('locked');
  }

  document.getElementById('remaining-time').textContent = free ? 'Không giới hạn' : formatDuration(remainingMs);
  document.getElementById('remaining-label').textContent = isManualLocked
    ? 'Bố/Mẹ đang khóa YouTube trên mọi thiết bị'
    : (free ? 'Con được xem không giới hạn hôm nay' : 'Thời gian còn lại dùng chung TV & Điện thoại');

  const pct = free ? 100 : (totalMin > 0 ? Math.max(0, Math.min(100, Math.round((remainingMs / (totalMin * 60000)) * 100))) : 0);
  document.getElementById('progress-fill').style.width = `${pct}%`;

  const usedMin = Math.floor(usedMs / 60000);
  document.getElementById('used-summary').textContent = `Đã xem: ${usedMin} phút`;
  document.getElementById('limit-summary').textContent = free
    ? 'Hạn mức: Không giới hạn'
    : `Hạn mức: ${limit}p` + (bonus > 0 ? ` (+${bonus}p thưởng)` : '');

  const lockBtn = document.getElementById('btn-toggle-lock');
  if (isManualLocked) {
    lockBtn.textContent = '🔓 Mở khóa YouTube ngay';
    lockBtn.className = 'btn-primary btn-unlock-state';
  } else {
    lockBtn.textContent = '🛑 Khóa YouTube ngay hôm nay';
    lockBtn.className = 'btn-primary btn-danger-state';
  }

  document.getElementById('btn-holiday-toggle').textContent = `🎉 Ngày lễ: ${HOLIDAY_MODES[state.config.holidayMode || 0]}`;
}

function renderDevices() {
  const entries = Object.entries(state.devices || {});
  document.getElementById('device-count').textContent = `${entries.length} thiết bị`;
  const list = document.getElementById('device-list');
  if (entries.length === 0) {
    list.innerHTML = `<div class="empty-state">
      Chưa thấy TV hay điện thoại nào kết nối.<br />
      Cài file APK lên TV Sony hoặc điện thoại Android là thiết bị sẽ tự hiện ở đây.
    </div>`;
    return;
  }

  entries.sort((a, b) => (b[1].lastSeen || 0) - (a[1].lastSeen || 0));
  list.innerHTML = '';
  for (const [id, dev] of entries) {
    const icon = dev.type === 'tv' ? '📺' : '📱';
    const isFresh = dev.online && dev.lastSeen && (Date.now() - dev.lastSeen < 120000);
    const dotClass = dev.watching && isFresh ? 'watching' : (isFresh ? 'online' : '');
    const statusText = dev.locked && isFresh
      ? 'Đang bị khóa'
      : (dev.watching && isFresh
        ? `Đang xem ${friendlyAppName(dev.currentApp)}`
        : (isFresh ? 'Đang bật • Sẵn sàng' : 'Ngoại tuyến'));
    const localMin = Math.floor((Number(dev.localUsedMs) || 0) / 60000);

    const item = document.createElement('div');
    item.className = 'device-item';
    item.innerHTML = `
      <div class="device-left">
        <div class="device-icon">${icon}</div>
        <div style="min-width:0">
          <div class="device-name">${escapeHtml(dev.name || id)}</div>
          <div class="device-sub">
            <span class="dot ${dotClass}"></span>${escapeHtml(statusText)} · Máy này: ${localMin}p
          </div>
        </div>
      </div>
      <button class="rename-btn">Đổi tên</button>
    `;
    item.querySelector('.rename-btn').addEventListener('click', async () => {
      const next = prompt('Nhập tên mới cho thiết bị (VD: TV Sony Phòng Khách):', dev.name || '');
      if (next && next.trim()) {
        await rootRef.child(`devices/${id}/name`).set(next.trim());
        showToast('Đã đổi tên thiết bị!');
      }
    });
    list.appendChild(item);
  }
}

function renderSchedule() {
  // 1. Daily limits
  const limitsEl = document.getElementById('limits-list');
  limitsEl.innerHTML = '';
  for (const d of DAYS_META) {
    const curVal = state.config.limits ? state.config.limits[d.key] : 90;
    const row = document.createElement('div');
    row.className = 'setting-row';
    const optionsHtml = LIMIT_OPTIONS.map((m) =>
      `<option value="${m}" ${m === curVal ? 'selected' : ''}>${formatMinutesText(m)}</option>`
    ).join('');
    row.innerHTML = `
      <div class="setting-name">${d.label}</div>
      <select class="select-input">${optionsHtml}</select>
    `;
    row.querySelector('select').addEventListener('change', async (e) => {
      const v = Number(e.target.value);
      await rootRef.child(`config/limits/${d.key}`).set(v);
      await updateConfig({});
      showToast(`Đã lưu ${d.label}: ${formatMinutesText(v)}`);
    });
    limitsEl.appendChild(row);
  }

  // 2. Block windows
  const winEl = document.getElementById('windows-list');
  winEl.innerHTML = '';
  for (const w of WINDOWS_META) {
    const cur = (state.config.windows && state.config.windows[w.key]) || {
      enabled: false, start: w.defStart, end: w.defEnd, skipHoliday: w.defSkip
    };
    const card = document.createElement('div');
    card.className = 'window-card';
    card.innerHTML = `
      <div class="window-head">
        <span class="setting-name">${w.label}</span>
        <label style="display:flex;align-items:center;gap:6px;font-size:13px;">
          <input type="checkbox" class="win-toggle" ${cur.enabled ? 'checked' : ''} />
          <span>${cur.enabled ? 'Đang bật' : 'Tắt'}</span>
        </label>
      </div>
      <div class="window-times">
        <input type="time" class="time-input win-start" value="${minToTimeStr(cur.start)}" />
        <span>đến</span>
        <input type="time" class="time-input win-end" value="${minToTimeStr(cur.end)}" />
      </div>
    `;
    const saveWin = async () => {
      const enabled = card.querySelector('.win-toggle').checked;
      const start = timeStrToMin(card.querySelector('.win-start').value);
      const end = timeStrToMin(card.querySelector('.win-end').value);
      await rootRef.child(`config/windows/${w.key}`).update({ enabled, start, end });
      await updateConfig({});
      showToast(`Đã lưu ${w.label}`);
    };
    card.querySelector('.win-toggle').addEventListener('change', saveWin);
    card.querySelector('.win-start').addEventListener('change', saveWin);
    card.querySelector('.win-end').addEventListener('change', saveWin);
    winEl.appendChild(card);
  }

  document.getElementById('sel-session-min').value = String(state.config.sessionMinutes || 0);
  document.getElementById('sel-rest-min').value = String(state.config.restMinutes || 5);
}

function renderHistory() {
  const el = document.getElementById('history-chart');
  const days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const key = todayKey(d);
    const rec = state.history[key] || {};
    const byDev = rec.byDevice || {};
    const ms = Object.values(byDev).reduce((s, v) => s + (Number(v) || 0), 0);
    days.push({ key, label: i === 0 ? 'Hôm nay' : key.slice(5), min: Math.round(ms / 60000) });
  }
  const maxMin = Math.max(60, ...days.map((x) => x.min));
  el.innerHTML = days.map((x) => `
    <div class="hist-row">
      <span>${x.label}</span>
      <div class="hist-bar-bg">
        <div class="hist-bar-fill" style="width:${Math.round((x.min / maxMin) * 100)}%"></div>
      </div>
      <span style="text-align:right;font-weight:600;">${x.min}p</span>
    </div>
  `).join('');
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

// ===== BOOT =====
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

initFirebaseListeners();
if (state.unlocked) unlockApp();
