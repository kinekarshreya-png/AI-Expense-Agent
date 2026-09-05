/**
 * parser.js — Turns a raw bank/payment SMS string into structured fields.
 *
 * This simulates the future Android SMS pipeline. On the web MVP the user
 * pastes SMS text into a box; on Android the same functions would run
 * against SMS captured by a native listener. Nothing here assumes a single
 * SMS format — patterns are tried in order and the first confident match
 * wins, so more formats can be added without touching the rest of the app.
 */

const AMOUNT_PATTERNS = [
  /(?:rs\.?|inr|₹)\s*([\d,]+(?:\.\d{1,2})?)/i,
];

const DATE_PATTERNS = [
  // 04/09/26 or 04-09-2026
  { regex: /\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b/, order: 'dmy' },
  // 04-Sep-2026 or 4 Sep 2026
  { regex: /\b(\d{1,2})[\s\-](Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*[\s\-](\d{2,4})\b/i, order: 'dMy' },
];

const TIME_PATTERN = /\b(\d{1,2}):(\d{2})\s*(am|pm|AM|PM)?\b/;

const MONTHS = {
  jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06',
  jul: '07', aug: '08', sep: '09', oct: '10', nov: '11', dec: '12',
};

function pad(n) {
  return String(n).padStart(2, '0');
}

function normalizeYear(y) {
  if (y.length === 2) {
    const num = parseInt(y, 10);
    return num < 70 ? '20' + y : '19' + y;
  }
  return y;
}

function extractAmount(text) {
  for (const pattern of AMOUNT_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      const value = parseFloat(match[1].replace(/,/g, ''));
      if (!isNaN(value) && value > 0) return value;
    }
  }
  return null;
}

function extractDate(text) {
  for (const def of DATE_PATTERNS) {
    const match = text.match(def.regex);
    if (!match) continue;

    if (def.order === 'dmy') {
      const day = pad(match[1]);
      const month = pad(match[2]);
      const year = normalizeYear(match[3]);
      // Sanity check: month must be 1-12, day 1-31.
      if (parseInt(month, 10) >= 1 && parseInt(month, 10) <= 12 && parseInt(day, 10) >= 1 && parseInt(day, 10) <= 31) {
        return `${year}-${month}-${day}`;
      }
    }

    if (def.order === 'dMy') {
      const day = pad(match[1]);
      const monthKey = match[2].toLowerCase().slice(0, 3);
      const month = MONTHS[monthKey];
      const year = normalizeYear(match[3]);
      if (month) return `${year}-${month}-${day}`;
    }
  }
  return null;
}

function extractTime(text) {
  const match = text.match(TIME_PATTERN);
  if (!match) return null;
  let hour = parseInt(match[1], 10);
  const minute = pad(match[2]);
  const meridiem = (match[3] || '').toLowerCase();
  if (meridiem === 'pm' && hour < 12) hour += 12;
  if (meridiem === 'am' && hour === 12) hour = 0;
  return `${pad(hour)}:${minute}`;
}

function extractTransactionType(text) {
  const lower = text.toLowerCase();
  if (/\b(debited|spent|purchase|paid|withdrawn|debit)\b/.test(lower)) return 'expense';
  if (/\b(credited|received|refund|deposited|credit)\b/.test(lower)) return 'income';
  return null;
}

function extractMerchant(text) {
  // Common pattern: "at <Merchant> on <date>" or "at <Merchant>." or "to <Merchant> on"
  let match = text.match(/\bat\s+([A-Za-z0-9&.'\-\s]+?)\s+on\s+\d/i);
  if (match) return cleanMerchant(match[1]);

  match = text.match(/\bto\s+([A-Za-z0-9&.'\-\s]+?)\s+on\s+\d/i);
  if (match) return cleanMerchant(match[1]);

  match = text.match(/\bat\s+([A-Za-z0-9&.'\-\s]+?)[\.\,]/i);
  if (match) return cleanMerchant(match[1]);

  match = text.match(/\bVPA\s+([A-Za-z0-9@.\-]+)/i);
  if (match) return cleanMerchant(match[1]);

  return null;
}

function cleanMerchant(raw) {
  return raw.replace(/\s+/g, ' ').trim();
}

function extractPaymentMethod(text) {
  const lower = text.toLowerCase();
  if (/\bupi\b/.test(lower)) return 'UPI';
  if (/credit card|cc\b/.test(lower)) return 'Credit Card';
  if (/debit card/.test(lower)) return 'Debit Card';
  if (/neft|imps|rtgs|bank transfer/.test(lower)) return 'Bank Transfer';
  if (/\bcash\b/.test(lower)) return 'Cash';
  return 'Unknown'; // Never guess — only assign when the SMS gives real evidence.
}

function extractReference(text) {
  const match = text.match(/\b(?:ref|reference|txn|utr)[\s.:#]*([A-Za-z0-9]{4,})/i);
  return match ? match[1] : null;
}

/**
 * Parses a raw SMS string. Returns a result object describing what was
 * found and what is missing, plus a confidence score. It never invents a
 * field it can't support with evidence from the text.
 */
function parseSms(rawText) {
  const text = (rawText || '').trim();
  if (!text) {
    return { ok: false, error: 'Empty message.' };
  }

  const amount = extractAmount(text);
  const date = extractDate(text);
  const time = extractTime(text);
  const transactionType = extractTransactionType(text);
  const merchant = extractMerchant(text);
  const paymentMethod = extractPaymentMethod(text);
  const reference = extractReference(text);

  const missing = [];
  if (amount === null) missing.push('amount');
  if (!date) missing.push('date');
  if (!transactionType) missing.push('transaction type (debit/credit)');

  // Amount and a clear debit/credit signal are the minimum needed to create
  // a transaction at all; everything else can be filled in or corrected by
  // the user.
  const ok = amount !== null && transactionType !== null;

  let confidence = 0;
  if (amount !== null) confidence += 0.35;
  if (date) confidence += 0.2;
  if (time) confidence += 0.1;
  if (transactionType) confidence += 0.2;
  if (merchant) confidence += 0.15;

  return {
    ok,
    missing,
    confidence: Math.round(confidence * 100) / 100,
    fields: {
      amount,
      date: date || todayIso(),
      time: time || '00:00',
      merchant: merchant || 'Unknown Merchant',
      transactionType: transactionType || 'expense',
      paymentMethod,
      reference,
    },
    rawText: text,
  };
}

function todayIso() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

window.SmsParser = { parseSms };
