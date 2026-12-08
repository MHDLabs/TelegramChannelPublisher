# Telegram Channel Publisher

ربات چندکاربره انتشار محتوای تلگرام بر پایه Cloudflare Workers و D1.

## امکانات
- انتشار متن، رسانه و آلبوم، پیش‌نمایش، ویرایش کپشن و لغو پیش‌نویس
- مدیریت چند کانال برای هر کاربر و انتشار سراسری مالک
- هشتگ هوشمند، امضا، آمار و مدیریت کاربران
- مقاله‌های Telegram Rich Messages با \`#article\`، تشخیص RTL/LTR و رسانه‌های \`tg://\`
- زمان‌بندی واقعی با Cron Trigger و دستورهای \`/schedule\` و \`/unschedule\`
- اعتبارسنجی Secret Token وبهوک در صورت تنظیم
- CI و دیپلوی خودکار با GitHub Actions روی Worker موجود

## تنظیمات Worker فعلی
روی همان Worker این موارد را نگه دار: \`BOT_TOKEN\`، \`SECRET_TOKEN\`، \`OWNER_ID\`، Binding دیتابیس D1 با نام \`DB\` و Binding هوش مصنوعی با نام \`AI\`.

بعد از ثبت \`SECRET_TOKEN\`، وبهوک تلگرام را با همان مقدار دوباره ثبت کن تا هدر \`X-Telegram-Bot-Api-Secret-Token\` ارسال شود. تا وقتی Secret تنظیم نشده باشد، برای سازگاری درخواست‌ها پذیرفته می‌شوند و هشدار ثبت می‌شود؛ احراز هویت فعال نیست.

## GitHub Actions
در Settings → Secrets and variables → Actions:

**Repository Secrets**
- \`CLOUDFLARE_API_TOKEN\`: توکن External CI/CD محدودشده به همین Worker
- \`CLOUDFLARE_ACCOUNT_ID\`: شناسه Account

**Repository Secrets**
- \`CLOUDFLARE_WORKER_NAME\`: نام دقیق Worker فعلی
- \`CLOUDFLARE_D1_DATABASE_NAME\`: نام دقیق D1 فعلی
- \`CLOUDFLARE_D1_DATABASE_ID\`: شناسه دقیق D1 فعلی

شناسه‌ها را از داشبورد بردار و حدس نزن. در صورت نبود هرکدام، Workflow پیش از Deploy متوقف می‌شود. اتصال Route یا دامنه سفارشی فعلی را در Cloudflare حفظ کن؛ Workflow فقط کد Worker و Bindingهایش را به‌روزرسانی می‌کند، نه تنظیمات Zone.

تمام اطلاعات دیپلوی، از جمله نام Worker و مشخصات D1، فقط در GitHub Secrets نگهداری می‌شوند. Migration افزایشی D1 از طریق Binding فعلی اجرا می‌شود و توکن CI نیازی به مجوز مستقل D1 ندارد.

- Pull Request: فقط تست و بررسی
- Push روی \`main\`: Deploy پس از موفقیت تست‌ها
- اجرای دستی: نیازمند انتخاب \`deploy_production=true\`
- دیپلوی‌های Production هم‌زمان اجرا نمی‌شوند.

## اجرای محلی
\`\`\`bash
export CLOUDFLARE_WORKER_NAME="your-existing-worker"
export CLOUDFLARE_D1_DATABASE_NAME="your-existing-database"
export CLOUDFLARE_D1_DATABASE_ID="your-d1-id"
npm install
npm run check
npm run dev
\`\`\`
Secretهای محلی را در \`.dev.vars\` نگه دار و هرگز Commit نکن.

## مقاله Rich
یک پیام HTML با \`#article\` شروع کن. برای تغییر جهت متن بعد از آن از \`#rtl\` یا \`#ltr\` استفاده کن. رسانه‌های قبلی تلگرام با \`tg://photo?id=...\`، \`tg://video?id=...\`، \`tg://audio?id=...\` و \`tg://document?id=...\` قابل ارجاع‌اند.

## زمان‌بندی
روی پیش‌نمایش Reply کن و تاریخ ISO 8601 همراه منطقه زمانی بفرست:
\`\`\`text
/schedule 2026-12-09T18:30:00+03:30
\`\`\`
برای لغو زمان‌بندی و برگشت به پیش‌نویس، Reply کن و \`/unschedule\` بفرست. Cron هر دقیقه پست‌های سررسیدشده را بررسی می‌کند.

## حفظ اطلاعات
Migration جدید فقط جدول ثبت نسخه و Index روی \`drafts(status, scheduled_at)\` ایجاد می‌کند. جدول‌ها و رکوردهای فعلی حذف یا بازسازی نمی‌شوند.

## مجوز
MIT
