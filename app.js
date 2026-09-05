/**
 * app.js — App bootstrap and event wiring. Talks to db.js / ledger.js /
 * agent.js for data and logic, and to ui.js to paint the result.
 */

const SAMPLE_SMS = [
  'Your account has been debited for Rs.34/- at ABC Medical Store on 04/09/26 at 2:15 PM.',
  'Rs.240.00 debited from your account via UPI to McDonalds on 03-09-2026 13:05. Ref 445128.',
  'You have spent Rs.1,450 at DMart using your Debit Card on 01/09/26.',
  'INR 45,000.00 credited to your account on 02/09/2026. Ref Salary Sep.',
  'Rs.66 debited at ABC on 03/09/26 12:40 PM via UPI.',
];

const CHAT_SUGGESTIONS = [
  'How much did I spend on food this month?',
  'Show my medical expenses this month',
  'How much did I spend yesterday?',
  'What did I spend the most on this month?',
  'Show me all transactions above ₹500',
];

let currentPendingClarifyId = null;

async function boot() {
  await window.ExpenseDB.openDb();
  await window.ExpenseDB.ensureDefaultCategories();
  await window.Categorization.seedMerchantMemoryIfEmpty();

  window.UI.renderHeaderPeriod();
  window.UI.renderOfflinePill();
  window.addEventListener('online', window.UI.renderOfflinePill);
  window.addEventListener('offline', window.UI.renderOfflinePill);

  wireNav();
  wireDashboard();
  wireLedgerFilters();
  wireManualForm();
  wireDetailSheet();
  wireImportSms();
  wireAgentChat();
  wirePendingQueue();
  wireMemorySettings();
  wireOverlayCloseButtons();
  wireClarifySheet();

  await refreshEverything();
  await maybeShowClarifyPrompt();
}

async function refreshEverything() {
  await refreshDashboard();
  await refreshLedger();
  await refreshPendingQueue();
  await refreshMemorySettings();
  await refreshFormCategoryOptions();
}

// ---------------------------------------------------------------------
// Navigation
// ---------------------------------------------------------------------

function wireNav() {
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const name = btn.dataset.nav;
      // "pending" is a real view but not in the bottom nav; route via agent-like sheet.
      window.UI.setActiveNav(name === 'pending' ? 'pending' : name);
      if (name === 'ledger') await refreshLedger();
      if (name === 'pending') await refreshPendingQueue();
      if (name === 'memory') await refreshMemorySettings();
    });
  });
}

// ---------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------

function wireDashboard() {
  window.UI.el('btn-load-demo').addEventListener('click', async () => {
    const count = await window.DemoData.loadDemoData();
    window.UI.showToast(`Loaded ${count} demo transactions`);
    await refreshEverything();
  });

  window.UI.el('btn-clear-demo').addEventListener('click', async () => {
    const count = await window.DemoData.clearDemoData();
    window.UI.showToast(`Removed ${count} demo transactions`);
    await refreshEverything();
  });
}

async function refreshDashboard() {
  const all = await window.ExpenseDB.getAllTransactions();
  const today = window.Utils.todayIso();
  const now = new Date();
  const monthStart = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
  const weekAgo = window.Utils.addDays(today, -6);

  const expenses = all.filter((t) => t.transactionType === 'expense');
  const monthExpenses = expenses.filter((t) => t.date >= monthStart);
  const todayExpenses = expenses.filter((t) => t.date === today);
  const weekExpenses = expenses.filter((t) => t.date >= weekAgo && t.date <= today);

  const byCategory = {};
  for (const t of monthExpenses) {
    byCategory[t.category] = (byCategory[t.category] || 0) + t.amount;
  }

  const pending = all.filter((t) => t.status === 'needs_review');

  window.UI.renderDashboard({
    monthTotal: monthExpenses.reduce((s, t) => s + t.amount, 0),
    todayTotal: todayExpenses.reduce((s, t) => s + t.amount, 0),
    weekTotal: weekExpenses.reduce((s, t) => s + t.amount, 0),
    monthCount: monthExpenses.length,
    byCategory,
    recent: all.slice(0, 6),
    pendingCount: pending.length,
  });

  window.UI.renderNavBadge(pending.length);
}

// ---------------------------------------------------------------------
// Ledger + filters
// ---------------------------------------------------------------------

function wireLedgerFilters() {
  ['filter-search', 'filter-category', 'filter-type', 'filter-payment', 'filter-sort',
    'filter-date-from', 'filter-date-to', 'filter-amount-min', 'filter-amount-max']
    .forEach((id) => {
      const elm = window.UI.el(id);
      elm.addEventListener('input', debounce(refreshLedger, 150));
      elm.addEventListener('change', refreshLedger);
    });

  window.UI.el('btn-open-manual').addEventListener('click', () => openManualForm());
}

function debounce(fn, wait) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

async function refreshLedger() {
  const all = await window.ExpenseDB.getAllTransactions();
  const categories = await window.ExpenseDB.getAllCategories();
  window.UI.populateFilterCategoryOptions(categories);
  window.UI.populatePaymentFilterOptions();

  const search = window.UI.el('filter-search').value.trim().toLowerCase();
  const category = window.UI.el('filter-category').value;
  const type = window.UI.el('filter-type').value;
  const payment = window.UI.el('filter-payment').value;
  const sort = window.UI.el('filter-sort').value;
  const dateFrom = window.UI.el('filter-date-from').value;
  const dateTo = window.UI.el('filter-date-to').value;
  const amountMin = parseFloat(window.UI.el('filter-amount-min').value);
  const amountMax = parseFloat(window.UI.el('filter-amount-max').value);

  let filtered = all.filter((t) => {
    if (search && !(`${t.merchant} ${t.narration}`.toLowerCase().includes(search))) return false;
    if (category && t.category !== category) return false;
    if (type && t.transactionType !== type) return false;
    if (payment && t.paymentMethod !== payment) return false;
    if (dateFrom && t.date < dateFrom) return false;
    if (dateTo && t.date > dateTo) return false;
    if (!isNaN(amountMin) && t.amount < amountMin) return false;
    if (!isNaN(amountMax) && t.amount > amountMax) return false;
    return true;
  });

  filtered.sort((a, b) => {
    if (sort === 'date_asc') return (a.date + a.time) < (b.date + b.time) ? -1 : 1;
    if (sort === 'amount_desc') return b.amount - a.amount;
    if (sort === 'amount_asc') return a.amount - b.amount;
    return (a.date + a.time) < (b.date + b.time) ? 1 : -1; // date_desc default
  });

  window.UI.renderLedger(filtered);
  attachTxnRowClickHandlers(window.UI.el('ledger-list'));
  attachTxnRowClickHandlers(window.UI.el('dash-recent-list'));
}

function attachTxnRowClickHandlers(container) {
  container.querySelectorAll('[data-txn-id]').forEach((row) => {
    row.onclick = async () => {
      const id = row.dataset.txnId;
      const all = await window.ExpenseDB.getAllTransactions();
      const t = all.find((x) => x.id === id);
      if (t) openDetailSheet(t);
    };
  });
}

// ---------------------------------------------------------------------
// Manual entry
// ---------------------------------------------------------------------

function wireManualForm() {
  window.UI.el('manual-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = {
      amount: parseFloat(window.UI.el('m-amount').value),
      merchant: window.UI.el('m-merchant').value,
      date: window.UI.el('m-date').value,
      time: window.UI.el('m-time').value || '00:00',
      category: window.UI.el('m-category').value || undefined,
      paymentMethod: window.UI.el('m-payment').value,
      narration: window.UI.el('m-narration').value,
      transactionType: window.UI.el('m-type').value,
      source: 'manual',
    };

    const result = await window.Ledger.createTransaction(input);
    const errorsBox = window.UI.el('manual-form-errors');

    if (!result.ok && result.errors) {
      errorsBox.innerHTML = window.UI.smsErrorHtml(result.errors);
      return;
    }
    if (!result.ok && result.duplicateOf) {
      errorsBox.innerHTML = `<div class="error-box">This looks like a duplicate of an existing transaction (${window.Utils.formatCurrency(result.duplicateOf.amount)} at ${window.Utils.escapeHtml(result.duplicateOf.merchant)} on ${window.Utils.formatDateLabel(result.duplicateOf.date)}). Change an amount/date/merchant field if this is really different.</div>`;
      return;
    }

    errorsBox.innerHTML = '';
    window.UI.closeOverlay('overlay-manual');
    window.UI.showToast('Transaction saved');
    window.UI.el('manual-form').reset();
    await refreshEverything();
  });
}

async function openManualForm() {
  window.UI.el('manual-form-errors').innerHTML = '';
  window.UI.el('manual-form').reset();
  window.UI.el('m-date').value = window.Utils.todayIso();
  await refreshFormCategoryOptions();
  window.UI.openOverlay('overlay-manual');
}

async function refreshFormCategoryOptions() {
  const categories = await window.ExpenseDB.getAllCategories();
  window.UI.populateCategoryOptions(window.UI.el('m-category'), categories, true);
}

// ---------------------------------------------------------------------
// Transaction detail sheet (edit / delete)
// ---------------------------------------------------------------------

function wireDetailSheet() {
  window.UI.el('detail-body').addEventListener('click', async (e) => {
    if (e.target.id === 'btn-save-detail') {
      const id = e.target.dataset.id;
      const patch = {
        amount: parseFloat(window.UI.el('d-amount').value),
        merchant: window.UI.el('d-merchant').value.trim(),
        date: window.UI.el('d-date').value,
        time: window.UI.el('d-time').value,
        category: window.UI.el('d-category').value,
        paymentMethod: window.UI.el('d-payment').value,
        narration: window.UI.el('d-narration').value,
        status: 'confirmed',
        categorySource: 'user_confirmed',
        confidence: 1,
      };
      await window.ExpenseDB.updateTransaction(id, patch);

      const shouldRemember = confirm(`Remember "${patch.category}" for future transactions from "${patch.merchant}"?`);
      if (shouldRemember) {
        await window.ExpenseDB.setMerchantMemory(window.Utils.normalizeMerchant(patch.merchant), patch.category);
      }

      window.UI.closeOverlay('overlay-detail');
      window.UI.showToast('Transaction updated');
      await refreshEverything();
    }

    if (e.target.id === 'btn-delete-detail') {
      const id = e.target.dataset.id;
      if (confirm('Delete this transaction? This cannot be undone.')) {
        await window.ExpenseDB.deleteTransaction(id);
        window.UI.closeOverlay('overlay-detail');
        window.UI.showToast('Transaction deleted');
        await refreshEverything();
      }
    }
  });
}

async function openDetailSheet(t) {
  const categories = await window.ExpenseDB.getAllCategories();
  window.UI.renderDetailSheet(t, categories);
  window.UI.openOverlay('overlay-detail');
}

// ---------------------------------------------------------------------
// SMS import
// ---------------------------------------------------------------------

function wireImportSms() {
  const examplesEl = window.UI.el('sms-examples');
  examplesEl.innerHTML = SAMPLE_SMS.map((sms, i) => `
    <div class="card" style="margin-bottom:8px;box-shadow:none;border:1px solid var(--line);">
      <p style="margin:0 0 8px;font-size:13px;">${window.Utils.escapeHtml(sms)}</p>
      <button class="btn secondary small" data-example-index="${i}">Use this</button>
    </div>
  `).join('');
  examplesEl.querySelectorAll('[data-example-index]').forEach((btn) => {
    btn.addEventListener('click', () => {
      window.UI.el('sms-input').value = SAMPLE_SMS[btn.dataset.exampleIndex];
      window.UI.el('view-import').scrollIntoView({ behavior: 'smooth' });
    });
  });

  window.UI.el('btn-fill-example').addEventListener('click', () => {
    window.UI.el('sms-input').value = SAMPLE_SMS[0];
  });

  window.UI.el('btn-process-sms').addEventListener('click', () => processSmsInput(false));

  window.UI.el('sms-result').addEventListener('click', (e) => {
    if (e.target.id === 'btn-add-anyway') processSmsInput(true);
  });
}

async function processSmsInput(allowDuplicate) {
  const raw = window.UI.el('sms-input').value;
  const parsed = window.SmsParser.parseSms(raw);
  const resultEl = window.UI.el('sms-result');

  if (!parsed.ok) {
    const reason = parsed.error || `Could not confidently detect: ${parsed.missing.join(', ')}. Try a message with a clear amount and debit/credit wording.`;
    window.UI.renderSmsResult(resultEl, window.UI.smsErrorHtml([reason]));
    return;
  }

  const input = {
    amount: parsed.fields.amount,
    date: parsed.fields.date,
    time: parsed.fields.time,
    merchant: parsed.fields.merchant,
    paymentMethod: parsed.fields.paymentMethod,
    transactionType: parsed.fields.transactionType,
    narration: `${parsed.fields.transactionType === 'income' ? 'Income' : 'Payment'} at ${parsed.fields.merchant}`,
    source: 'sms_import',
    originalSms: parsed.rawText,
  };

  const result = await window.Ledger.createTransaction(input, { allowDuplicate });

  if (!result.ok && result.duplicateOf) {
    window.UI.renderSmsResult(resultEl, window.UI.smsDuplicateHtml(result.duplicateOf));
    return;
  }
  if (!result.ok && result.errors) {
    window.UI.renderSmsResult(resultEl, window.UI.smsErrorHtml(result.errors));
    return;
  }

  window.UI.renderSmsResult(resultEl, window.UI.smsSuccessHtml(result.transaction, parsed.missing));
  window.UI.showToast('Transaction created from SMS');
  await refreshEverything();
}

// ---------------------------------------------------------------------
// Pending / unknown-merchant queue
// ---------------------------------------------------------------------

function wirePendingQueue() {
  window.UI.el('pending-list').addEventListener('click', handlePendingClick);
}

async function refreshPendingQueue() {
  const pending = await window.ExpenseDB.getPendingTransactions();
  const categories = await window.ExpenseDB.getAllCategories();
  window.UI.renderPendingQueue(window.UI.el('pending-list'), pending, categories);
}

async function handlePendingClick(e) {
  const card = e.target.closest('[data-pending-id]');
  if (!card) return;
  const txnId = card.dataset.pendingId;

  if (e.target.dataset.cat) {
    await resolvePending(txnId, e.target.dataset.cat, true);
    return;
  }
  if (e.target.classList.contains('custom-cat-btn')) {
    const input = card.querySelector('.custom-cat-input');
    const value = input.value.trim();
    if (!value) return;
    await window.ExpenseDB.addCategory(value);
    await resolvePending(txnId, value, true);
  }
}

async function resolvePending(txnId, category, remember) {
  await window.Ledger.resolveTransaction(txnId, category, remember);
  window.UI.showToast(`Marked as ${category}`);
  await refreshEverything();
}

// ---------------------------------------------------------------------
// Proactive "quick clarification" prompt shown once per session, when
// there's at least one unknown transaction waiting.
// ---------------------------------------------------------------------

function wireClarifySheet() {
  window.UI.el('clarify-body').addEventListener('click', async (e) => {
    const choicesEl = window.UI.el('clarify-choices');
    if (!choicesEl) return;
    const txnId = choicesEl.dataset.txnId;
    const remember = window.UI.el('clarify-remember').checked;

    if (e.target.dataset.cat) {
      await resolvePending(txnId, e.target.dataset.cat, remember);
      window.UI.closeOverlay('overlay-clarify');
    }
    if (e.target.id === 'clarify-custom-btn') {
      const value = window.UI.el('clarify-custom-input').value.trim();
      if (!value) return;
      await window.ExpenseDB.addCategory(value);
      await resolvePending(txnId, value, remember);
      window.UI.closeOverlay('overlay-clarify');
    }
  });
}

async function maybeShowClarifyPrompt() {
  const pending = await window.ExpenseDB.getPendingTransactions();
  if (!pending.length) return;
  const categories = await window.ExpenseDB.getAllCategories();
  window.UI.el('clarify-body').innerHTML = window.UI.clarifySheetHtml(pending[0], categories);
  window.UI.openOverlay('overlay-clarify');
}

// ---------------------------------------------------------------------
// Merchant memory + categories settings
// ---------------------------------------------------------------------

function wireMemorySettings() {
  window.UI.el('memory-list').addEventListener('click', async (e) => {
    if (e.target.classList.contains('remove-memory-btn')) {
      const merchant = e.target.dataset.merchant;
      if (confirm(`Remove the mapping for "${merchant}"? Future transactions from this merchant will need review again.`)) {
        await window.ExpenseDB.deleteMerchantMemory(merchant);
        await refreshMemorySettings();
        window.UI.showToast('Mapping removed');
      }
    }
  });

  window.UI.el('category-list').addEventListener('click', async (e) => {
    if (e.target.classList.contains('remove-cat-btn')) {
      const cat = e.target.dataset.cat;
      if (confirm(`Remove category "${cat}"? Existing transactions keep this category, but it won't be offered for new ones.`)) {
        await window.ExpenseDB.deleteCategory(cat);
        await refreshMemorySettings();
        await refreshFormCategoryOptions();
        window.UI.showToast('Category removed');
      }
    }
  });

  window.UI.el('btn-add-category').addEventListener('click', async () => {
    const input = window.UI.el('new-category-input');
    const value = input.value.trim();
    if (!value) return;
    await window.ExpenseDB.addCategory(value);
    input.value = '';
    await refreshMemorySettings();
    await refreshFormCategoryOptions();
    window.UI.showToast(`Added category "${value}"`);
  });
}

async function refreshMemorySettings() {
  const memory = await window.ExpenseDB.getAllMerchantMemory();
  memory.sort((a, b) => a.normalizedMerchant.localeCompare(b.normalizedMerchant));
  window.UI.renderMemoryList(window.UI.el('memory-list'), memory);

  const categories = await window.ExpenseDB.getAllCategories();
  window.UI.renderCategoryList(window.UI.el('category-list'), categories);
}

// ---------------------------------------------------------------------
// Agent chat
// ---------------------------------------------------------------------

function wireAgentChat() {
  window.UI.renderChatSuggestions(window.UI.el('chat-suggestions'), CHAT_SUGGESTIONS);
  window.UI.el('chat-suggestions').addEventListener('click', (e) => {
    if (e.target.dataset.q) {
      window.UI.el('chat-input').value = e.target.dataset.q;
      sendChatMessage();
    }
  });

  window.UI.el('chat-send').addEventListener('click', sendChatMessage);
  window.UI.el('chat-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') sendChatMessage();
  });

  window.UI.el('chat-log').addEventListener('click', (e) => {
    if (e.target.dataset.toggle) {
      const proofEl = window.UI.el(e.target.dataset.toggle);
      const willShow = proofEl.style.display === 'none';
      proofEl.style.display = willShow ? 'block' : 'none';
      e.target.textContent = willShow
        ? e.target.textContent.replace('View', 'Hide')
        : e.target.textContent.replace('Hide', 'View');
    }
    const row = e.target.closest('[data-txn-id]');
    if (row) {
      window.ExpenseDB.getAllTransactions().then((all) => {
        const t = all.find((x) => x.id === row.dataset.txnId);
        if (t) openDetailSheet(t);
      });
    }
  });
}

async function sendChatMessage() {
  const input = window.UI.el('chat-input');
  const question = input.value.trim();
  if (!question) return;
  input.value = '';

  window.UI.appendChatBubble('user', window.Utils.escapeHtml(question));
  const thinkingBubble = window.UI.appendChatBubble('agent', '<span class="muted">Checking your ledger…</span>');

  const result = await window.Agent.ask(question);
  thinkingBubble.innerHTML = window.UI.agentAnswerHtml(result);
}

// ---------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------

function wireOverlayCloseButtons() {
  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => window.UI.closeOverlay(btn.dataset.close));
  });
  document.querySelectorAll('.overlay').forEach((overlay) => {
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) overlay.classList.remove('active');
    });
  });
}

document.addEventListener('DOMContentLoaded', boot);
