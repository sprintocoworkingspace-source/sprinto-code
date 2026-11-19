/**
 * كود جوجل أبس سكريبت - نسخة SprintO المؤمّنة
 *
 * خطوة مهمة جداً للأمان:
 * من قائمة Project Settings -> Script Properties في Google Apps Script
 * أضف خاصية جديدة:
 *   Property: API_SECRET_TOKEN
 *   Value:    (نفس الكلمة السرية القوية الموجودة في Vercel Environment Variables)
 */

function sanitizeCell(value) {
  if (value === null || value === undefined) return "";
  var str = String(value).trim();
  // منع هجمات Formula Injection في Google Sheets
  if (/^[=+\-@\t\r]/.test(str)) {
    return "'" + str;
  }
  return str;
}

function normalizeDigits(str) {
  if (!str) return "";
  return String(str)
    .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
    .replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); });
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    return jsonResponse({ success: false, message: "Server busy, please retry." });
  }

  try {
    // 1. قراءة البيانات (JSON من السيرفر الوسيط أو parameter كاحتياط)
    var p = {};
    if (e && e.postData && e.postData.contents) {
      try {
        p = JSON.parse(e.postData.contents);
      } catch (parseErr) {
        p = e.parameter || {};
      }
    } else if (e && e.parameter) {
      p = e.parameter;
    }

    // 2. التحقق من المفتاح السري (API_SECRET_TOKEN)
    var expectedSecret = PropertiesService.getScriptProperties().getProperty("API_SECRET_TOKEN");
    if (!expectedSecret || !p.secret || p.secret !== expectedSecret) {
      return jsonResponse({ success: false, message: "Unauthorized" });
    }

    // 3. منع التكرار باستخدام submissionId + CacheService
    var submissionId = String(p.submissionId || "").trim();
    if (submissionId) {
      var cache = CacheService.getScriptCache();
      var cacheKey = "sub_" + submissionId;
      if (cache.get(cacheKey)) {
        return jsonResponse({ success: true, duplicate: true, message: "Already recorded" });
      }
      // حفظ المعرف لمدة 10 دقائق لمنع أي تكرار
      cache.put(cacheKey, "1", 600);
    }

    // 4. التحقق من صحة الاسم العربي والإنجليزي ورقم التليفون (11 رقم بالضبط)
    var nameArabic = String(p.nameArabic || "").trim();
    if (!/^[\u0621-\u064A\u0671-\u06D3\s]+$/.test(nameArabic) || nameArabic.replace(/\s/g, "").length < 2) {
      return jsonResponse({ success: false, message: "Invalid Arabic name" });
    }

    var nameEnglish = String(p.nameEnglish || "").trim();
    if (!/^[A-Za-z][A-Za-z\s'-]*$/.test(nameEnglish) || nameEnglish.replace(/[^A-Za-z]/g, "").length < 2) {
      return jsonResponse({ success: false, message: "Invalid English name" });
    }

    var cleanPhoneDigits = normalizeDigits(p.phonePrimary || "").replace(/\D/g, "");
    if (cleanPhoneDigits.length !== 11) {
      return jsonResponse({ success: false, message: "Phone number must be 11 digits" });
    }

    // إعادة توليد كود العميل على السيرفر لضمان عدم وجود أخطاء (حرفين إنجليزي + داش + 4 أرقام)
    var words = nameEnglish.replace(/[^A-Za-z\s]/g, " ").trim().split(/\s+/).filter(Boolean);
    var firstChar = (words[0] ? words[0].charAt(0) : "X").toUpperCase();
    var secondChar = (words.length > 1 ? words[1].charAt(0) : (words[0] && words[0].length > 1 ? words[0].charAt(1) : "Y")).toUpperCase();
    var customerCode = firstChar + secondChar + "-" + cleanPhoneDigits.slice(-4);

    // 5. الكتابة في Google Sheet
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheets()[0];

    var headers = [
      "التاريخ والوقت",
      "كود العميل",
      "الاسم بالعربي",
      "الاسم بالإنجليزي",
      "رقم التليفون الأساسي",
      "رقم التليفون الاحتياطي",
      "نوع العضوية",
      "الجنس",
      "العنوان",
      "البريد الإلكتروني",
      "تفاصيل إضافية"
    ];

    if (sheet.getLastRow() === 0) {
      sheet.appendRow(headers);
      sheet.getRange(1, 1, 1, headers.length)
        .setFontWeight("bold")
        .setBackground("#7b3291")
        .setFontColor("white")
        .setHorizontalAlignment("center");
    }

    var phonePrimaryFormatted = "'" + normalizeDigits(p.phonePrimary || "").trim();
    var phoneSecondaryRaw = normalizeDigits(p.phoneSecondary || "").trim();
    var phoneSecondaryFormatted = phoneSecondaryRaw ? ("'" + phoneSecondaryRaw) : "---";

    var extraInfo = p.dynamicInfo || "";
    if (!extraInfo) {
      if (p.role === "مدرب" || p.role === "Trainer") extraInfo = p.trainingType || "---";
      else if (p.role === "شركة" || p.role === "Company") extraInfo = (p.companyName || "") + (p.companyField ? " - " + p.companyField : "");
      else extraInfo = "---";
    }

    var newRow = [
      sanitizeCell(p.timestamp || new Date().toISOString()),
      customerCode,
      sanitizeCell(p.nameArabic),
      sanitizeCell(nameEnglish.toUpperCase()),
      phonePrimaryFormatted,
      phoneSecondaryFormatted,
      sanitizeCell(p.role),
      sanitizeCell(p.gender || "---"),
      sanitizeCell(p.address || "---"),
      sanitizeCell(p.email || "لا يوجد"),
      sanitizeCell(extraInfo)
    ];

    sheet.appendRow(newRow);

    var lastRow = sheet.getLastRow();
    sheet.getRange(lastRow, 1, 1, headers.length).setHorizontalAlignment("center");

    return jsonResponse({ success: true, customerCode: customerCode });

  } catch (error) {
    return jsonResponse({ success: false, message: "Internal error" });
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  return ContentService.createTextOutput("OK").setMimeType(ContentService.MimeType.TEXT);
}
