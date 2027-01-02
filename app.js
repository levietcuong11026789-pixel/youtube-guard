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

const DEFAULT_QUICK_MESSAGES = [
  { label: '🍚 5p nữa ăn cơm', text: '5 phút nữa đi ăn cơm nhé con!' },
  { label: '📚 Đi học bài', text: 'Tắt TV đi học bài con nhé!' },
  { label: '😴 Chuẩn bị ngủ', text: 'Chuẩn bị đi ngủ nào con ơi!' },
  { label: '👀 Ngồi xa TV', text: 'Ngồi xa màn hình ra con nhé!' }
];

let state = {
  unlocked: sessionStorage.getItem('yg_unlocked') === '1',
  pinInput: '',
  editingPresets: false,
  config: defaultConfig(),
  daily: {},
  devices: {},
  history: {},
  logs: {},
  lastDailySyncAt: Date.now()
};

function defaultConfig() {
  return {
    parentPin: '123456',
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
    sessionEnabled: false,
    sessionIntervalMinutes: 15,
    sessionMinutes: 0,
    sessionLock: true,
    sessionIcon: 'eye',
    voiceEnabled: true,
    quickMessages: DEFAULT_QUICK_MESSAGES.map((x) => ({ ...x })),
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

// ===== THEME & CUSTOM PHOTO WALLPAPER =====
function resolveThemeByTime() {
  const h = new Date().getHours();
  if (h >= 6 && h < 17) return 'daylight';
  if (h >= 17 && h < 20) return 'sunset';
  return 'aurora';
}

function applyTheme(themePref) {
  const valid = ['auto', 'aurora', 'sunset', 'forest', 'daylight'];
  const pref = valid.includes(themePref) ? themePref : 'auto';
  const effective = pref === 'auto' ? resolveThemeByTime() : pref;
  document.body.dataset.theme = effective;
  localStorage.setItem('yg_theme', pref);
  document.querySelectorAll('.theme-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.theme === pref);
  });
}

function applyCustomPhoto(dataUrl) {
  const el = document.getElementById('bg-custom-photo');
  const clearBtn = document.getElementById('btn-clear-photo');
  if (dataUrl) {
    el.style.backgroundImage = `url("${dataUrl}")`;
    el.classList.remove('hidden');
    clearBtn.classList.remove('hidden');
  } else {
    el.style.backgroundImage = '';
    el.classList.add('hidden');
    clearBtn.classList.add('hidden');
  }
}

document.querySelectorAll('.theme-chip').forEach((btn) => {
  btn.addEventListener('click', () => {
    applyTheme(btn.dataset.theme);
    showToast(`Đã đổi hình nền: ${btn.textContent.trim()}`);
  });
});

document.getElementById('btn-pick-photo').addEventListener('click', () => {
  document.getElementById('input-bg-photo').click();
});

document.getElementById('input-bg-photo').addEventListener('change', (e) => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1080;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        const ratio = Math.min(maxDim / w, maxDim / h);
        w = Math.round(w * ratio);
        h = Math.round(h * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const compressed = canvas.toDataURL('image/jpeg', 0.72);
      try {
        localStorage.setItem('yg_bg_photo', compressed);
        applyCustomPhoto(compressed);
        showToast('Đã đặt ảnh nền gia đình!');
      } catch {
        showToast('Ảnh quá lớn, anh chọn ảnh nhẹ hơn nhé!');
      }
    };
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
  e.target.value = '';
});

document.getElementById('btn-clear-photo').addEventListener('click', () => {
  localStorage.removeItem('yg_bg_photo');
  applyCustomPhoto(null);
  showToast('Đã xóa ảnh nền, quay lại hình nền động!');
});

setInterval(() => {
  if ((localStorage.getItem('yg_theme') || 'auto') === 'auto') {
    applyTheme('auto');
  }
}, 600000);

// ===== PIN SCREEN =====
function expectedPin() {
  return String(state.config.parentPin || '123456');
}

function renderPinDotsLayout() {
  const len = expectedPin().length;
  const container = document.getElementById('pin-dots');
  if (container.children.length !== len) {
    container.innerHTML = '<span></span>'.repeat(len);
  }
  const errEl = document.getElementById('pin-error');
  if (!errEl.classList.contains('err')) {
    errEl.textContent = `Nhập mã PIN ${len} số`;
  }
  updatePinDots();
}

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
  document.getElementById('pin-error').classList.remove('err');
  renderPinDotsLayout();
  document.getElementById('app').classList.add('hidden');
  document.getElementById('pin-screen').classList.remove('hidden');
}

document.querySelectorAll('.pin-keypad button').forEach((btn) => {
  btn.addEventListener('click', () => {
    const k = btn.dataset.key;
    const errEl = document.getElementById('pin-error');
    errEl.classList.remove('err');
    const targetLen = expectedPin().length;
    if (k === 'C') {
      state.pinInput = state.pinInput.slice(0, -1);
      updatePinDots();
      return;
    }
    if (k === 'OK') {
      verifyPin();
      return;
    }
    if (state.pinInput.length < targetLen) {
      state.pinInput += k;
      updatePinDots();
      if (state.pinInput.length === targetLen) setTimeout(verifyPin, 120);
    }
  });
});

function verifyPin() {
  const expected = expectedPin();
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
let logsRef = null;

function subscribeDaily(dayStr) {
  if (dailyRef) dailyRef.off();
  if (logsRef) logsRef.off();
  currentDayStr = dayStr;
  dailyRef = rootRef.child(`daily/${dayStr}`);
  dailyRef.on('value', (snap) => {
    state.daily = snap.val() || {};
    state.lastDailySyncAt = Date.now();
    if (state.unlocked) renderHome();
  });
  logsRef = rootRef.child(`logs/${dayStr}`);
  logsRef.limitToLast(15).on('value', (snap) => {
    state.logs = snap.val() || {};
    if (state.unlocked) renderTimeline();
  });
}

function pushLog(text) {
  return rootRef.child(`logs/${todayKey()}`).push({
    ts: firebase.database.ServerValue.TIMESTAMP,
    text
  });
}

function sendTvMessage(text) {
  const clean = (text || '').trim();
  if (!clean) return Promise.resolve();
  return rootRef.child('message').set({
    id: Date.now(),
    text: clean,
    from: 'Bố/Mẹ'
  }).then(() => pushLog(`💬 Nhắn TV: "${clean}"`));
}

// ===== CONFIRM MODAL =====
function openConfirmModal({ title, desc, okText = 'Xác nhận', danger = true, showNote = false }) {
  return new Promise((resolve) => {
    const backdrop = document.getElementById('confirm-modal');
    const titleEl = document.getElementById('modal-title');
    const descEl = document.getElementById('modal-desc');
    const noteEl = document.getElementById('modal-note');
    const okBtn = document.getElementById('modal-ok');
    const cancelBtn = document.getElementById('modal-cancel');

    titleEl.textContent = title;
    descEl.textContent = desc;
    okBtn.textContent = okText;
    okBtn.className = danger ? 'btn-primary btn-danger-state' : 'btn-primary btn-unlock-state';
    okBtn.style.margin = '0';
    okBtn.style.minHeight = '42px';
    okBtn.style.fontSize = '14px';

    noteEl.value = '';
    noteEl.classList.toggle('hidden', !showNote);
    backdrop.classList.remove('hidden');

    const cleanup = (result) => {
      backdrop.classList.add('hidden');
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      backdrop.onclick = null;
      resolve(result);
    };
    okBtn.onclick = () => cleanup({ confirmed: true, note: noteEl.value.trim() });
    cancelBtn.onclick = () => cleanup({ confirmed: false, note: '' });
    backdrop.onclick = (e) => { if (e.target === backdrop) cleanup({ confirmed: false, note: '' }); };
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
      const hasSessionEnabled = typeof val.sessionEnabled === 'boolean';
      const rawSessionMin = Number(val.sessionMinutes) || 0;
      const sessionEnabled = hasSessionEnabled ? val.sessionEnabled : rawSessionMin > 0;
      const sessionIntervalMinutes = Math.max(1, Math.min(180,
        Number(val.sessionIntervalMinutes) || (rawSessionMin > 0 ? rawSessionMin : def.sessionIntervalMinutes)
      ));
      const sessionLock = val.sessionLock !== false;
      const validIcons = ['eye', 'bear', 'clock', 'star', 'bell', 'heart'];
      const sessionIcon = validIcons.includes(val.sessionIcon) ? val.sessionIcon : 'eye';
      const voiceEnabled = val.voiceEnabled !== false;
      const rawMsgs = Array.isArray(val.quickMessages)
        ? val.quickMessages
        : (val.quickMessages && typeof val.quickMessages === 'object' ? Object.values(val.quickMessages) : null);
      const quickMessages = rawMsgs
        ? rawMsgs.filter((m) => m && m.text).map((m) => ({
            label: String(m.label || m.text).trim().slice(0, 32),
            text: String(m.text).trim().slice(0, 100)
          }))
        : (val.quickMessages === false ? [] : DEFAULT_QUICK_MESSAGES.map((x) => ({ ...x })));
      state.config = {
        ...def,
        ...val,
        sessionEnabled,
        sessionIntervalMinutes,
        sessionMinutes: sessionEnabled ? sessionIntervalMinutes : 0,
        sessionLock,
        sessionIcon,
        voiceEnabled,
        quickMessages,
        restMinutes: Math.max(1, Math.min(60, Number(val.restMinutes) || def.restMinutes)),
        limits: { ...def.limits, ...(val.limits || {}) },
        windows: {
          BED: { ...def.windows.BED, ...((val.windows && val.windows.BED) || {}) },
          NOON: { ...def.windows.NOON, ...((val.windows && val.windows.NOON) || {}) },
          STUDY: { ...def.windows.STUDY, ...((val.windows && val.windows.STUDY) || {}) }
        }
      };
    }
    renderPinDotsLayout();
    if (state.unlocked) renderAll();
  });

  subscribeDaily(todayKey());

  rootRef.child('devices').on('value', (snap) => {
    state.devices = snap.val() || {};
    if (state.unlocked) {
      renderDevices();
      renderLiveBanner();
    }
  });

  // Load 7-day history
  rootRef.child('daily').orderByKey().limitToLast(7).on('value', (snap) => {
    state.history = snap.val() || {};
    if (state.unlocked) renderHistory();
  });

  // Smooth 1s UI tick when any device is actively watching
  setInterval(() => {
    if (state.unlocked && getWatchingDevices().length > 0) {
      renderHome();
    }
  }, 1000);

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
  if (!isLocked) {
    const res = await openConfirmModal({
      title: 'Khóa YouTube ngay?',
      desc: 'Tất cả TV Sony và điện thoại Android đang kết nối sẽ khóa YouTube ngay lập tức.',
      okText: '🛑 Khóa ngay',
      danger: true,
      showNote: true
    });
    if (!res.confirmed) return;
    if (res.note) await sendTvMessage(res.note);
    await updateConfig({ manualLockDate: today });
    await pushLog('🛑 Bố/Mẹ khóa YouTube hôm nay');
    showToast('Đã KHÓA YouTube ngay lập tức!');
  } else {
    await updateConfig({ manualLockDate: null });
    await pushLog('🔓 Bố/Mẹ mở khóa YouTube');
    showToast('Đã MỞ KHÓA YouTube trên TV & điện thoại!');
  }
});

document.querySelectorAll('[data-grant]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const minutes = Number(btn.dataset.grant);
    const today = todayKey();
    const ref = rootRef.child(`daily/${today}`);
    if (minutes < 0) {
      const res = await openConfirmModal({
        title: 'Cho xem tự do hôm nay?',
        desc: 'Con sẽ không bị giới hạn thời gian xem YouTube cho đến hết ngày hôm nay.',
        okText: '⭐ Mở tự do',
        danger: false
      });
      if (!res.confirmed) return;
      await ref.update({ free: true });
      await updateConfig({ manualLockDate: null });
      await pushLog('⭐ Bố/Mẹ mở Tự do hôm nay');
      showToast('Đã mở Tự do xem hôm nay!');
    } else {
      const usedMs = totalUsedTodayMs();
      const limit = effectiveLimitMinutes();
      const curBonus = Number(state.daily.bonusMinutes) || 0;
      const base = Math.max(curBonus, Math.ceil(usedMs / 60000) - limit);
      await ref.update({ bonusMinutes: base + minutes });
      await updateConfig({ manualLockDate: null });
      await pushLog(`🎁 Bố/Mẹ thưởng +${minutes} phút`);
      showToast(`Đã thưởng thêm +${minutes} phút!`);
    }
  });
});

async function subtractMinutes(minutes) {
  const cleanMin = Math.max(1, Math.min(360, Math.round(Number(minutes) || 0)));
  if (!cleanMin) {
    showToast('Nhập số phút muốn trừ (từ 1 đến 360)!');
    return;
  }
  const today = todayKey();
  const ref = rootRef.child(`daily/${today}`);
  const curBonus = Number(state.daily.bonusMinutes) || 0;
  const wasFree = state.daily.free === true;
  if (wasFree) {
    await ref.update({ free: false });
    await pushLog('⏱ Bố/Mẹ tắt chế độ Tự do hôm nay');
    showToast('Đã tắt Tự do hôm nay, áp dụng lại hạn mức!');
    return;
  }
  if (curBonus > 0) {
    const deductedFromBonus = Math.min(curBonus, cleanMin);
    const nextBonus = curBonus - deductedFromBonus;
    const remainingToDeduct = cleanMin - deductedFromBonus;
    await ref.update({ bonusMinutes: nextBonus });
    if (remainingToDeduct > 0) {
      const prevAdj = Number((state.daily.byDevice && state.daily.byDevice._parent_adj) || 0);
      await rootRef.child(`daily/${today}/byDevice/_parent_adj`).set(prevAdj + remainingToDeduct * 60000);
    }
    await pushLog(`➖ Bố/Mẹ trừ −${cleanMin} phút hôm nay`);
    showToast(`Đã trừ bớt ${cleanMin} phút!`);
  } else {
    // Nếu không có phút thưởng, cộng thêm vào used của web-adjust để rút bớt quỹ hôm nay
    const prevAdj = Number((state.daily.byDevice && state.daily.byDevice._parent_adj) || 0);
    await rootRef.child(`daily/${today}/byDevice/_parent_adj`).set(prevAdj + cleanMin * 60000);
    await pushLog(`➖ Bố/Mẹ trừ −${cleanMin} phút hôm nay`);
    showToast(`Đã trừ bớt ${cleanMin} phút hôm nay!`);
  }
}

document.querySelectorAll('[data-subtract]').forEach((btn) => {
  btn.addEventListener('click', () => subtractMinutes(btn.dataset.subtract || 15));
});

const customSubtractBtn = document.getElementById('btn-custom-subtract');
const customSubtractInput = document.getElementById('input-subtract-min');
if (customSubtractBtn && customSubtractInput) {
  customSubtractBtn.addEventListener('click', () => {
    const val = Number(customSubtractInput.value);
    if (!Number.isFinite(val) || val < 1 || val > 360) {
      showToast('Hãy nhập số phút hợp lệ (1–360)!');
      customSubtractInput.focus();
      return;
    }
    subtractMinutes(val);
  });
  customSubtractInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') customSubtractBtn.click();
  });
}

function openMessageEditorModal({ title, label = '', text = '' }) {
  return new Promise((resolve) => {
    const backdrop = document.getElementById('msg-editor-modal');
    const titleEl = document.getElementById('msg-editor-title');
    const labelEl = document.getElementById('edit-msg-label');
    const textEl = document.getElementById('edit-msg-text');
    const saveBtn = document.getElementById('msg-editor-save');
    const cancelBtn = document.getElementById('msg-editor-cancel');

    titleEl.textContent = title;
    labelEl.value = label;
    textEl.value = text;
    backdrop.classList.remove('hidden');
    textEl.focus();

    const cleanup = (result) => {
      backdrop.classList.add('hidden');
      saveBtn.onclick = null;
      cancelBtn.onclick = null;
      backdrop.onclick = null;
      resolve(result);
    };
    saveBtn.onclick = () => {
      const cleanText = textEl.value.trim();
      if (!cleanText) {
        showToast('Hãy nhập nội dung lời nhắn!');
        textEl.focus();
        return;
      }
      const cleanLabel = labelEl.value.trim() || (cleanText.length > 22 ? `${cleanText.slice(0, 22)}…` : cleanText);
      cleanup({ saved: true, label: cleanLabel, text: cleanText });
    };
    cancelBtn.onclick = () => cleanup({ saved: false });
    backdrop.onclick = (e) => { if (e.target === backdrop) cleanup({ saved: false }); };
  });
}

async function saveQuickMessages(nextList) {
  await updateConfig({ quickMessages: nextList.length > 0 ? nextList : false });
}

document.getElementById('btn-edit-presets').addEventListener('click', () => {
  state.editingPresets = !state.editingPresets;
  renderQuickMessages();
});

document.getElementById('chk-voice-enabled').addEventListener('change', async (e) => {
  const enabled = e.target.checked;
  await updateConfig({ voiceEnabled: enabled });
  await pushLog(enabled ? '🔊 Bật âm thanh đọc lời nhắn trên TV' : '🔇 Tắt âm thanh đọc lời nhắn trên TV');
  showToast(enabled ? 'Đã bật âm thanh đọc lời nhắn trên TV!' : 'Đã tắt âm thanh đọc lời nhắn (chỉ hiện chữ)!');
});

document.getElementById('btn-send-msg').addEventListener('click', async () => {
  const input = document.getElementById('input-tv-msg');
  const msg = input.value.trim();
  if (!msg) {
    showToast('Hãy nhập lời nhắn trước khi gửi!');
    return;
  }
  await sendTvMessage(msg);
  input.value = '';
  showToast('Đã gửi lời nhắn lên màn hình TV!');
});

document.getElementById('btn-holiday-toggle').addEventListener('click', async () => {
  const next = ((state.config.holidayMode || 0) + 1) % 3;
  await updateConfig({
    holidayMode: next,
    holidayDate: next === 1 ? todayKey() : null
  });
  await pushLog(`🎉 Chế độ Ngày lễ: ${HOLIDAY_MODES[next]}`);
  showToast(`Chế độ Ngày lễ: ${HOLIDAY_MODES[next]}`);
});

document.getElementById('btn-reset-today').addEventListener('click', async () => {
  const res = await openConfirmModal({
    title: 'Đặt lại hôm nay về 0?',
    desc: 'Toàn bộ thời gian đã xem và phút thưởng hôm nay trên TV Sony và điện thoại sẽ về 0.',
    okText: '↺ Đặt lại về 0',
    danger: true
  });
  if (!res.confirmed) return;
  const today = todayKey();
  const nextEpoch = (Number(state.daily.resetEpoch) || 0) + 1;
  await rootRef.child(`daily/${today}`).update({
    byDevice: null,
    bonusMinutes: 0,
    free: false,
    resetEpoch: nextEpoch
  });
  await pushLog('↺ Bố/Mẹ đặt lại thời gian xem về 0');
  showToast('Đã đặt lại thời gian xem hôm nay về 0!');
});

document.getElementById('chk-session-enabled').addEventListener('change', async (e) => {
  const enabled = e.target.checked;
  const interval = Math.max(1, Math.min(180, Number(document.getElementById('input-session-min').value) || state.config.sessionIntervalMinutes || 15));
  const patch = {
    sessionEnabled: enabled,
    sessionIntervalMinutes: interval,
    sessionMinutes: enabled ? interval : 0
  };
  if (!enabled) patch.endBreakEpoch = Date.now();
  await updateConfig(patch);
  await pushLog(enabled ? `👁️ Bật Nghỉ mắt định kỳ (sau mỗi ${interval} phút)` : '👁️ Tắt Nghỉ mắt định kỳ');
  showToast(enabled ? `Đã bật Nghỉ mắt định kỳ (${interval} phút)` : 'Đã tắt Nghỉ mắt định kỳ!');
});

document.getElementById('sel-session-lock').addEventListener('change', async (e) => {
  const lock = e.target.value === 'lock';
  const patch = { sessionLock: lock };
  if (!lock) patch.endBreakEpoch = Date.now();
  await updateConfig(patch);
  await pushLog(lock ? '👁️ Nghỉ mắt: Tự động tạm khóa' : '👁️ Nghỉ mắt: Chỉ nhắc (không khóa TV)');
  showToast(lock ? 'Đã chọn: Tự động tạm khóa khi nghỉ mắt' : 'Đã chọn: Chỉ nhắc nhở, không khóa TV!');
});

async function saveSessionInterval(rawVal) {
  const val = Math.round(Number(rawVal));
  if (!Number.isFinite(val) || val < 1 || val > 180) {
    showToast('Nhập số phút hợp lệ từ 1 đến 180!');
    return;
  }
  const enabled = state.config.sessionEnabled === true;
  await updateConfig({
    sessionIntervalMinutes: val,
    sessionMinutes: enabled ? val : 0
  });
  showToast(`Đã lưu: nhắc nghỉ mắt sau mỗi ${val} phút`);
}

document.getElementById('btn-save-session-min').addEventListener('click', () => {
  saveSessionInterval(document.getElementById('input-session-min').value);
});

document.getElementById('input-session-min').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') saveSessionInterval(e.target.value);
});

document.querySelectorAll('.session-preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => saveSessionInterval(btn.dataset.sessionMin));
});

async function saveRestDuration(rawVal) {
  const val = Math.round(Number(rawVal));
  if (!Number.isFinite(val) || val < 1 || val > 60) {
    showToast('Nhập thời gian nghỉ từ 1 đến 60 phút!');
    return;
  }
  await updateConfig({ restMinutes: val });
  showToast(`Đã lưu thời gian nghỉ mắt: ${val} phút`);
}

document.getElementById('btn-save-rest-min').addEventListener('click', () => {
  saveRestDuration(document.getElementById('input-rest-min').value);
});

document.getElementById('input-rest-min').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') saveRestDuration(e.target.value);
});

document.querySelectorAll('.rest-preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => saveRestDuration(btn.dataset.restMin));
});

document.getElementById('btn-end-break').addEventListener('click', async () => {
  await updateConfig({ endBreakEpoch: Date.now() });
  showToast('Đã kết thúc nghỉ mắt trên các thiết bị!');
});

document.querySelectorAll('.icon-pick-chip').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const icon = btn.dataset.icon;
    await updateConfig({ sessionIcon: icon });
    showToast(`Đã đổi biểu tượng nhắc: ${btn.textContent.trim()}`);
  });
});

document.getElementById('btn-test-eye-remind').addEventListener('click', async () => {
  await updateConfig({ testEyeBreakEpoch: Date.now() });
  showToast('Đã gửi thử biểu tượng nhắc lên màn hình TV!');
});

document.getElementById('btn-save-pin').addEventListener('click', async () => {
  const input = document.getElementById('input-new-pin');
  const pin = input.value.trim();
  if (!/^\d{6}$/.test(pin)) {
    showToast('Mã PIN mới phải gồm đúng 6 chữ số!');
    return;
  }
  await updateConfig({ parentPin: pin });
  await pushLog('🔐 Bố/Mẹ đã đổi mã PIN 6 số mới');
  input.value = '';
  showToast('Đã đổi mã PIN 6 số thành công!');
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
function getWatchingDevices() {
  return Object.entries(state.devices || {}).filter(([, dev]) =>
    dev && dev.online && dev.watching && !dev.locked && dev.lastSeen && (Date.now() - dev.lastSeen < 120000)
  );
}

function renderLiveBanner() {
  const banner = document.getElementById('live-banner');
  const textEl = document.getElementById('live-banner-text');
  const active = getWatchingDevices();
  if (active.length === 0) {
    banner.classList.add('hidden');
    return;
  }
  const [, first] = active[0];
  const appName = friendlyAppName(first.currentApp);
  textEl.textContent = active.length === 1
    ? `Con đang xem ${appName} trên ${first.name || 'TV'}`
    : `${active.length} thiết bị đang xem YouTube trực tiếp`;
  banner.classList.remove('hidden');
}

function renderTimeline() {
  const el = document.getElementById('timeline-list');
  const entries = Object.values(state.logs || {})
    .filter((x) => x && x.text)
    .sort((a, b) => (b.ts || 0) - (a.ts || 0))
    .slice(0, 8);
  if (entries.length === 0) {
    el.innerHTML = '<div class="empty-state">Chưa có hoạt động nào hôm nay.</div>';
    return;
  }
  el.innerHTML = entries.map((item) => {
    const d = item.ts ? new Date(item.ts) : new Date();
    const hhmm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `<div class="timeline-item"><span class="timeline-time">${hhmm}</span><span>${escapeHtml(item.text)}</span></div>`;
  }).join('');
}

function renderQuickMessages() {
  const container = document.getElementById('preset-chips');
  const editBtn = document.getElementById('btn-edit-presets');
  if (!container || !editBtn) return;
  const list = Array.isArray(state.config.quickMessages) ? state.config.quickMessages : [];
  editBtn.textContent = state.editingPresets ? '✓ Xong' : '✏️ Sửa / Xóa';
  editBtn.classList.toggle('active', state.editingPresets);
  container.innerHTML = '';

  if (!state.editingPresets) {
    if (list.length === 0) {
      container.innerHTML = '<div class="muted small">Chưa có lời nhắn mẫu. Bấm "✏️ Sửa / Xóa" để thêm mới.</div>';
      return;
    }
    list.forEach((item) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn';
      btn.textContent = item.label || item.text;
      btn.addEventListener('click', async () => {
        await sendTvMessage(item.text);
        showToast('Đã gửi lời nhắn lên màn hình TV!');
      });
      container.appendChild(btn);
    });
    return;
  }

  list.forEach((item, idx) => {
    const wrap = document.createElement('div');
    wrap.className = 'preset-chip-edit';
    wrap.innerHTML = `
      <span>${escapeHtml(item.label || item.text)}</span>
      <button type="button" class="preset-action-btn edit" title="Sửa lời nhắn">✏️</button>
      <button type="button" class="preset-action-btn del" title="Xóa lời nhắn">✕</button>
    `;
    wrap.querySelector('.edit').addEventListener('click', async () => {
      const res = await openMessageEditorModal({
        title: 'Chỉnh sửa lời nhắn mẫu',
        label: item.label || '',
        text: item.text || ''
      });
      if (!res.saved) return;
      const next = list.map((x, i) => (i === idx ? { label: res.label, text: res.text } : x));
      await saveQuickMessages(next);
      showToast('Đã cập nhật lời nhắn mẫu!');
    });
    wrap.querySelector('.del').addEventListener('click', async () => {
      const next = list.filter((_, i) => i !== idx);
      await saveQuickMessages(next);
      showToast('Đã xóa lời nhắn mẫu!');
    });
    container.appendChild(wrap);
  });

  const addBtn = document.createElement('button');
  addBtn.type = 'button';
  addBtn.className = 'btn-add-preset';
  addBtn.textContent = '＋ Thêm lời nhắn mẫu';
  addBtn.addEventListener('click', async () => {
    const res = await openMessageEditorModal({ title: 'Thêm lời nhắn mẫu mới' });
    if (!res.saved) return;
    const next = [...list, { label: res.label, text: res.text }];
    await saveQuickMessages(next);
    showToast('Đã thêm lời nhắn mẫu mới!');
  });
  container.appendChild(addBtn);
}

function renderAll() {
  renderLiveBanner();
  renderHome();
  renderQuickMessages();
  renderDevices();
  renderTimeline();
  renderSchedule();
  renderHistory();
}

function renderHome() {
  const today = todayKey();
  const limit = effectiveLimitMinutes();
  const bonus = Number(state.daily.bonusMinutes) || 0;
  const free = state.daily.free === true || limit === 0;
  const watchingCount = getWatchingDevices().length;
  const liveExtraMs = watchingCount > 0 ? Math.min(10000, Math.max(0, Date.now() - state.lastDailySyncAt)) : 0;
  const usedMs = totalUsedTodayMs() + liveExtraMs;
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

  const voiceOn = state.config.voiceEnabled !== false;
  const voiceChk = document.getElementById('chk-voice-enabled');
  if (voiceChk) voiceChk.checked = voiceOn;
  const voiceSub = document.getElementById('voice-status-sub');
  if (voiceSub) {
    voiceSub.textContent = voiceOn
      ? 'Đang bật — TV sẽ đọc to lời nhắn bằng tiếng Việt'
      : 'Đang tắt — TV chỉ hiện chữ, không phát âm thanh';
  }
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

    const verTag = dev.appVersion ? ` · v${escapeHtml(dev.appVersion)}` : '';
    const item = document.createElement('div');
    item.className = 'device-item';
    item.innerHTML = `
      <div class="device-left">
        <div class="device-icon">${icon}</div>
        <div style="min-width:0">
          <div class="device-name">${escapeHtml(dev.name || id)}</div>
          <div class="device-sub">
            <span class="dot ${dotClass}"></span>${escapeHtml(statusText)} · Máy này: ${localMin}p${verTag}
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

  const sEnabled = state.config.sessionEnabled === true;
  const sInterval = Number(state.config.sessionIntervalMinutes) || 15;
  const sLock = state.config.sessionLock !== false;
  const sRest = Number(state.config.restMinutes) || 5;

  document.getElementById('chk-session-enabled').checked = sEnabled;
  document.getElementById('session-settings-body').classList.toggle('disabled', !sEnabled);
  document.getElementById('session-status-sub').textContent = sEnabled
    ? (sLock
      ? `Đang bật • Khóa ${sRest}p sau mỗi ${sInterval}p`
      : `Đang bật • Chỉ nhắc sau mỗi ${sInterval}p (không khóa)`)
    : 'Đang tắt — không tự khóa giữa chừng';

  document.getElementById('sel-session-lock').value = sLock ? 'lock' : 'remind';
  document.getElementById('session-lock-desc').textContent = sLock
    ? 'Tự động tạm khóa để con thư giãn mắt'
    : 'Chỉ hiện lời nhắc nền vàng + giọng nói, không khóa TV';

  const sessionInput = document.getElementById('input-session-min');
  if (document.activeElement !== sessionInput) sessionInput.value = String(sInterval);
  document.querySelectorAll('.session-preset-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.sessionMin) === sInterval);
  });

  const restInput = document.getElementById('input-rest-min');
  if (document.activeElement !== restInput) restInput.value = String(sRest);
  document.querySelectorAll('.rest-preset-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.restMin) === sRest);
  });

  const sIcon = state.config.sessionIcon || 'eye';
  document.getElementById('row-session-icon').classList.toggle('hidden', sLock);
  document.querySelectorAll('.icon-pick-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.icon === sIcon);
  });

  document.getElementById('row-rest-min').classList.toggle('hidden', !sLock);
  document.getElementById('btn-end-break').classList.toggle('hidden', !sEnabled || !sLock);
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

applyTheme(localStorage.getItem('yg_theme') || 'auto');
applyCustomPhoto(localStorage.getItem('yg_bg_photo'));
renderPinDotsLayout();
initFirebaseListeners();
if (state.unlocked) unlockApp();
