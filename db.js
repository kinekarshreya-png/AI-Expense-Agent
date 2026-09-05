/**
 * db.js — IndexedDB access layer.
 *
 * This is the ONLY module that talks to IndexedDB directly. Every other
 * module goes through the functions exported here. This keeps the storage
 * engine swappable and keeps query logic in one place.
 *
 * Object stores:
 *   transactions     - every expense/income record (source of truth)
 *   merchantMemory    - normalizedMerchant -> { category, updatedAt }
 *   categories        - user-editable list of category names
 *   settings          - small key/value app settings
 */

const DB_NAME = 'ai_expense_agent_db';
const DB_VERSION = 1;

let dbInstance = null;

function openDb() {
  if (dbInstance) return Promise.resolve(dbInstance);

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const db = event.target.result;

      if (!db.objectStoreNames.contains('transactions')) {
        const store = db.createObjectStore('transactions', { keyPath: 'id' });
        store.createIndex('date', 'date', { unique: false });
        store.createIndex('category', 'category', { unique: false });
        store.createIndex('merchant', 'merchant', { unique: false });
        store.createIndex('status', 'status', { unique: false });
        store.createIndex('hash', 'hash', { unique: false });
        store.createIndex('isDemo', 'isDemo', { unique: false });
      }

      if (!db.objectStoreNames.contains('merchantMemory')) {
        db.createObjectStore('merchantMemory', { keyPath: 'normalizedMerchant' });
      }

      if (!db.objectStoreNames.contains('categories')) {
        db.createObjectStore('categories', { keyPath: 'name' });
      }

      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };

    request.onsuccess = (event) => {
      dbInstance = event.target.result;
      resolve(dbInstance);
    };

    request.onerror = (event) => {
      reject(new Error('Failed to open IndexedDB: ' + event.target.error));
    };
  });
}

function tx(storeName, mode) {
  return openDb().then((db) => db.transaction(storeName, mode).objectStore(storeName));
}

function promisifyRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function getAll(storeName) {
  return tx(storeName, 'readonly').then((store) => promisifyRequest(store.getAll()));
}

function get(storeName, key) {
  return tx(storeName, 'readonly').then((store) => promisifyRequest(store.get(key)));
}

function put(storeName, value) {
  return tx(storeName, 'readwrite').then((store) => promisifyRequest(store.put(value)));
}

function del(storeName, key) {
  return tx(storeName, 'readwrite').then((store) => promisifyRequest(store.delete(key)));
}

function clearStore(storeName) {
  return tx(storeName, 'readwrite').then((store) => promisifyRequest(store.clear()));
}

// ---------------------------------------------------------------------
// Transactions
// ---------------------------------------------------------------------

async function addTransaction(transaction) {
  if (!transaction.id) {
    throw new Error('Transaction is missing an id');
  }
  await put('transactions', transaction);
  return transaction;
}

async function updateTransaction(id, patch) {
  const existing = await get('transactions', id);
  if (!existing) throw new Error('Transaction not found: ' + id);
  const updated = Object.assign({}, existing, patch, { updatedAt: new Date().toISOString() });
  await put('transactions', updated);
  return updated;
}

async function deleteTransaction(id) {
  return del('transactions', id);
}

async function getAllTransactions() {
  const all = await getAll('transactions');
  // Newest first by default.
  return all.sort((a, b) => (a.date + a.time < b.date + b.time ? 1 : -1));
}

async function findTransactionByHash(hash) {
  const all = await getAll('transactions');
  return all.find((t) => t.hash === hash) || null;
}

async function getPendingTransactions() {
  const all = await getAll('transactions');
  return all.filter((t) => t.status === 'needs_review');
}

async function clearDemoTransactions() {
  const all = await getAll('transactions');
  const demo = all.filter((t) => t.isDemo);
  const store = await tx('transactions', 'readwrite');
  await Promise.all(demo.map((t) => promisifyRequest(store.delete(t.id))));
  return demo.length;
}

// ---------------------------------------------------------------------
// Merchant memory
// ---------------------------------------------------------------------

async function getMerchantMemory(normalizedMerchant) {
  return get('merchantMemory', normalizedMerchant);
}

async function getAllMerchantMemory() {
  return getAll('merchantMemory');
}

async function setMerchantMemory(normalizedMerchant, category) {
  return put('merchantMemory', {
    normalizedMerchant,
    category,
    updatedAt: new Date().toISOString(),
  });
}

async function deleteMerchantMemory(normalizedMerchant) {
  return del('merchantMemory', normalizedMerchant);
}

// ---------------------------------------------------------------------
// Categories
// ---------------------------------------------------------------------

const DEFAULT_CATEGORIES = [
  'Food', 'Medical', 'Travel', 'Shopping', 'Bills',
  'Education', 'Entertainment', 'Groceries', 'Personal',
  'Household', 'Income', 'Other',
];

async function ensureDefaultCategories() {
  const existing = await getAll('categories');
  if (existing.length > 0) return;
  const store = await tx('categories', 'readwrite');
  await Promise.all(DEFAULT_CATEGORIES.map((name) => promisifyRequest(store.put({ name }))));
}

async function getAllCategories() {
  const rows = await getAll('categories');
  return rows.map((r) => r.name).sort();
}

async function addCategory(name) {
  return put('categories', { name });
}

async function deleteCategory(name) {
  return del('categories', name);
}

// ---------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------

async function getSetting(key, fallback) {
  const row = await get('settings', key);
  return row ? row.value : fallback;
}

async function setSetting(key, value) {
  return put('settings', { key, value });
}

window.ExpenseDB = {
  openDb,
  addTransaction,
  updateTransaction,
  deleteTransaction,
  getAllTransactions,
  findTransactionByHash,
  getPendingTransactions,
  clearDemoTransactions,
  getMerchantMemory,
  getAllMerchantMemory,
  setMerchantMemory,
  deleteMerchantMemory,
  ensureDefaultCategories,
  getAllCategories,
  addCategory,
  deleteCategory,
  getSetting,
  setSetting,
  DEFAULT_CATEGORIES,
};
