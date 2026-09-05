/**
 * utils.js — small shared helpers used across modules.
 */

function generateId() {
  return 'txn_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
}

/**
 * Builds a stable fingerprint for duplicate detection. Two transactions
 * with the same amount, date, merchant and type are treated as the same
 * event — this is what "import the same SMS twice" checks against.
 */
function hashTransaction({ amount, date, merchant, transactionType }) {
  const normalizedMerchant = normalizeMerchant(merchant || '');
  const raw = `${amount}|${date}|${normalizedMerchant}|${transactionType}`;
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 31 + raw.charCodeAt(i)) | 0;
  }
  return 'h_' + Math.abs(hash).toString(36);
}

function normalizeMerchant(name) {
  return (name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function formatCurrency(amount) {
  const value = Number(amount) || 0;
  return '₹' + value.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

function formatDateLabel(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function todayIso() {
  const d = new Date();
  return isoFromDate(d);
}

function isoFromDate(d) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function addDays(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  date.setDate(date.getDate() + days);
  return isoFromDate(date);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : String(str);
  return div.innerHTML;
}

window.Utils = {
  generateId,
  hashTransaction,
  normalizeMerchant,
  formatCurrency,
  formatDateLabel,
  todayIso,
  isoFromDate,
  addDays,
  escapeHtml,
};
