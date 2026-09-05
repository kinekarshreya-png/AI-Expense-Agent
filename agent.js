/**
 * agent.js — The "AI expense agent".
 *
 * IMPORTANT ARCHITECTURE NOTE (see README section "Exact financial-query
 * architecture"):
 *
 *   user question -> intent understanding -> structured filter
 *     -> IndexedDB -> exact matching transactions -> exact sum in JS
 *     -> plain-language formatting of that exact result
 *
 * The "understanding" step here is a deterministic rule/keyword parser, not
 * a call to a hosted language model — this is a static site with no backend
 * to hold a secret API key (see README "Security & Privacy"), and shipping
 * a key in frontend JS would expose it to anyone who opens dev tools. Every
 * example question in the spec is handled by this parser. The parser is
 * isolated in this one file specifically so a real LLM call can be dropped
 * in later (e.g. to turn free text into the same structured filter object)
 * without touching how filters are executed or how totals are calculated —
 * that boundary is exactly what keeps the model from ever inventing a
 * number: whatever produces `filter`, only queryLedger() computes totals.
 */

const MONTH_NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

function startOfWeek(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const day = date.getDay(); // 0 = Sunday
  date.setDate(date.getDate() - day);
  return window.Utils.isoFromDate(date);
}

function monthRange(year, monthIndex) {
  const start = new Date(year, monthIndex, 1);
  const end = new Date(year, monthIndex + 1, 0);
  return { start: window.Utils.isoFromDate(start), end: window.Utils.isoFromDate(end) };
}

/**
 * Parses a date range out of free text. Returns { start, end, label } in
 * ISO date strings (inclusive), or null if no date phrase was recognized
 * (meaning: don't filter by date).
 */
function parseDateRange(text) {
  const lower = text.toLowerCase();
  const today = window.Utils.todayIso();
  const now = new Date();

  if (/\byesterday\b/.test(lower)) {
    const y = window.Utils.addDays(today, -1);
    return { start: y, end: y, label: 'yesterday' };
  }

  if (/\btoday\b/.test(lower)) {
    return { start: today, end: today, label: 'today' };
  }

  if (/\bthis week\b/.test(lower)) {
    return { start: startOfWeek(today), end: today, label: 'this week' };
  }

  if (/\blast month\b|\bprevious month\b/.test(lower)) {
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const r = monthRange(d.getFullYear(), d.getMonth());
    return { start: r.start, end: r.end, label: 'last month' };
  }

  if (/\bthis month\b/.test(lower)) {
    const r = monthRange(now.getFullYear(), now.getMonth());
    return { start: r.start, end: r.end, label: 'this month' };
  }

  if (/\blast year\b/.test(lower)) {
    const y = now.getFullYear() - 1;
    return { start: `${y}-01-01`, end: `${y}-12-31`, label: 'last year' };
  }

  if (/\bthis year\b/.test(lower)) {
    const y = now.getFullYear();
    return { start: `${y}-01-01`, end: `${y}-12-31`, label: 'this year' };
  }

  // "between 1 September and 4 September" / "from September 1 to September 4"
  const betweenMatch = lower.match(/(?:between|from)\s+(.+?)\s+(?:and|to)\s+(.+?)(?:[.?!]|$)/);
  if (betweenMatch) {
    const d1 = parseSingleDate(betweenMatch[1], now.getFullYear());
    const d2 = parseSingleDate(betweenMatch[2], now.getFullYear());
    if (d1 && d2) {
      const [start, end] = d1 <= d2 ? [d1, d2] : [d2, d1];
      return { start, end, label: `${window.Utils.formatDateLabel(start)} – ${window.Utils.formatDateLabel(end)}` };
    }
  }

  // "during August" / "in August"
  const duringMatch = lower.match(/\b(?:during|in)\s+(january|february|march|april|may|june|july|august|september|october|november|december)\b/);
  if (duringMatch) {
    const monthIndex = MONTH_NAMES.indexOf(duringMatch[1]);
    const year = now.getFullYear();
    const r = monthRange(year, monthIndex);
    return { start: r.start, end: r.end, label: duringMatch[1] };
  }

  // "on 4 September" / "on September 4"
  const onMatch = lower.match(/\bon\s+(.+?)(?:[.?!]|$)/);
  if (onMatch) {
    const d = parseSingleDate(onMatch[1], now.getFullYear());
    if (d) return { start: d, end: d, label: window.Utils.formatDateLabel(d) };
  }

  return null;
}

function parseSingleDate(fragment, defaultYear) {
  const text = fragment.trim();
  // "4 September" or "4 September 2026"
  let match = text.match(/(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december)\s*(\d{4})?/i);
  if (match) {
    const day = parseInt(match[1], 10);
    const monthIndex = MONTH_NAMES.indexOf(match[2].toLowerCase());
    const year = match[3] ? parseInt(match[3], 10) : defaultYear;
    if (monthIndex >= 0) {
      return window.Utils.isoFromDate(new Date(year, monthIndex, day));
    }
  }
  // "September 4" or "September 4 2026"
  match = text.match(/(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})(?:st|nd|rd|th)?\s*,?\s*(\d{4})?/i);
  if (match) {
    const monthIndex = MONTH_NAMES.indexOf(match[1].toLowerCase());
    const day = parseInt(match[2], 10);
    const year = match[3] ? parseInt(match[3], 10) : defaultYear;
    if (monthIndex >= 0) {
      return window.Utils.isoFromDate(new Date(year, monthIndex, day));
    }
  }
  // numeric dd/mm/yyyy
  match = text.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (match) {
    const day = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    let year = parseInt(match[3], 10);
    if (year < 100) year += 2000;
    return window.Utils.isoFromDate(new Date(year, month, day));
  }
  return null;
}

function parseCategory(text, knownCategories) {
  const lower = text.toLowerCase();
  for (const category of knownCategories) {
    if (lower.includes(category.toLowerCase())) return category;
  }
  return null;
}

function parseMerchant(text) {
  const match = text.match(/\bat\s+([A-Za-z0-9&.'\-\s]+?)(?:[\?\.]|$| this| last| today| yesterday)/i);
  return match ? match[1].trim() : null;
}

function parseAmountFilter(text) {
  const lower = text.toLowerCase();
  let match = lower.match(/(?:above|over|more than|greater than)\s*(?:rs\.?|₹)?\s*([\d,]+)/);
  if (match) return { op: 'gt', value: parseFloat(match[1].replace(/,/g, '')) };
  match = lower.match(/(?:below|under|less than)\s*(?:rs\.?|₹)?\s*([\d,]+)/);
  if (match) return { op: 'lt', value: parseFloat(match[1].replace(/,/g, '')) };
  return null;
}

function detectIntent(text) {
  const lower = text.toLowerCase();
  if (/increased the most|biggest increase|which category increased/.test(lower)) return 'compare_categories';
  if (/spent the most|highest spend|top category/.test(lower)) return 'top_category';
  if (/\bledger\b|\bshow\b|\blist\b/.test(lower) && !/how much/.test(lower)) return 'list';
  if (/how much/.test(lower)) return 'sum';
  return 'list';
}

/**
 * Parses free text into a structured filter. This is the ONLY place that
 * interprets the user's words — everything downstream operates on plain
 * filter fields.
 */
async function parseQuery(text) {
  const categories = await window.ExpenseDB.getAllCategories();
  const intent = detectIntent(text);
  const dateRange = parseDateRange(text);
  const category = parseCategory(text, categories);
  const merchant = parseMerchant(text);
  const amountFilter = parseAmountFilter(text);

  return { intent, dateRange, category, merchant, amountFilter, rawText: text };
}

function applyFilter(transactions, filter) {
  return transactions.filter((t) => {
    if (t.transactionType === 'refund') return false; // refunds handled separately
    if (filter.dateRange && (t.date < filter.dateRange.start || t.date > filter.dateRange.end)) return false;
    if (filter.category && t.category.toLowerCase() !== filter.category.toLowerCase()) return false;
    if (filter.merchant && !t.merchant.toLowerCase().includes(filter.merchant.toLowerCase())) return false;
    if (filter.amountFilter) {
      if (filter.amountFilter.op === 'gt' && !(t.amount > filter.amountFilter.value)) return false;
      if (filter.amountFilter.op === 'lt' && !(t.amount < filter.amountFilter.value)) return false;
    }
    return true;
  });
}

function sum(transactions) {
  return transactions.reduce((total, t) => total + (t.transactionType === 'income' ? 0 : t.amount), 0);
}

/**
 * The main entry point. Runs the whole pipeline and returns a fully
 * formed, traceable answer: { text, total, matches, filter }.
 * `matches` is always the exact list of transactions behind `total` — this
 * is what powers the "Show proof" / supporting-transactions view.
 */
async function ask(questionText) {
  const filter = await parseQuery(questionText);
  const allTransactions = await window.ExpenseDB.getAllTransactions();
  const matches = applyFilter(allTransactions, filter).filter((t) => t.transactionType === 'expense');
  const total = sum(matches);

  let answerText;

  if (filter.intent === 'top_category') {
    const byCategory = groupSum(matches.length ? matches : applyFilter(allTransactions, { dateRange: filter.dateRange }).filter((t) => t.transactionType === 'expense'));
    const top = Object.entries(byCategory).sort((a, b) => b[1] - a[1])[0];
    if (top) {
      answerText = `Your top spending category${filter.dateRange ? ' ' + filter.dateRange.label : ''} was ${top[0]} at ${window.Utils.formatCurrency(top[1])}.`;
    } else {
      answerText = 'I could not find any expenses for that period.';
    }
    return { text: answerText, total: top ? top[1] : 0, matches: matches.filter((t) => top && t.category === top[0]), filter };
  }

  if (filter.intent === 'compare_categories') {
    const thisMonth = monthRange(new Date().getFullYear(), new Date().getMonth());
    const lastMonthDate = new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1);
    const lastMonth = monthRange(lastMonthDate.getFullYear(), lastMonthDate.getMonth());

    const thisMonthTx = allTransactions.filter((t) => t.transactionType === 'expense' && t.date >= thisMonth.start && t.date <= thisMonth.end);
    const lastMonthTx = allTransactions.filter((t) => t.transactionType === 'expense' && t.date >= lastMonth.start && t.date <= lastMonth.end);

    const thisMonthByCategory = groupSum(thisMonthTx);
    const lastMonthByCategory = groupSum(lastMonthTx);

    let biggestCategory = null;
    let biggestIncrease = -Infinity;
    const allCategories = new Set([...Object.keys(thisMonthByCategory), ...Object.keys(lastMonthByCategory)]);
    for (const cat of allCategories) {
      const increase = (thisMonthByCategory[cat] || 0) - (lastMonthByCategory[cat] || 0);
      if (increase > biggestIncrease) {
        biggestIncrease = increase;
        biggestCategory = cat;
      }
    }

    if (biggestCategory && biggestIncrease > 0) {
      answerText = `${biggestCategory} increased the most: ${window.Utils.formatCurrency(thisMonthByCategory[biggestCategory] || 0)} this month vs ${window.Utils.formatCurrency(lastMonthByCategory[biggestCategory] || 0)} last month (up ${window.Utils.formatCurrency(biggestIncrease)}).`;
    } else {
      answerText = 'No category increased compared with last month.';
    }
    return { text: answerText, total: biggestIncrease > 0 ? biggestIncrease : 0, matches: thisMonthTx.filter((t) => t.category === biggestCategory), filter };
  }

  if (filter.intent === 'sum') {
    const scope = describeScope(filter);
    if (matches.length === 0) {
      answerText = `I couldn't find any matching expenses${scope}.`;
    } else {
      answerText = `You spent ${window.Utils.formatCurrency(total)}${scope}.`;
    }
    return { text: answerText, total, matches, filter };
  }

  // 'list' intent — describe the ledger slice returned.
  const scope = describeScope(filter);
  if (matches.length === 0) {
    answerText = `No transactions found${scope}.`;
  } else {
    answerText = `Found ${matches.length} transaction${matches.length === 1 ? '' : 's'}${scope}, totaling ${window.Utils.formatCurrency(total)}.`;
  }
  return { text: answerText, total, matches, filter };
}

function groupSum(transactions) {
  const map = {};
  for (const t of transactions) {
    map[t.category] = (map[t.category] || 0) + t.amount;
  }
  return map;
}

function describeScope(filter) {
  const parts = [];
  if (filter.category) parts.push(`on ${filter.category}`);
  if (filter.merchant) parts.push(`at ${filter.merchant}`);
  if (filter.dateRange) parts.push(filter.dateRange.label);
  if (filter.amountFilter) parts.push(`${filter.amountFilter.op === 'gt' ? 'above' : 'below'} ${window.Utils.formatCurrency(filter.amountFilter.value)}`);
  return parts.length ? ' ' + parts.join(' ') : '';
}

window.Agent = { ask, parseQuery, applyFilter, sum };
