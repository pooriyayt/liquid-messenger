<p align="center"><img src="assets/logo.svg" width="86" alt="Liquid Chat"></p>

<h1 align="center">Liquid Chat · Web A</h1>

<p align="center"><strong>پیام‌رسان تحت وب روی سرور خودتان</strong><br>Self-hosted messaging with a PHP backend and a Telegram Web A–based client.</p>

<p align="center">
  <a href="https://github.com/pooriyayt/liquid-messenger/releases/tag/v1.0.0">Download v1.0.0</a> ·
  <a href="#install">نصب</a> · <a href="#architecture">معماری و امنیت</a> ·
  <a href="SECURITY.md">Security policy</a> · <a href="#source">Build & licenses</a>
</p>

![Liquid Chat Web A showing a bilingual conversation and Saved Messages](docs/screenshots/chat.png)

<div dir="rtl">

## وب A در نسخهٔ ۱

لیکویید چت روی هاست خودتان اجرا می‌شود. رابط Web A بر پایهٔ کد تلگرام وب ساخته شده و برای ورود، ارسال پیام و دریافت رویدادها به سرور PHP همین پروژه وصل می‌شود. حساب‌ها و پیام‌های تلگرام را همگام نمی‌کند. تصاویر این صفحه از محیط آزمایشی با داده‌های ساختگی گرفته شده‌اند.

| بخش | چه کاری می‌توانید انجام دهید؟ |
| --- | --- |
| گفتگو | پیام، عکس، فایل و ویس بفرستید. پیام‌های ذخیره‌شده را بر اساس مبدأ مرور کنید و پیش‌نمایش لینک را ببینید. |
| صدا | هنگام ضبط، متن زنده را ببینید. موقع پخش، کلمهٔ جاری برجسته می‌شود. اگر زمان‌بندی مدل موجود نباشد، زمان کلمه‌ها تخمین زده می‌شود. |
| گروه و کانال | گروه و کانال بسازید، دسترسی اعضا را مدیریت کنید و گفتگوهای گروه را با تاپیک مرتب کنید. |
| استوری | عکس یا ویدیو تا ۱۲ مگابایت منتشر کنید. استوری تا ۲۴ ساعت برای مخاطبان صاحب استوری قابل مشاهده است. فقط صاحب استوری فهرست بینندگان را می‌بیند. |
| شخصی‌سازی | برای هر چت تصویر پس‌زمینه انتخاب کنید، شدت تاری را تغییر دهید، ایموجی متحرک بفرستید و برای پروفایل وضعیت بگذارید. |
| تب‌ها | فعالیت را به تب جدید منتقل کنید یا از منوی گفتگو یک چت مجزا باز کنید. این محدودیت در همان مرورگر اعمال می‌شود و مانع استفاده از دستگاه دیگر نمی‌شود. |

</div>

<p align="center">
  <img src="docs/screenshots/stickers.png" width="58%" alt="Animated sticker picker">
  <img src="docs/screenshots/engine.png" width="34%" alt="Web A experimental engine status">
</p>

<div dir="rtl">

**پردازش صدا روی دستگاه** از دو بستهٔ مشترک فارسی و انگلیسی، ترکی و آذربایجانی استفاده می‌کند. مدل‌ها در فضای فایل خصوصی مرورگر و یک پشتیبان محلی در IndexedDB نگهداری می‌شوند. پاک کردن داده‌های سایت یا محدودیت فضای مرورگر می‌تواند دانلود مجدد را لازم کند. در حالت محلی تشخیص صدا در مرورگر انجام می‌شود. ارسال ویس همچنان فایل صوتی را به سرور شما می‌فرستد. انتخاب موتور آنلاین مرورگر ممکن است صدا را به سرویس سازندهٔ مرورگر بفرستد.

**تنظیمات آزمایشی** وضعیت قابلیت‌های موتور را نشان می‌دهد. در مرورگرهای سازگار، تب‌های گفتگو یک جریان دریافت رویداد مشترک دارند. پشتیبانی از پردازش پس‌زمینه و ثبت سرویس‌ورکر به مرورگر و HTTPS وابسته است.

<a id="install"></a>
## نصب و ارتقا

۱. از [صفحهٔ انتشار](https://github.com/pooriyayt/liquid-messenger/releases/tag/v1.0.0) بستهٔ آمادهٔ **LiquidChat-v1.0.0.zip** را بگیرید. آرشیو خودکار سورس گیت‌هاب شامل همهٔ فایل‌های اجرایی و مدل‌ها نیست.

۲. برای نصب تازه، یک دیتابیس خالی MySQL یا MariaDB و یک کاربر اختصاصی بسازید. از PHP 8.2 یا جدیدتر با mysqli، OpenSSL، mbstring، fileinfo، cURL، DOM و GD استفاده کنید. روی Apache پشتیبانی از rewrite و فایل‌های htaccess را فعال کنید.

۳. فایل‌ها را در ریشهٔ سایت HTTPS استخراج کنید. دسترسی نوشتن برای پوشه‌های includes، storage، logs و uploads را طبق بررسی نصب‌کننده تنظیم کنید. تا پایان نصب دسترسی عمومی را محدود کنید. صفحهٔ `/install.php` را باز کنید و مشخصات دیتابیس را وارد کنید.

۴. دسترسی عمومی به نصب‌کننده، فایل‌های SQL، تنظیمات و پوشه‌های داخلی را ببندید. از کلید رمزنگاری جدا از دیتابیس بکاپ بگیرید. بعد از ورود، `/weba/` را باز کنید. برای رابط کلاسیک از `/chat?classic=1` استفاده کنید.

**ارتقا از نصب قبلی** ابتدا از دیتابیس، فایل‌های کاربر و تنظیمات بکاپ بگیرید. کلید قبلی را حفظ کنید. نسخهٔ عمومی به کلید معتبر ۳۲ بایتی با قالب Base64 نیاز دارد. اگر نصب قدیمی با کلید جایگزین کار می‌کرد، قبل از تغییر نسخه داده‌ها را با تنظیم قبلی در محیط جداگانه بازیابی و مهاجرت کنید. تولید کلید جدید داده‌های قدیمی را قابل خواندن نمی‌کند. اگر ارتقای خودکار ساختار دیتابیس متوقف شد، [فایل مهاجرت](LiquidChat-A-Migration.sql) را روی همان دیتابیس اجرا کنید.

<a id="architecture"></a>
## از ارسال پیام تا دریافت آن

</div>

```mermaid
sequenceDiagram
    participant A as Web A
    participant P as PHP bridge
    participant D as MariaDB / MySQL
    participant B as Recipient browser
    A->>P: HTTPS + session cookie + account + dialog token
    P->>P: Check session and request context
    P->>P: Encrypt message body on server
    P->>D: Store encrypted_content and routing metadata
    B->>P: Poll sync_events with cursor
    P->>D: Read events scoped to user
    P-->>B: Events and cursor
    B->>P: Fetch conversation
    P->>D: Read permitted messages
    P->>P: Decrypt on server
    P-->>B: Message content over HTTPS
```

<div dir="rtl">

### مرزهای امنیتی

**این سامانه رمزنگاری سرتاسری ندارد.** سرور به متن پیام و کلید دسترسی دارد. مدیر سرور یا کسی که به برنامه و کلید دسترسی کامل پیدا کند می‌تواند پیام‌ها را بخواند. حفاظت از دیتابیس به‌تنهایی برای حفاظت از کل سامانه کافی نیست.

- [ورود](includes/auth.php) از توابع استاندارد هش و بررسی گذرواژهٔ PHP استفاده می‌کند. شناسهٔ نشست بعد از ورود تغییر می‌کند. [درگاه Web A](weba/bridge.php) نشست، شناسهٔ حساب و توکن درخواست را بررسی می‌کند. این بررسی را نباید به همهٔ مسیرهای مستقل PHP تعمیم داد.
- در [مسیر اصلی ارسال](api/main.php) ستون متن عادی خالی می‌ماند و محتوای پیام در ستون جداگانه ذخیره می‌شود. [ماژول رمزنگاری](includes/encryption.php) برای پیام‌های نسخهٔ دوم از AES-256-GCM با مقدار اولیهٔ تصادفی ۱۲ بایتی و برچسب اصالت استفاده می‌کند. کلید نصب را سرور نگه می‌دارد.
- **محدودیت مهم** در صورت شکست عملیات رمزنگاری بعضی مسیرها می‌توانند به متن یا فایل عادی برگردند. برخی توابع قدیمی نیز متن عادی را نگه می‌دارند. شناسه‌ها، زمان‌ها، ارتباط اعضا، رویدادها و نسخه‌های پشتیبان را دادهٔ حساس در نظر بگیرید.
- [پیوست‌ها](api/upload.php) مسیر جداگانه‌ای دارند. قالب LENC از AES-256-CTR برای خواندن بخش‌های فایل استفاده می‌کند. این حالت به‌تنهایی اصالت محتوا را تضمین نمی‌کند. [مسیر دریافت فایل](api/file.php) می‌تواند لینک امضاشده را بپذیرد. لینک فایل را مانند اطلاعات دسترسی خصوصی نگه دارید.
- [استوری‌ها](weba/community.php) رسانه و توضیح را در جدول جداگانه ذخیره می‌کنند و از رمزنگاری متن پیام استفاده نمی‌کنند. محدودیت ۲۴ ساعت زمان نمایش را تعیین می‌کند. پاک‌سازی رکوردهای منقضی هنگام دریافت فهرست انجام می‌شود و شامل بکاپ‌ها نیست.
- [پیش‌نمایش لینک](weba/preview.php) درخواست را از سرور می‌فرستد. مقصد می‌تواند IP سرور و آدرس درخواستی را ببیند. URLهای حاوی توکن خصوصی را به اشتراک نگذارید.

</div>

<a id="source"></a>
## Build & licenses

Use the release bundle for a runnable installation. To rebuild the browser client, keep the runtime assets from the matching release and replace the generated frontend files only.

```sh
cd web-a
npm ci
npx vite build --base=./
```

Use the Node version in [web-a/.node-version](web-a/.node-version). Set BASE_URL to your public Web A URL when building social preview tags. Copy the contents of the build output into the existing `weba/` directory. Preserve the PHP bridge, local model packs, emoji images, animations, notices and server configuration. Do not publish your development checkout as the web root.

| Component | Terms and attribution |
| --- | --- |
| Liquid Chat backend and original project code | [Liquid Chat Community Source License](LICENSE) · Source available with restrictions |
| Web A frontend | [GPL-3.0-or-later](web-a/LICENSE) · [Upstream](https://github.com/Ajaxy/telegram-tt) |
| Web K adaptations | [Notice and source revision](assets/webk/NOTICE.txt) · [GPL](assets/webk/COPYING.txt) |
| Speech models, emoji and sticker assets | [Sources and acknowledgements](weba/NOTICE.txt) · Third-party terms apply |

Independent project. No affiliation with Telegram. See [Contributing](CONTRIBUTING.md) and [Security](SECURITY.md).
