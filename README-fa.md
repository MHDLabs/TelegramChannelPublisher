# Telegram Channel Publisher

ربات چندکاربره انتشار محتوای تلگرام بر پایه Cloudflare Workers و D1.

## امکانات
- انتشار متن، رسانه و آلبوم، پیش‌نمایش، ویرایش کپشن و لغو پیش‌نویس
- مدیریت چند کانال برای هر کاربر و انتشار سراسری مالک
- هشتگ هوشمند، امضا، آمار و مدیریت کاربران
- مقاله‌های Telegram Rich Messages با `#article`، تشخیص RTL/LTR و رسانه‌های `tg://`
- زمان‌بندی واقعی با Cron Trigger و دستورهای `/schedule` و `/unschedule`
- اعتبارسنجی Secret Token وبهوک در صورت تنظیم
- CI و دیپلوی خودکار با Wrangler روی Worker موجود

## تنظیمات Worker
نام Worker به‌صورت ثابت `chanelpublisher` است.

Workflow قبل از Deploy با API کلودفلر حسابی را پیدا می‌کند که همین Worker را دارد؛ سپس Binding دیتابیس D1 با نام `DB` را از تنظیمات همان Worker می‌خواند. شناسه و نام دیتابیس از Cloudflare دریافت می‌شوند و هیچ شناسه‌ای حدس زده نمی‌شود. اگر Worker یا Binding موردنظر یکتا نباشد، Deploy متوقف می‌شود.

Binding هوش مصنوعی با نام `AI` و سایر تنظیمات فعلی Worker حفظ می‌شوند. اتصال Route یا دامنه سفارشی فعلی را در Cloudflare نگه دار؛ این Workflow تنظیمات Zone و Route را تغییر نمی‌دهد.

## GitHub Actions Secrets
در Settings → Secrets and variables → Actions فقط این سه Repository Secret لازم‌اند:

- `CLOUDFLARE_API_TOKEN`: توکن API کلودفلر
- `BOT_TOKEN`: توکن ربات تلگرام
- `OWNER_ID`: شناسه عددی مالک ربات

دیگر نیازی به ثبت دستی `CLOUDFLARE_ACCOUNT_ID`، نام Worker یا نام و شناسه D1 در GitHub نیست.

### دسترسی‌های Cloudflare API Token
توکن باید برای Account مربوطه دسترسی خواندن فهرست Accountها، خواندن اسکریپت‌ها و تنظیمات Workers، خواندن D1 و ویرایش/Deploy اسکریپت‌های Workers را داشته باشد. اگر API توکن فعلی این مجوزها را ندارد، مرحله شناسایی پیش از Deploy با خطا متوقف می‌شود؛ نیازی به استفاده از Global API Key نیست.

## روند Deploy
- Pull Request: فقط TypeScript check و تست‌ها
- Push روی `main`: پس از موفقیت تست‌ها، کشف خودکار Worker و D1، اعتبارسنجی Wrangler و Deploy
- پس از Deploy، مقدار `BOT_TOKEN` و `OWNER_ID` از GitHub Secrets با `wrangler secret put` روی همان Worker ثبت و جایگزین می‌شوند.
- Secretهای دیگر Worker، از جمله `SECRET_TOKEN`، دست‌نخورده باقی می‌مانند.
- اجرای دستی: نیازمند انتخاب `deploy_production=true`
- دیپلوی‌های Production هم‌زمان اجرا نمی‌شوند.

پس از ثبت `SECRET_TOKEN`، وبهوک تلگرام را با همان مقدار دوباره ثبت کن تا هدر `X-Telegram-Bot-Api-Secret-Token` ارسال شود. تا وقتی Secret تنظیم نشده باشد، برای سازگاری درخواست‌ها پذیرفته می‌شوند و هشدار ثبت می‌شود؛ احراز هویت فعال نیست.

## اجرای محلی
```bash
export CLOUDFLARE_API_TOKEN="your-api-token"
npm install
npm run check
npm run config:render
npm run dev
```

Secretهای محلی را در `.dev.vars` نگه دار و هرگز Commit نکن.

## مقاله Rich
یک پیام HTML با `#article` شروع کن. برای تغییر جهت متن بعد از آن از `#rtl` یا `#ltr` استفاده کن. رسانه‌های قبلی تلگرام با `tg://photo?id=...`، `tg://video?id=...`، `tg://audio?id=...` و `tg://document?id=...` قابل ارجاع‌اند.

## زمان‌بندی
روی پیش‌نمایش Reply کن و تاریخ ISO 8601 همراه منطقه زمانی بفرست:
```text
/schedule 2026-12-09T18:30:00+03:30
```
برای لغو زمان‌بندی و برگشت به پیش‌نویس، Reply کن و `/unschedule` بفرست. Cron هر دقیقه پست‌های سررسیدشده را بررسی می‌کند.

## حفظ اطلاعات
Migration جدید فقط جدول ثبت نسخه و Index روی `drafts(status, scheduled_at)` ایجاد می‌کند. جدول‌ها و رکوردهای فعلی حذف یا بازسازی نمی‌شوند.

## مجوز
MIT
