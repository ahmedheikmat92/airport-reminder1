/**
 * Cloudflare Worker - مزامنة بيانات الرحلات
 * ------------------------------------------------
 * هذا الملف هو كل ما تحتاجه لإنشاء نقطة نهاية (endpoint) بسيطة على
 * Cloudflare تسمح لصفحة الرحلات بحفظ بياناتها تلقائيًا في السحابة
 * وجلبها من أي جهاز.
 *
 * === خطوات النشر ===
 * 1) افتح https://dash.cloudflare.com وسجّل دخول (أو أنشئ حساب مجاني).
 * 2) من القائمة الجانبية اختر: Workers & Pages -> Create -> Create Worker.
 *    اعطه اسمًا مثل: flights-sync
 * 3) بعد إنشائه اضغط "Edit code" واستبدل كل الكود الموجود بمحتوى هذا الملف بالكامل، ثم Deploy.
 * 4) أنشئ مساحة تخزين KV:
 *    Workers & Pages -> KV -> Create namespace -> اسمها مثلاً: FLIGHTS_KV
 * 5) اربط الـ KV بالـ Worker:
 *    ادخل صفحة الـ Worker -> Settings -> Variables -> KV Namespace Bindings
 *    -> Add binding: Variable name = FLIGHTS_KV  |  KV namespace = FLIGHTS_KV (الذي أنشأته)
 *    -> احفظ ثم أعد نشر الـ Worker (Deploy) إن طُلب منك ذلك.
 * 6) (اختياري لكن يُنصح به) عيّن كلمة سر بسيطة لحماية بياناتك:
 *    Settings -> Variables -> Environment Variables -> Add variable
 *    الاسم: SYNC_TOKEN   |  القيمة: اختر كلمة سر قوية خاصة بك -> Encrypt -> Save
 * 7) انسخ رابط الـ Worker (شكله تقريبًا: https://flights-sync.YOUR-NAME.workers.dev)
 *    والصقه داخل صفحة الرحلات، في نافذة "المزامنة التلقائية مع Cloudflare"
 *    (اضغط على السطر الصغير أسفل الساعة أعلى الصفحة لفتحها)، وضع نفس
 *    كلمة السر (SYNC_TOKEN) في حقل "رمز الدخول" إن كنت فعّلتها.
 *
 * === كيف يعمل ===
 * - GET  على الرابط  -> يرجع آخر نسخة محفوظة من الرحلات: {flights:[...], updatedAt:"..."}
 * - PUT  على الرابط  -> يحفظ نسخة جديدة (الصفحة ترسلها تلقائيًا بعد كل تعديل)
 * - إن كان SYNC_TOKEN معرّفًا، يجب إرسال الترويسة:
 *      Authorization: Bearer <SYNC_TOKEN>
 *   وإلا يُرفض الطلب برمز 401.
 */

const KV_KEY = 'flights-data';

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  };
}

function jsonResponse(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders() },
  });
}

function isAuthorized(request, env) {
  if (!env.SYNC_TOKEN) return true; // لم تُفعّل الحماية بكلمة سر
  const auth = request.headers.get('Authorization') || '';
  return auth === `Bearer ${env.SYNC_TOKEN}`;
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders() });
    }

    if (!isAuthorized(request, env)) {
      return jsonResponse({ error: 'غير مصرح - تحقق من رمز الدخول' }, 401);
    }

    if (request.method === 'GET') {
      const raw = await env.FLIGHTS_KV.get(KV_KEY);
      if (!raw) return jsonResponse({ flights: [], updatedAt: null });
      return jsonResponse(JSON.parse(raw));
    }

    if (request.method === 'PUT') {
      let body;
      try {
        body = await request.json();
      } catch (e) {
        return jsonResponse({ error: 'بيانات JSON غير صالحة' }, 400);
      }
      if (!body || !Array.isArray(body.flights)) {
        return jsonResponse({ error: 'الحقل flights مطلوب ويجب أن يكون قائمة' }, 400);
      }
      const payload = {
        flights: body.flights,
        updatedAt: body.updatedAt || new Date().toISOString(),
      };
      await env.FLIGHTS_KV.put(KV_KEY, JSON.stringify(payload));
      return jsonResponse({ ok: true, updatedAt: payload.updatedAt });
    }

    return jsonResponse({ error: 'طريقة غير مدعومة' }, 405);
  },
};
