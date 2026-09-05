/**
 * categorization.js — Decides a transaction's category.
 *
 * Order of evidence (strongest first):
 *   1. Known merchant mapping the user has confirmed (merchant memory)
 *   2. Keyword/rule matching against a starter list of well-known merchants
 *   3. If neither applies, the transaction is marked "needs_review" and
 *      surfaces in the Unknown Transaction Queue — the app NEVER invents
 *      a category from weak evidence.
 *
 * A future AI classification step could be inserted between steps 2 and 3,
 * but it would still have to return a confidence score and low-confidence
 * results would still fall through to needs_review.
 */

// Starter keyword rules: substrings (lowercase) -> category.
// This is intentionally small and editable — real classification strength
// comes from merchant memory the user builds up over time.
const KEYWORD_RULES = [
  { keywords: ['mcdonald', 'zomato', 'swiggy', 'kfc', 'domino', 'restaurant', 'cafe', 'starbucks', 'burger'], category: 'Food' },
  { keywords: ['medical', 'pharmacy', 'chemist', 'hospital', 'clinic', 'diagnostic', 'apollo', 'medplus'], category: 'Medical' },
  { keywords: ['uber', 'ola', 'rapido', 'irctc', 'indigo', 'redbus', 'metro', 'petrol', 'fuel'], category: 'Travel' },
  { keywords: ['amazon', 'flipkart', 'myntra', 'ajio', 'shopping mall', 'reliance trends'], category: 'Shopping' },
  { keywords: ['electricity', 'water bill', 'broadband', 'airtel', 'jio', 'vodafone', 'gas bill', 'dth'], category: 'Bills' },
  { keywords: ['school', 'college', 'tuition', 'university', 'course fee', 'udemy', 'coursera'], category: 'Education' },
  { keywords: ['netflix', 'prime video', 'hotstar', 'spotify', 'movie', 'cinema', 'bookmyshow'], category: 'Entertainment' },
  { keywords: ['grocery', 'supermarket', 'bigbasket', 'dmart', 'grofers', 'blinkit', 'zepto'], category: 'Groceries' },
  { keywords: ['salon', 'spa', 'gym', 'fitness'], category: 'Personal' },
  { keywords: ['rent', 'maintenance', 'furniture', 'hardware', 'plumber', 'electrician'], category: 'Household' },
];

const SEED_MERCHANT_MAP = {
  'mcdonalds': 'Food',
  'zomato': 'Food',
  'swiggy': 'Food',
  'abc medical store': 'Medical',
  'uber': 'Travel',
  'amazon': 'Shopping',
};

async function seedMerchantMemoryIfEmpty() {
  const existing = await window.ExpenseDB.getAllMerchantMemory();
  if (existing.length > 0) return;
  for (const [normalized, category] of Object.entries(SEED_MERCHANT_MAP)) {
    await window.ExpenseDB.setMerchantMemory(normalized, category);
  }
}

/**
 * Returns { category, confidence, source } where source is one of:
 * 'merchant_memory' | 'keyword_rule' | 'needs_review'
 */
async function categorize(merchant, narration) {
  const normalized = window.Utils.normalizeMerchant(merchant);

  if (normalized) {
    const memory = await window.ExpenseDB.getMerchantMemory(normalized);
    if (memory && memory.category) {
      return { category: memory.category, confidence: 0.95, source: 'merchant_memory' };
    }
  }

  const haystack = `${merchant || ''} ${narration || ''}`.toLowerCase();
  for (const rule of KEYWORD_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      return { category: rule.category, confidence: 0.7, source: 'keyword_rule' };
    }
  }

  return { category: 'Uncategorized', confidence: 0, source: 'needs_review' };
}

window.Categorization = { categorize, seedMerchantMemoryIfEmpty };
