// Pay Verify – V1
// Local-only personal hours + expected pay tracker

const DEFAULT_RATES = {
  regular: 35.19,
  otMultiplier: 1.5,
  pto: 47.51,
  extraYard: 2.50
};

const STORAGE_KEY = 'payVerifyData_v1';

let state = {
  rates: { ...DEFAULT_RATES },
  weeks: {},           // key = Sunday YYYY-MM-DD
  currentWeekKey: null
};

// ---------- Helpers ----------
function pad(n) { return String(n).padStart(2, '0'); }

function toISODate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
}

function parseISODate(str) {
  const [y, m, d] = str.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function getSunday(date) {
  const d = new Date(date);
  const day = d.getDay(); // 0 = Sun
  d.setDate(d.getDate() - day);
  d.setHours(0,0,0,0);
  return d;
}

function getSaturday(sunday) {
  const d = new Date(sunday);
  d.setDate(d.getDate() + 6);
  return d;
}

function formatWeekRange(sundayStr) {
  const sun = parseISODate(sundayStr);
  const sat = getSaturday(sun);
  const opts = { month: 'short', day: 'numeric' };
  return `${sun.toLocaleDateString('en-US', opts)} – ${sat.toLocaleDateString('en-US', opts)}`;
}

function formatDayLabel(dateStr) {
  const d = parseISODate(dateStr);
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

function timeToMinutes(t) {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

function minutesToHours(mins) {
  return Math.round((mins / 60) * 100) / 100; // 2 decimals
}

function calcHoursWorked(entry) {
  const inM = timeToMinutes(entry.timeIn);
  const outM = timeToMinutes(entry.timeOut);
  if (inM === null || outM === null) return 0;

  let worked = outM - inM;
  if (worked < 0) worked += 24 * 60; // overnight

  const lunchStart = timeToMinutes(entry.lunchStart);
  const lunchEnd = timeToMinutes(entry.lunchEnd);
  if (lunchStart !== null && lunchEnd !== null) {
    let lunch = lunchEnd - lunchStart;
    if (lunch < 0) lunch += 24 * 60;
    worked -= lunch;
  }

  return Math.max(0, minutesToHours(worked));
}

function calcWeekTotals(week) {
  const rates = week.rates || state.rates;
  let worked = 0;
  let pto = 0;
  let yards = 0;

  (week.entries || []).forEach(e => {
    worked += e.hoursWorked || 0;
    pto += Number(e.timeOff) || 0;
    yards += Number(e.extraYards) || 0;
  });

  const regular = Math.min(worked, 40);
  const ot = Math.max(0, worked - 40);
  const otRate = rates.regular * (rates.otMultiplier || 1.5);

  const regularPay = regular * rates.regular;
  const otPay = ot * otRate;
  const ptoPay = pto * rates.pto;
  const yardPay = yards * rates.extraYard;
  const gross = regularPay + otPay + ptoPay + yardPay;

  return {
    worked: round2(worked),
    regular: round2(regular),
    ot: round2(ot),
    pto: round2(pto),
    yards: round2(yards),
    regularPay: round2(regularPay),
    otPay: round2(otPay),
    ptoPay: round2(ptoPay),
    yardPay: round2(yardPay),
    gross: round2(gross),
    otRate: round2(otRate)
  };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function money(n) {
  return '$' + n.toFixed(2);
}

// ---------- Persistence ----------
function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      state.rates = { ...DEFAULT_RATES, ...data.rates };
      state.weeks = data.weeks || {};
    }
  } catch (e) {
    console.warn('Load failed', e);
  }
  ensureCurrentWeek();
}

function save() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify({
    rates: state.rates,
    weeks: state.weeks
  }));
}

function ensureCurrentWeek() {
  const today = new Date();
  const sunday = getSunday(today);
  const key = toISODate(sunday);

  if (!state.weeks[key]) {
    state.weeks[key] = {
      key,
      rates: { ...state.rates }, // snapshot
      entries: []
    };
  }
  state.currentWeekKey = key;
}

// ---------- UI Rendering ----------
function $(sel) { return document.querySelector(sel); }
function $all(sel) { return document.querySelectorAll(sel); }

function showScreen(name) {
  $all('.screen').forEach(s => s.classList.remove('active'));
  $all('.nav-btn').forEach(b => b.classList.remove('active'));
  $(`#screen-${name}`).classList.add('active');
  $(`.nav-btn[data-screen="${name}"]`).classList.add('active');

  if (name === 'thisweek') renderThisWeek();
  if (name === 'history') renderHistory();
  if (name === 'settings') renderSettings();
}

function renderThisWeek() {
  const week = state.weeks[state.currentWeekKey];
  if (!week) return;

  $('#week-range').textContent = formatWeekRange(week.key);
  const totals = calcWeekTotals(week);

  $('#t-worked').textContent = totals.worked.toFixed(2);
  $('#t-regular').textContent = totals.regular.toFixed(2);
  $('#t-ot').textContent = totals.ot.toFixed(2);
  $('#t-pto').textContent = totals.pto.toFixed(2);
  $('#t-yards').textContent = totals.yards;
  $('#t-gross').textContent = money(totals.gross);

  const list = $('#day-list');
  list.innerHTML = '';

  if (!week.entries.length) {
    list.innerHTML = `
      <div class="empty-state">
        <div style="font-size:2rem">📋</div>
        <p>No entries yet this week.<br>Tap + to add your first day.</p>
      </div>`;
    return;
  }

  // Sort by date
  const sorted = [...week.entries].sort((a, b) => a.date.localeCompare(b.date));

  sorted.forEach((entry, idx) => {
    const card = document.createElement('div');
    card.className = 'day-card';
    card.dataset.id = entry.id;
    card.innerHTML = `
      <div class="day-card-header">
        <span class="day-date">${formatDayLabel(entry.date)}</span>
        <span class="day-hours">${(entry.hoursWorked || 0).toFixed(2)} hrs</span>
      </div>
      <div class="day-meta">
        <span>${entry.timeIn || '—'} → ${entry.timeOut || '—'}</span>
        ${entry.timeOff ? `<span>PTO ${entry.timeOff}h</span>` : ''}
        ${entry.extraYards ? `<span>${entry.extraYards} yds</span>` : ''}
      </div>`;
    card.addEventListener('click', () => openEntryModal(entry));
    list.appendChild(card);
  });
}

function renderHistory() {
  const container = $('#history-list');
  container.innerHTML = '';

  const keys = Object.keys(state.weeks).sort().reverse();
  const past = keys.filter(k => k !== state.currentWeekKey);

  if (!past.length) {
    container.innerHTML = `<div class="empty-state"><p>No previous weeks yet.</p></div>`;
    return;
  }

  past.forEach(key => {
    const week = state.weeks[key];
    const t = calcWeekTotals(week);
    const item = document.createElement('div');
    item.className = 'history-item';
    item.innerHTML = `
      <div class="week-label">${formatWeekRange(key)}</div>
      <div class="summary">${t.worked.toFixed(2)} hrs worked · ${t.ot.toFixed(2)} OT · ${t.pto.toFixed(2)} PTO</div>
      <div class="gross">${money(t.gross)}</div>`;
    item.addEventListener('click', () => viewPastWeek(key));
    container.appendChild(item);
  });
}

function viewPastWeek(key) {
  // Temporarily switch view context
  const week = state.weeks[key];
  const t = calcWeekTotals(week);

  alert(
    `${formatWeekRange(key)}\n\n` +
    `Worked: ${t.worked.toFixed(2)} hrs\n` +
    `Regular: ${t.regular.toFixed(2)} · OT: ${t.ot.toFixed(2)}\n` +
    `PTO: ${t.pto.toFixed(2)} hrs · Yards: ${t.yards}\n\n` +
    `Expected Gross: ${money(t.gross)}\n\n` +
    `(Rates locked for this week)`
  );
}

function renderSettings() {
  $('#rate-regular').value = state.rates.regular;
  $('#rate-ot-mult').value = state.rates.otMultiplier;
  $('#rate-pto').value = state.rates.pto;
  $('#rate-yard').value = state.rates.extraYard;
  $('#ot-preview').textContent = money(state.rates.regular * state.rates.otMultiplier);
}

// ---------- Entry Modal ----------
let editingId = null;

function openEntryModal(entry = null) {
  editingId = entry ? entry.id : null;
  const modal = $('#entry-modal');
  $('#modal-title').textContent = entry ? 'Edit Day' : 'Add Day';

  const today = toISODate(new Date());
  $('#f-date').value = entry?.date || today;
  $('#f-timeIn').value = entry?.timeIn || '';
  $('#f-lunchStart').value = entry?.lunchStart || '';
  $('#f-lunchEnd').value = entry?.lunchEnd || '';
  $('#f-timeOut').value = entry?.timeOut || '';
  $('#f-timeOff').value = entry?.timeOff || '';
  $('#f-yards').value = entry?.extraYards || '';

  // Show delete only when editing
  $('#btn-delete').style.display = entry ? 'block' : 'none';

  updateCalcPreview();
  modal.classList.add('open');
}

function closeEntryModal() {
  $('#entry-modal').classList.remove('open');
  editingId = null;
}

function updateCalcPreview() {
  const temp = {
    timeIn: $('#f-timeIn').value,
    lunchStart: $('#f-lunchStart').value,
    lunchEnd: $('#f-lunchEnd').value,
    timeOut: $('#f-timeOut').value
  };
  const hrs = calcHoursWorked(temp);
  $('#calc-hours').textContent = hrs.toFixed(2);
}

function saveEntry() {
  const date = $('#f-date').value;
  if (!date) {
    showToast('Date is required');
    return;
  }

  const entry = {
    id: editingId || (Date.now().toString(36) + Math.random().toString(36).slice(2, 6)),
    date,
    timeIn: $('#f-timeIn').value || '',
    lunchStart: $('#f-lunchStart').value || '',
    lunchEnd: $('#f-lunchEnd').value || '',
    timeOut: $('#f-timeOut').value || '',
    timeOff: parseFloat($('#f-timeOff').value) || 0,
    extraYards: parseFloat($('#f-yards').value) || 0
  };
  entry.hoursWorked = calcHoursWorked(entry);

  // Determine which week this date belongs to
  const sunday = getSunday(parseISODate(date));
  const weekKey = toISODate(sunday);

  if (!state.weeks[weekKey]) {
    state.weeks[weekKey] = {
      key: weekKey,
      rates: { ...state.rates },
      entries: []
    };
  }

  const week = state.weeks[weekKey];
  const idx = week.entries.findIndex(e => e.id === entry.id);
  if (idx >= 0) {
    week.entries[idx] = entry;
  } else {
    week.entries.push(entry);
  }

  // If we just created/edited a different week, still keep current as today
  ensureCurrentWeek();
  save();
  closeEntryModal();
  renderThisWeek();
  showToast(editingId ? 'Entry updated' : 'Entry added');
}

function deleteEntry() {
  if (!editingId) return;
  if (!confirm('Delete this entry?')) return;

  const week = state.weeks[state.currentWeekKey];
  week.entries = week.entries.filter(e => e.id !== editingId);
  // Also check other weeks just in case
  Object.values(state.weeks).forEach(w => {
    w.entries = w.entries.filter(e => e.id !== editingId);
  });

  save();
  closeEntryModal();
  renderThisWeek();
  showToast('Entry deleted');
}

// ---------- Settings ----------
function saveSettings() {
  const regular = parseFloat($('#rate-regular').value);
  const mult = parseFloat($('#rate-ot-mult').value);
  const pto = parseFloat($('#rate-pto').value);
  const yard = parseFloat($('#rate-yard').value);

  if (isNaN(regular) || isNaN(mult) || isNaN(pto) || isNaN(yard)) {
    showToast('Please enter valid numbers');
    return;
  }

  state.rates = { regular, otMultiplier: mult, pto, extraYard: yard };

  // Update current week rates only (historical stay locked)
  const cur = state.weeks[state.currentWeekKey];
  if (cur) cur.rates = { ...state.rates };

  save();
  renderSettings();
  renderThisWeek();
  showToast('Rates saved');
}

// ---------- Toast ----------
function showToast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- Init ----------
function init() {
  load();

  // Nav
  $all('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => showScreen(btn.dataset.screen));
  });

  // FAB
  $('#fab-add').addEventListener('click', () => openEntryModal());

  // Modal
  $('#btn-cancel').addEventListener('click', closeEntryModal);
  $('#btn-save').addEventListener('click', saveEntry);
  $('#btn-delete').addEventListener('click', deleteEntry);

  // Live calc
  ['f-timeIn','f-lunchStart','f-lunchEnd','f-timeOut'].forEach(id => {
    $(`#${id}`).addEventListener('input', updateCalcPreview);
    $(`#${id}`).addEventListener('change', updateCalcPreview);
  });

  // Settings
  $('#btn-save-rates').addEventListener('click', saveSettings);
  $('#rate-regular').addEventListener('input', () => {
    const r = parseFloat($('#rate-regular').value) || 0;
    const m = parseFloat($('#rate-ot-mult').value) || 1.5;
    $('#ot-preview').textContent = money(r * m);
  });
  $('#rate-ot-mult').addEventListener('input', () => {
    const r = parseFloat($('#rate-regular').value) || 0;
    const m = parseFloat($('#rate-ot-mult').value) || 1.5;
    $('#ot-preview').textContent = money(r * m);
  });

  // Close modal on overlay click
  $('#entry-modal').addEventListener('click', (e) => {
    if (e.target === $('#entry-modal')) closeEntryModal();
  });

  // Register SW
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  showScreen('thisweek');
}

document.addEventListener('DOMContentLoaded', init);
