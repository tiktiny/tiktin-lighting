# בדיקת חישובי תאורה – טיקטין

אפליקציה לבדיקת דוחות חישוב תאורה (פנים וחירום) מכל תוכנה – DIALux, Relux, AGi32 ועוד – מול טבלת הדרישות של המשרד.

- `index.html` – האפליקציה (GitHub Pages).
- `supabase/functions/lighting-extract` – פונקציית שרת שקוראת את הדוח בעזרת הבינה המלאכותית של המשרד. סודות: `ANTHROPIC_API_KEY`, `LIGHTING_CODE`.
