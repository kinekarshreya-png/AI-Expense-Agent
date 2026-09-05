/**
 * ledger.js — The single pipeline that turns "raw input" (manual form or
 * parsed SMS) into a validated transaction record in IndexedDB.
 *
 * Both the manual-entry form and the SMS importer call createTransaction()
 * so categorization, duplicate detection, and validation rules are applied
 * consistently no matter where the data came from.
 */

const VALID_TYPES = ['expense', 'income', 'refund'];
const VALID_PAYMENT_METHODS = ['UPI', 'Debit Card', 'Credit Card', 'Cash', 'Bank Transfer', 'Unknown'];

function validate(input) {
  const errors = [];
  if (typeof input.amount !== 'number' || isNaN(input.amount) || input.amount <= 0) {
    errors.push('Amount must be a positive number.');
  }
  if (!input.date || !/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    errors.push('Date must be in YYYY-MM-DD format.');
  }
  if (!input.merchant || !input.merchant.trim()) {
    errors.push('Merchant is required.');
  }
  if (!VALID_TYPES.includes(input.transactionType)) {
    errors.push('Transaction type must be expense, income, or refund.');
  }
  if (input.paymentMethod && !VALID_PAYMENT_METHODS.includes(input.paymentMethod)) {
    errors.push('Unrecognized payment method.');
  }
  return errors;
}

/**
 * @param {object} input - amount, date, time, merchant, category (optional),
 *   narration, paymentMethod, transactionType, source, originalSms (optional)
 * @param {object} [options] - { isDemo, allowDuplicate }
 * @returns {{ ok: boolean, transaction?: object, duplicateOf?: object, errors?: string[] }}
 */
async function createTransaction(input, options = {}) {
  const errors = validate(input);
  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const hash = window.Utils.hashTransaction({
    amount: input.amount,
    date: input.date,
    merchant: input.merchant,
    transactionType: input.transactionType,
  });

  if (!options.allowDuplicate) {
    const existing = await window.ExpenseDB.findTransactionByHash(hash);
    if (existing) {
      return { ok: false, duplicateOf: existing };
    }
  }

  let category = input.category;
  let confidence = input.confidence;
  let status = input.status || 'confirmed';
  let categorySource = input.categorySource || 'manual';

  // Only run auto-categorization for expenses without an explicit category
  // (income/refund don't need the same merchant categorization).
  if (!category) {
    if (input.transactionType === 'income' || input.transactionType === 'refund') {
      category = 'Income';
      confidence = 1;
      categorySource = 'transaction_type';
      status = 'confirmed';
    } else {
      const result = await window.Categorization.categorize(input.merchant, input.narration);
      category = result.category;
      confidence = result.confidence;
      categorySource = result.source;
      status = result.source === 'needs_review' ? 'needs_review' : 'confirmed';
    }
  }

  const now = new Date().toISOString();
  const transaction = {
    id: window.Utils.generateId(),
    date: input.date,
    time: input.time || '00:00',
    amount: input.amount,
    merchant: input.merchant.trim(),
    category,
    narration: input.narration || `${input.transactionType === 'income' ? 'Income' : 'Payment'} at ${input.merchant.trim()}`,
    paymentMethod: input.paymentMethod || 'Unknown',
    transactionType: input.transactionType,
    source: input.source || 'manual',
    originalSms: input.originalSms || null,
    createdAt: now,
    updatedAt: now,
    hash,
    confidence: confidence || 0,
    categorySource,
    status,
    isDemo: !!options.isDemo,
  };

  await window.ExpenseDB.addTransaction(transaction);
  return { ok: true, transaction };
}

/**
 * Resolves a pending ("needs_review") transaction with a category the user
 * chose, and optionally remembers the merchant -> category mapping for
 * future transactions.
 */
async function resolveTransaction(transactionId, category, rememberMerchant) {
  const updated = await window.ExpenseDB.updateTransaction(transactionId, {
    category,
    status: 'confirmed',
    categorySource: 'user_confirmed',
    confidence: 1,
  });

  if (rememberMerchant) {
    const normalized = window.Utils.normalizeMerchant(updated.merchant);
    if (normalized) {
      await window.ExpenseDB.setMerchantMemory(normalized, category);
    }
  }

  return updated;
}

/** Re-categorizes a confirmed transaction, e.g. when the user edits it. */
async function recategorizeTransaction(transactionId, category, rememberMerchant) {
  return resolveTransaction(transactionId, category, rememberMerchant);
}

window.Ledger = {
  createTransaction,
  resolveTransaction,
  recategorizeTransaction,
  validate,
  VALID_TYPES,
  VALID_PAYMENT_METHODS,
};
