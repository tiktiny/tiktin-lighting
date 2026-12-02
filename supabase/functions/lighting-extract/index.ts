// פונקציית שרת: קריאת דוח חישוב תאורה (PDF) בעזרת קלוד והחזרת נתוני החללים כ-JSON.
// המפתח לקלוד שמור בהגדרות הסודיות של Supabase (ANTHROPIC_API_KEY) ולא מגיע לדפדפן.
// הגנה: קוד משרדי (LIGHTING_CODE) שנשלח בכותרת x-office-code.
import Anthropic from "npm:@anthropic-ai/sdk";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-office-code, apikey, authorization",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SPACE_TYPES = [
  "parking", "ramp_entry", "ramp", "entrance_lobby", "lift_lobby", "floor_lobby",
  "corridor", "stairs", "office", "meeting", "technical", "toilets", "refuse",
  "storage", "other",
];

const num = { type: ["number", "null"] };
const str = { type: ["string", "null"] };

// מבנה התשובה – כל השדות חובה, ערך חסר = null
const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["software", "project", "luminaire_catalog", "spaces"],
  properties: {
    software: str,
    project: str,
    luminaire_catalog: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["model", "code", "lumens", "watts", "cri", "page"],
        properties: { model: { type: "string" }, code: str, lumens: num, watts: num, cri: num, page: num },
      },
    },
    spaces: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "page", "kind", "space_type", "luminaires", "avg", "min", "max", "min_avg", "min_max", "ugr", "area", "note"],
        properties: {
          name: { type: "string" },
          page: num,
          kind: { type: "string", enum: ["normal", "emergency"] },
          space_type: { type: "string", enum: SPACE_TYPES },
          luminaires: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["model", "code", "qty", "lumens"],
              properties: { model: { type: "string" }, code: str, qty: num, lumens: num },
            },
          },
          avg: num, min: num, max: num, min_avg: num, min_max: num, ugr: num, area: num,
          note: str,
        },
      },
    },
  },
};

const PROMPT = `לפניך עמודים מתוך דוח חישוב תאורה (DIALux, Relux, AGi32, Calculux, LiteStar או כל תוכנה אחרת).
המשימה: לחלץ את תוצאות החישוב של כל חלל / אזור חישוב, בדיוק כפי שמופיעות בדוח – לא לחשב ולא להמציא.

הנחיות:
- software: שם התוכנה שהפיקה את הדוח (לפי לוגו, כותרות או מבנה הטבלאות). project: שם הפרויקט.
- spaces: שורה לכל אזור חישוב (Calculation Summary, Calculation surfaces, Room summary, "רמת הארה ממוצעת" וכו').
  * name: שם החלל כפי שכתוב. אם הטקסט העברי הפוך (למשל "אשפה חדר" במקום "חדר אשפה") – לכתוב אותו בסדר הנכון.
  * kind: "emergency" אם הדוח או העמוד הוא חישוב תאורת חירום (כותרת "חירום", Emergency, ערכים נמוכים מאוד של 1–30 לוקס עם גופי חירום כמו 2X3W), אחרת "normal".
  * space_type: הסיווג הקרוב ביותר: parking=חניון / מקומות חניה / נתיבי נסיעה / מסעה; ramp_entry=כניסה לחניון / אזור הכניסה המקורה בסוף הרמפה; ramp=רמפה פתוחה; entrance_lobby=לובי כניסה / לובי קרקע; lift_lobby=לובי מעליות; floor_lobby=לובי קומתי; corridor=פרוזדור / מסדרון; stairs=מדרגות / חדר מדרגות / פודסט; office=משרד; meeting=חדר ישיבות; technical=חדר חשמל / תקשורת / משאבות / חדר טכני; toilets=שירותים; refuse=חדר אשפה; storage=מחסן; other=כל השאר (למשל חדר אופניים).
  * avg / min / max: רמת הארה ממוצעת, מינימלית ומרבית בלוקס. min_avg: אחידות Uo (Emin/Eavg). min_max: יחס Emin/Emax. ugr: סינוור אם מופיע. area: שטח במ"ר אם מופיע.
  * luminaires: גופי התאורה ששייכים לחישוב של החלל (דגם, מק"ט, כמות, שטף אור בלומן לגוף). אם טבלת הגופים משותפת לכמה חללים ולא ברור מה שייך לאיזה – לרשום את כל הגופים של אותו פרויקט חישוב.
  * page: מספר העמוד בתוך העמודים שנשלחו (1 = העמוד הראשון שנשלח).
  * note: הערה קצרה בעברית אם משהו לא ברור (למשל ערך שלא נמצא), אחרת null.
- אותו חלל שמופיע גם בטבלת סיכום וגם בעמוד מפורט – לרשום פעם אחת.
- luminaire_catalog: כל דגם גוף תאורה שמופיע בדוח עם נתוניו (שטף אור בלומן, הספק, CRI) – מטבלאות נתונים טכניים, Luminaire Schedule או דפי יצרן.
- ערך שלא מופיע – null. לא לנחש מספרים.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const reply = (status: number, body: unknown) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

  if (req.method !== "POST") return reply(405, { error: "שיטה לא נתמכת" });
  const code = Deno.env.get("LIGHTING_CODE");
  if (!code || req.headers.get("x-office-code") !== code) return reply(401, { error: "קוד משרדי שגוי" });

  let body: { pdf?: string; first_page?: number };
  try { body = await req.json(); } catch { return reply(400, { error: "בקשה לא תקינה" }); }
  if (!body.pdf || typeof body.pdf !== "string") return reply(400, { error: "חסר קובץ" });
  if (body.pdf.length > 30_000_000) return reply(413, { error: "החלק גדול מדי" });

  const client = new Anthropic({ apiKey: Deno.env.get("ANTHROPIC_API_KEY") });
  try {
    const stream = client.beta.messages.stream({
      model: "claude-opus-5-5",
      max_tokens: 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{
        role: "user",
        content: [
          { type: "document", source: { type: "base64", media_type: "application/pdf", data: body.pdf } },
          { type: "text", text: PROMPT },
        ],
      }],
    } as any);
    const msg: any = await stream.finalMessage();
    if (msg.stop_reason === "refusal") return reply(422, { error: "הבינה המלאכותית סירבה לקרוא את החלק הזה" });
    if (msg.stop_reason === "max_tokens") return reply(422, { error: "התשובה נקטעה – חלק ארוך מדי" });
    const text = (msg.content || []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    const data = JSON.parse(text);
    // מספרי העמודים יחסיים לחלק – מתרגמים לעמוד בקובץ המקורי
    const off = (body.first_page || 1) - 1;
    for (const s of data.spaces || []) if (typeof s.page === "number") s.page += off;
    for (const l of data.luminaire_catalog || []) if (typeof l.page === "number") l.page += off;
    return reply(200, { ...data, usage: msg.usage ? { in: msg.usage.input_tokens, out: msg.usage.output_tokens } : null });
  } catch (e) {
    const status = (e as any)?.status;
    if (status === 429) return reply(429, { error: "עומס – לנסות שוב בעוד דקה" });
    return reply(502, { error: "קריאת הדוח נכשלה", detail: String((e as any)?.message || e).slice(0, 300) });
  }
});
