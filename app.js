/* ============================================================
   RD Collect 120 — Offline-First Android RD Collection Manager
   120-month Recurring Deposit tracker for 50+ clients
   ============================================================ */

(() => {
  'use strict';

  const STORAGE_KEY = 'rd_collect_60_v1'; // Kept to preserve existing saved data
  const TENURE_MONTHS = 120;
  const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_FULL = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  // Runtime UI state
  let state = {
    clients: [],
    theme: 'light',
    tipDismissed: false,
    nextSeq: 51,
    lastBackupAt: ''
  };

  let ui = {
    activeTab: 'clients',
    selectedClientId: null,
    clientFilter: 'all',
    clientSort: 'order',
    searchQuery: '',
    collectYM: '',
    collectFilter: 'unpaid',
    quickCollectDate: '',
    quickCollectMode: 'Cash',
    historyMode: 'day',
    historyModeFilter: 'all',
    historyDate: '',
    historyMonth: '',
    excelYearMode: 'cal', // 'cal' (Jan-Dec) | 'fy' (Apr-Mar)
    excelYear: '',
    detailViewMode: 'grid', // 'grid' | 'list'
    confirmCallback: null,
    deferredInstallPrompt: null,
    undoAction: null,
    toastTimer: null
  };

  /* -------------------- Date Helpers (Timezone-Safe) -------------------- */
  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function todayStr() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function currentYM() {
    const d = new Date();
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`;
  }

  function parseYM(ym) {
    const [y, m] = String(ym || currentYM()).split('-').map(Number);
    return { y: y || new Date().getFullYear(), m: m || (new Date().getMonth() + 1) };
  }

  function daysInMonth(year, month1Based) {
    return new Date(year, month1Based, 0).getDate();
  }

  function addMonths(ym, delta) {
    const { y, m } = parseYM(ym);
    const total = (y * 12 + (m - 1)) + delta;
    const ny = Math.floor(total / 12);
    const nm = (total % 12) + 1;
    return `${ny}-${pad2(nm)}`;
  }

  function diffMonths(fromYM, toYM) {
    const a = parseYM(fromYM);
    const b = parseYM(toYM);
    return (b.y - a.y) * 12 + (b.m - a.m);
  }

  function addDays(dateStr, delta) {
    const [y, m, d] = String(dateStr || todayStr()).split('-').map(Number);
    const dt = new Date(y, (m || 1) - 1, (d || 1) + delta);
    return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  }

  function normalizeMode(mode) {
    if (!mode) return 'Cash';
    if (String(mode).toUpperCase() === 'UPI') return 'GPay';
    if (String(mode).toLowerCase() === 'gpay') return 'GPay';
    if (String(mode).toLowerCase() === 'cash') return 'Cash';
    if (String(mode).toLowerCase() === 'bank') return 'Bank';
    return 'Other';
  }

  function dueDateForMonth(ym, dueDay) {
    const { y, m } = parseYM(ym);
    const d = Math.max(1, Math.min(Number(dueDay) || 1, daysInMonth(y, m)));
    return `${y}-${pad2(m)}-${pad2(d)}`;
  }

  function formatDateShort(dateStr) {
    if (!dateStr) return '—';
    const parts = dateStr.split('-').map(Number);
    if (parts.length !== 3 || !parts[0]) return dateStr;
    return `${pad2(parts[2])} ${MONTH_NAMES[parts[1] - 1]} ${parts[0]}`;
  }

  function formatYMShort(ym) {
    const { y, m } = parseYM(ym);
    return `${MONTH_NAMES[m - 1]} ${String(y).slice(-2)}`;
  }

  function formatYMFull(ym) {
    const { y, m } = parseYM(ym);
    return `${MONTH_FULL[m - 1]} ${y}`;
  }

  function formatINR(amount) {
    const num = Math.round(Number(amount) || 0);
    return '₹' + num.toLocaleString('en-IN');
  }

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function csvCell(val) {
    const s = String(val == null ? '' : val);
    return `"${s.replace(/"/g, '""')}"`;
  }

  function ordinal(n) {
    const num = Number(n) || 1;
    const mod100 = num % 100;
    if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
    switch (num % 10) {
      case 1: return `${num}st`;
      case 2: return `${num}nd`;
      case 3: return `${num}rd`;
      default: return `${num}th`;
    }
  }

  function uid() {
    return 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  }

  function vibrate(ms = 14) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch (_) { /* ignore */ }
  }

  function normalizePhoneForWA(phone) {
    const digits = String(phone || '').replace(/\D/g, '');
    if (!digits) return '';
    if (digits.length === 10) return '91' + digits;
    return digits;
  }

  /* -------------------- Initial 50 Clients Generator -------------------- */
  function createDefault50Clients() {
    const sampleAmounts = [500, 1000, 1500, 2000, 2500, 3000, 5000, 750, 1200, 1000];
    const sampleDueDays = [1, 5, 10, 15, 20, 25];
    const startYM = currentYM();
    const list = [];
    for (let i = 1; i <= 50; i++) {
      const dueDay = sampleDueDays[(i - 1) % sampleDueDays.length];
      list.push({
        id: `client_${pad2(i)}`,
        order: i,
        name: `Client ${pad2(i)}`,
        accountNo: `RD-${String(i).padStart(3, '0')}`,
        phone: '',
        monthlyAmount: sampleAmounts[(i - 1) % sampleAmounts.length],
        dueDay,
        startDate: `${startYM}-${pad2(Math.min(dueDay, daysInMonth(parseYM(startYM).y, parseYM(startYM).m)))}`,
        notes: '',
        payments: {} // keyed by "1".."120": { date, amount, mode, note }
      });
    }
    return list;
  }

  /* -------------------- Persistence -------------------- */
  function normalizeClient(c, idx) {
    return {
      id: (c && c.id) ? String(c.id) : uid(),
      order: Number(c && c.order) || (idx + 1),
      name: String((c && c.name) || `Client ${pad2(idx + 1)}`),
      accountNo: String((c && c.accountNo) || ''),
      phone: String((c && c.phone) || ''),
      monthlyAmount: Math.max(0, Number(c && c.monthlyAmount) || 0),
      dueDay: Math.max(1, Math.min(31, Number(c && c.dueDay) || 1)),
      startDate: (c && c.startDate) ? String(c.startDate) : todayStr(),
      familyHead: String((c && c.familyHead) || '').trim(),
      status: (c && c.status === 'discontinued') ? 'discontinued' : 'active',
      notes: String((c && c.notes) || ''),
      payments: (c && c.payments && typeof c.payments === 'object' && !Array.isArray(c.payments)) ? c.payments : {}
    };
  }

  function isDiscontinued(client) {
    return Boolean(client && client.status === 'discontinued');
  }

  function getClientStatusLabel(client, stats) {
    if (isDiscontinued(client)) return 'Discontinued';
    if (stats && stats.isCompleted) return 'Completed';
    return 'Active';
  }

  function familyKey(name) {
    return String(name || '').trim().toLowerCase();
  }

  function getFamilyGroups(opts) {
    const o = opts || {};
    const map = {};
    for (const c of state.clients) {
      const head = String(c.familyHead || '').trim();
      if (!head) continue;
      if (o.activeOnly && isDiscontinued(c)) continue;
      const key = familyKey(head);
      if (!map[key]) map[key] = { key, head, clients: [] };
      map[key].clients.push(c);
    }
    return Object.values(map)
      .map((g) => ({ ...g, clients: g.clients.sort((a, b) => a.order - b.order) }))
      .filter((g) => !o.minCount || g.clients.length >= o.minCount)
      .sort((a, b) => a.head.localeCompare(b.head));
  }

  function populateFamilyDatalist() {
    const dl = document.getElementById('family-head-list');
    if (!dl) return;
    const heads = getFamilyGroups().map((g) => g.head);
    dl.innerHTML = heads.map((h) => `<option value="${esc(h)}"></option>`).join('');
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      showToast('Storage full or blocked. Please export website data!');
    }
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.clients)) {
          state = {
            clients: parsed.clients.map((c, idx) => normalizeClient(c, idx)),
            theme: parsed.theme === 'dark' ? 'dark' : 'light',
            tipDismissed: Boolean(parsed.tipDismissed),
            nextSeq: Number(parsed.nextSeq) || (parsed.clients.length + 1),
            lastBackupAt: parsed.lastBackupAt ? String(parsed.lastBackupAt) : ''
          };
          return;
        }
      }
    } catch (_) {
      // fallback to fresh seed
    }
    state = {
      clients: createDefault50Clients(),
      theme: 'light',
      tipDismissed: false,
      nextSeq: 51,
      lastBackupAt: ''
    };
    saveState();
  }

  /* -------------------- RD Ledger Calculations -------------------- */
  function getClientStartYM(client) {
    return String(client.startDate || todayStr()).slice(0, 7);
  }

  function getInstallmentMeta(client, monthNum) {
    const startYM = getClientStartYM(client);
    const ym = addMonths(startYM, monthNum - 1);
    const dueDate = dueDateForMonth(ym, client.dueDay);
    const payment = client.payments && client.payments[String(monthNum)] ? client.payments[String(monthNum)] : null;
    const today = todayStr();
    let status = 'upcoming';
    if (payment) {
      status = 'paid';
    } else if (dueDate < today) {
      status = 'overdue';
    } else if (dueDate === today) {
      status = 'due';
    } else if (ym === currentYM()) {
      status = 'due';
    }
    return { monthNum, ym, dueDate, payment, status };
  }

  function computeClientStats(client, refYM = currentYM()) {
    const today = todayStr();
    const startYM = getClientStartYM(client);
    const totalTarget = (Number(client.monthlyAmount) || 0) * TENURE_MONTHS;

    let paidCount = 0;
    let totalCollected = 0;
    let totalDiscount = 0;
    let overdueCount = 0;
    let dueTodayOrOverdueCount = 0;
    let dueNowAmount = 0;
    let lastCollectionDate = '';
    let nextUnpaidMonth = null;

    for (let m = 1; m <= TENURE_MONTHS; m++) {
      const p = client.payments && client.payments[String(m)];
      if (p) {
        paidCount++;
        totalCollected += Number(p.amount) || 0;
        totalDiscount += Number(p.discount) || 0;
        if (p.date && p.date > lastCollectionDate) {
          lastCollectionDate = p.date;
        }
      } else {
        if (nextUnpaidMonth === null) nextUnpaidMonth = m;
        const ym = addMonths(startYM, m - 1);
        const dueDate = dueDateForMonth(ym, client.dueDay);
        if (dueDate < today) {
          overdueCount++;
          dueTodayOrOverdueCount++;
          dueNowAmount += Number(client.monthlyAmount) || 0;
        } else if (dueDate === today || ym === currentYM()) {
          dueTodayOrOverdueCount++;
          dueNowAmount += Number(client.monthlyAmount) || 0;
        }
      }
    }

    const totalCredited = totalCollected + totalDiscount;
    const totalPending = Math.max(0, totalTarget - totalCredited);
    const progressPct = Math.min(100, Math.round((paidCount / TENURE_MONTHS) * 100));
    const maturityYM = addMonths(startYM, TENURE_MONTHS - 1);
    const maturityDate = dueDateForMonth(maturityYM, client.dueDay);

    // Month index for refYM (1..120 if active in that month)
    const refOffset = diffMonths(startYM, refYM) + 1;
    const refMonthNum = (refOffset >= 1 && refOffset <= TENURE_MONTHS) ? refOffset : null;
    const refPayment = refMonthNum ? (client.payments[String(refMonthNum)] || null) : null;
    const refDueDate = refMonthNum ? dueDateForMonth(refYM, client.dueDay) : null;

    const currentOffset = diffMonths(startYM, currentYM()) + 1;
    const currentMonthNum = (currentOffset >= 1 && currentOffset <= TENURE_MONTHS) ? currentOffset : null;
    const paidThisMonth = currentMonthNum ? Boolean(client.payments[String(currentMonthNum)]) : false;

    return {
      totalTarget,
      totalCollected,
      totalDiscount,
      totalCredited,
      totalPending,
      paidCount,
      remainingMonths: TENURE_MONTHS - paidCount,
      overdueCount,
      dueTodayOrOverdueCount,
      dueNowAmount,
      lastCollectionDate,
      nextUnpaidMonth,
      progressPct,
      maturityYM,
      maturityDate,
      refMonthNum,
      refPayment,
      refDueDate,
      currentMonthNum,
      paidThisMonth,
      isCompleted: paidCount >= TENURE_MONTHS
    };
  }

  function computePortfolioStats() {
    const curYM = currentYM();
    const today = todayStr();
    let totalTarget = 0;
    let totalCollected = 0;
    let totalDiscount = 0;
    let totalPending = 0;
    let totalDueNow = 0;
    let monthlyExpected = 0;
    let collectedThisMonth = 0;
    let collectedToday = 0;
    let dueClientsCount = 0;
    let overdueClientsCount = 0;
    let paidThisMonthCount = 0;
    let completedCount = 0;
    let discontinuedCount = 0;
    let modeTotals = { GPay: 0, Cash: 0, Bank: 0, Other: 0 };
    let dueDayCounts = { '1–5': 0, '6–10': 0, '11–15': 0, '16–20': 0, '21–25': 0, '26–31': 0 };
    const monthlyMap = {}; // ym -> { ym, gpay, cash, bank, other, discount, total, count }

    for (const c of state.clients) {
      const s = computeClientStats(c, curYM);
      const discAcc = isDiscontinued(c);
      totalTarget += s.totalTarget;
      totalCollected += s.totalCollected;
      totalDiscount += s.totalDiscount;
      totalPending += s.totalPending;
      if (discAcc) {
        discontinuedCount++;
      } else {
        totalDueNow += s.dueNowAmount;
        if (!s.isCompleted) monthlyExpected += Number(c.monthlyAmount) || 0;
        if (s.dueTodayOrOverdueCount > 0) dueClientsCount++;
        if (s.overdueCount > 0) overdueClientsCount++;
        if (s.paidThisMonth) paidThisMonthCount++;
        if (s.isCompleted) completedCount++;
      }

      const d = Number(c.dueDay) || 1;
      if (d <= 5) dueDayCounts['1–5']++;
      else if (d <= 10) dueDayCounts['6–10']++;
      else if (d <= 15) dueDayCounts['11–15']++;
      else if (d <= 20) dueDayCounts['16–20']++;
      else if (d <= 25) dueDayCounts['21–25']++;
      else dueDayCounts['26–31']++;

      for (const key of Object.keys(c.payments || {})) {
        const p = c.payments[key];
        const amt = Number(p.amount) || 0;
        const disc = Number(p.discount) || 0;
        const mode = normalizeMode(p.mode);
        modeTotals[mode] += amt;
        const pDate = p.date || '';
        const pYM = pDate.slice(0, 7);
        if (pDate === today) collectedToday += amt;
        if (pYM === curYM) collectedThisMonth += amt;
        if (pYM) {
          if (!monthlyMap[pYM]) {
            monthlyMap[pYM] = { ym: pYM, gpay: 0, cash: 0, bank: 0, other: 0, discount: 0, total: 0, count: 0 };
          }
          const row = monthlyMap[pYM];
          if (mode === 'GPay') row.gpay += amt;
          else if (mode === 'Cash') row.cash += amt;
          else if (mode === 'Bank') row.bank += amt;
          else row.other += amt;
          row.discount += disc;
          row.total += amt;
          row.count++;
        }
      }
    }

    const monthlyBreakdown = Object.values(monthlyMap).sort((a, b) => b.ym.localeCompare(a.ym));

    return {
      clientCount: state.clients.length,
      totalTarget,
      totalCollected,
      totalDiscount,
      totalPending,
      totalDueNow,
      monthlyExpected,
      collectedThisMonth,
      collectedToday,
      dueClientsCount,
      overdueClientsCount,
      paidThisMonthCount,
      completedCount,
      discontinuedCount,
      modeTotals,
      dueDayCounts,
      monthlyBreakdown
    };
  }

  /* -------------------- Theme -------------------- */
  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    const meta = document.getElementById('meta-theme-color');
    if (meta) meta.setAttribute('content', state.theme === 'dark' ? '#102623' : '#0f766e');
    const moon = document.getElementById('icon-moon');
    const sun = document.getElementById('icon-sun');
    if (moon && sun) {
      moon.classList.toggle('hidden', state.theme === 'dark');
      sun.classList.toggle('hidden', state.theme !== 'dark');
    }
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyTheme();
    saveState();
  }

  /* -------------------- Toast & Undo -------------------- */
  function showToast(msg, undoFn = null) {
    const el = document.getElementById('toast');
    const msgEl = document.getElementById('toast-msg');
    const undoBtn = document.getElementById('toast-undo');
    msgEl.textContent = msg;
    ui.undoAction = undoFn;
    undoBtn.classList.toggle('hidden', !undoFn);
    el.classList.remove('hidden');
    clearTimeout(ui.toastTimer);
    ui.toastTimer = setTimeout(() => {
      el.classList.add('hidden');
      ui.undoAction = null;
    }, undoFn ? 4500 : 2800);
  }

  /* -------------------- Navigation & Rendering -------------------- */
  function switchTab(tab) {
    ui.selectedClientId = null;
    ui.activeTab = tab;
    renderAll();
    document.getElementById('main-content').scrollTop = 0;
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function openClientDetail(clientId) {
    ui.selectedClientId = clientId;
    renderAll();
    window.scrollTo({ top: 0, behavior: 'instant' });
  }

  function renderTopBar() {
    const title = document.getElementById('page-title');
    const sub = document.getElementById('page-subtitle');
    const backBtn = document.getElementById('btn-back');
    const fab = document.getElementById('fab-add');
    const renameBtn = document.getElementById('btn-quick-rename');

    if (ui.selectedClientId) {
      const c = state.clients.find((x) => x.id === ui.selectedClientId);
      backBtn.classList.remove('hidden');
      renameBtn.classList.add('hidden');
      fab.classList.add('hidden');
      title.textContent = c ? c.name : 'Client Passbook';
      sub.textContent = c ? `${c.accountNo ? c.accountNo + ' • ' : ''}120-Month RD Passbook` : '';
      return;
    }

    backBtn.classList.add('hidden');
    renameBtn.classList.remove('hidden');
    fab.classList.toggle('hidden', ui.activeTab !== 'clients');

    if (ui.activeTab === 'clients') {
      title.textContent = 'RD Collect 120';
      sub.textContent = `${state.clients.length} clients • 120-month tenure`;
    } else if (ui.activeTab === 'collect') {
      title.textContent = 'Monthly Collection';
      sub.textContent = `${formatYMFull(ui.collectYM)} checklist`;
    } else if (ui.activeTab === 'history') {
      title.textContent = 'Collection Register';
      sub.textContent = 'Date-wise payment history';
    } else {
      title.textContent = 'Summary & Backup';
      sub.textContent = 'Portfolio overview & settings';
    }
  }

  function renderNav() {
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.classList.toggle('active', !ui.selectedClientId && btn.dataset.tab === ui.activeTab);
    });
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    if (ui.selectedClientId) {
      document.getElementById('view-detail').classList.add('active');
    } else {
      document.getElementById(`view-${ui.activeTab}`).classList.add('active');
    }
  }

  function renderAll() {
    renderTopBar();
    renderNav();
    if (ui.selectedClientId) {
      renderClientDetail(ui.selectedClientId);
    } else if (ui.activeTab === 'clients') {
      renderClientsTab();
    } else if (ui.activeTab === 'collect') {
      renderCollectTab();
    } else if (ui.activeTab === 'history') {
      renderHistoryTab();
    } else if (ui.activeTab === 'summary') {
      renderSummaryTab();
    }
  }

  /* -------------------- TAB 1: CLIENTS -------------------- */
  function renderClientsTab() {
    const p = computePortfolioStats();
    document.getElementById('hero-summary').innerHTML = `
      <div class="hero-top">
        <div>
          <div class="hero-label">Total Pending (120-Mo)</div>
          <div class="hero-amount tabular">${formatINR(p.totalPending)}</div>
        </div>
        <div class="hero-badge tabular">${p.clientCount} Clients</div>
      </div>
      <div class="hero-grid">
        <div>
          <div class="hero-stat-label">Collected Total</div>
          <div class="hero-stat-val tabular">${formatINR(p.totalCollected)}</div>
        </div>
        <div>
          <div class="hero-stat-label">Due Now (${p.dueClientsCount})</div>
          <div class="hero-stat-val tabular">${formatINR(p.totalDueNow)}</div>
        </div>
        <div>
          <div class="hero-stat-label">Today</div>
          <div class="hero-stat-val tabular">${formatINR(p.collectedToday)}</div>
        </div>
      </div>
    `;

    // Tip banner
    const tip = document.getElementById('setup-tip');
    tip.classList.toggle('hidden', state.tipDismissed);
    const tipStrong = tip.querySelector('strong');
    if (tipStrong) {
      tipStrong.textContent = `Ready for your ${p.clientCount} clients!`;
    }

    // Filter counts
    const allStats = state.clients.map((c) => ({ client: c, stats: computeClientStats(c) }));
    const completedClients = allStats.filter((x) => !isDiscontinued(x.client) && x.stats.isCompleted);
    const discontinuedClients = allStats.filter((x) => isDiscontinued(x.client));
    const familyCount = getFamilyGroups().length;
    const familySizeMap = {};
    for (const g of getFamilyGroups()) familySizeMap[g.key] = g.clients.length;

    document.getElementById('cnt-all').textContent = allStats.length;
    document.getElementById('cnt-due').textContent = allStats.filter((x) => !isDiscontinued(x.client) && x.stats.dueTodayOrOverdueCount > 0).length;
    document.getElementById('cnt-pending').textContent = allStats.filter((x) => !isDiscontinued(x.client) && x.stats.totalPending > 0).length;
    document.getElementById('cnt-families').textContent = familyCount;
    document.getElementById('cnt-paid').textContent = allStats.filter((x) => !isDiscontinued(x.client) && x.stats.paidThisMonth).length;
    document.getElementById('cnt-done').textContent = completedClients.length;
    document.getElementById('cnt-discontinued').textContent = discontinuedClients.length;

    // Bulk delete bar for Completed / Discontinued filters
    const bulkActionEl = document.getElementById('clients-bulk-action');
    if (ui.clientFilter === 'completed' && completedClients.length > 0) {
      bulkActionEl.innerHTML = `
        <div class="bulk-delete-bar">
          <span>${completedClients.length} completed account(s) (120/120 paid)</span>
          <button type="button" class="btn btn-danger-soft btn-xs" id="btn-delete-all-completed">Delete All</button>
        </div>
      `;
      document.getElementById('btn-delete-all-completed').addEventListener('click', () => confirmDeleteByType('completed'));
    } else if (ui.clientFilter === 'discontinued' && discontinuedClients.length > 0) {
      bulkActionEl.innerHTML = `
        <div class="bulk-delete-bar">
          <span>${discontinuedClients.length} discontinued account(s)</span>
          <button type="button" class="btn btn-danger-soft btn-xs" id="btn-delete-all-discontinued">Delete All</button>
        </div>
      `;
      document.getElementById('btn-delete-all-discontinued').addEventListener('click', () => confirmDeleteByType('discontinued'));
    } else {
      bulkActionEl.innerHTML = '';
    }

    // Apply search
    const q = ui.searchQuery.trim().toLowerCase();
    let list = allStats.filter(({ client, stats }) => {
      const discAcc = isDiscontinued(client);
      if (q) {
        const statusWord = getClientStatusLabel(client, stats);
        const hay = `${client.order} ${client.name} ${client.familyHead} ${client.accountNo} ${client.phone} ${client.notes} ${statusWord}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (ui.clientFilter === 'due') return !discAcc && stats.dueTodayOrOverdueCount > 0;
      if (ui.clientFilter === 'pending') return !discAcc && stats.totalPending > 0;
      if (ui.clientFilter === 'families') return Boolean(client.familyHead);
      if (ui.clientFilter === 'paidMonth') return !discAcc && stats.paidThisMonth;
      if (ui.clientFilter === 'completed') return !discAcc && stats.isCompleted;
      if (ui.clientFilter === 'discontinued') return discAcc;
      return true;
    });

    // Apply sort
    list.sort((a, b) => {
      switch (ui.clientSort) {
        case 'name': return a.client.name.localeCompare(b.client.name);
        case 'dueDay': return (a.client.dueDay - b.client.dueDay) || (a.client.order - b.client.order);
        case 'pendingDesc': return b.stats.totalPending - a.stats.totalPending;
        case 'amountDesc': return b.client.monthlyAmount - a.client.monthlyAmount;
        case 'overdueDesc': return (b.stats.overdueCount - a.stats.overdueCount) || (b.stats.dueNowAmount - a.stats.dueNowAmount);
        default: return a.client.order - b.client.order;
      }
    });

    const container = document.getElementById('clients-list');
    if (list.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No matching clients</h3>
          <p>${q ? 'Try a different search or clear the filter.' : 'Tap "+ Add Client" to create your first RD client.'}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = list.map(({ client, stats }) => {
      const discAcc = isDiscontinued(client);
      const famSize = client.familyHead ? (familySizeMap[familyKey(client.familyHead)] || 1) : 0;
      const cardCls = discAcc
        ? 'is-discontinued'
        : stats.overdueCount > 0
          ? 'is-overdue'
          : stats.dueTodayOrOverdueCount > 0
            ? 'is-due'
            : stats.paidThisMonth
              ? 'is-paid-month'
              : '';

      let statusBadge = '';
      if (discAcc) {
        statusBadge = `<span class="status-pill discontinued">Discontinued</span>`;
      } else if (stats.isCompleted) {
        statusBadge = `<span class="status-pill paid">✓ ${TENURE_MONTHS}/${TENURE_MONTHS} Done</span>`;
      } else if (stats.overdueCount > 0) {
        statusBadge = `<span class="status-pill overdue">${stats.overdueCount} Overdue</span>`;
      } else if (stats.paidThisMonth) {
        statusBadge = `<span class="status-pill paid">✓ Paid Mo</span>`;
      } else if (stats.dueTodayOrOverdueCount > 0) {
        statusBadge = `<span class="status-pill due">Due ${ordinal(client.dueDay)}</span>`;
      } else {
        statusBadge = `<span class="status-pill upcoming">Due ${ordinal(client.dueDay)}</span>`;
      }

      const familyBadge = client.familyHead
        ? `<span class="family-pill">Family: ${esc(client.familyHead)}${famSize > 1 ? ` (${famSize})` : ''}</span>`
        : '';

      const lastText = stats.lastCollectionDate
        ? `Last: ${formatDateShort(stats.lastCollectionDate)}`
        : 'No collection yet';

      const actionBtns = [];
      if (discAcc || stats.isCompleted) {
        actionBtns.push(`<button class="btn btn-danger-soft btn-xs" data-delete-client="${esc(client.id)}">Delete</button>`);
      } else {
        if (client.familyHead && famSize > 1) {
          actionBtns.push(`<button class="btn btn-soft btn-xs" data-open-family-pay="${esc(client.familyHead)}">Family</button>`);
        }
        actionBtns.push(`<button class="btn btn-primary btn-xs" data-quick-collect="${esc(client.id)}" data-month="${stats.nextUnpaidMonth}">Collect M${stats.nextUnpaidMonth}</button>`);
      }

      return `
        <article class="client-card ${cardCls}" data-open-client="${esc(client.id)}">
          <div class="cc-top">
            <div class="cc-avatar tabular">${pad2(client.order)}</div>
            <div class="cc-info">
              <div class="cc-name">${esc(client.name)}</div>
              <div class="cc-meta">
                ${client.accountNo ? `<span>${esc(client.accountNo)}</span> •` : ''}
                <span>Due ${ordinal(client.dueDay)}</span>
                ${statusBadge}
                ${familyBadge}
              </div>
            </div>
            <div class="cc-amount-box">
              <div class="cc-monthly tabular">${formatINR(client.monthlyAmount)}</div>
              <div class="cc-per-mo">per month</div>
            </div>
          </div>

          <div class="cc-progress-wrap">
            <div class="progress-track">
              <div class="progress-fill ${stats.isCompleted ? 'done' : ''}" style="width:${stats.progressPct}%"></div>
            </div>
            <div class="cc-progress-labels tabular">
              <span>${stats.paidCount} / ${TENURE_MONTHS} mo paid (${stats.progressPct}%)</span>
              <span>${esc(lastText)}</span>
            </div>
          </div>

          <div class="cc-bottom">
            <div class="cc-pending-block">
              <div class="cc-pending-label">${discAcc ? 'Balance at Stop' : `Total Pending (${TENURE_MONTHS} Mo)`}</div>
              <div class="cc-pending-val tabular ${stats.totalPending === 0 ? 'zero' : ''}">${formatINR(stats.totalPending)}</div>
            </div>
            <div class="cc-actions">
              ${actionBtns.join('')}
            </div>
          </div>
        </article>
      `;
    }).join('');
  }

  /* -------------------- TAB 2: COLLECT (MONTHLY CHECKLIST) -------------------- */
  function renderCollectTab() {
    document.getElementById('collect-month-label').textContent = formatYMFull(ui.collectYM);
    document.getElementById('quick-collect-date').value = ui.quickCollectDate;
    document.querySelectorAll('#quick-mode-toggle .qmt-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.qmode === ui.quickCollectMode);
    });

    const today = todayStr();
    const rows = [];
    let totalDueAmt = 0;
    let totalCollectedAmt = 0;
    let totalDiscAmt = 0;
    let gpayAmt = 0;
    let gpayCount = 0;
    let cashAmt = 0;
    let cashCount = 0;
    let otherAmt = 0;
    let paidCount = 0;
    let unpaidCount = 0;

    for (const c of state.clients) {
      if (isDiscontinued(c)) continue;
      const s = computeClientStats(c, ui.collectYM);
      if (!s.refMonthNum) continue; // not active in selected month
      const isPaid = Boolean(s.refPayment);
      const mode = isPaid ? normalizeMode(s.refPayment.mode) : null;
      const dueDate = s.refDueDate;
      const isOverdueOrToday = !isPaid && dueDate <= today;
      totalDueAmt += Number(c.monthlyAmount) || 0;
      if (isPaid) {
        paidCount++;
        const amt = Number(s.refPayment.amount) || 0;
        const disc = Number(s.refPayment.discount) || 0;
        totalCollectedAmt += amt;
        totalDiscAmt += disc;
        if (mode === 'GPay') { gpayAmt += amt; gpayCount++; }
        else if (mode === 'Cash') { cashAmt += amt; cashCount++; }
        else { otherAmt += amt; }
      } else {
        unpaidCount++;
      }

      if (ui.collectFilter === 'unpaid' && isPaid) continue;
      if (ui.collectFilter === 'paid' && !isPaid) continue;
      if (ui.collectFilter === 'gpay' && (!isPaid || mode !== 'GPay')) continue;
      if (ui.collectFilter === 'cash' && (!isPaid || mode !== 'Cash')) continue;
      if (ui.collectFilter === 'dueToday' && !isOverdueOrToday) continue;

      rows.push({ client: c, stats: s, isPaid, mode, dueDate, isOverdueOrToday });
    }

    rows.sort((a, b) => (a.client.dueDay - b.client.dueDay) || (a.client.order - b.client.order));

    const leftAmt = Math.max(0, totalDueAmt - totalCollectedAmt - totalDiscAmt);
    document.getElementById('collect-summary').innerHTML = `
      <div class="mini-kpi">
        <div class="mini-kpi-label">Collected (${paidCount}/${paidCount + unpaidCount})</div>
        <div class="mini-kpi-val tabular" style="color:var(--paid)">${formatINR(totalCollectedAmt)}</div>
        <div class="mini-kpi-sub">${totalDiscAmt > 0 ? `Disc: ${formatINR(totalDiscAmt)}` : `for ${formatYMShort(ui.collectYM)}`}</div>
      </div>
      <div class="mini-kpi">
        <div class="mini-kpi-label">Remaining (${unpaidCount} left)</div>
        <div class="mini-kpi-val tabular" style="color:var(--due)">${formatINR(leftAmt)}</div>
        <div class="mini-kpi-sub">Target ${formatINR(totalDueAmt)}</div>
      </div>
      <div class="split-card gpay">
        <div class="split-label">GPay (${formatYMShort(ui.collectYM)})</div>
        <div class="split-val tabular">${formatINR(gpayAmt)}</div>
        <div class="split-sub">${gpayCount} payment(s)</div>
      </div>
      <div class="split-card cash">
        <div class="split-label">Cash (${formatYMShort(ui.collectYM)})</div>
        <div class="split-val tabular">${formatINR(cashAmt)}</div>
        <div class="split-sub">${cashCount} payment(s)${otherAmt > 0 ? ` • Bank: ${formatINR(otherAmt)}` : ''}</div>
      </div>
    `;

    // Render Family Group single-entry cards at top of Collect tab
    const famWrap = document.getElementById('collect-families');
    const famGroups = getFamilyGroups({ activeOnly: true, minCount: 2 }).map((g) => {
      const unpaidMembers = g.clients
        .map((c) => ({ client: c, stats: computeClientStats(c, ui.collectYM) }))
        .filter((x) => x.stats.refMonthNum && !x.stats.refPayment);
      const totalUnpaid = unpaidMembers.reduce((sum, x) => sum + (Number(x.client.monthlyAmount) || 0), 0);
      return { head: g.head, totalMembers: g.clients.length, unpaidMembers, totalUnpaid };
    }).filter((g) => g.unpaidMembers.length > 0 && (ui.collectFilter === 'unpaid' || ui.collectFilter === 'dueToday' || ui.collectFilter === 'all'));

    if (famWrap) {
      famWrap.innerHTML = famGroups.length > 0
        ? `
          <div class="family-collect-wrap">
            <div class="family-collect-heading">Family Groups — Single-Entry Receipt (${famGroups.length})</div>
            ${famGroups.map((g) => `
              <div class="family-card">
                <div class="family-card-left">
                  <div class="family-card-title">
                    <span>${esc(g.head)}</span>
                    <span class="family-pill">${g.unpaidMembers.length}/${g.totalMembers} unpaid</span>
                  </div>
                  <div class="family-card-members tabular">
                    ${g.unpaidMembers.map((x) => `${esc(x.client.name)} M${x.stats.refMonthNum} (${formatINR(x.client.monthlyAmount)})`).join(' • ')}
                  </div>
                </div>
                <button type="button" class="btn btn-primary btn-xs" data-open-family-pay="${esc(g.head)}" data-use-collect-ym="1">
                  Collect ${formatINR(g.totalUnpaid)}
                </button>
              </div>
            `).join('')}
          </div>
        `
        : '';
    }

    const container = document.getElementById('collect-list');
    if (rows.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>Nothing to show here</h3>
          <p>${ui.collectFilter === 'unpaid' ? 'All active clients have paid for this month!' : 'No client installments match this filter.'}</p>
        </div>
      `;
      return;
    }

    container.innerHTML = rows.map(({ client, stats, isPaid, mode, dueDate, isOverdueOrToday }) => {
      const mNum = stats.refMonthNum;
      const cls = isPaid ? 'paid' : (isOverdueOrToday && dueDate < today ? 'overdue' : '');
      const discVal = isPaid ? (Number(stats.refPayment.discount) || 0) : 0;
      const meta = isPaid
        ? `<span class="status-pill paid">✓ ${formatDateShort(sDate(stats.refPayment))}</span>
           <span class="status-pill mode-${esc(mode)}">${esc(mode)}</span>
           ${discVal > 0 ? `<span class="status-pill disc-pill">-${formatINR(discVal)} disc</span>` : ''}
           <span>M${mNum}/${TENURE_MONTHS}</span>`
        : `<span>Due: ${formatDateShort(dueDate)}</span>
           <span>• M${mNum}/${TENURE_MONTHS}</span>
           ${dueDate < today ? '<span class="status-pill overdue">Overdue</span>' : dueDate === today ? '<span class="status-pill due">Today</span>' : ''}`;

      const rightBtn = isPaid
        ? `<button class="btn btn-paid-soft btn-xs" data-open-payment="${esc(client.id)}" data-month="${mNum}">Edit</button>`
        : `<button class="btn btn-outline btn-xs" data-open-payment="${esc(client.id)}" data-month="${mNum}" title="Pick date & mode">More</button>
           <button class="btn btn-primary btn-xs" data-instant-collect="${esc(client.id)}" data-month="${mNum}">${esc(ui.quickCollectMode)} ${formatINR(client.monthlyAmount)}</button>`;

      const famPill = client.familyHead ? `<span class="family-pill">${esc(client.familyHead)}</span>` : '';
      return `
        <div class="collect-row ${cls}">
          <div class="collect-row-left" data-open-client="${esc(client.id)}">
            <div class="collect-row-title">${pad2(client.order)}. ${esc(client.name)} ${famPill}</div>
            <div class="collect-row-meta tabular">${meta}</div>
          </div>
          <div class="collect-row-actions">
            ${rightBtn}
          </div>
        </div>
      `;
    }).join('');
  }

  function sDate(p) {
    return p && p.date ? p.date : '';
  }

  /* -------------------- TAB 3: HISTORY / REGISTER -------------------- */
  function renderHistoryTab() {
    document.querySelectorAll('[data-hmode]').forEach((b) => {
      b.classList.toggle('active', b.dataset.hmode === ui.historyMode);
    });
    document.querySelectorAll('#history-mode-filters .chip').forEach((c) => {
      c.classList.toggle('active', c.dataset.hmfilter === ui.historyModeFilter);
    });
    const wrap = document.getElementById('history-picker-wrap');
    const dateInp = document.getElementById('history-date-input');
    const monthInp = document.getElementById('history-month-input');

    wrap.classList.toggle('hidden', ui.historyMode === 'all');
    dateInp.classList.toggle('hidden', ui.historyMode !== 'day');
    monthInp.classList.toggle('hidden', ui.historyMode !== 'month');
    dateInp.value = ui.historyDate;
    monthInp.value = ui.historyMonth;

    // First collect all entries in selected time range (before mode filter) for accurate split totals
    const periodEntries = [];
    for (const c of state.clients) {
      for (const [mKey, p] of Object.entries(c.payments || {})) {
        const pDate = p.date || '';
        if (ui.historyMode === 'day' && pDate !== ui.historyDate) continue;
        if (ui.historyMode === 'month' && pDate.slice(0, 7) !== ui.historyMonth) continue;
        periodEntries.push({
          client: c,
          monthNum: Number(mKey),
          payment: p,
          mode: normalizeMode(p.mode),
          amount: Number(p.amount) || 0,
          discount: Number(p.discount) || 0,
          date: pDate
        });
      }
    }

    periodEntries.sort((a, b) => (b.date.localeCompare(a.date)) || (a.client.order - b.client.order) || (b.monthNum - a.monthNum));

    let total = 0;
    let gpay = 0;
    let cash = 0;
    let bank = 0;
    let other = 0;
    let discTotal = 0;
    let gpayCount = 0;
    let cashCount = 0;
    for (const e of periodEntries) {
      total += e.amount;
      discTotal += e.discount;
      if (e.mode === 'GPay') { gpay += e.amount; gpayCount++; }
      else if (e.mode === 'Cash') { cash += e.amount; cashCount++; }
      else if (e.mode === 'Bank') bank += e.amount;
      else other += e.amount;
    }

    const label = ui.historyMode === 'day'
      ? formatDateShort(ui.historyDate)
      : ui.historyMode === 'month'
        ? formatYMFull(ui.historyMonth)
        : 'All Months';

    document.getElementById('history-summary').innerHTML = `
      <div class="hero-top">
        <div>
          <div class="hero-label">Total Net Collected • ${esc(label)}</div>
          <div class="hero-amount tabular">${formatINR(total)}</div>
        </div>
        <div class="hero-badge tabular">${periodEntries.length} entries</div>
      </div>
      <div class="hero-grid">
        <div>
          <div class="hero-stat-label">GPay (${gpayCount})</div>
          <div class="hero-stat-val tabular">${formatINR(gpay)}</div>
        </div>
        <div>
          <div class="hero-stat-label">Cash (${cashCount})</div>
          <div class="hero-stat-val tabular">${formatINR(cash)}</div>
        </div>
        <div>
          <div class="hero-stat-label">${discTotal > 0 ? 'Discounts' : 'Bank / Other'}</div>
          <div class="hero-stat-val tabular">${formatINR(discTotal > 0 ? discTotal : (bank + other))}</div>
        </div>
      </div>
    `;

    // Breakdown tables (Date-wise for By Month, Month-wise GPay vs Cash for All Months)
    const breakdownEl = document.getElementById('history-breakdown');
    if (ui.historyMode === 'month' && periodEntries.length > 0) {
      const byDate = {};
      for (const e of periodEntries) {
        const dKey = e.date || 'No date';
        if (!byDate[dKey]) byDate[dKey] = { date: dKey, gpay: 0, cash: 0, disc: 0, total: 0, count: 0 };
        const row = byDate[dKey];
        if (e.mode === 'GPay') row.gpay += e.amount;
        else if (e.mode === 'Cash') row.cash += e.amount;
        row.disc += e.discount;
        row.total += e.amount;
        row.count++;
      }
      const dateRows = Object.values(byDate).sort((a, b) => b.date.localeCompare(a.date));
      breakdownEl.innerHTML = `
        <div class="breakdown-card">
          <h3 class="breakdown-title">
            <span>Date-Wise Collection (${formatYMShort(ui.historyMonth)})</span>
            <span style="font-size:11px;color:var(--text-muted);font-weight:600">Tap date to filter</span>
          </h3>
          <div class="bd-table-wrap">
            <table class="bd-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>GPay</th>
                  <th>Cash</th>
                  ${discTotal > 0 ? '<th>Disc</th>' : ''}
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                ${dateRows.map((r) => `
                  <tr class="bd-row-click" data-jump-date="${esc(r.date)}">
                    <td><strong>${formatDateShort(r.date).slice(0, 6)}</strong> <span style="color:var(--text-muted);font-size:10.5px">(${r.count})</span></td>
                    <td class="col-gpay">${r.gpay ? formatINR(r.gpay) : '—'}</td>
                    <td class="col-cash">${r.cash ? formatINR(r.cash) : '—'}</td>
                    ${discTotal > 0 ? `<td class="col-disc">${r.disc ? formatINR(r.disc) : '—'}</td>` : ''}
                    <td class="col-total">${formatINR(r.total)}</td>
                  </tr>
                `).join('')}
                <tr class="bd-total-row">
                  <td>Month Total</td>
                  <td class="col-gpay">${formatINR(gpay)}</td>
                  <td class="col-cash">${formatINR(cash)}</td>
                  ${discTotal > 0 ? `<td class="col-disc">${formatINR(discTotal)}</td>` : ''}
                  <td class="col-total">${formatINR(total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else if (ui.historyMode === 'all' && periodEntries.length > 0) {
      const byMonth = {};
      for (const e of periodEntries) {
        const mKey = (e.date || '').slice(0, 7) || 'Unknown';
        if (!byMonth[mKey]) byMonth[mKey] = { ym: mKey, gpay: 0, cash: 0, disc: 0, total: 0, count: 0 };
        const row = byMonth[mKey];
        if (e.mode === 'GPay') row.gpay += e.amount;
        else if (e.mode === 'Cash') row.cash += e.amount;
        row.disc += e.discount;
        row.total += e.amount;
        row.count++;
      }
      const mRows = Object.values(byMonth).sort((a, b) => b.ym.localeCompare(a.ym));
      breakdownEl.innerHTML = `
        <div class="breakdown-card">
          <h3 class="breakdown-title">
            <span>Month-Wise GPay vs Cash</span>
            <span style="font-size:11px;color:var(--text-muted);font-weight:600">Tap month</span>
          </h3>
          <div class="bd-table-wrap">
            <table class="bd-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>GPay</th>
                  <th>Cash</th>
                  ${discTotal > 0 ? '<th>Disc</th>' : ''}
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                ${mRows.map((r) => `
                  <tr class="bd-row-click" data-jump-month="${esc(r.ym)}">
                    <td><strong>${r.ym === 'Unknown' ? 'Unknown' : formatYMShort(r.ym)}</strong> <span style="color:var(--text-muted);font-size:10.5px">(${r.count})</span></td>
                    <td class="col-gpay">${r.gpay ? formatINR(r.gpay) : '—'}</td>
                    <td class="col-cash">${r.cash ? formatINR(r.cash) : '—'}</td>
                    ${discTotal > 0 ? `<td class="col-disc">${r.disc ? formatINR(r.disc) : '—'}</td>` : ''}
                    <td class="col-total">${formatINR(r.total)}</td>
                  </tr>
                `).join('')}
                <tr class="bd-total-row">
                  <td>Grand Total</td>
                  <td class="col-gpay">${formatINR(gpay)}</td>
                  <td class="col-cash">${formatINR(cash)}</td>
                  ${discTotal > 0 ? `<td class="col-disc">${formatINR(discTotal)}</td>` : ''}
                  <td class="col-total">${formatINR(total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      `;
    } else {
      breakdownEl.innerHTML = '';
    }

    // Apply mode filter chip for the detailed entry list
    const entries = periodEntries.filter((e) => {
      if (ui.historyModeFilter === 'all') return true;
      if (ui.historyModeFilter === 'discount') return e.discount > 0;
      return e.mode === ui.historyModeFilter;
    });

    const container = document.getElementById('history-list');
    if (entries.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          <h3>No collections found</h3>
          <p>No ${ui.historyModeFilter === 'all' ? '' : esc(ui.historyModeFilter) + ' '}payments recorded for ${esc(label)}.</p>
        </div>
      `;
      return;
    }

    // Group entries visually by date, collapsing Family Receipts (shared receiptId) into single rows
    const groups = [];
    let currentGroup = null;
    for (const e of entries) {
      const dk = e.date || 'No date';
      if (!currentGroup || currentGroup.date !== dk) {
        currentGroup = { date: dk, gpay: 0, cash: 0, total: 0, disc: 0, items: [], famMap: {} };
        groups.push(currentGroup);
      }
      const rid = e.payment && e.payment.receiptId ? String(e.payment.receiptId) : '';
      if (rid) {
        if (!currentGroup.famMap[rid]) {
          const famRow = {
            isFamily: true,
            receiptId: rid,
            familyHead: e.payment.familyHead || e.client.familyHead || 'Family',
            date: e.date,
            mode: e.mode,
            note: e.payment.note || '',
            amount: 0,
            discount: 0,
            members: []
          };
          currentGroup.famMap[rid] = famRow;
          currentGroup.items.push(famRow);
        }
        const fr = currentGroup.famMap[rid];
        fr.amount += e.amount;
        fr.discount += e.discount;
        fr.members.push(e);
      } else {
        currentGroup.items.push(e);
      }
      if (e.mode === 'GPay') currentGroup.gpay += e.amount;
      else if (e.mode === 'Cash') currentGroup.cash += e.amount;
      currentGroup.total += e.amount;
      currentGroup.disc += e.discount;
    }

    container.innerHTML = groups.map((g) => `
      ${ui.historyMode !== 'day' ? `
        <div class="date-group-header tabular">
          <span>📅 ${formatDateShort(g.date)}</span>
          <span class="date-group-meta">
            ${g.gpay > 0 ? `<span class="status-pill mode-GPay">GPay ${formatINR(g.gpay)}</span>` : ''}
            ${g.cash > 0 ? `<span class="status-pill mode-Cash">Cash ${formatINR(g.cash)}</span>` : ''}
            ${g.disc > 0 ? `<span class="status-pill disc-pill">Disc ${formatINR(g.disc)}</span>` : ''}
          </span>
        </div>
      ` : ''}
      ${g.items.map((item) => {
        if (item.isFamily) {
          const first = item.members[0];
          return `
            <div class="history-row" data-open-payment="${esc(first.client.id)}" data-month="${first.monthNum}">
              <div class="history-left">
                <div class="history-name">${esc(item.familyHead)} <span class="family-pill">Family Receipt • ${item.members.length} A/Cs</span></div>
                <div class="history-meta tabular">
                  <span>${formatDateShort(item.date)}</span>
                  <span class="status-pill mode-${esc(item.mode)}">${esc(item.mode)}</span>
                  ${item.discount > 0 ? `<span class="status-pill disc-pill">-${formatINR(item.discount)} disc</span>` : ''}
                  ${item.note ? `<span>• ${esc(item.note)}</span>` : ''}
                </div>
                <div class="hist-family-members tabular">
                  ${item.members.map((m) => `${esc(m.client.name)} M${m.monthNum} (${formatINR(m.amount)})`).join(' • ')}
                </div>
              </div>
              <div class="history-amount tabular">${formatINR(item.amount)}</div>
            </div>
          `;
        }
        return `
          <div class="history-row" data-open-payment="${esc(item.client.id)}" data-month="${item.monthNum}">
            <div class="history-left">
              <div class="history-name">${pad2(item.client.order)}. ${esc(item.client.name)}</div>
              <div class="history-meta tabular">
                <span>${formatDateShort(item.date)}</span>
                <span>• M${item.monthNum}/${TENURE_MONTHS}</span>
                <span class="status-pill mode-${esc(item.mode)}">${esc(item.mode)}</span>
                ${item.discount > 0 ? `<span class="status-pill disc-pill">-${formatINR(item.discount)} disc</span>` : ''}
                ${item.payment.note ? `<span>• ${esc(item.payment.note)}</span>` : ''}
              </div>
            </div>
            <div class="history-amount tabular">${formatINR(item.amount)}</div>
          </div>
        `;
      }).join('')}
    `).join('');
  }

  /* -------------------- TAB 4: SUMMARY & SETTINGS -------------------- */
  function renderSummaryTab() {
    const p = computePortfolioStats();
    const overallPct = p.totalTarget > 0 ? Math.round((p.totalCollected / p.totalTarget) * 100) : 0;
    const maxDueBucket = Math.max(1, ...Object.values(p.dueDayCounts));

    const dueBars = Object.entries(p.dueDayCounts).map(([range, count]) => `
      <div class="bar-row tabular">
        <span>Day ${range}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.round((count / maxDueBucket) * 100)}%"></div></div>
        <span style="text-align:right;font-weight:700">${count} clients</span>
      </div>
    `).join('');

    const modeSum = Math.max(1, p.totalCollected);
    const modeBars = Object.entries(p.modeTotals).map(([mode, amt]) => `
      <div class="bar-row tabular">
        <span>${mode}</span>
        <div class="bar-track"><div class="bar-fill" style="width:${Math.round((amt / modeSum) * 100)}%;${mode === 'GPay' ? 'background:var(--gpay)' : mode === 'Cash' ? 'background:var(--cash)' : ''}"></div></div>
        <span style="text-align:right;font-weight:700">${formatINR(amt)}</span>
      </div>
    `).join('');

    const monthlyReportRows = p.monthlyBreakdown.length > 0
      ? `
        <div class="bd-table-wrap">
          <table class="bd-table">
            <thead>
              <tr>
                <th>Month</th>
                <th>GPay</th>
                <th>Cash</th>
                ${p.totalDiscount > 0 ? '<th>Disc</th>' : ''}
                <th>Total</th>
              </tr>
            </thead>
            <tbody>
              ${p.monthlyBreakdown.map((r) => `
                <tr>
                  <td><strong>${formatYMShort(r.ym)}</strong></td>
                  <td class="col-gpay">${r.gpay ? formatINR(r.gpay) : '—'}</td>
                  <td class="col-cash">${r.cash ? formatINR(r.cash) : '—'}</td>
                  ${p.totalDiscount > 0 ? `<td class="col-disc">${r.discount ? formatINR(r.discount) : '—'}</td>` : ''}
                  <td class="col-total">${formatINR(r.total)}</td>
                </tr>
              `).join('')}
              <tr class="bd-total-row">
                <td>Total</td>
                <td class="col-gpay">${formatINR(p.modeTotals.GPay)}</td>
                <td class="col-cash">${formatINR(p.modeTotals.Cash)}</td>
                ${p.totalDiscount > 0 ? `<td class="col-disc">${formatINR(p.totalDiscount)}</td>` : ''}
                <td class="col-total">${formatINR(p.totalCollected)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      `
      : `<p style="margin:0;font-size:13px;color:var(--text-muted)">No collections recorded yet. Monthly GPay vs Cash totals will appear here automatically.</p>`;

    document.getElementById('summary-dashboard').innerHTML = `
      <div class="hero-card">
        <div class="hero-top">
          <div>
            <div class="hero-label">120-Month Portfolio Value</div>
            <div class="hero-amount tabular">${formatINR(p.totalTarget)}</div>
          </div>
          <div class="hero-badge tabular">${overallPct}% done</div>
        </div>
        <div class="progress-track" style="background:rgba(255,255,255,0.22);margin-bottom:10px">
          <div class="progress-fill" style="width:${overallPct}%;background:#ffffff"></div>
        </div>
        <div class="hero-grid">
          <div>
            <div class="hero-stat-label">Collected</div>
            <div class="hero-stat-val tabular">${formatINR(p.totalCollected)}</div>
          </div>
          <div>
            <div class="hero-stat-label">Total Pending</div>
            <div class="hero-stat-val tabular">${formatINR(p.totalPending)}</div>
          </div>
          <div>
            <div class="hero-stat-label">${p.totalDiscount > 0 ? 'Discounts' : 'Monthly Target'}</div>
            <div class="hero-stat-val tabular">${formatINR(p.totalDiscount > 0 ? p.totalDiscount : p.monthlyExpected)}</div>
          </div>
        </div>
      </div>

      <div class="split-kpi-row">
        <div class="split-card gpay">
          <div class="split-label">Total GPay</div>
          <div class="split-val tabular">${formatINR(p.modeTotals.GPay)}</div>
          <div class="split-sub">All months combined</div>
        </div>
        <div class="split-card cash">
          <div class="split-label">Total Cash</div>
          <div class="split-val tabular">${formatINR(p.modeTotals.Cash)}</div>
          <div class="split-sub">All months combined</div>
        </div>
      </div>

      <div class="mini-kpi-grid">
        <div class="mini-kpi">
          <div class="mini-kpi-label">Active Clients</div>
          <div class="mini-kpi-val tabular">${p.clientCount}</div>
          <div class="mini-kpi-sub">${p.completedCount} completed ${TENURE_MONTHS} mo</div>
        </div>
        <div class="mini-kpi">
          <div class="mini-kpi-label">Paid This Month</div>
          <div class="mini-kpi-val tabular" style="color:var(--paid)">${formatINR(p.collectedThisMonth)}</div>
          <div class="mini-kpi-sub">${p.paidThisMonthCount} of ${p.clientCount} clients</div>
        </div>
      </div>

      <div class="section-card">
        <h3 class="section-title">Monthly GPay vs Cash Report</h3>
        ${monthlyReportRows}
      </div>

      <div class="section-card">
        <h3 class="section-title">Due Day Schedule</h3>
        <div class="bar-list">${dueBars}</div>
      </div>

      <div class="section-card">
        <h3 class="section-title">Collections by Mode</h3>
        <div class="bar-list">${modeBars}</div>
      </div>

      <div class="section-card">
        <h3 class="section-title">Manage Clients</h3>
        <div class="action-stack">
          <button class="btn btn-primary btn-block" id="sum-add-client">+ Add New Client</button>
          <button class="btn btn-soft btn-block" id="sum-bulk-edit">Quick Edit All Names & RD Amounts</button>
        </div>
      </div>

      <div class="section-card">
        <h3 class="section-title">Backup & Export</h3>
        <div class="excel-box">
          <div class="excel-box-head">
            <span class="excel-box-title">Yearly Excel Statement</span>
            <span class="excel-badge">6-Sheet .xlsx</span>
          </div>
          <p class="excel-sub">Includes Yearly Summary, Client Statements, Date-Wise Register, All Entries, 120-Mo Collection Dates &amp; Passbook Grid (4×30 color-coded cards).</p>
          <div class="excel-controls">
            <select id="excel-year-mode" class="excel-select" aria-label="Year type">
              <option value="cal" ${ui.excelYearMode === 'cal' ? 'selected' : ''}>Calendar (Jan–Dec)</option>
              <option value="fy" ${ui.excelYearMode === 'fy' ? 'selected' : ''}>Financial (Apr–Mar)</option>
            </select>
            <select id="excel-year-select" class="excel-select" aria-label="Select year">
              ${buildExcelYearOptions(ui.excelYearMode)}
            </select>
          </div>
          <button class="btn btn-primary btn-block" id="sum-export-yearly-xlsx" style="background:var(--paid)">
            Download Yearly Excel (.xlsx)
          </button>
        </div>
        <div class="excel-box">
          <div class="excel-box-head">
            <span class="excel-box-title" style="color:var(--primary)">Website Data (Export &amp; Import)</span>
            <span class="excel-badge" style="background:var(--primary-soft);color:var(--primary-soft-text)">Full JSON</span>
          </div>
          <p class="excel-sub">Save all website data (clients, 120-month payments, settings &amp; theme) to transfer between phone/PC or restore anytime.${state.lastBackupAt ? `<br><strong>Last exported:</strong> ${esc(formatDateShort(state.lastBackupAt.slice(0, 10)))}` : ''}</p>
          <div class="excel-controls">
            <button class="btn btn-primary btn-sm" id="sum-backup-json">Export Website Data</button>
            <button class="btn btn-outline btn-sm" id="sum-restore-json">Import Website Data</button>
          </div>
        </div>
        <div class="action-stack">
          <button class="btn btn-outline btn-block" id="sum-export-monthly">Export Monthly GPay/Cash Report (CSV)</button>
          <button class="btn btn-outline btn-block" id="sum-export-csv">Export Client Summary (CSV / Excel)</button>
          <button class="btn btn-outline btn-block" id="sum-export-ledger">Export Full Payment Ledger (CSV)</button>
        </div>
      </div>

      <div class="section-card">
        <h3 class="section-title">Android App & Preferences</h3>
        <div class="action-stack">
          ${p.completedCount > 0 ? `<button class="btn btn-danger-soft btn-block" id="sum-del-completed">Delete Completed Accounts (${p.completedCount})</button>` : ''}
          ${p.discontinuedCount > 0 ? `<button class="btn btn-danger-soft btn-block" id="sum-del-discontinued">Delete Discontinued Accounts (${p.discontinuedCount})</button>` : ''}
          <button class="btn btn-soft btn-block" id="sum-install-guide">Install on Android Home Screen</button>
          <button class="btn btn-outline btn-block" id="sum-toggle-theme">Switch to ${state.theme === 'dark' ? 'Light' : 'Dark'} Mode</button>
          <button class="btn btn-danger-soft btn-block" id="sum-reset-data">Reset to 50 Blank Client Slots</button>
        </div>
      </div>
    `;

    document.getElementById('sum-add-client').addEventListener('click', () => openClientSheet(null));
    document.getElementById('sum-bulk-edit').addEventListener('click', openBulkEditSheet);
    document.getElementById('excel-year-mode').addEventListener('change', (e) => {
      ui.excelYearMode = e.target.value;
      ui.excelYear = '';
      renderSummaryTab();
    });
    document.getElementById('excel-year-select').addEventListener('change', (e) => {
      ui.excelYear = e.target.value;
    });
    document.getElementById('sum-export-yearly-xlsx').addEventListener('click', () => {
      const sel = document.getElementById('excel-year-select').value;
      ui.excelYear = sel;
      exportYearlyExcel(ui.excelYearMode, sel);
    });
    document.getElementById('sum-export-monthly').addEventListener('click', exportMonthlyGPayCashCSV);
    document.getElementById('sum-export-csv').addEventListener('click', exportClientsCSV);
    document.getElementById('sum-export-ledger').addEventListener('click', exportFullLedgerCSV);
    document.getElementById('sum-backup-json').addEventListener('click', exportBackupJSON);
    document.getElementById('sum-restore-json').addEventListener('click', () => document.getElementById('input-import-json').click());
    const delCompBtn = document.getElementById('sum-del-completed');
    if (delCompBtn) delCompBtn.addEventListener('click', () => confirmDeleteByType('completed'));
    const delDiscBtn = document.getElementById('sum-del-discontinued');
    if (delDiscBtn) delDiscBtn.addEventListener('click', () => confirmDeleteByType('discontinued'));
    document.getElementById('sum-install-guide').addEventListener('click', openInstallSheet);
    document.getElementById('sum-toggle-theme').addEventListener('click', toggleTheme);
    document.getElementById('sum-reset-data').addEventListener('click', confirmResetAll);
  }

  /* -------------------- CLIENT DETAIL (120-MONTH PASSBOOK) -------------------- */
  function renderClientDetail(clientId) {
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) {
      ui.selectedClientId = null;
      renderAll();
      return;
    }

    const s = computeClientStats(client);
    const waPhone = normalizePhoneForWA(client.phone);
    const contactButtons = [];
    if (client.phone) {
      contactButtons.push(`<a class="btn btn-soft btn-xs" style="text-decoration:none" href="tel:${esc(client.phone)}">📞 Call</a>`);
      if (waPhone) {
        contactButtons.push(`<a class="btn btn-soft btn-xs" style="text-decoration:none" target="_blank" rel="noopener" href="https://wa.me/${esc(waPhone)}?text=${encodeURIComponent(buildWhatsAppMessage(client, s))}">💬 WhatsApp Reminder</a>`);
      }
    } else {
      contactButtons.push(`<button class="btn btn-soft btn-xs" id="det-share-wa">💬 Share Status</button>`);
    }
    contactButtons.push(`<button class="btn btn-outline btn-xs" id="det-edit-client">✎ Edit Name / RD</button>`);

    let passbookBody = '';
    if (ui.detailViewMode === 'grid') {
      const tiles = [];
      for (let m = 1; m <= TENURE_MONTHS; m++) {
        const info = getInstallmentMeta(client, m);
        const sub = info.payment ? formatDateShort(info.payment.date).slice(0, 6) : formatYMShort(info.ym);
        const tag = info.payment ? '✓ Paid' : info.status === 'overdue' ? 'Overdue' : info.status === 'due' ? 'Due' : 'Open';
        tiles.push(`
          <button class="month-tile ${info.status}" data-open-payment="${esc(client.id)}" data-month="${m}">
            <div class="mt-num tabular">M${m}</div>
            <div class="mt-label tabular">${esc(sub)}</div>
            <div class="mt-status">${tag}</div>
          </button>
        `);
      }
      passbookBody = `
        <div class="legend-row">
          <span><i class="legend-dot" style="background:var(--paid)"></i>Paid</span>
          <span><i class="legend-dot" style="background:var(--due)"></i>Due</span>
          <span><i class="legend-dot" style="background:var(--overdue)"></i>Overdue</span>
          <span><i class="legend-dot" style="background:var(--border-strong)"></i>Upcoming</span>
        </div>
        <div class="month-grid">${tiles.join('')}</div>
      `;
    } else {
      const rows = [];
      for (let m = 1; m <= TENURE_MONTHS; m++) {
        const info = getInstallmentMeta(client, m);
        const amt = info.payment ? info.payment.amount : client.monthlyAmount;
        const disc = info.payment ? (Number(info.payment.discount) || 0) : 0;
        const pMode = info.payment ? normalizeMode(info.payment.mode) : '';
        const meta = info.payment
          ? `Collected: ${formatDateShort(info.payment.date)} • ${esc(pMode)}${disc > 0 ? ` • Disc ${formatINR(disc)}` : ''}${info.payment.note ? ' • ' + esc(info.payment.note) : ''}`
          : `Due Date: ${formatDateShort(info.dueDate)}`;
        const pill = info.payment
          ? `<span class="status-pill paid">Paid</span>`
          : info.status === 'overdue'
            ? `<span class="status-pill overdue">Overdue</span>`
            : info.status === 'due'
              ? `<span class="status-pill due">Due</span>`
              : `<span class="status-pill upcoming">Upcoming</span>`;

        rows.push(`
          <div class="month-list-item ${info.status}" data-open-payment="${esc(client.id)}" data-month="${m}">
            <div class="mli-left">
              <div class="mli-num tabular">${m}</div>
              <div class="mli-info">
                <div class="mli-title">${formatYMFull(info.ym)}</div>
                <div class="mli-meta tabular">${meta}</div>
              </div>
            </div>
            <div class="mli-right">
              <div class="mli-amount tabular">${formatINR(amt)}</div>
              ${pill}
            </div>
          </div>
        `);
      }
      passbookBody = `<div class="month-list">${rows.join('')}</div>`;
    }

    const discAcc = isDiscontinued(client);
    const famGroup = client.familyHead
      ? getFamilyGroups().find((g) => g.key === familyKey(client.familyHead))
      : null;
    const famSize = famGroup ? famGroup.clients.length : 0;

    document.getElementById('detail-content').innerHTML = `
      <div class="detail-header-card">
        <div class="detail-name-row">
          <div>
            <h2 class="detail-name">${esc(client.name)}</h2>
            <div class="detail-sub tabular">
              #${pad2(client.order)}
              ${client.accountNo ? ` • A/C: ${esc(client.accountNo)}` : ''}
              ${client.phone ? ` • ${esc(client.phone)}` : ''}
              ${discAcc ? ` <span class="status-pill discontinued">Discontinued</span>` : ''}
              ${client.familyHead ? ` <span class="family-pill">Family: ${esc(client.familyHead)}${famSize > 1 ? ` (${famSize})` : ''}</span>` : ''}
            </div>
            <div class="detail-sub tabular">
              Due: ${ordinal(client.dueDay)} of month • Start: ${formatDateShort(client.startDate)} • Maturity: ${formatDateShort(s.maturityDate)}
            </div>
            ${client.notes ? `<div class="detail-sub">Note: ${esc(client.notes)}</div>` : ''}
          </div>
          <div class="cc-avatar tabular">${pad2(client.order)}</div>
        </div>
        <div class="detail-contact-row">${contactButtons.join('')}</div>
        <div class="cc-progress-wrap" style="margin-top:12px;margin-bottom:0">
          <div class="progress-track">
            <div class="progress-fill ${s.isCompleted ? 'done' : ''}" style="width:${s.progressPct}%"></div>
          </div>
          <div class="cc-progress-labels tabular">
            <span>${s.paidCount} of ${TENURE_MONTHS} months collected (${s.progressPct}%)</span>
            <span>${s.remainingMonths} months left</span>
          </div>
        </div>
      </div>

      <div class="detail-kpi-grid">
        <div class="mini-kpi">
          <div class="mini-kpi-label">Monthly RD Amount</div>
          <div class="mini-kpi-val tabular" style="color:var(--primary)">${formatINR(client.monthlyAmount)}</div>
          <div class="mini-kpi-sub">Total ${TENURE_MONTHS} Mo: ${formatINR(s.totalTarget)}</div>
        </div>
        <div class="mini-kpi">
          <div class="mini-kpi-label">Total Pending (${TENURE_MONTHS} Mo)</div>
          <div class="mini-kpi-val tabular" style="color:${s.totalPending === 0 ? 'var(--paid)' : 'var(--overdue)'}">${formatINR(s.totalPending)}</div>
          <div class="mini-kpi-sub">${s.dueNowAmount > 0 ? `Due now: ${formatINR(s.dueNowAmount)}` : 'Up to date'}</div>
        </div>
        <div class="mini-kpi">
          <div class="mini-kpi-label">Total Collected</div>
          <div class="mini-kpi-val tabular" style="color:var(--paid)">${formatINR(s.totalCollected)}</div>
          <div class="mini-kpi-sub">${s.paidCount} inst.${s.totalDiscount > 0 ? ` • Disc ${formatINR(s.totalDiscount)}` : ''}</div>
        </div>
        <div class="mini-kpi">
          <div class="mini-kpi-label">Last Collection Date</div>
          <div class="mini-kpi-val tabular" style="font-size:15.5px">${s.lastCollectionDate ? formatDateShort(s.lastCollectionDate) : 'None yet'}</div>
          <div class="mini-kpi-sub">${s.overdueCount > 0 ? `${s.overdueCount} month(s) overdue` : 'No overdue'}</div>
        </div>
      </div>

      <div class="detail-action-grid">
        <button class="btn btn-primary btn-sm" id="det-collect-next" ${s.isCompleted || discAcc ? 'disabled style="opacity:0.5"' : ''}>
          ${discAcc ? 'Discontinued' : s.isCompleted ? '✓ Completed' : `+ Collect M${s.nextUnpaidMonth}`}
        </button>
        <button class="btn btn-soft btn-sm" id="det-bulk-pay" ${s.isCompleted || discAcc ? 'disabled style="opacity:0.5"' : ''}>
          ★ Yearly / Bulk Pay
        </button>
        ${client.familyHead && famSize > 1 && !discAcc ? `<button class="btn btn-soft btn-sm" id="det-family-pay" style="grid-column:1 / -1">Collect Family: ${esc(client.familyHead)} (${famSize} A/Cs)</button>` : ''}
        <button class="btn btn-primary btn-sm" id="det-export-xlsx" style="background:var(--paid);border-color:var(--paid)">Passbook Excel (.xlsx)</button>
        <button class="btn btn-outline btn-sm" id="det-export-csv">Export Passbook CSV</button>
        <button class="btn btn-outline btn-sm" id="det-copy-wa" ${s.isCompleted || discAcc ? '' : 'style="grid-column:1 / -1"'}>Copy WhatsApp Text</button>
        ${s.isCompleted || discAcc ? `<button class="btn btn-danger-soft btn-sm" id="det-delete-client">Delete Account</button>` : ''}
      </div>

      <div class="passbook-card">
        <div class="passbook-top">
          <h3 class="passbook-title">120-Month Passbook</h3>
          <div class="view-toggle">
            <button class="vt-btn ${ui.detailViewMode === 'grid' ? 'active' : ''}" data-vt="grid">Grid</button>
            <button class="vt-btn ${ui.detailViewMode === 'list' ? 'active' : ''}" data-vt="list">List</button>
          </div>
        </div>
        ${passbookBody}
      </div>
    `;

    document.getElementById('det-edit-client').addEventListener('click', () => openClientSheet(client.id));
    document.getElementById('det-collect-next').addEventListener('click', () => {
      if (s.nextUnpaidMonth) openPaymentSheet(client.id, s.nextUnpaidMonth);
    });
    document.getElementById('det-bulk-pay').addEventListener('click', () => openBulkPaySheet(client.id));
    const famPayBtn = document.getElementById('det-family-pay');
    if (famPayBtn) famPayBtn.addEventListener('click', () => openFamilyPaySheet(client.familyHead, false));
    const detDelBtn = document.getElementById('det-delete-client');
    if (detDelBtn) detDelBtn.addEventListener('click', () => confirmDeleteClient(client.id));
    document.getElementById('det-export-xlsx').addEventListener('click', () => exportSingleClientExcel(client));
    document.getElementById('det-export-csv').addEventListener('click', () => exportSingleClientCSV(client));
    document.getElementById('det-copy-wa').addEventListener('click', () => copyWhatsAppText(client, s));
    const shareWaBtn = document.getElementById('det-share-wa');
    if (shareWaBtn) {
      shareWaBtn.addEventListener('click', () => copyWhatsAppText(client, s));
    }
    document.querySelectorAll('[data-vt]').forEach((b) => {
      b.addEventListener('click', () => {
        ui.detailViewMode = b.dataset.vt;
        renderClientDetail(client.id);
      });
    });
  }

  function buildWhatsAppMessage(client, s) {
    const lines = [
      `*RD Collection Summary*`,
      `Name: ${client.name}`,
      client.accountNo ? `RD A/C: ${client.accountNo}` : null,
      `Monthly RD: ${formatINR(client.monthlyAmount)}`,
      `Due Date: ${ordinal(client.dueDay)} of every month`,
      `Paid: ${s.paidCount} / ${TENURE_MONTHS} months (${formatINR(s.totalCollected)})`,
      s.totalDiscount > 0 ? `Discount Applied: ${formatINR(s.totalDiscount)}` : null,
      `Total Pending: ${formatINR(s.totalPending)}`,
      s.dueNowAmount > 0 ? `Currently Due: ${formatINR(s.dueNowAmount)}` : `Status: Up to date`,
      s.lastCollectionDate ? `Last Collected: ${formatDateShort(s.lastCollectionDate)}` : null
    ].filter(Boolean);
    return lines.join('\n');
  }

  function copyWhatsAppText(client, s) {
    const msg = buildWhatsAppMessage(client, s);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(msg).then(() => showToast('WhatsApp summary copied!')).catch(() => {
        window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
      });
    } else {
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank');
    }
  }

  /* -------------------- Sheet Controls -------------------- */
  function openSheet(id) {
    closeAllSheets(true);
    document.getElementById('sheet-backdrop').classList.remove('hidden');
    document.getElementById(id).classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeAllSheets(keepBackdrop = false) {
    document.querySelectorAll('.sheet').forEach((s) => s.classList.add('hidden'));
    if (!keepBackdrop) {
      document.getElementById('sheet-backdrop').classList.add('hidden');
      document.body.style.overflow = '';
    }
  }

  /* -------------------- Add / Edit Client Sheet -------------------- */
  function openClientSheet(clientId = null) {
    const isEdit = Boolean(clientId);
    const client = isEdit ? state.clients.find((c) => c.id === clientId) : null;
    document.getElementById('sheet-client-title').textContent = isEdit ? 'Edit Client' : 'Add New Client';
    populateFamilyDatalist();
    document.getElementById('cf-id').value = isEdit ? client.id : '';
    document.getElementById('cf-name').value = isEdit ? client.name : '';
    document.getElementById('cf-amount').value = isEdit ? client.monthlyAmount : 1000;
    document.getElementById('cf-due-day').value = isEdit ? client.dueDay : Number(todayStr().split('-')[2]);
    document.getElementById('cf-start-date').value = isEdit ? client.startDate : todayStr();
    document.getElementById('cf-phone').value = isEdit ? client.phone : '';
    document.getElementById('cf-account').value = isEdit ? client.accountNo : `RD-${String(state.nextSeq).padStart(3, '0')}`;
    document.getElementById('cf-family-head').value = isEdit ? (client.familyHead || '') : '';
    document.getElementById('cf-status').value = isEdit && isDiscontinued(client) ? 'discontinued' : 'active';
    document.getElementById('cf-notes').value = isEdit ? client.notes : '';
    document.getElementById('cf-prepaid').value = 0;
    document.getElementById('cf-prepaid-wrap').classList.toggle('hidden', isEdit);
    document.getElementById('btn-delete-client').classList.toggle('hidden', !isEdit);
    updateClientFormPreview();
    openSheet('sheet-client');
    setTimeout(() => document.getElementById('cf-name').focus(), 180);
  }

  function updateClientFormPreview() {
    const amt = Math.max(0, Number(document.getElementById('cf-amount').value) || 0);
    const start = document.getElementById('cf-start-date').value || todayStr();
    const prepaid = Math.max(0, Math.min(TENURE_MONTHS, Number(document.getElementById('cf-prepaid').value) || 0));
    const isEdit = Boolean(document.getElementById('cf-id').value);
    const endYM = addMonths(start.slice(0, 7), TENURE_MONTHS - 1);
    const totalTenure = amt * TENURE_MONTHS;
    const text = isEdit
      ? `${TENURE_MONTHS}-month RD Total: ${formatINR(totalTenure)} • Maturity: ${formatYMFull(endYM)}`
      : `${TENURE_MONTHS}-mo Total: ${formatINR(totalTenure)} • Maturity: ${formatYMFull(endYM)}${prepaid > 0 ? ` • Pending after ${prepaid} paid: ${formatINR(Math.max(0, totalTenure - prepaid * amt))}` : ''}`;
    document.getElementById('cf-preview').textContent = text;
  }

  function saveClientForm(e) {
    e.preventDefault();
    const id = document.getElementById('cf-id').value;
    const name = document.getElementById('cf-name').value.trim();
    const monthlyAmount = Math.max(1, Number(document.getElementById('cf-amount').value) || 0);
    const dueDay = Math.max(1, Math.min(31, Number(document.getElementById('cf-due-day').value) || 1));
    const startDate = document.getElementById('cf-start-date').value || todayStr();
    const phone = document.getElementById('cf-phone').value.trim();
    const accountNo = document.getElementById('cf-account').value.trim();
    const familyHead = document.getElementById('cf-family-head').value.trim();
    const status = document.getElementById('cf-status').value === 'discontinued' ? 'discontinued' : 'active';
    const notes = document.getElementById('cf-notes').value.trim();
    const prepaid = Math.max(0, Math.min(TENURE_MONTHS, Number(document.getElementById('cf-prepaid').value) || 0));

    if (!name) return;

    if (id) {
      const c = state.clients.find((x) => x.id === id);
      if (c) {
        c.name = name;
        c.monthlyAmount = monthlyAmount;
        c.dueDay = dueDay;
        c.startDate = startDate;
        c.phone = phone;
        c.accountNo = accountNo;
        c.familyHead = familyHead;
        c.status = status;
        c.notes = notes;
      }
      saveState();
      closeAllSheets();
      renderAll();
      showToast(`Updated ${name}${status === 'discontinued' ? ' (Discontinued)' : ''}`);
    } else {
      const payments = {};
      const startYM = startDate.slice(0, 7);
      for (let m = 1; m <= prepaid; m++) {
        const ym = addMonths(startYM, m - 1);
        payments[String(m)] = {
          date: dueDateForMonth(ym, dueDay),
          amount: monthlyAmount,
          mode: 'Cash',
          note: 'Pre-existing paid'
        };
      }
      const newClient = {
        id: uid(),
        order: state.clients.length ? Math.max(...state.clients.map((x) => x.order)) + 1 : 1,
        name,
        accountNo,
        phone,
        monthlyAmount,
        dueDay,
        startDate,
        familyHead,
        status,
        notes,
        payments
      };
      state.clients.push(newClient);
      state.nextSeq = Math.max(state.nextSeq + 1, state.clients.length + 1);
      saveState();
      closeAllSheets();
      renderAll();
      showToast(`Added ${name} (${formatINR(monthlyAmount)}/mo)`);
    }
  }

  /* -------------------- Payment Sheet -------------------- */
  function openPaymentSheet(clientId, monthNum) {
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;
    const info = getInstallmentMeta(client, monthNum);
    document.getElementById('pf-client-id').value = client.id;
    document.getElementById('pf-month-num').value = monthNum;
    document.getElementById('sheet-payment-title').textContent = info.payment ? `Edit Month ${monthNum} / ${TENURE_MONTHS}` : `Collect Month ${monthNum} / ${TENURE_MONTHS}`;
    document.getElementById('sheet-payment-sub').textContent = `${client.name} • ${formatYMFull(info.ym)} (Due ${formatDateShort(info.dueDate)})`;
    document.getElementById('pf-date').value = info.payment ? info.payment.date : (ui.quickCollectDate || todayStr());
    document.getElementById('pf-amount').value = info.payment ? info.payment.amount : client.monthlyAmount;
    document.getElementById('pf-discount').value = info.payment ? (Number(info.payment.discount) || 0) : 0;
    document.getElementById('pf-note').value = info.payment ? (info.payment.note || '') : '';
    updatePaymentCreditPreview();
    const mode = info.payment ? normalizeMode(info.payment.mode) : ui.quickCollectMode;
    document.querySelectorAll('#pf-mode-pills .mode-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.mode === mode);
    });
    document.getElementById('btn-unpay').classList.toggle('hidden', !info.payment);
    openSheet('sheet-payment');
  }

  function updatePaymentCreditPreview() {
    const amt = Math.max(0, Number(document.getElementById('pf-amount').value) || 0);
    const disc = Math.max(0, Number(document.getElementById('pf-discount').value) || 0);
    document.getElementById('pf-credit-preview').textContent = formatINR(amt + disc);
  }

  function savePaymentForm(e) {
    e.preventDefault();
    const clientId = document.getElementById('pf-client-id').value;
    const monthNum = Number(document.getElementById('pf-month-num').value);
    const client = state.clients.find((c) => c.id === clientId);
    if (!client || monthNum < 1 || monthNum > TENURE_MONTHS) return;

    const prevPayment = client.payments[String(monthNum)] ? { ...client.payments[String(monthNum)] } : null;
    const date = document.getElementById('pf-date').value || todayStr();
    const amount = Math.max(0, Number(document.getElementById('pf-amount').value) || 0);
    const discount = Math.max(0, Number(document.getElementById('pf-discount').value) || 0);
    const modeBtn = document.querySelector('#pf-mode-pills .mode-pill.active');
    const mode = modeBtn ? modeBtn.dataset.mode : 'Cash';
    const note = document.getElementById('pf-note').value.trim();

    client.payments[String(monthNum)] = { date, amount, discount, mode, note };
    ui.quickCollectDate = date;
    saveState();
    vibrate(15);
    closeAllSheets();
    renderAll();

    showToast(`Saved ${client.name} M${monthNum} • ${mode} ${formatINR(amount)}${discount > 0 ? ` (disc ${formatINR(discount)})` : ''}`, () => {
      if (prevPayment) client.payments[String(monthNum)] = prevPayment;
      else delete client.payments[String(monthNum)];
      saveState();
      renderAll();
    });
  }

  function unpayCurrentInstallment() {
    const clientId = document.getElementById('pf-client-id').value;
    const monthNum = Number(document.getElementById('pf-month-num').value);
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;
    const prev = client.payments[String(monthNum)] ? { ...client.payments[String(monthNum)] } : null;
    if (!prev) return;
    delete client.payments[String(monthNum)];
    saveState();
    closeAllSheets();
    renderAll();
    showToast(`Marked ${client.name} M${monthNum} unpaid`, () => {
      client.payments[String(monthNum)] = prev;
      saveState();
      renderAll();
    });
  }

  function instantCollect(clientId, monthNum) {
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;
    const date = ui.quickCollectDate || todayStr();
    const mode = ui.quickCollectMode || 'Cash';
    const amount = Number(client.monthlyAmount) || 0;
    client.payments[String(monthNum)] = { date, amount, discount: 0, mode, note: '' };
    saveState();
    vibrate(18);
    renderAll();
    showToast(`Collected ${client.name} M${monthNum} • ${mode} ${formatINR(amount)}`, () => {
      delete client.payments[String(monthNum)];
      saveState();
      renderAll();
    });
  }

  /* -------------------- Bulk / Yearly Payment with Discount -------------------- */
  function openBulkPaySheet(clientId) {
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;
    const s = computeClientStats(client);
    const from = s.nextUnpaidMonth || 1;
    const to = Math.min(TENURE_MONTHS, from + 11); // default to Yearly (12 months)
    document.getElementById('bp-client-id').value = client.id;
    document.getElementById('bp-sub').textContent = `${client.name} • ${formatINR(client.monthlyAmount)}/month`;
    document.getElementById('bp-from').value = from;
    document.getElementById('bp-to').value = to;
    document.getElementById('bp-date').value = ui.quickCollectDate || todayStr();
    document.getElementById('bp-disc-type').value = 'none';
    document.getElementById('bp-disc-val').value = '0';
    document.getElementById('bp-disc-val').disabled = true;
    document.getElementById('bp-note').value = '';
    document.querySelectorAll('#bp-mode-pills .mode-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.mode === ui.quickCollectMode);
    });
    updateBulkPresetHighlight();
    updateBulkPayPreview();
    openSheet('sheet-bulk-pay');
  }

  function updateBulkPresetHighlight() {
    const from = Number(document.getElementById('bp-from').value) || 1;
    const to = Number(document.getElementById('bp-to').value) || 1;
    const count = Math.abs(to - from) + 1;
    document.querySelectorAll('#bp-presets .preset-chip').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.months) === count);
    });
  }

  function calcBulkTotals(client) {
    let from = Math.max(1, Math.min(TENURE_MONTHS, Number(document.getElementById('bp-from').value) || 1));
    let to = Math.max(1, Math.min(TENURE_MONTHS, Number(document.getElementById('bp-to').value) || 1));
    if (to < from) [from, to] = [to, from];
    const count = (to - from) + 1;
    const monthly = Number(client.monthlyAmount) || 0;
    const gross = count * monthly;
    const discType = document.getElementById('bp-disc-type').value;
    const discVal = Math.max(0, Number(document.getElementById('bp-disc-val').value) || 0);
    let totalDisc = 0;
    if (discType === 'flat') totalDisc = Math.min(gross, Math.round(discVal));
    else if (discType === 'percent') totalDisc = Math.min(gross, Math.round(gross * discVal / 100));
    const netTotal = Math.max(0, gross - totalDisc);
    return { from, to, count, monthly, gross, discType, discVal, totalDisc, netTotal };
  }

  function updateBulkPayPreview() {
    const client = state.clients.find((c) => c.id === document.getElementById('bp-client-id').value);
    if (!client) return;
    const t = calcBulkTotals(client);
    const valInp = document.getElementById('bp-disc-val');
    const valLbl = document.getElementById('bp-disc-val-label');
    valInp.disabled = (t.discType === 'none');
    valLbl.textContent = t.discType === 'percent' ? 'Discount (%)' : t.discType === 'flat' ? 'Discount (₹)' : 'Discount Value';

    const discLabel = t.discType === 'percent' ? `Yearly/Bulk Discount (${t.discVal}%)` : 'Yearly/Bulk Discount';
    document.getElementById('bp-preview').innerHTML = `
      <div class="preview-lines tabular">
        <div class="preview-line"><span>M${t.from}–M${t.to} (${t.count} mo × ${formatINR(t.monthly)})</span><strong>${formatINR(t.gross)}</strong></div>
        ${t.totalDisc > 0 ? `<div class="preview-line" style="color:var(--disc)"><span>${esc(discLabel)}</span><strong>- ${formatINR(t.totalDisc)}</strong></div>` : ''}
        <div class="preview-line total"><span>Net to Collect</span><span>${formatINR(t.netTotal)}</span></div>
      </div>
    `;
    document.getElementById('bp-submit-btn').textContent = `Collect ${formatINR(t.netTotal)}`;
  }

  function saveBulkPay(e) {
    e.preventDefault();
    const client = state.clients.find((c) => c.id === document.getElementById('bp-client-id').value);
    if (!client) return;
    const t = calcBulkTotals(client);
    const date = document.getElementById('bp-date').value || todayStr();
    const modeBtn = document.querySelector('#bp-mode-pills .mode-pill.active');
    const mode = modeBtn ? modeBtn.dataset.mode : 'Cash';
    let note = document.getElementById('bp-note').value.trim();
    if (!note && t.totalDisc > 0) {
      note = t.count === 12
        ? `Yearly payment (${t.discType === 'percent' ? t.discVal + '%' : formatINR(t.totalDisc)} discount)`
        : `Bulk ${t.count} mo (${t.discType === 'percent' ? t.discVal + '%' : formatINR(t.totalDisc)} discount)`;
    } else if (!note && t.count === 12) {
      note = 'Yearly advance payment';
    }

    const baseDisc = Math.floor(t.totalDisc / t.count);
    const remDisc = t.totalDisc % t.count;
    const backup = JSON.parse(JSON.stringify(client.payments));

    for (let i = 0; i < t.count; i++) {
      const m = t.from + i;
      const monthDisc = baseDisc + (i < remDisc ? 1 : 0);
      const monthNet = Math.max(0, t.monthly - monthDisc);
      client.payments[String(m)] = {
        date,
        amount: monthNet,
        discount: monthDisc,
        mode,
        note,
        yearlyBatch: t.count >= 12
      };
    }
    ui.quickCollectDate = date;
    saveState();
    vibrate(20);
    closeAllSheets();
    renderAll();
    showToast(`Saved ${client.name} M${t.from}–M${t.to} • ${mode} ${formatINR(t.netTotal)}${t.totalDisc > 0 ? ` (disc ${formatINR(t.totalDisc)})` : ''}`, () => {
      client.payments = backup;
      saveState();
      renderAll();
    });
  }

  /* -------------------- Bulk Rename & Amounts Editor -------------------- */
  function openBulkEditSheet() {
    populateFamilyDatalist();
    const sorted = [...state.clients].sort((a, b) => a.order - b.order);
    const listEl = document.getElementById('bulk-edit-list');
    listEl.innerHTML = `
      <div class="bulk-head">
        <span>#</span>
        <span>Client Name</span>
        <span>RD ₹/Mo</span>
        <span>Day</span>
      </div>
      ${sorted.map((c) => `
        <div class="bulk-row" data-bulk-id="${esc(c.id)}">
          <div class="bulk-idx tabular">${pad2(c.order)}</div>
          <input class="bulk-input" type="text" data-field="name" value="${esc(c.name)}" placeholder="Client name">
          <input class="bulk-input tabular" type="number" min="1" inputmode="numeric" data-field="amount" value="${c.monthlyAmount}">
          <input class="bulk-input tabular" type="number" min="1" max="31" inputmode="numeric" data-field="dueDay" value="${c.dueDay}">
          <div class="bulk-row-family">
            <input class="bulk-input" type="text" list="family-head-list" data-field="familyHead" value="${esc(c.familyHead || '')}" placeholder="Family Head (optional)">
            <select class="bulk-input" data-field="status" aria-label="Account status">
              <option value="active" ${!isDiscontinued(c) ? 'selected' : ''}>Active</option>
              <option value="discontinued" ${isDiscontinued(c) ? 'selected' : ''}>Discontinued</option>
            </select>
          </div>
        </div>
      `).join('')}
    `;
    openSheet('sheet-bulk-edit');
  }

  function saveBulkEdit() {
    let changed = 0;
    document.querySelectorAll('#bulk-edit-list .bulk-row').forEach((row) => {
      const id = row.dataset.bulkId;
      const client = state.clients.find((c) => c.id === id);
      if (!client) return;
      const name = row.querySelector('[data-field="name"]').value.trim();
      const amount = Math.max(1, Number(row.querySelector('[data-field="amount"]').value) || client.monthlyAmount);
      const dueDay = Math.max(1, Math.min(31, Number(row.querySelector('[data-field="dueDay"]').value) || client.dueDay));
      const familyHead = row.querySelector('[data-field="familyHead"]').value.trim();
      const status = row.querySelector('[data-field="status"]').value === 'discontinued' ? 'discontinued' : 'active';
      if (name && (
        name !== client.name
        || amount !== client.monthlyAmount
        || dueDay !== client.dueDay
        || familyHead !== (client.familyHead || '')
        || status !== (isDiscontinued(client) ? 'discontinued' : 'active')
      )) {
        client.name = name;
        client.monthlyAmount = amount;
        client.dueDay = dueDay;
        client.familyHead = familyHead;
        client.status = status;
        changed++;
      }
    });
    state.tipDismissed = true;
    saveState();
    closeAllSheets();
    renderAll();
    showToast(changed > 0 ? `Updated ${changed} client(s)` : 'No changes made');
  }

  /* -------------------- Family Head Single-Entry Receipt -------------------- */
  let familyPayPreferYM = '';

  function openFamilyPaySheet(preferredHead = '', useCollectYM = false) {
    const groups = getFamilyGroups({ activeOnly: true });
    const sel = document.getElementById('fp-family-select');
    const emptyMsg = document.getElementById('fp-empty-msg');
    const submitBtn = document.getElementById('fp-submit-btn');

    familyPayPreferYM = useCollectYM ? (ui.collectYM || currentYM()) : '';

    document.getElementById('fp-date').value = ui.quickCollectDate || todayStr();
    document.getElementById('fp-discount').value = '0';
    document.getElementById('fp-note').value = '';
    document.querySelectorAll('#fp-mode-pills .mode-pill').forEach((p) => {
      p.classList.toggle('active', p.dataset.mode === ui.quickCollectMode);
    });

    if (groups.length === 0) {
      sel.innerHTML = `<option value="">No families grouped yet</option>`;
      sel.disabled = true;
      emptyMsg.classList.remove('hidden');
      document.getElementById('fp-accounts-list').innerHTML = '';
      document.getElementById('fp-preview').textContent = 'Set the same Family Head Name on 2 or more accounts first.';
      submitBtn.disabled = true;
      openSheet('sheet-family-pay');
      return;
    }

    sel.disabled = false;
    emptyMsg.classList.add('hidden');
    sel.innerHTML = groups.map((g) => {
      const monthlySum = g.clients.reduce((s, c) => s + (Number(c.monthlyAmount) || 0), 0);
      return `<option value="${esc(g.key)}">${esc(g.head)} (${g.clients.length} A/Cs • ${formatINR(monthlySum)}/mo)</option>`;
    }).join('');

    const prefKey = familyKey(preferredHead);
    if (prefKey && groups.some((g) => g.key === prefKey)) {
      sel.value = prefKey;
    }
    renderFamilyPayAccounts(sel.value);
    openSheet('sheet-family-pay');
  }

  function renderFamilyPayAccounts(fKey) {
    const groups = getFamilyGroups({ activeOnly: true });
    const group = groups.find((g) => g.key === fKey);
    const listEl = document.getElementById('fp-accounts-list');
    const submitBtn = document.getElementById('fp-submit-btn');

    if (!group || group.clients.length === 0) {
      listEl.innerHTML = `<div class="empty-state"><p>No active accounts found for this family.</p></div>`;
      submitBtn.disabled = true;
      updateFamilyPayPreview();
      return;
    }

    const rows = group.clients.map((c) => {
      const s = computeClientStats(c, familyPayPreferYM || undefined);
      if (s.isCompleted) {
        return `
          <div class="fp-acc-row is-unchecked">
            <div class="fp-acc-top">
              <input type="checkbox" disabled>
              <div class="fp-acc-info">
                <div class="fp-acc-name">${esc(c.name)} <span class="status-pill paid">Completed ${TENURE_MONTHS}/${TENURE_MONTHS}</span></div>
                <div class="fp-acc-meta tabular">${c.accountNo ? `${esc(c.accountNo)} • ` : ''}Started ${formatDateShort(c.startDate)}</div>
              </div>
            </div>
          </div>
        `;
      }

      // Pick default installment month: prefer collectYM month if unpaid, else next unpaid month
      let defaultMonth = s.nextUnpaidMonth || 1;
      if (familyPayPreferYM && s.refMonthNum && !s.refPayment) {
        defaultMonth = s.refMonthNum;
      }
      const checkedByDefault = familyPayPreferYM ? Boolean(s.refMonthNum && !s.refPayment) : true;
      const meta = getInstallmentMeta(c, defaultMonth);
      const opts = [];
      for (let m = 1; m <= TENURE_MONTHS; m++) {
        const mi = getInstallmentMeta(c, m);
        if (mi.payment && m !== defaultMonth) continue;
        opts.push(`<option value="${m}" ${m === defaultMonth ? 'selected' : ''}>M${m} — ${formatYMShort(mi.ym)}${mi.payment ? ' (paid)' : ''}</option>`);
      }

      return `
        <div class="fp-acc-row ${checkedByDefault ? '' : 'is-unchecked'}" data-fp-client="${esc(c.id)}">
          <div class="fp-acc-top">
            <input type="checkbox" class="fp-check" ${checkedByDefault ? 'checked' : ''}>
            <div class="fp-acc-info">
              <div class="fp-acc-name">${esc(c.name)}</div>
              <div class="fp-acc-meta tabular">
                ${c.accountNo ? `${esc(c.accountNo)} • ` : ''}Start: ${formatDateShort(c.startDate)} • Due: ${ordinal(c.dueDay)}
              </div>
            </div>
          </div>
          <div class="fp-acc-controls">
            <div>
              <label>Installment Month</label>
              <select class="form-input fp-month">${opts.join('')}</select>
            </div>
            <div>
              <label>Amount (₹)</label>
              <input type="number" class="form-input tabular fp-amount" min="0" step="1" inputmode="numeric" value="${Number(c.monthlyAmount) || 0}">
            </div>
          </div>
        </div>
      `;
    });

    listEl.innerHTML = rows.join('');
    listEl.querySelectorAll('.fp-check').forEach((chk) => {
      chk.addEventListener('change', () => {
        chk.closest('.fp-acc-row').classList.toggle('is-unchecked', !chk.checked);
        updateFamilyPayPreview();
      });
    });
    listEl.querySelectorAll('.fp-amount, .fp-month').forEach((el) => {
      el.addEventListener('input', updateFamilyPayPreview);
      el.addEventListener('change', updateFamilyPayPreview);
    });
    updateFamilyPayPreview();
  }

  function updateFamilyPayPreview() {
    let selectedCount = 0;
    let grossSum = 0;
    document.querySelectorAll('#fp-accounts-list .fp-acc-row[data-fp-client]').forEach((row) => {
      const chk = row.querySelector('.fp-check');
      if (chk && chk.checked) {
        selectedCount++;
        grossSum += Math.max(0, Number(row.querySelector('.fp-amount').value) || 0);
      }
    });
    const disc = Math.max(0, Math.min(grossSum, Math.round(Number(document.getElementById('fp-discount').value) || 0)));
    const net = Math.max(0, grossSum - disc);
    const submitBtn = document.getElementById('fp-submit-btn');
    submitBtn.disabled = selectedCount === 0;
    submitBtn.textContent = selectedCount > 0 ? `Save Family Receipt (${formatINR(net)})` : 'Select Accounts';
    document.getElementById('fp-preview').textContent = selectedCount > 0
      ? `${selectedCount} account(s) selected • Gross ${formatINR(grossSum)}${disc > 0 ? ` − Discount ${formatINR(disc)}` : ''} = Receipt ${formatINR(net)}`
      : 'Check at least one account to credit.';
  }

  function saveFamilyPay(e) {
    e.preventDefault();
    const fKey = document.getElementById('fp-family-select').value;
    const group = getFamilyGroups({ activeOnly: true }).find((g) => g.key === fKey);
    if (!group) return;

    const date = document.getElementById('fp-date').value || todayStr();
    const modeBtn = document.querySelector('#fp-mode-pills .mode-pill.active');
    const mode = modeBtn ? modeBtn.dataset.mode : 'Cash';
    const note = document.getElementById('fp-note').value.trim();

    const picks = [];
    let grossSum = 0;
    document.querySelectorAll('#fp-accounts-list .fp-acc-row[data-fp-client]').forEach((row) => {
      const chk = row.querySelector('.fp-check');
      if (!chk || !chk.checked) return;
      const client = state.clients.find((c) => c.id === row.dataset.fpClient);
      if (!client) return;
      const monthNum = Math.max(1, Math.min(TENURE_MONTHS, Number(row.querySelector('.fp-month').value) || 1));
      const grossAmt = Math.max(0, Math.round(Number(row.querySelector('.fp-amount').value) || 0));
      picks.push({ client, monthNum, grossAmt });
      grossSum += grossAmt;
    });

    if (picks.length === 0) return;

    const totalDisc = Math.max(0, Math.min(grossSum, Math.round(Number(document.getElementById('fp-discount').value) || 0)));
    const receiptId = `FAM-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    // Save snapshot for atomic single-tap Undo
    const undoSnap = picks.map((pk) => ({
      clientId: pk.client.id,
      monthNum: pk.monthNum,
      prev: pk.client.payments[String(pk.monthNum)] ? { ...pk.client.payments[String(pk.monthNum)] } : null
    }));

    // Allocate optional discount proportionally so sum(disc) === totalDisc
    let discLeft = totalDisc;
    let totalNet = 0;
    picks.forEach((pk, idx) => {
      let dShare = 0;
      if (totalDisc > 0 && grossSum > 0) {
        if (idx === picks.length - 1) {
          dShare = Math.min(pk.grossAmt, discLeft);
        } else {
          dShare = Math.min(pk.grossAmt, Math.round((totalDisc * pk.grossAmt) / grossSum));
          discLeft -= dShare;
        }
      }
      const netAmt = Math.max(0, pk.grossAmt - dShare);
      totalNet += netAmt;
      pk.client.payments[String(pk.monthNum)] = {
        date,
        amount: netAmt,
        discount: dShare,
        mode,
        note,
        receiptId,
        familyHead: group.head
      };
    });

    ui.quickCollectDate = date;
    saveState();
    vibrate(22);
    closeAllSheets();
    renderAll();

    showToast(`Family receipt saved: ${group.head} (${picks.length} A/Cs • ${formatINR(totalNet)})`, () => {
      for (const u of undoSnap) {
        const c = state.clients.find((x) => x.id === u.clientId);
        if (!c) continue;
        if (u.prev) c.payments[String(u.monthNum)] = u.prev;
        else delete c.payments[String(u.monthNum)];
      }
      saveState();
      renderAll();
    });
  }

  /* -------------------- Confirm Dialog -------------------- */
  function openConfirm(title, message, okLabel, onConfirm) {
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-message').textContent = message;
    document.getElementById('btn-confirm-ok').textContent = okLabel || 'Confirm';
    ui.confirmCallback = onConfirm;
    openSheet('sheet-confirm');
  }

  function confirmDeleteClient(clientId) {
    const client = state.clients.find((c) => c.id === clientId);
    if (!client) return;
    const stats = computeClientStats(client);
    const label = getClientStatusLabel(client, stats);
    const prevList = state.clients.slice();
    openConfirm(
      `Delete ${label} Account?`,
      `Remove "${client.name}" and all ${Object.keys(client.payments).length} recorded payment(s)? You can tap UNDO right after if deleted by mistake.`,
      'Delete',
      () => {
        state.clients = state.clients.filter((c) => c.id !== clientId);
        if (ui.selectedClientId === clientId) ui.selectedClientId = null;
        saveState();
        renderAll();
        showToast(`Deleted ${client.name}`, () => {
          state.clients = prevList;
          saveState();
          renderAll();
        });
      }
    );
  }

  function confirmDeleteByType(type) {
    const targets = state.clients.filter((c) => {
      const s = computeClientStats(c);
      if (type === 'completed') return !isDiscontinued(c) && s.isCompleted;
      if (type === 'discontinued') return isDiscontinued(c);
      return false;
    });
    if (targets.length === 0) {
      showToast(`No ${type} accounts found`);
      return;
    }
    const payCount = targets.reduce((sum, c) => sum + Object.keys(c.payments || {}).length, 0);
    const idsToRemove = new Set(targets.map((c) => c.id));
    const prevList = state.clients.slice();
    const niceType = type === 'completed' ? 'Completed' : 'Discontinued';

    openConfirm(
      `Delete ${targets.length} ${niceType} Account(s)?`,
      `Remove ${targets.length} ${type} account(s) and ${payCount} payment record(s)? Consider exporting Website Data first for your archive.`,
      `Delete ${targets.length}`,
      () => {
        state.clients = state.clients.filter((c) => !idsToRemove.has(c.id));
        if (ui.selectedClientId && idsToRemove.has(ui.selectedClientId)) {
          ui.selectedClientId = null;
        }
        if (ui.clientFilter === type) ui.clientFilter = 'all';
        saveState();
        renderAll();
        showToast(`Deleted ${targets.length} ${type} account(s)`, () => {
          state.clients = prevList;
          saveState();
          renderAll();
        });
      }
    );
  }

  function confirmResetAll() {
    openConfirm(
      'Reset to 50 Blank Slots?',
      'This will replace all current clients and payment history with 50 fresh editable client slots. Download a JSON backup first if you need to keep your records.',
      'Reset All',
      () => {
        state.clients = createDefault50Clients();
        state.tipDismissed = false;
        state.nextSeq = 51;
        ui.selectedClientId = null;
        saveState();
        switchTab('clients');
        showToast('Reset to 50 fresh RD client slots');
      }
    );
  }

  /* -------------------- Export / Import -------------------- */
  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function exportMonthlyGPayCashCSV() {
    const p = computePortfolioStats();
    const headers = ['Month', 'GPay (INR)', 'Cash (INR)', 'Bank (INR)', 'Other (INR)', 'Discounts Given (INR)', 'Total Net Collected (INR)', 'Entries'];
    const rows = [headers.map(csvCell).join(',')];
    for (const r of p.monthlyBreakdown) {
      rows.push([
        formatYMFull(r.ym), r.gpay, r.cash, r.bank, r.other, r.discount, r.total, r.count
      ].map(csvCell).join(','));
    }
    downloadFile(`RD-Monthly-GPay-vs-Cash-${todayStr()}.csv`, '\ufeff' + rows.join('\n'), 'text/csv;charset=utf-8');
    showToast('Exported monthly GPay/Cash CSV');
  }

  /* -------------------- Offline Multi-Sheet Excel (.xlsx) Generator -------------------- */
  function xmlEsc(str) {
    return String(str == null ? '' : str)
      .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function colLetter(idx0) {
    let n = idx0 + 1;
    let s = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      s = String.fromCharCode(65 + rem) + s;
      n = Math.floor((n - 1) / 26);
    }
    return s;
  }

  function sanitizeSheetName(name) {
    return String(name || 'Sheet').replace(/[\\\/\?\*\[\]:]/g, ' ').trim().slice(0, 31) || 'Sheet';
  }

  // Styles: 0=normal, 1=title(bold 14pt teal), 2=header(white bold teal fill),
  // 3=currency(#,##0), 4=total text(bold top border), 5=total currency(bold top border #,##0),
  // 6=subtitle(muted italic), 7=bold label,
  // 8=banner title(white bold 15pt teal fill), 9=banner sub(mint 10pt teal fill),
  // 10=tile paid, 11=tile due, 12=tile overdue, 13=tile upcoming,
  // 14=section heading, 15=legend paid, 16=legend due, 17=legend overdue, 18=legend upcoming,
  // 19=kpi card, 20=footer meta strip
  function buildSheetXml(rows, colWidths, opts) {
    const o = opts || {};
    const rowHeights = o.rowHeights || null;
    const merges = (o.merges && o.merges.length) ? o.merges : null;
    const sheetPrXml = o.fitToPage
      ? `<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
      : '';
    const sheetViewsXml = o.hideGridlines
      ? `<sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews>`
      : '';
    const colsXml = colWidths && colWidths.length
      ? `<cols>${colWidths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>`
      : '';
    const rowsXml = rows.map((row, rIdx) => {
      const cells = row.map((cell, cIdx) => {
        if (cell === null || cell === undefined) return '';
        const ref = `${colLetter(cIdx)}${rIdx + 1}`;
        let val = cell;
        let style = 0;
        let forceStr = false;
        let runs = null;
        if (typeof cell === 'object' && !Array.isArray(cell)) {
          val = cell.v;
          style = cell.s || 0;
          forceStr = Boolean(cell.t === 's');
          runs = Array.isArray(cell.r) ? cell.r : null;
        }
        if (runs) {
          const runsXml = runs.map((run) => {
            const rp = ['<rFont val="Calibri"/>'];
            if (run.b) rp.push('<b/>');
            if (run.color) rp.push(`<color rgb="${run.color}"/>`);
            if (run.sz) rp.push(`<sz val="${run.sz}"/>`);
            const textStr = String(run.t == null ? '' : run.t);
            const escaped = xmlEsc(textStr).replace(/\r?\n/g, '&#10;');
            const preserve = (/^\s|\s$|\n/.test(textStr)) ? ' xml:space="preserve"' : '';
            return `<r><rPr>${rp.join('')}</rPr><t${preserve}>${escaped}</t></r>`;
          }).join('');
          return `<c r="${ref}" s="${style}" t="inlineStr"><is>${runsXml}</is></c>`;
        }
        if (val === null || val === undefined || val === '') {
          return style ? `<c r="${ref}" s="${style}"/>` : '';
        }
        if (!forceStr && typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}" s="${style}"><v>${val}</v></c>`;
        }
        const textStr = String(val);
        const escaped = xmlEsc(textStr).replace(/\r?\n/g, '&#10;');
        const preserve = (/^\s|\s$|\n/.test(textStr)) ? ' xml:space="preserve"' : '';
        return `<c r="${ref}" s="${style}" t="inlineStr"><is><t${preserve}>${escaped}</t></is></c>`;
      }).join('');
      const ht = rowHeights ? rowHeights[rIdx] : null;
      const htAttr = ht ? ` ht="${ht}" customHeight="1"` : '';
      return `<row r="${rIdx + 1}"${htAttr}>${cells}</row>`;
    }).join('');
    const mergeXml = merges
      ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>`
      : '';
    const pageMarginsXml = o.fitToPage
      ? `<pageMargins left="0.3" right="0.3" top="0.4" bottom="0.4" header="0.2" footer="0.2"/>`
      : '';
    const pageSetupXml = o.fitToPage
      ? `<pageSetup orientation="${o.orientation || 'portrait'}" fitToWidth="1" fitToHeight="0"/>`
      : '';
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
      + `${sheetPrXml}${sheetViewsXml}${colsXml}<sheetData>${rowsXml}</sheetData>${mergeXml}${pageMarginsXml}${pageSetupXml}</worksheet>`;
  }

  // Minimal CRC-32 + Store-only ZIP writer (100% standard OOXML .xlsx, zero libraries)
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) {
      c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    }
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  function createZipUint8(files) {
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const file of files) {
      const nameBytes = enc.encode(file.name);
      const dataBytes = (file.data instanceof Uint8Array) ? file.data : enc.encode(file.data);
      const crc = crc32(dataBytes);
      const len = dataBytes.length;

      // Local file header (30 + nameLen)
      const lh = new ArrayBuffer(30 + nameBytes.length);
      const ldv = new DataView(lh);
      ldv.setUint32(0, 0x04034b50, true);
      ldv.setUint16(4, 20, true); // version needed
      ldv.setUint16(6, 0x0800, true); // UTF-8 flag
      ldv.setUint16(8, 0, true); // store (no compression)
      ldv.setUint16(10, 0, true);
      ldv.setUint16(12, 0x21, true);
      ldv.setUint32(14, crc, true);
      ldv.setUint32(18, len, true);
      ldv.setUint32(22, len, true);
      ldv.setUint16(26, nameBytes.length, true);
      ldv.setUint16(28, 0, true);
      new Uint8Array(lh, 30).set(nameBytes);
      localParts.push(new Uint8Array(lh), dataBytes);

      // Central directory header (46 + nameLen)
      const ch = new ArrayBuffer(46 + nameBytes.length);
      const cdv = new DataView(ch);
      cdv.setUint32(0, 0x02014b50, true);
      cdv.setUint16(4, 20, true);
      cdv.setUint16(6, 20, true);
      cdv.setUint16(8, 0x0800, true);
      cdv.setUint16(10, 0, true);
      cdv.setUint16(12, 0, true);
      cdv.setUint16(14, 0x21, true);
      cdv.setUint32(16, crc, true);
      cdv.setUint32(20, len, true);
      cdv.setUint32(24, len, true);
      cdv.setUint16(28, nameBytes.length, true);
      cdv.setUint16(30, 0, true);
      cdv.setUint16(32, 0, true);
      cdv.setUint16(34, 0, true);
      cdv.setUint16(36, 0, true);
      cdv.setUint32(38, 0, true);
      cdv.setUint32(42, offset, true);
      new Uint8Array(ch, 46).set(nameBytes);
      centralParts.push(new Uint8Array(ch));

      offset += 30 + nameBytes.length + len;
    }

    const centralSize = centralParts.reduce((s, a) => s + a.length, 0);
    const end = new ArrayBuffer(22);
    const edv = new DataView(end);
    edv.setUint32(0, 0x06054b50, true);
    edv.setUint16(4, 0, true);
    edv.setUint16(6, 0, true);
    edv.setUint16(8, files.length, true);
    edv.setUint16(10, files.length, true);
    edv.setUint32(12, centralSize, true);
    edv.setUint32(16, offset, true);
    edv.setUint16(20, 0, true);

    const totalLen = offset + centralSize + 22;
    const out = new Uint8Array(totalLen);
    let pos = 0;
    for (const part of localParts) { out.set(part, pos); pos += part.length; }
    for (const part of centralParts) { out.set(part, pos); pos += part.length; }
    out.set(new Uint8Array(end), pos);
    return out;
  }

  function buildXlsxBytes(sheets) {
    const cleanSheets = sheets.map((s) => ({
      name: sanitizeSheetName(s.name),
      xml: buildSheetXml(s.rows, s.widths, s.opts)
    }));

    const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">`
      + `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
      + `<Default Extension="xml" ContentType="application/xml"/>`
      + `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>`
      + cleanSheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')
      + `</Types>`;

    const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>`
      + `</Relationships>`;

    const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">`
      + `<sheets>`
      + cleanSheets.map((s, i) => `<sheet name="${xmlEsc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')
      + `</sheets></workbook>`;

    const wbRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">`
      + cleanSheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')
      + `<Relationship Id="rId${cleanSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`
      + `</Relationships>`;

    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>`
      + `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">`
      + `<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0"/></numFmts>`
      + `<fonts count="16">`
      + `<font><sz val="11"/><name val="Calibri"/><color rgb="FF0F1F1D"/></font>` // 0 normal
      + `<font><b/><sz val="14"/><name val="Calibri"/><color rgb="FF0F766E"/></font>` // 1 title
      + `<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>` // 2 header
      + `<font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF0F1F1D"/></font>` // 3 bold
      + `<font><i/><sz val="10"/><name val="Calibri"/><color rgb="FF526662"/></font>` // 4 italic muted
      + `<font><b/><sz val="15"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>` // 5 banner title
      + `<font><sz val="10"/><name val="Calibri"/><color rgb="FFD1FAE5"/></font>` // 6 banner sub
      + `<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF15803D"/></font>` // 7 paid
      + `<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFB45309"/></font>` // 8 due
      + `<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FFB91C1C"/></font>` // 9 overdue
      + `<font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF334E4A"/></font>` // 10 upcoming
      + `<font><b/><sz val="13"/><name val="Calibri"/><color rgb="FF0F1F1D"/></font>` // 11 section heading
      + `<font><b/><sz val="9.5"/><name val="Calibri"/><color rgb="FF15803D"/></font>` // 12 legend paid
      + `<font><b/><sz val="9.5"/><name val="Calibri"/><color rgb="FFB45309"/></font>` // 13 legend due
      + `<font><b/><sz val="9.5"/><name val="Calibri"/><color rgb="FFB91C1C"/></font>` // 14 legend overdue
      + `<font><b/><sz val="9.5"/><name val="Calibri"/><color rgb="FF4A605C"/></font>` // 15 legend upcoming
      + `</fonts>`
      + `<fills count="9">`
      + `<fill><patternFill patternType="none"/></fill>` // 0
      + `<fill><patternFill patternType="gray125"/></fill>` // 1
      + `<fill><patternFill patternType="solid"><fgColor rgb="FF0F766E"/></patternFill></fill>` // 2 teal header
      + `<fill><patternFill patternType="solid"><fgColor rgb="FFE6F4F1"/></patternFill></fill>` // 3 total soft teal
      + `<fill><patternFill patternType="solid"><fgColor rgb="FFDCFCE7"/></patternFill></fill>` // 4 paid bg
      + `<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>` // 5 due bg
      + `<fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>` // 6 overdue bg
      + `<fill><patternFill patternType="solid"><fgColor rgb="FFEEF2F1"/></patternFill></fill>` // 7 upcoming bg
      + `<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>` // 8 kpi card bg
      + `</fills>`
      + `<borders count="7">`
      + `<border><left/><right/><top/><bottom/><diagonal/></border>` // 0 none
      + `<border><left/><right/><top style="medium"><color rgb="FF0F766E"/></top><bottom style="thin"><color rgb="FF0F766E"/></bottom><diagonal/></border>` // 1 total
      + `<border><left style="medium"><color rgb="FF86EFAC"/></left><right style="medium"><color rgb="FF86EFAC"/></right><top style="medium"><color rgb="FF86EFAC"/></top><bottom style="medium"><color rgb="FF86EFAC"/></bottom><diagonal/></border>` // 2 paid
      + `<border><left style="medium"><color rgb="FFFCD34D"/></left><right style="medium"><color rgb="FFFCD34D"/></right><top style="medium"><color rgb="FFFCD34D"/></top><bottom style="medium"><color rgb="FFFCD34D"/></bottom><diagonal/></border>` // 3 due
      + `<border><left style="medium"><color rgb="FFFCA5A5"/></left><right style="medium"><color rgb="FFFCA5A5"/></right><top style="medium"><color rgb="FFFCA5A5"/></top><bottom style="medium"><color rgb="FFFCA5A5"/></bottom><diagonal/></border>` // 4 overdue
      + `<border><left style="thin"><color rgb="FFD1DDD9"/></left><right style="thin"><color rgb="FFD1DDD9"/></right><top style="thin"><color rgb="FFD1DDD9"/></top><bottom style="thin"><color rgb="FFD1DDD9"/></bottom><diagonal/></border>` // 5 upcoming
      + `<border><left style="thin"><color rgb="FFE2E8F0"/></left><right style="thin"><color rgb="FFE2E8F0"/></right><top style="thin"><color rgb="FFE2E8F0"/></top><bottom style="thin"><color rgb="FFE2E8F0"/></bottom><diagonal/></border>` // 6 kpi box
      + `</borders>`
      + `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>`
      + `<cellXfs count="21">`
      + `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` // 0 normal
      + `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` // 1 title
      + `<xf numFmtId="0" fontId="2" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>` // 2 header
      + `<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` // 3 currency
      + `<xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>` // 4 total text
      + `<xf numFmtId="164" fontId="3" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>` // 5 total currency
      + `<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>` // 6 subtitle
      + `<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>` // 7 bold label
      + `<xf numFmtId="0" fontId="5" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>` // 8 banner title
      + `<xf numFmtId="0" fontId="6" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>` // 9 banner sub
      + `<xf numFmtId="0" fontId="7" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` // 10 tile paid
      + `<xf numFmtId="0" fontId="8" fillId="5" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` // 11 tile due
      + `<xf numFmtId="0" fontId="9" fillId="6" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` // 12 tile overdue
      + `<xf numFmtId="0" fontId="10" fillId="7" borderId="5" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` // 13 tile upcoming
      + `<xf numFmtId="0" fontId="11" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>` // 14 section heading
      + `<xf numFmtId="0" fontId="12" fillId="4" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>` // 15 legend paid
      + `<xf numFmtId="0" fontId="13" fillId="5" borderId="3" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>` // 16 legend due
      + `<xf numFmtId="0" fontId="14" fillId="6" borderId="4" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>` // 17 legend overdue
      + `<xf numFmtId="0" fontId="15" fillId="7" borderId="5" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>` // 18 legend upcoming
      + `<xf numFmtId="0" fontId="3" fillId="8" borderId="6" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` // 19 kpi card
      + `<xf numFmtId="0" fontId="4" fillId="8" borderId="6" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>` // 20 footer meta strip
      + `</cellXfs>`
      + `</styleSheet>`;

    const files = [
      { name: '[Content_Types].xml', data: contentTypes },
      { name: '_rels/.rels', data: rootRels },
      { name: 'xl/workbook.xml', data: workbookXml },
      { name: 'xl/_rels/workbook.xml.rels', data: wbRels },
      { name: 'xl/styles.xml', data: stylesXml },
      ...cleanSheets.map((s, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: s.xml }))
    ];
    return createZipUint8(files);
  }

  function downloadBinaryFile(filename, uint8, mimeType) {
    const blob = new Blob([uint8], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1200);
  }

  function getFYStartYear(dateStr) {
    const [y, m] = String(dateStr || todayStr()).split('-').map(Number);
    return (m >= 4) ? y : (y - 1);
  }

  function getAvailableYears(yearMode) {
    const years = new Set();
    const now = todayStr();
    years.add(yearMode === 'fy' ? getFYStartYear(now) : Number(now.slice(0, 4)));
    for (const c of state.clients) {
      for (const p of Object.values(c.payments || {})) {
        if (p && p.date) {
          years.add(yearMode === 'fy' ? getFYStartYear(p.date) : Number(p.date.slice(0, 4)));
        }
      }
    }
    return Array.from(years).filter((y) => y >= 2000 && y <= 2100).sort((a, b) => b - a);
  }

  function buildExcelYearOptions(yearMode) {
    const years = getAvailableYears(yearMode);
    const selected = ui.excelYear || String(years[0]);
    const opts = years.map((y) => {
      const label = yearMode === 'fy' ? `FY ${y}–${String(y + 1).slice(-2)}` : `Year ${y}`;
      return `<option value="${y}" ${String(y) === String(selected) ? 'selected' : ''}>${label}</option>`;
    });
    opts.push(`<option value="ALL" ${selected === 'ALL' ? 'selected' : ''}>All Years Combined</option>`);
    return opts.join('');
  }

  function buildPassbookTileCell(client, monthNum) {
    const info = getInstallmentMeta(client, monthNum);
    const sub = info.payment ? formatDateShort(info.payment.date).slice(0, 6) : formatYMShort(info.ym);
    const tag = info.payment ? '✓ Paid' : info.status === 'overdue' ? 'Overdue' : info.status === 'due' ? 'Due' : 'Open';
    const palette = {
      paid: { s: 10, title: 'FF15803D', sub: 'FF166534', tag: 'FF15803D' },
      due: { s: 11, title: 'FFB45309', sub: 'FF92400E', tag: 'FFB45309' },
      overdue: { s: 12, title: 'FFB91C1C', sub: 'FF991B1B', tag: 'FFB91C1C' },
      upcoming: { s: 13, title: 'FF0F1F1D', sub: 'FF526662', tag: 'FF0F1F1D' }
    };
    const p = palette[info.status] || palette.upcoming;
    return {
      s: p.s,
      r: [
        { t: `M${monthNum}\n`, b: true, sz: 11.5, color: p.title },
        { t: `${sub}\n`, b: false, sz: 9.5, color: p.sub },
        { t: tag, b: true, sz: 9.5, color: p.tag }
      ]
    };
  }

  function buildPassbookKpiCell(label, value, valueColor) {
    return {
      s: 19,
      r: [
        { t: `${label}\n`, b: false, sz: 8.5, color: 'FF526662' },
        { t: value, b: true, sz: 10.5, color: valueColor || 'FF0F1F1D' }
      ]
    };
  }

  function buildPassbookGridSheet(clients, sheetName) {
    const rows = [];
    const rowHeights = [];
    const merges = [];
    const pushRow = (arr, h) => {
      rows.push(arr);
      rowHeights.push(h);
    };

    const bannerFill = () => [null, { v: '', s: 8 }, { v: '', s: 8 }, { v: '', s: 8 }, { v: '', s: 8 }, { v: '', s: 8 }, { v: '', s: 8 }];
    const bannerSubFill = () => [null, { v: '', s: 9 }, { v: '', s: 9 }, { v: '', s: 9 }, { v: '', s: 9 }, { v: '', s: 9 }, { v: '', s: 9 }];
    const footerFill = () => [null, { v: '', s: 20 }, { v: '', s: 20 }, { v: '', s: 20 }, { v: '', s: 20 }, { v: '', s: 20 }, { v: '', s: 20 }];

    clients.forEach((client, idx) => {
      if (idx > 0) {
        pushRow([], 14);
        pushRow([], 10);
      }
      const s = computeClientStats(client);
      const rStart = rows.length + 1; // 1-based for mergeCells

      // Teal header banner (matches app top bar)
      const r1 = bannerFill();
      r1[0] = { v: `  ${client.name}`, s: 8 };
      pushRow(r1, 28);
      merges.push(`A${rStart}:G${rStart}`);

      const subParts = [];
      if (client.familyHead) subParts.push(`Family: ${client.familyHead}`);
      if (client.accountNo) subParts.push(client.accountNo);
      subParts.push(`${TENURE_MONTHS}-Month RD Passbook`);
      if (isDiscontinued(client)) subParts.push('[DISCONTINUED]');
      const subText = subParts.join(' • ');
      const r2 = bannerSubFill();
      r2[0] = { v: `  ${subText}`, s: 9 };
      pushRow(r2, 20);
      merges.push(`A${rStart + 1}:G${rStart + 1}`);

      pushRow([], 8);

      // Summary KPI row aligned with 4 card columns
      pushRow([
        buildPassbookKpiCell('Monthly RD', formatINR(client.monthlyAmount), 'FF0F766E'),
        null,
        buildPassbookKpiCell('Paid Months', `${s.paidCount}/${TENURE_MONTHS} (${s.progressPct}%)`, 'FF15803D'),
        null,
        buildPassbookKpiCell('Collected', formatINR(s.totalCollected), 'FF15803D'),
        null,
        buildPassbookKpiCell('Pending (120 Mo)', formatINR(s.totalPending), s.totalPending === 0 ? 'FF15803D' : 'FFB91C1C')
      ], 34);

      pushRow([], 8);

      // Passbook title & legend
      pushRow([{ v: `${TENURE_MONTHS}-Month Passbook`, s: 14 }], 24);
      merges.push(`A${rStart + 5}:G${rStart + 5}`);

      pushRow([
        { v: '● Paid', s: 15 },
        null,
        { v: '● Due', s: 16 },
        null,
        { v: '● Overdue', s: 17 },
        null,
        { v: '● Upcoming', s: 18 }
      ], 22);

      pushRow([], 9);

      // 4 columns × 30 rows = M1..M120 card grid
      const gridRows = Math.ceil(TENURE_MONTHS / 4);
      for (let g = 0; g < gridRows; g++) {
        const base = g * 4 + 1;
        pushRow([
          base <= TENURE_MONTHS ? buildPassbookTileCell(client, base) : null,
          null,
          base + 1 <= TENURE_MONTHS ? buildPassbookTileCell(client, base + 1) : null,
          null,
          base + 2 <= TENURE_MONTHS ? buildPassbookTileCell(client, base + 2) : null,
          null,
          base + 3 <= TENURE_MONTHS ? buildPassbookTileCell(client, base + 3) : null
        ], 50);
        if (g < gridRows - 1) {
          pushRow([], 8);
        }
      }

      pushRow([], 8);

      // Footer metadata strip
      const footRowNum = rows.length + 1;
      const foot = footerFill();
      foot[0] = {
        v: `Due: ${ordinal(client.dueDay)} of month  •  Start: ${formatDateShort(client.startDate)}  •  Maturity: ${formatDateShort(s.maturityDate)}  •  Last Paid: ${s.lastCollectionDate ? formatDateShort(s.lastCollectionDate) : 'None yet'}`,
        s: 20
      };
      pushRow(foot, 20);
      merges.push(`A${footRowNum}:G${footRowNum}`);
    });

    return {
      name: sheetName,
      rows,
      widths: [18, 2, 18, 2, 18, 2, 18],
      opts: { merges, rowHeights, fitToPage: true, orientation: 'portrait', hideGridlines: true }
    };
  }

  function exportSingleClientExcel(client) {
    const s = computeClientStats(client);
    const hdr = (arr) => arr.map((v) => ({ v, s: 2 }));
    const cur = (n) => ({ v: Math.round(Number(n) || 0), s: 3 });
    const totText = (v) => ({ v, s: 4 });
    const totCur = (n) => ({ v: Math.round(Number(n) || 0), s: 5 });

    const passbookSheet = buildPassbookGridSheet([client], 'Passbook Grid');

    let sumPaid = 0;
    let sumDisc = 0;
    const detailRows = [];
    for (let m = 1; m <= TENURE_MONTHS; m++) {
      const info = getInstallmentMeta(client, m);
      const paidAmt = info.payment ? (Number(info.payment.amount) || 0) : 0;
      const discAmt = info.payment ? (Number(info.payment.discount) || 0) : 0;
      sumPaid += paidAmt;
      sumDisc += discAmt;
      const statusLabel = info.payment ? 'Paid' : info.status === 'overdue' ? 'Overdue' : info.status === 'due' ? 'Due' : 'Upcoming';
      detailRows.push([
        `M${m}`,
        formatYMFull(info.ym),
        formatDateShort(info.dueDate),
        statusLabel,
        info.payment && info.payment.date ? formatDateShort(info.payment.date) : '',
        info.payment ? cur(paidAmt) : cur(client.monthlyAmount),
        info.payment ? cur(discAmt) : '',
        info.payment ? normalizeMode(info.payment.mode) : '',
        info.payment ? (info.payment.note || '') : ''
      ]);
    }

    const detailsSheet = {
      name: 'Installment Details',
      rows: [
        [{ v: `${client.name} — ${TENURE_MONTHS}-Month RD Passbook Details`, s: 1 }],
        [{ v: `${client.accountNo ? 'A/C: ' + client.accountNo + '   |   ' : ''}Monthly RD: ${formatINR(client.monthlyAmount)}   |   Paid: ${s.paidCount}/${TENURE_MONTHS}   |   Pending: ${formatINR(s.totalPending)}`, s: 6 }],
        [],
        hdr(['Month #', 'RD Month', 'Due Date', 'Status', 'Collection Date', 'Amount (INR)', 'Discount (INR)', 'Mode', 'Note']),
        ...detailRows,
        [
          totText('TOTAL'), totText(`${TENURE_MONTHS} Months`), totText(''), totText(`${s.paidCount}/${TENURE_MONTHS} Paid`),
          totText(''), totCur(sumPaid), totCur(sumDisc), totText(''), totText(`Pending: ${formatINR(s.totalPending)}`)
        ]
      ],
      widths: [10, 16, 14, 11, 15, 14, 14, 10, 26]
    };

    const bytes = buildXlsxBytes([passbookSheet, detailsSheet]);
    const safeName = client.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    const fname = `RD-${safeName}-Passbook.xlsx`;
    downloadBinaryFile(fname, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    showToast(`Downloaded ${fname}`);
  }

  function exportYearlyExcel(yearMode, yearKey) {
    const isAll = yearKey === 'ALL';
    const startYear = isAll ? null : Number(yearKey);
    let rangeStart = '';
    let rangeEnd = '';
    let periodLabel = 'All Years Combined';
    let fileLabel = 'All-Years';

    if (!isAll) {
      if (yearMode === 'fy') {
        rangeStart = `${startYear}-04-01`;
        rangeEnd = `${startYear + 1}-03-31`;
        periodLabel = `FY ${startYear}-${String(startYear + 1).slice(-2)} (Apr ${startYear} to Mar ${startYear + 1})`;
        fileLabel = `FY${startYear}-${String(startYear + 1).slice(-2)}`;
      } else {
        rangeStart = `${startYear}-01-01`;
        rangeEnd = `${startYear}-12-31`;
        periodLabel = `Calendar Year ${startYear} (Jan ${startYear} to Dec ${startYear})`;
        fileLabel = `${startYear}`;
      }
    }

    const inPeriod = (dateStr) => {
      if (!dateStr) return false;
      if (isAll) return true;
      return dateStr >= rangeStart && dateStr <= rangeEnd;
    };

    const sortedClients = [...state.clients].sort((a, b) => a.order - b.order);
    const entries = [];
    const clientYearMap = {};
    const monthlyMap = {};
    const dateMap = {};

    // Pre-seed all 12 months for a specific year so the statement always shows full 12 rows
    if (!isAll) {
      const firstYM = yearMode === 'fy' ? `${startYear}-04` : `${startYear}-01`;
      for (let i = 0; i < 12; i++) {
        const ym = addMonths(firstYM, i);
        monthlyMap[ym] = { ym, gpay: 0, cash: 0, bank: 0, other: 0, discount: 0, total: 0, count: 0 };
      }
    }

    let totGpay = 0;
    let totCash = 0;
    let totBank = 0;
    let totOther = 0;
    let totDisc = 0;
    let totNet = 0;
    let portfolioPending = 0;
    let portfolioTarget = 0;

    for (const c of sortedClients) {
      const s = computeClientStats(c);
      portfolioPending += s.totalPending;
      portfolioTarget += s.totalTarget;
      clientYearMap[c.id] = { gpay: 0, cash: 0, bankOther: 0, discount: 0, net: 0, monthsPaid: 0 };

      for (let m = 1; m <= TENURE_MONTHS; m++) {
        const p = c.payments && c.payments[String(m)];
        if (!p || !inPeriod(p.date)) continue;
        const amt = Number(p.amount) || 0;
        const disc = Number(p.discount) || 0;
        const mode = normalizeMode(p.mode);
        const ym = p.date.slice(0, 7);
        const info = getInstallmentMeta(c, m);

        entries.push({
          date: p.date,
          order: c.order,
          name: c.name,
          familyHead: p.familyHead || c.familyHead || '',
          accountNo: c.accountNo,
          monthNum: m,
          rdMonth: formatYMFull(info.ym),
          mode,
          amount: amt,
          discount: disc,
          credited: amt + disc,
          note: p.note || (p.receiptId ? `Family receipt` : '')
        });

        totNet += amt;
        totDisc += disc;
        const cy = clientYearMap[c.id];
        cy.net += amt;
        cy.discount += disc;
        cy.monthsPaid++;
        if (mode === 'GPay') { totGpay += amt; cy.gpay += amt; }
        else if (mode === 'Cash') { totCash += amt; cy.cash += amt; }
        else if (mode === 'Bank') { totBank += amt; cy.bankOther += amt; }
        else { totOther += amt; cy.bankOther += amt; }

        if (!monthlyMap[ym]) monthlyMap[ym] = { ym, gpay: 0, cash: 0, bank: 0, other: 0, discount: 0, total: 0, count: 0 };
        const mr = monthlyMap[ym];
        if (mode === 'GPay') mr.gpay += amt;
        else if (mode === 'Cash') mr.cash += amt;
        else if (mode === 'Bank') mr.bank += amt;
        else mr.other += amt;
        mr.discount += disc;
        mr.total += amt;
        mr.count++;

        if (!dateMap[p.date]) dateMap[p.date] = { date: p.date, gpay: 0, cash: 0, bank: 0, other: 0, discount: 0, total: 0, count: 0 };
        const dr = dateMap[p.date];
        if (mode === 'GPay') dr.gpay += amt;
        else if (mode === 'Cash') dr.cash += amt;
        else if (mode === 'Bank') dr.bank += amt;
        else dr.other += amt;
        dr.discount += disc;
        dr.total += amt;
        dr.count++;
      }
    }

    entries.sort((a, b) => a.date.localeCompare(b.date) || (a.order - b.order) || (a.monthNum - b.monthNum));
    const monthlyRows = Object.values(monthlyMap).sort((a, b) => a.ym.localeCompare(b.ym));
    const dateRows = Object.values(dateMap).sort((a, b) => a.date.localeCompare(b.date));

    const hdr = (arr) => arr.map((v) => ({ v, s: 2 }));
    const cur = (n) => ({ v: Math.round(Number(n) || 0), s: 3 });
    const totText = (v) => ({ v, s: 4 });
    const totCur = (n) => ({ v: Math.round(Number(n) || 0), s: 5 });

    // Sheet 1: Yearly Summary
    const s1Rows = [
      [{ v: `RD Collect 120 — Yearly Statement Backup`, s: 1 }],
      [{ v: `Period: ${periodLabel}   |   Generated: ${formatDateShort(todayStr())}`, s: 6 }],
      [],
      hdr(['Summary Metric', 'Amount / Value']),
      [{ v: 'Total Active Clients', s: 7 }, sortedClients.length],
      [{ v: 'Total Entries in Period', s: 7 }, entries.length],
      [{ v: 'GPay Collected (Period)', s: 7 }, cur(totGpay)],
      [{ v: 'Cash Collected (Period)', s: 7 }, cur(totCash)],
      [{ v: 'Bank Collected (Period)', s: 7 }, cur(totBank)],
      [{ v: 'Other Collected (Period)', s: 7 }, cur(totOther)],
      [{ v: 'Yearly / Bulk Discounts Given', s: 7 }, cur(totDisc)],
      [totText('Total Net Collected (Period)'), totCur(totNet)],
      [{ v: 'Total RD Value Credited (Net + Discount)', s: 7 }, cur(totNet + totDisc)],
      [{ v: 'Overall 120-Mo Portfolio Target', s: 7 }, cur(portfolioTarget)],
      [{ v: 'Overall 120-Mo Total Pending (All Clients)', s: 7 }, cur(portfolioPending)],
      [],
      hdr(['Month', 'GPay (INR)', 'Cash (INR)', 'Bank (INR)', 'Other (INR)', 'Discount (INR)', 'Net Collected (INR)', 'Entries']),
      ...monthlyRows.map((r) => [
        formatYMFull(r.ym), cur(r.gpay), cur(r.cash), cur(r.bank), cur(r.other), cur(r.discount), cur(r.total), r.count
      ]),
      [
        totText('TOTAL'), totCur(totGpay), totCur(totCash), totCur(totBank),
        totCur(totOther), totCur(totDisc), totCur(totNet), { v: entries.length, s: 4 }
      ]
    ];

    // Sheet 2: Client Statements
    let sumCAllColl = 0;
    let sumCAllDisc = 0;
    let sumCAllPend = 0;
    const s2Data = sortedClients.map((c) => {
      const s = computeClientStats(c);
      const cy = clientYearMap[c.id];
      sumCAllColl += s.totalCollected;
      sumCAllDisc += s.totalDiscount;
      sumCAllPend += s.totalPending;
      return [
        c.order, c.name, c.familyHead || '', getClientStatusLabel(c, s), c.accountNo, c.phone, cur(c.monthlyAmount), c.dueDay,
        cur(cy.gpay), cur(cy.cash), cur(cy.bankOther), cur(cy.discount), cur(cy.net), cy.monthsPaid,
        `${s.paidCount}/${TENURE_MONTHS}`, cur(s.totalCollected), cur(s.totalDiscount), cur(s.totalPending),
        s.lastCollectionDate ? formatDateShort(s.lastCollectionDate) : '—'
      ];
    });
    const s2Rows = [
      [{ v: `Client-Wise RD Statement — ${periodLabel}`, s: 1 }],
      [],
      hdr([
        'No', 'Client Name', 'Family Head', 'Status', 'Account No', 'Phone', 'Monthly RD', 'Due Day',
        'Year GPay', 'Year Cash', 'Year Bank/Other', 'Year Discount', 'Year Net Paid', 'Year Inst.',
        'Total Paid Mo', 'All-Time Collected', 'All-Time Discount', '120-Mo Pending', 'Last Collection Date'
      ]),
      ...s2Data,
      [
        totText(''), totText('TOTAL'), totText(''), totText(''), totText(''), totText(''), totText(''), totText(''),
        totCur(totGpay), totCur(totCash), totCur(totBank + totOther), totCur(totDisc), totCur(totNet), { v: entries.length, s: 4 },
        totText(''), totCur(sumCAllColl), totCur(sumCAllDisc), totCur(sumCAllPend), totText('')
      ]
    ];

    // Sheet 3: Date-Wise Register
    const s3Rows = [
      [{ v: `Date-Wise Collection Register — ${periodLabel}`, s: 1 }],
      [],
      hdr(['Collection Date', 'GPay (INR)', 'Cash (INR)', 'Bank (INR)', 'Other (INR)', 'Discount (INR)', 'Net Total (INR)', 'Entries']),
      ...dateRows.map((r) => [
        formatDateShort(r.date), cur(r.gpay), cur(r.cash), cur(r.bank), cur(r.other), cur(r.discount), cur(r.total), r.count
      ]),
      [
        totText('TOTAL'), totCur(totGpay), totCur(totCash), totCur(totBank),
        totCur(totOther), totCur(totDisc), totCur(totNet), { v: entries.length, s: 4 }
      ]
    ];

    // Sheet 4: All Entries
    const s4Rows = [
      [{ v: `All Payment Transactions — ${periodLabel}`, s: 1 }],
      [],
      hdr(['Collection Date', 'Client #', 'Client Name', 'Family Head', 'Account No', 'Month #', 'RD Month', 'Mode', 'Net Paid (INR)', 'Discount (INR)', 'RD Credited (INR)', 'Note']),
      ...entries.map((e) => [
        e.date, e.order, e.name, e.familyHead || '', e.accountNo, `M${e.monthNum}`, e.rdMonth,
        e.mode, cur(e.amount), cur(e.discount), cur(e.credited), e.note
      ]),
      [
        totText('TOTAL'), totText(''), totText(`${entries.length} entries`), totText(''), totText(''), totText(''), totText(''),
        totText(''), totCur(totNet), totCur(totDisc), totCur(totNet + totDisc), totText('')
      ]
    ];

    // Sheet 5: 120-Mo Collection Dates (All Clients × M1–M120)
    const monthHeaders = [];
    const monthPaidCounts = new Array(TENURE_MONTHS).fill(0);
    for (let m = 1; m <= TENURE_MONTHS; m++) {
      monthHeaders.push(`M${m}`);
    }
    let sumMonthlyRD = 0;
    let sumTotalPaidMo = 0;
    const s5Data = sortedClients.map((c) => {
      const s = computeClientStats(c);
      sumMonthlyRD += Number(c.monthlyAmount) || 0;
      sumTotalPaidMo += s.paidCount;
      const monthDates = [];
      for (let m = 1; m <= TENURE_MONTHS; m++) {
        const p = c.payments && c.payments[String(m)];
        if (p) {
          monthDates.push(p.date ? formatDateShort(p.date) : 'Paid');
          monthPaidCounts[m - 1]++;
        } else {
          monthDates.push('');
        }
      }
      return [
        c.order,
        c.name,
        c.accountNo,
        c.phone,
        cur(c.monthlyAmount),
        c.dueDay,
        formatDateShort(c.startDate),
        formatDateShort(s.maturityDate),
        `${s.paidCount}/${TENURE_MONTHS}`,
        cur(s.totalPending),
        ...monthDates
      ];
    });
    const s5Rows = [
      [{ v: `120-Month Collection Dates — All Clients (M1–M120)`, s: 1 }],
      [{ v: `Generated: ${formatDateShort(todayStr())}   |   All ${sortedClients.length} clients • Full ${TENURE_MONTHS}-month tenure • Blank = unpaid`, s: 6 }],
      [],
      hdr([
        'No', 'Client Name', 'Account No', 'Phone', 'Monthly RD', 'Due Day',
        'Start Date', 'Maturity Date', `Paid (of ${TENURE_MONTHS})`, `${TENURE_MONTHS}-Mo Pending`,
        ...monthHeaders
      ]),
      ...s5Data,
      [
        totText(''), totText('TOTAL / PAID COUNT'), totText(''), totText(''),
        totCur(sumMonthlyRD), totText(''), totText(''), totText(''),
        totText(`${sumTotalPaidMo}/${sortedClients.length * TENURE_MONTHS}`),
        totCur(sumCAllPend),
        ...monthPaidCounts.map((cnt) => ({ v: cnt, s: 4 }))
      ]
    ];
    const s5Widths = [6, 22, 12, 14, 12, 8, 14, 14, 12, 14, ...Array(TENURE_MONTHS).fill(13)];

    const passbookGridSheet = buildPassbookGridSheet(sortedClients, 'Passbook Grid');

    const bytes = buildXlsxBytes([
      { name: 'Yearly Summary', rows: s1Rows, widths: [24, 15, 15, 14, 14, 15, 18, 10] },
      { name: 'Client Statements', rows: s2Rows, widths: [6, 22, 18, 13, 12, 14, 12, 8, 13, 13, 15, 13, 14, 10, 12, 16, 15, 15, 18] },
      { name: 'Date-Wise Register', rows: s3Rows, widths: [18, 14, 14, 14, 14, 15, 16, 10] },
      { name: 'All Entries', rows: s4Rows, widths: [15, 9, 22, 18, 12, 10, 16, 10, 15, 14, 16, 28] },
      { name: '120-Mo Collection Dates', rows: s5Rows, widths: s5Widths },
      passbookGridSheet
    ]);

    const fname = `RD-Statement-${fileLabel}.xlsx`;
    downloadBinaryFile(fname, bytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    showToast(`Downloaded ${fname}`);
  }

  function exportClientsCSV() {
    const headers = [
      'No', 'Client Name', 'Family Head', 'Status', 'Account No', 'Phone', 'Monthly RD (INR)',
      'Due Day', 'Start Date', 'Maturity Date', 'Paid Months (of 120)',
      'Remaining Months', 'Total 120-Mo Value', 'Net Collected', 'Discount Given', 'Total Pending',
      'Due Now', 'Last Collection Date', 'Notes'
    ];
    const rows = [headers.map(csvCell).join(',')];
    const sorted = [...state.clients].sort((a, b) => a.order - b.order);
    for (const c of sorted) {
      const s = computeClientStats(c);
      rows.push([
        c.order, c.name, c.familyHead || '', getClientStatusLabel(c, s), c.accountNo, c.phone, c.monthlyAmount,
        c.dueDay, c.startDate, s.maturityDate, s.paidCount,
        s.remainingMonths, s.totalTarget, s.totalCollected, s.totalDiscount, s.totalPending,
        s.dueNowAmount, s.lastCollectionDate, c.notes
      ].map(csvCell).join(','));
    }
    downloadFile(`RD-Clients-Summary-${todayStr()}.csv`, '\ufeff' + rows.join('\n'), 'text/csv;charset=utf-8');
    showToast('Exported client summary CSV');
  }

  function exportFullLedgerCSV() {
    const headers = [
      'No', 'Client Name', 'Family Head', 'Account Status', 'Account No', 'Installment #', 'Month',
      'Due Date', 'Status', 'Collection Date', 'Net Paid (INR)', 'Discount (INR)', 'Mode', 'Receipt Ref', 'Note'
    ];
    const rows = [headers.map(csvCell).join(',')];
    const sorted = [...state.clients].sort((a, b) => a.order - b.order);
    for (const c of sorted) {
      const cs = computeClientStats(c);
      for (let m = 1; m <= TENURE_MONTHS; m++) {
        const info = getInstallmentMeta(c, m);
        rows.push([
          c.order, c.name, c.familyHead || '', getClientStatusLabel(c, cs), c.accountNo, m, formatYMFull(info.ym),
          info.dueDate, info.status,
          info.payment ? info.payment.date : '',
          info.payment ? info.payment.amount : '',
          info.payment ? (Number(info.payment.discount) || 0) : '',
          info.payment ? normalizeMode(info.payment.mode) : '',
          info.payment ? (info.payment.receiptId || '') : '',
          info.payment ? info.payment.note : ''
        ].map(csvCell).join(','));
      }
    }
    downloadFile(`RD-Full-Ledger-120Mo-${todayStr()}.csv`, '\ufeff' + rows.join('\n'), 'text/csv;charset=utf-8');
    showToast('Exported full 120-month ledger CSV');
  }

  function exportSingleClientCSV(client) {
    const headers = ['Installment #', 'Month', 'Due Date', 'Status', 'Collection Date', 'Net Paid (INR)', 'Discount (INR)', 'Mode', 'Note'];
    const rows = [headers.map(csvCell).join(',')];
    for (let m = 1; m <= TENURE_MONTHS; m++) {
      const info = getInstallmentMeta(client, m);
      rows.push([
        m, formatYMFull(info.ym), info.dueDate, info.status,
        info.payment ? info.payment.date : '',
        info.payment ? info.payment.amount : client.monthlyAmount,
        info.payment ? (Number(info.payment.discount) || 0) : 0,
        info.payment ? normalizeMode(info.payment.mode) : '',
        info.payment ? info.payment.note : ''
      ].map(csvCell).join(','));
    }
    const safeName = client.name.replace(/[^a-zA-Z0-9_-]+/g, '_');
    downloadFile(`RD-${safeName}-120Mo.csv`, '\ufeff' + rows.join('\n'), 'text/csv;charset=utf-8');
    showToast(`Exported ${client.name} passbook CSV`);
  }

  function exportBackupJSON() {
    const exportedAt = new Date().toISOString();
    state.lastBackupAt = exportedAt;
    saveState();
    const payload = {
      app: 'RD Collect 120',
      storageKey: STORAGE_KEY,
      exportedAt,
      version: 2,
      theme: state.theme,
      tipDismissed: Boolean(state.tipDismissed),
      nextSeq: state.nextSeq,
      clients: state.clients,
      settings: {
        quickCollectMode: ui.quickCollectMode,
        detailViewMode: ui.detailViewMode,
        excelYearMode: ui.excelYearMode
      }
    };
    const fname = `RD-Collect-Website-Data-${todayStr()}.json`;
    downloadFile(fname, JSON.stringify(payload, null, 2), 'application/json');
    if (ui.activeTab === 'summary') renderSummaryTab();
    showToast(`Exported ${fname}`);
  }

  function handleImportJSON(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '').replace(/^\uFEFF/, ''));
        const source = (parsed && parsed.data && Array.isArray(parsed.data.clients)) ? parsed.data : parsed;
        if (!source || !Array.isArray(source.clients)) {
          throw new Error('Invalid website data structure');
        }
        const normalizedClients = source.clients.map((c, idx) => normalizeClient(c, idx));
        const paymentCount = normalizedClients.reduce((sum, c) => sum + Object.keys(c.payments || {}).length, 0);
        const exportedDate = (parsed.exportedAt || source.exportedAt || '').slice(0, 10);
        const dateNote = exportedDate ? ` Exported on ${formatDateShort(exportedDate)}.` : '';

        openConfirm(
          'Import Website Data?',
          `Import ${normalizedClients.length} client(s) and ${paymentCount} payment record(s)?${dateNote} Your current website data will be replaced.`,
          'Import',
          () => {
            state.clients = normalizedClients;
            state.nextSeq = Number(source.nextSeq) || (normalizedClients.length + 1);
            if (source.theme === 'dark' || source.theme === 'light') {
              state.theme = source.theme;
            }
            if (typeof source.tipDismissed === 'boolean') {
              state.tipDismissed = source.tipDismissed;
            }
            state.lastBackupAt = parsed.exportedAt || source.exportedAt || state.lastBackupAt || '';
            if (source.settings && typeof source.settings === 'object') {
              if (source.settings.quickCollectMode) ui.quickCollectMode = String(source.settings.quickCollectMode);
              if (source.settings.detailViewMode === 'grid' || source.settings.detailViewMode === 'list') {
                ui.detailViewMode = source.settings.detailViewMode;
              }
              if (source.settings.excelYearMode === 'cal' || source.settings.excelYearMode === 'fy') {
                ui.excelYearMode = source.settings.excelYearMode;
              }
            }
            ui.selectedClientId = null;
            applyTheme();
            saveState();
            switchTab('clients');
            showToast(`Imported ${state.clients.length} client(s) & ${paymentCount} payment(s)`);
          }
        );
      } catch (_) {
        showToast('Invalid website data JSON file');
      }
    };
    reader.readAsText(file);
  }

  /* -------------------- Install Prompt -------------------- */
  function openInstallSheet() {
    document.getElementById('install-prompt-box').classList.toggle('hidden', !ui.deferredInstallPrompt);
    openSheet('sheet-install');
  }

  /* -------------------- Event Wiring -------------------- */
  function bindEvents() {
    // Bottom nav
    document.querySelectorAll('.nav-item').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    // Top bar
    document.getElementById('btn-back').addEventListener('click', () => {
      ui.selectedClientId = null;
      renderAll();
    });
    document.getElementById('btn-theme-toggle').addEventListener('click', toggleTheme);
    document.getElementById('btn-quick-rename').addEventListener('click', openBulkEditSheet);

    // FAB
    document.getElementById('fab-add').addEventListener('click', () => openClientSheet(null));

    // Tip dismiss
    document.getElementById('btn-dismiss-tip').addEventListener('click', () => {
      state.tipDismissed = true;
      saveState();
      document.getElementById('setup-tip').classList.add('hidden');
    });

    // Search & sort
    const searchInp = document.getElementById('client-search');
    const clearBtn = document.getElementById('btn-clear-search');
    searchInp.addEventListener('input', () => {
      ui.searchQuery = searchInp.value;
      clearBtn.classList.toggle('hidden', !ui.searchQuery);
      renderClientsTab();
    });
    clearBtn.addEventListener('click', () => {
      ui.searchQuery = '';
      searchInp.value = '';
      clearBtn.classList.add('hidden');
      renderClientsTab();
    });
    document.getElementById('client-sort').addEventListener('change', (e) => {
      ui.clientSort = e.target.value;
      renderClientsTab();
    });

    // Client filter chips
    document.querySelectorAll('#client-filters .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('#client-filters .chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        ui.clientFilter = chip.dataset.filter;
        renderClientsTab();
      });
    });

    // Collect month controls
    document.getElementById('btn-prev-month').addEventListener('click', () => {
      ui.collectYM = addMonths(ui.collectYM, -1);
      renderCollectTab();
    });
    document.getElementById('btn-next-month').addEventListener('click', () => {
      ui.collectYM = addMonths(ui.collectYM, 1);
      renderCollectTab();
    });
    document.getElementById('btn-today-month').addEventListener('click', () => {
      ui.collectYM = currentYM();
      renderCollectTab();
    });
    document.getElementById('quick-collect-date').addEventListener('change', (e) => {
      ui.quickCollectDate = e.target.value || todayStr();
    });
    document.querySelectorAll('#quick-mode-toggle .qmt-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.quickCollectMode = btn.dataset.qmode;
        renderCollectTab();
      });
    });
    document.querySelectorAll('#collect-filters .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('#collect-filters .chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        ui.collectFilter = chip.dataset.cfilter;
        renderCollectTab();
      });
    });

    // History controls
    document.querySelectorAll('[data-hmode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ui.historyMode = btn.dataset.hmode;
        renderHistoryTab();
      });
    });
    document.querySelectorAll('#history-mode-filters .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        ui.historyModeFilter = chip.dataset.hmfilter;
        renderHistoryTab();
      });
    });
    document.getElementById('btn-hist-prev').addEventListener('click', () => {
      if (ui.historyMode === 'day') ui.historyDate = addDays(ui.historyDate, -1);
      else if (ui.historyMode === 'month') ui.historyMonth = addMonths(ui.historyMonth, -1);
      renderHistoryTab();
    });
    document.getElementById('btn-hist-next').addEventListener('click', () => {
      if (ui.historyMode === 'day') ui.historyDate = addDays(ui.historyDate, 1);
      else if (ui.historyMode === 'month') ui.historyMonth = addMonths(ui.historyMonth, 1);
      renderHistoryTab();
    });
    document.getElementById('history-date-input').addEventListener('change', (e) => {
      ui.historyDate = e.target.value || todayStr();
      renderHistoryTab();
    });
    document.getElementById('history-month-input').addEventListener('change', (e) => {
      ui.historyMonth = e.target.value || currentYM();
      renderHistoryTab();
    });
    document.getElementById('btn-history-today').addEventListener('click', () => {
      ui.historyDate = todayStr();
      ui.historyMonth = currentYM();
      renderHistoryTab();
    });

    // Delegated clicks inside main content
    document.getElementById('main-content').addEventListener('click', (e) => {
      const jumpDate = e.target.closest('[data-jump-date]');
      if (jumpDate && jumpDate.dataset.jumpDate && jumpDate.dataset.jumpDate !== 'No date') {
        ui.historyMode = 'day';
        ui.historyDate = jumpDate.dataset.jumpDate;
        renderHistoryTab();
        return;
      }
      const jumpMonth = e.target.closest('[data-jump-month]');
      if (jumpMonth && jumpMonth.dataset.jumpMonth && jumpMonth.dataset.jumpMonth !== 'Unknown') {
        ui.historyMode = 'month';
        ui.historyMonth = jumpMonth.dataset.jumpMonth;
        renderHistoryTab();
        return;
      }
      const delBtn = e.target.closest('[data-delete-client]');
      if (delBtn) {
        e.stopPropagation();
        confirmDeleteClient(delBtn.dataset.deleteClient);
        return;
      }
      const famBtn = e.target.closest('[data-open-family-pay]');
      if (famBtn) {
        e.stopPropagation();
        openFamilyPaySheet(famBtn.dataset.openFamilyPay, famBtn.dataset.useCollectYm === '1');
        return;
      }
      const quickBtn = e.target.closest('[data-quick-collect]');
      if (quickBtn) {
        e.stopPropagation();
        openPaymentSheet(quickBtn.dataset.quickCollect, Number(quickBtn.dataset.month));
        return;
      }
      const instantBtn = e.target.closest('[data-instant-collect]');
      if (instantBtn) {
        e.stopPropagation();
        instantCollect(instantBtn.dataset.instantCollect, Number(instantBtn.dataset.month));
        return;
      }
      const payBtn = e.target.closest('[data-open-payment]');
      if (payBtn) {
        e.stopPropagation();
        openPaymentSheet(payBtn.dataset.openPayment, Number(payBtn.dataset.month));
        return;
      }
      const openBtn = e.target.closest('[data-open-client]');
      if (openBtn) {
        openClientDetail(openBtn.dataset.openClient);
      }
    });

    // Sheet close handlers
    document.getElementById('sheet-backdrop').addEventListener('click', () => closeAllSheets());
    document.querySelectorAll('[data-close-sheet]').forEach((b) => {
      b.addEventListener('click', () => closeAllSheets());
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllSheets();
    });

    // Client form
    document.getElementById('form-client').addEventListener('submit', saveClientForm);
    ['cf-amount', 'cf-start-date', 'cf-prepaid'].forEach((id) => {
      document.getElementById(id).addEventListener('input', updateClientFormPreview);
    });
    document.getElementById('btn-delete-client').addEventListener('click', () => {
      const id = document.getElementById('cf-id').value;
      closeAllSheets();
      if (id) confirmDeleteClient(id);
    });

    // Payment form
    document.getElementById('form-payment').addEventListener('submit', savePaymentForm);
    document.getElementById('pf-amount').addEventListener('input', updatePaymentCreditPreview);
    document.getElementById('pf-discount').addEventListener('input', updatePaymentCreditPreview);
    document.getElementById('btn-unpay').addEventListener('click', unpayCurrentInstallment);
    document.querySelectorAll('#pf-mode-pills .mode-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('#pf-mode-pills .mode-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
      });
    });

    // Bulk / Yearly pay form
    document.getElementById('form-bulk-pay').addEventListener('submit', saveBulkPay);
    ['bp-from', 'bp-to'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => {
        updateBulkPresetHighlight();
        updateBulkPayPreview();
      });
    });
    document.getElementById('bp-disc-type').addEventListener('change', () => {
      const dt = document.getElementById('bp-disc-type').value;
      const dv = document.getElementById('bp-disc-val');
      if (dt === 'percent' && (Number(dv.value) || 0) === 0) dv.value = '5';
      else if (dt === 'none') dv.value = '0';
      updateBulkPayPreview();
    });
    document.getElementById('bp-disc-val').addEventListener('input', updateBulkPayPreview);
    document.querySelectorAll('#bp-presets .preset-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        const count = Number(btn.dataset.months) || 12;
        const from = Math.max(1, Math.min(TENURE_MONTHS, Number(document.getElementById('bp-from').value) || 1));
        document.getElementById('bp-to').value = Math.min(TENURE_MONTHS, from + count - 1);
        updateBulkPresetHighlight();
        updateBulkPayPreview();
      });
    });
    document.querySelectorAll('#bp-mode-pills .mode-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('#bp-mode-pills .mode-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
      });
    });

    // Bulk edit save
    document.getElementById('btn-save-bulk-edit').addEventListener('click', saveBulkEdit);

    // Family Receipt controls
    document.getElementById('btn-open-family-receipt').addEventListener('click', () => openFamilyPaySheet('', true));
    document.getElementById('fp-family-select').addEventListener('change', (e) => renderFamilyPayAccounts(e.target.value));
    document.getElementById('fp-discount').addEventListener('input', updateFamilyPayPreview);
    document.getElementById('fp-toggle-all').addEventListener('click', () => {
      const checks = Array.from(document.querySelectorAll('#fp-accounts-list .fp-check:not(:disabled)'));
      if (checks.length === 0) return;
      const shouldCheck = checks.some((c) => !c.checked);
      checks.forEach((c) => {
        c.checked = shouldCheck;
        c.closest('.fp-acc-row').classList.toggle('is-unchecked', !shouldCheck);
      });
      updateFamilyPayPreview();
    });
    document.querySelectorAll('#fp-mode-pills .mode-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        document.querySelectorAll('#fp-mode-pills .mode-pill').forEach((p) => p.classList.remove('active'));
        pill.classList.add('active');
      });
    });
    document.getElementById('form-family-pay').addEventListener('submit', saveFamilyPay);

    // Confirm OK
    document.getElementById('btn-confirm-ok').addEventListener('click', () => {
      const cb = ui.confirmCallback;
      ui.confirmCallback = null;
      closeAllSheets();
      if (typeof cb === 'function') cb();
    });

    // Import JSON file
    document.getElementById('input-import-json').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      handleImportJSON(file);
    });

    // Toast undo
    document.getElementById('toast-undo').addEventListener('click', () => {
      if (typeof ui.undoAction === 'function') {
        const fn = ui.undoAction;
        ui.undoAction = null;
        fn();
      }
      document.getElementById('toast').classList.add('hidden');
    });

    // Native PWA Install prompt (Android Chrome)
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      ui.deferredInstallPrompt = e;
    });
    document.getElementById('btn-native-install').addEventListener('click', async () => {
      if (!ui.deferredInstallPrompt) return;
      ui.deferredInstallPrompt.prompt();
      try { await ui.deferredInstallPrompt.userChoice; } catch (_) {}
      ui.deferredInstallPrompt = null;
      closeAllSheets();
    });
  }

  /* -------------------- Register Service Worker -------------------- */
  function registerSW() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => { /* ignore on file:// */ });
    }
  }

  /* -------------------- Init -------------------- */
  function init() {
    ui.collectYM = currentYM();
    ui.quickCollectDate = todayStr();
    ui.historyDate = todayStr();
    ui.historyMonth = currentYM();
    loadState();
    applyTheme();
    bindEvents();
    renderAll();
    registerSW();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
