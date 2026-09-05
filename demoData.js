/**
 * demoData.js — Fake, clearly-labeled transactions for testing the app.
 * Every record created here has isDemo: true so it can be found and wiped
 * with "Clear Demo Data" without touching real transactions.
 */

const DEMO_ENTRIES = [
  { daysAgo: 0, amount: 34, merchant: 'ABC Medical Store', category: 'Medical', type: 'expense', method: 'UPI' },
  { daysAgo: 0, amount: 240, merchant: "McDonald's", category: 'Food', type: 'expense', method: 'Debit Card' },
  { daysAgo: 1, amount: 620, merchant: 'Amazon', category: 'Shopping', type: 'expense', method: 'Credit Card' },
  { daysAgo: 2, amount: 180, merchant: 'Uber', category: 'Travel', type: 'expense', method: 'UPI' },
  { daysAgo: 3, amount: 1450, merchant: 'DMart', category: 'Groceries', type: 'expense', method: 'UPI' },
  { daysAgo: 4, amount: 899, merchant: 'Netflix', category: 'Entertainment', type: 'expense', method: 'Credit Card' },
  { daysAgo: 5, amount: 66, merchant: 'ABC', category: null, type: 'expense', method: 'Unknown' }, // Unknown merchant on purpose
  { daysAgo: 6, amount: 1200, merchant: 'Airtel', category: 'Bills', type: 'expense', method: 'UPI' },
  { daysAgo: 8, amount: 350, merchant: 'Zomato', category: 'Food', type: 'expense', method: 'UPI' },
  { daysAgo: 10, amount: 5200, merchant: 'Reliance Trends', category: 'Shopping', type: 'expense', method: 'Credit Card' },
  { daysAgo: 12, amount: 120, merchant: 'XYZ', category: null, type: 'expense', method: 'Cash' }, // Unknown merchant on purpose
  { daysAgo: 14, amount: 450, merchant: 'PQR', category: null, type: 'expense', method: 'UPI' }, // Unknown merchant on purpose
  { daysAgo: 35, amount: 900, merchant: 'Uber', category: 'Travel', type: 'expense', method: 'UPI' },
  { daysAgo: 40, amount: 300, merchant: "McDonald's", category: 'Food', type: 'expense', method: 'UPI' },
  { daysAgo: 2, amount: 45000, merchant: 'Employer Salary', category: 'Income', type: 'income', method: 'Bank Transfer' },
];

async function loadDemoData() {
  const today = window.Utils.todayIso();
  let created = 0;

  for (const entry of DEMO_ENTRIES) {
    const date = window.Utils.addDays(today, -entry.daysAgo);
    const input = {
      amount: entry.amount,
      date,
      time: '12:00',
      merchant: entry.merchant,
      narration: `${entry.type === 'income' ? 'Income' : 'Payment'} at ${entry.merchant}`,
      paymentMethod: entry.method,
      transactionType: entry.type,
      source: 'demo',
    };
    if (entry.category) input.category = entry.category;

    const result = await window.Ledger.createTransaction(input, { isDemo: true, allowDuplicate: false });
    if (result.ok) created++;
  }

  return created;
}

async function clearDemoData() {
  return window.ExpenseDB.clearDemoTransactions();
}

window.DemoData = { loadDemoData, clearDemoData };
