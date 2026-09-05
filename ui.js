/**
 * ui.js — DOM rendering helpers. No business logic lives here; every
 * function takes already-computed data and paints it. app.js decides what
 * data to fetch and when to re-render.
 */

const CATEGORY_INITIALS = (name) => (name || '?').trim().slice(0, 2).toUpperCase();

function el(id) { return document.getElementById(id); }

function showToast(message) {
  const toast = el('toast');
  toast.textContent = message;
  toast.classList.add('show');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => toast.classList.remove('show'), 2400);
}

function setActiveNav(name) {
  document.querySelectorAll('.bottom-nav button[data-nav]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === name);
  });
  document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
  const view = el('view-' + name);
  if (view) view.classList.add('active');
  el('chat-input-row').style.display = name === 'agent' ? 'block' : 'none';
}

function renderHeaderPeriod() {
  const now = new Date();
  el('header-period').textContent = now.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

function renderOfflinePill() {
  const pill = el('offline-pill');
  const text = el('offline-pill-text');
  if (navigator.onLine) {
    pill.classList.remove('offline');
    text.textContent = 'Online — local data';
  } else {
    pill.classList.add('offline');
    text.textContent = 'Offline — core features still work';
  }
}

// ---------------------------------------------------------------------
// Transaction row rendering (shared by dashboard + ledger)
// ---------------------------------------------------------------------

function txnRowHtml(t) {
  const isIncome = t.transactionType === 'income';
  const isPending = t.status === 'needs_review';
  const sign = isIncome ? '+' : '−';
  const classes = ['txn-row'];
  if (isIncome) classes.push('income');
  if (isPending) classes.push('needs-review');

  const badges = [];
  if (isPending) badges.push('<span class="badge review">Needs review</span>');
  if (t.isDemo) badges.push('<span class="badge demo">Demo</span>');

  return `
    <div class="${classes.join(' ')}" data-txn-id="${t.id}">
      <div class="txn-icon">${window.Utils.escapeHtml(CATEGORY_INITIALS(t.category))}</div>
      <div class="txn-main">
        <div class="txn-merchant">${window.Utils.escapeHtml(t.merchant)}${badges.join('')}</div>
        <div class="txn-meta">${window.Utils.formatDateLabel(t.date)} · ${window.Utils.escapeHtml(t.category)} · ${window.Utils.escapeHtml(t.paymentMethod)}</div>
      </div>
      <div class="txn-amount">${sign}${window.Utils.formatCurrency(t.amount)}</div>
    </div>
  `;
}

function renderTxnList(container, transactions, emptyMessage) {
  if (!transactions.length) {
    container.innerHTML = `<div class="empty-state">${window.Utils.escapeHtml(emptyMessage || 'No transactions yet.')}</div>`;
    return;
  }
  container.innerHTML = transactions.map(txnRowHtml).join('');
}

// ---------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------

function renderDashboard(data) {
  el('dash-total').textContent = window.Utils.formatCurrency(data.monthTotal);
  el('dash-today').textContent = window.Utils.formatCurrency(data.todayTotal);
  el('dash-week').textContent = window.Utils.formatCurrency(data.weekTotal);
  el('dash-count').textContent = String(data.monthCount);

  const grid = el('dash-category-grid');
  const entries = Object.entries(data.byCategory).sort((a, b) => b[1] - a[1]);
  if (!entries.length) {
    grid.innerHTML = '<div class="empty-state">No expenses this month yet.</div>';
  } else {
    grid.innerHTML = entries.map(([cat, amt]) => `
      <div class="category-tile">
        <div class="cat-name">${window.Utils.escapeHtml(cat)}</div>
        <div class="cat-amount">${window.Utils.formatCurrency(amt)}</div>
      </div>
    `).join('');
  }

  renderTxnList(el('dash-recent-list'), data.recent, 'No transactions yet. Add one or load demo data below.');

  const pendingCard = el('dash-pending-card');
  if (data.pendingCount > 0) {
    pendingCard.style.display = 'block';
    el('dash-pending-summary').textContent = `${data.pendingCount} transaction${data.pendingCount === 1 ? '' : 's'} waiting for a category.`;
  } else {
    pendingCard.style.display = 'none';
  }
}

function renderNavBadge(pendingCount) {
  const badge = el('nav-badge-agent');
  if (pendingCount > 0) {
    badge.style.display = 'flex';
    badge.textContent = String(pendingCount);
  } else {
    badge.style.display = 'none';
  }
}

// ---------------------------------------------------------------------
// Ledger
// ---------------------------------------------------------------------

function renderLedger(transactions) {
  renderTxnList(el('ledger-list'), transactions, 'No transactions match these filters.');
}

function populateCategoryOptions(selectEl, categories, includeAutoOption) {
  const current = selectEl.value;
  const options = [];
  if (includeAutoOption) options.push('<option value="">Auto-categorize</option>');
  options.push(...categories.map((c) => `<option value="${window.Utils.escapeHtml(c)}">${window.Utils.escapeHtml(c)}</option>`));
  selectEl.innerHTML = options.join('');
  if (current) selectEl.value = current;
}

function populateFilterCategoryOptions(categories) {
  const select = el('filter-category');
  const current = select.value;
  select.innerHTML = '<option value="">All categories</option>' +
    categories.map((c) => `<option value="${window.Utils.escapeHtml(c)}">${window.Utils.escapeHtml(c)}</option>`).join('');
  select.value = current;
}

function populatePaymentFilterOptions() {
  const select = el('filter-payment');
  const current = select.value;
  select.innerHTML = '<option value="">All payment methods</option>' +
    window.Ledger.VALID_PAYMENT_METHODS.map((m) => `<option value="${m}">${m}</option>`).join('');
  select.value = current;
}

// ---------------------------------------------------------------------
// Transaction detail sheet
// ---------------------------------------------------------------------

function renderDetailSheet(t, categories) {
  const catOptions = categories.map((c) => `<option value="${window.Utils.escapeHtml(c)}" ${c === t.category ? 'selected' : ''}>${window.Utils.escapeHtml(c)}</option>`).join('');
  const payOptions = window.Ledger.VALID_PAYMENT_METHODS.map((m) => `<option value="${m}" ${m === t.paymentMethod ? 'selected' : ''}>${m}</option>`).join('');

  el('detail-body').innerHTML = `
    <div class="field"><label>Amount</label><input type="number" id="d-amount" value="${t.amount}" step="0.01" min="0.01" /></div>
    <div class="field"><label>Merchant</label><input type="text" id="d-merchant" value="${window.Utils.escapeHtml(t.merchant)}" /></div>
    <div class="field-row">
      <div class="field"><label>Date</label><input type="date" id="d-date" value="${t.date}" /></div>
      <div class="field"><label>Time</label><input type="time" id="d-time" value="${t.time}" /></div>
    </div>
    <div class="field"><label>Category</label><select id="d-category">${catOptions}</select></div>
    <div class="field"><label>Payment method</label><select id="d-payment">${payOptions}</select></div>
    <div class="field"><label>Narration</label><input type="text" id="d-narration" value="${window.Utils.escapeHtml(t.narration)}" /></div>
    <div class="hint">Source: ${window.Utils.escapeHtml(t.source)} · Type: ${window.Utils.escapeHtml(t.transactionType)}${t.originalSms ? ' · From an imported SMS' : ''}</div>
    ${t.originalSms ? `<div class="hint" style="margin-top:4px;">"${window.Utils.escapeHtml(t.originalSms)}"</div>` : ''}
    <div class="form-actions" style="margin-top:16px;">
      <button class="btn block" id="btn-save-detail" data-id="${t.id}">Save changes</button>
    </div>
    <div class="form-actions" style="margin-top:8px;">
      <button class="btn danger block" id="btn-delete-detail" data-id="${t.id}">Delete transaction</button>
    </div>
  `;
}

// ---------------------------------------------------------------------
// Pending / clarification queue
// ---------------------------------------------------------------------

function pendingRowHtml(t) {
  return `
    <div class="card" data-pending-id="${t.id}" style="margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;align-items:baseline;">
        <strong>${window.Utils.escapeHtml(t.merchant)}</strong>
        <span style="font-family:var(--font-display);font-weight:700;">${window.Utils.formatCurrency(t.amount)}</span>
      </div>
      <div class="muted" style="font-size:12.5px;margin:2px 0 10px;">${window.Utils.formatDateLabel(t.date)}${t.originalSms ? ' · from SMS' : ''}</div>
      <div class="hint" style="margin-bottom:8px;">What was this payment for?</div>
      <div class="category-choice-grid" data-choices></div>
      <div class="form-actions" style="margin-top:8px;">
        <input type="text" placeholder="Or type a custom category" class="custom-cat-input" style="flex:1;padding:9px 10px;border-radius:10px;border:1px solid var(--line);" />
        <button class="btn small custom-cat-btn">Set</button>
      </div>
    </div>
  `;
}

function renderPendingQueue(container, transactions, categories) {
  if (!transactions.length) {
    container.innerHTML = '<div class="empty-state">Nothing needs your attention right now.</div>';
    return;
  }
  container.innerHTML = transactions.map(pendingRowHtml).join('');
  container.querySelectorAll('[data-choices]').forEach((choicesEl) => {
    const catButtons = categories.filter((c) => c !== 'Income').map((c) => `<button type="button" data-cat="${window.Utils.escapeHtml(c)}">${window.Utils.escapeHtml(c)}</button>`).join('');
    choicesEl.innerHTML = catButtons;
  });
}

function clarifySheetHtml(t, categories) {
  const catButtons = categories.filter((c) => c !== 'Income').map((c) => `<button type="button" data-cat="${window.Utils.escapeHtml(c)}">${window.Utils.escapeHtml(c)}</button>`).join('');
  return `
    <p>I found a transaction I couldn't confidently categorize:</p>
    <div class="card" style="margin:10px 0;">
      <div style="display:flex;justify-content:space-between;">
        <strong>${window.Utils.escapeHtml(t.merchant)}</strong>
        <span style="font-family:var(--font-display);font-weight:700;">${window.Utils.formatCurrency(t.amount)}</span>
      </div>
      <div class="muted" style="font-size:12.5px;">${window.Utils.formatDateLabel(t.date)}</div>
    </div>
    <p class="hint">What was this payment for?</p>
    <div class="category-choice-grid" id="clarify-choices" data-txn-id="${t.id}">${catButtons}</div>
    <div class="form-actions" style="margin-top:10px;">
      <input type="text" id="clarify-custom-input" placeholder="Or type a custom category" style="flex:1;padding:10px 12px;border-radius:10px;border:1px solid var(--line);" />
      <button class="btn small" id="clarify-custom-btn">Set</button>
    </div>
    <label style="display:flex;align-items:center;gap:8px;margin-top:14px;font-size:13px;">
      <input type="checkbox" id="clarify-remember" checked />
      Remember this for future transactions from "${window.Utils.escapeHtml(t.merchant)}"
    </label>
  `;
}

// ---------------------------------------------------------------------
// Merchant memory + categories (Settings view)
// ---------------------------------------------------------------------

function renderMemoryList(container, memoryRows) {
  if (!memoryRows.length) {
    container.innerHTML = '<div class="empty-state">No remembered merchants yet. They\'ll appear here once you resolve an unknown transaction.</div>';
    return;
  }
  container.innerHTML = memoryRows.map((m) => `
    <div class="memory-row" data-merchant="${window.Utils.escapeHtml(m.normalizedMerchant)}">
      <div>
        <div class="m-merchant">${window.Utils.escapeHtml(m.normalizedMerchant)}</div>
        <div class="m-category">→ ${window.Utils.escapeHtml(m.category)}</div>
      </div>
      <button class="link-btn remove-memory-btn" data-merchant="${window.Utils.escapeHtml(m.normalizedMerchant)}">Remove</button>
    </div>
  `).join('');
}

function renderCategoryList(container, categories) {
  const protectedCats = new Set(['Income', 'Other']);
  container.innerHTML = categories.map((c) => `
    <span class="badge" style="background:var(--forest-tint);color:var(--forest-dark);margin:0 6px 6px 0;padding:5px 10px;">
      ${window.Utils.escapeHtml(c)}
      ${protectedCats.has(c) ? '' : `<button class="remove-cat-btn" data-cat="${window.Utils.escapeHtml(c)}" style="border:none;background:none;color:var(--rust);cursor:pointer;font-weight:700;margin-left:4px;">×</button>`}
    </span>
  `).join('');
}

// ---------------------------------------------------------------------
// SMS import result
// ---------------------------------------------------------------------

function renderSmsResult(container, resultHtml) {
  container.innerHTML = resultHtml;
}

function smsSuccessHtml(transaction, missing) {
  const warn = missing && missing.length
    ? `<div class="hint" style="margin-top:8px;">Could not confidently detect: ${missing.join(', ')}. Defaults were used — edit the transaction if needed.</div>`
    : '';
  return `
    <div class="card" style="margin-top:14px;background:var(--forest-tint);box-shadow:none;">
      <strong>Transaction created</strong>
      <div style="margin-top:8px;">${txnRowHtml(transaction)}</div>
      ${warn}
    </div>
  `;
}

function smsDuplicateHtml(existing) {
  return `
    <div class="card" style="margin-top:14px;background:var(--amber-tint);box-shadow:none;">
      <strong>Possible duplicate transaction detected</strong>
      <p class="hint" style="margin:6px 0 10px;">This looks like a transaction that's already in your ledger:</p>
      ${txnRowHtml(existing)}
      <div class="form-actions" style="margin-top:10px;">
        <button class="btn secondary small" id="btn-add-anyway">Add anyway</button>
      </div>
    </div>
  `;
}

function smsErrorHtml(errors) {
  return `<div class="error-box" style="margin-top:14px;">${errors.map((e) => window.Utils.escapeHtml(e)).join('<br>')}</div>`;
}

// ---------------------------------------------------------------------
// Agent chat
// ---------------------------------------------------------------------

function appendChatBubble(role, html) {
  const log = el('chat-log');
  const wrap = document.createElement('div');
  wrap.className = 'chat-bubble ' + (role === 'user' ? 'user' : 'agent');
  wrap.innerHTML = html;
  log.appendChild(wrap);
  window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
  return wrap;
}

function agentAnswerHtml(result) {
  const proofId = 'proof_' + Math.random().toString(36).slice(2, 8);
  let proof = '';
  if (result.matches && result.matches.length) {
    const rows = result.matches
      .slice(0, 25)
      .map((t) => `<div class="txn-row" data-txn-id="${t.id}" style="padding:8px 0;">
          <div class="txn-icon">${window.Utils.escapeHtml(CATEGORY_INITIALS(t.category))}</div>
          <div class="txn-main">
            <div class="txn-merchant">${window.Utils.escapeHtml(t.merchant)}</div>
            <div class="txn-meta">${window.Utils.formatDateLabel(t.date)} · ${window.Utils.escapeHtml(t.category)}</div>
          </div>
          <div class="txn-amount">${window.Utils.formatCurrency(t.amount)}</div>
        </div>`)
      .join('');
    proof = `
      <button class="link-btn proof-toggle" data-toggle="${proofId}">View supporting transactions (${result.matches.length})</button>
      <div class="proof-list" id="${proofId}" style="display:none;">
        ${rows}
        <div style="text-align:right;font-weight:700;font-family:var(--font-display);margin-top:8px;">Total: ${window.Utils.formatCurrency(result.total)}</div>
      </div>
    `;
  }
  return `<div>${window.Utils.escapeHtml(result.text)}</div>${proof}`;
}

function renderChatSuggestions(container, suggestions, onPick) {
  container.innerHTML = suggestions.map((s) => `<button type="button" class="chip" data-q="${window.Utils.escapeHtml(s)}">${window.Utils.escapeHtml(s)}</button>`).join('');
}

// ---------------------------------------------------------------------
// Overlays
// ---------------------------------------------------------------------

function openOverlay(id) { el(id).classList.add('active'); }
function closeOverlay(id) { el(id).classList.remove('active'); }

window.UI = {
  el, showToast, setActiveNav, renderHeaderPeriod, renderOfflinePill,
  txnRowHtml, renderTxnList, renderDashboard, renderNavBadge,
  renderLedger, populateCategoryOptions, populateFilterCategoryOptions, populatePaymentFilterOptions,
  renderDetailSheet, renderPendingQueue, clarifySheetHtml,
  renderMemoryList, renderCategoryList,
  renderSmsResult, smsSuccessHtml, smsDuplicateHtml, smsErrorHtml,
  appendChatBubble, agentAnswerHtml, renderChatSuggestions,
  openOverlay, closeOverlay,
};
