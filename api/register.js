// Vercel Serverless Function - Secure Proxy to Google Apps Script
// Keeps GOOGLE_SCRIPT_URL and API_SECRET_TOKEN 100% hidden on the server

const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW_MS = 60 * 1000; // 1 minute
const MAX_REQUESTS_PER_WINDOW = 10;

function normalizeDigits(str) {
  if (!str) return '';
  return String(str)
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x06F0));
}

function isRateLimited(ip) {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now - entry.windowStart > RATE_LIMIT_WINDOW_MS) {
    rateLimitMap.set(ip, { count: 1, windowStart: now });
    return false;
  }
  entry.count += 1;
  return entry.count > MAX_REQUESTS_PER_WINDOW;
}

export default async function handler(req, res) {
  // Security Headers
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method Not Allowed' });
  }

  // Optional Origin Check if ALLOWED_ORIGIN is configured
  const allowedOrigin = process.env.ALLOWED_ORIGIN;
  const origin = req.headers.origin || '';
  if (allowedOrigin && origin && origin !== allowedOrigin) {
    return res.status(403).json({ success: false, message: 'Forbidden Origin' });
  }

  // Basic IP Rate Limiting
  const clientIp = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || 'unknown';
  if (isRateLimited(clientIp)) {
    return res.status(429).json({ success: false, message: 'تم إرسال طلبات كثيرة، يرجى الانتظار دقيقة والمحاولة مرة أخرى.' });
  }

  const googleScriptUrl = process.env.GOOGLE_SCRIPT_URL;
  const apiSecretToken = process.env.API_SECRET_TOKEN;

  if (!googleScriptUrl || !apiSecretToken) {
    console.error('Missing GOOGLE_SCRIPT_URL or API_SECRET_TOKEN environment variables');
    return res.status(500).json({ success: false, message: 'إعدادات الخادم غير مكتملة.' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : (req.body || {});

    const nameEnglish = String(body.nameEnglish || '').trim();
    const nameArabic = String(body.nameArabic || '').trim();
    const phoneRaw = String(body.phonePrimary || '').trim();
    const role = String(body.role || '').trim();
    const submissionId = String(body.submissionId || '').trim();

    // Validate Arabic Name (Arabic letters and spaces only, at least 2 letters)
    if (!/^[\u0621-\u064A\u0671-\u06D3\s]+$/.test(nameArabic) || nameArabic.replace(/\s/g, '').length < 2) {
      return res.status(400).json({
        success: false,
        message: 'أرجو إدخال الاسم باللغة العربية فقط.'
      });
    }

    // Validate English Name (English letters, spaces, hyphens, apostrophes only, at least 2 letters)
    if (!/^[A-Za-z][A-Za-z\s'-]*$/.test(nameEnglish) || nameEnglish.replace(/[^A-Za-z]/g, '').length < 2) {
      return res.status(400).json({
        success: false,
        message: 'أرجو إدخال الاسم باللغة الإنجليزية فقط.'
      });
    }

    // Normalize & validate phone number (must be EXACTLY 11 digits)
    const cleanPhoneDigits = normalizeDigits(phoneRaw).replace(/\D/g, '');
    if (cleanPhoneDigits.length !== 11) {
      return res.status(400).json({
        success: false,
        message: 'يرجى إدخال رقم تليفون صحيح مكون من 11 رقم بالضبط.'
      });
    }

    if (!nameArabic || !role || !submissionId) {
      return res.status(400).json({
        success: false,
        message: 'يرجى استكمال جميع البيانات المطلوبة.'
      });
    }

    // Re-generate customerCode server-side to guarantee integrity (always 2 English letters + '-' + 4 digits)
    const words = nameEnglish.replace(/[^A-Za-z\s]/g, ' ').trim().split(/\s+/).filter(Boolean);
    const firstChar = (words[0]?.[0] || 'X').toUpperCase();
    const secondChar = (words.length > 1 ? words[1][0] : (words[0]?.[1] || 'Y')).toUpperCase();
    const lastFour = cleanPhoneDigits.slice(-4);
    const customerCode = `${firstChar}${secondChar}-${lastFour}`;

    const payload = {
      ...body,
      nameEnglish: nameEnglish.toUpperCase(),
      phonePrimary: normalizeDigits(phoneRaw).trim(),
      phoneSecondary: normalizeDigits(String(body.phoneSecondary || '')).trim(),
      customerCode,
      timestamp: body.timestamp || new Date().toISOString(),
      secret: apiSecretToken
    };

    const gsResponse = await fetch(googleScriptUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      redirect: 'follow'
    });

    const gsText = await gsResponse.text();
    let gsJson;
    try {
      gsJson = JSON.parse(gsText);
    } catch {
      gsJson = { success: gsResponse.ok && gsText.includes('Success'), message: gsText };
    }

    if (!gsResponse.ok || !gsJson.success) {
      return res.status(502).json({
        success: false,
        message: gsJson.message || 'حدث خطأ أثناء حفظ البيانات، يرجى المحاولة مرة أخرى.'
      });
    }

    return res.status(200).json({
      success: true,
      customerCode,
      duplicate: Boolean(gsJson.duplicate)
    });
  } catch (err) {
    console.error('Proxy error:', err);
    return res.status(500).json({
      success: false,
      message: 'تعذر الاتصال بالخادم، يرجى المحاولة لاحقاً.'
    });
  }
}
