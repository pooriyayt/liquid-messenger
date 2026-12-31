<p align="center"><img src="assets/logo.svg" width="86" alt="Liquid Chat"></p>

<h1 align="center">Liquid Chat · Web A</h1>

<p align="center"><strong>پیام‌رسان تحت وب روی سرور خودتان</strong><br>Self-hosted messaging with a PHP backend and a Telegram Web A–based client.</p>

<p align="center">
  <a href="https://github.com/pooriyayt/liquid-messenger/releases/tag/v1.0.0">Download v1.0.0</a> ·
  <a href="#english">English</a> · <a href="#fa">فارسی</a> · <a href="#install">نصب</a> · <a href="#architecture">معماری و امنیت</a> ·
  <a href="SECURITY.md">Security policy</a> · <a href="#source">Build & licenses</a>
</p>

![Liquid Chat Web A showing a bilingual conversation and Saved Messages](docs/screenshots/chat.png)

<a id="english"></a>
## English

Liquid Chat runs on your own PHP server. Its Web A interface is based on Telegram Web A and connects to Liquid Chat accounts, conversations and events. Telegram accounts and history stay separate. The screenshots use demo data.

### Which client should I use?

**We recommend Web A for messaging.** Both clients require HTTPS. [Classic](js/chat.js) relies on TLS to protect messages in transit. [Web A](web-a/src/api/liquid/transport.ts) also encrypts message text in the browser before sending it and decrypts replies from the [PHP bridge](weba/transport.php). This gives message text an extra layer of protection in both directions.

The server can read messages in both clients. Neither offers end-to-end encryption. Separate file transfers still rely on HTTPS.

| In Web A | What you can do |
| --- | --- |
| Conversations | Exchange messages, files, photos and voice notes. Browse Saved Messages by source and preview links. |
| Voice | Transcribe locally during recording and follow highlighted words on playback. Word positions are estimated if model timings are unavailable. |
| Communities | Create groups and channels, organize topics and manage access. |
| Stories | Share photos or videos up to 12 MB with contacts for 24 hours. Owners can see the viewer list. |
| Appearance | Pick a wallpaper and blur level for each chat. Send animated emoji and stickers or choose a profile status. |
| Tabs | Transfer the active session between tabs or open a conversation in a separate tab. Other browsers and devices remain independent. |

Two shared speech packs cover Persian and English, Turkish and Azerbaijani. The browser stores model files locally with an IndexedDB backup. Site data removal or storage eviction may require another download. Recognition runs locally. Sending a voice note still uploads the audio.

### Install or upgrade

Liquid Chat already includes **three ready-to-use installation methods** inside **LiquidChat-v1.0.0.zip** (download it from [Releases](https://github.com/pooriyayt/liquid-messenger/releases/tag/v1.0.0) — GitHub's automatic source archives omit the compiled client and speech models):

#### Option 1: Web Browser Installer (`install.php`) — Shared Hosting / cPanel / DirectAdmin

1. Prepare an empty MySQL or MariaDB database and a dedicated database user. Use PHP 8.2+ with `mysqli`, `Sodium`, `OpenSSL`, `mbstring`, `fileinfo`, `cURL`, `DOM`, and `GD` or `Imagick`. Enable Apache rewrite and `.htaccess` overrides (or configure equivalent Nginx rules).
2. Extract **LiquidChat-v1.0.0.zip** at your HTTPS site root. Restrict public access during setup and grant PHP write access to `includes`, `storage`, `uploads`, and `logs`.
3. Visit `https://yourdomain.com/install.php` over HTTPS (the wizard requires HTTPS and rejects plain HTTP). It checks requirements, imports `database_complete.sql`, generates a 32-byte `APP_ENC_KEY` and VAPID keys, creates the first account, writes `includes/config.php` (`0600`), and locks itself with `installed.lock`.
4. At a trusted TLS proxy, forward the HTTPS flag to PHP and protect the upstream connection; block direct HTTP access to the origin.

#### Option 2: Automated Linux VPS Installer (`install.sh`)

For fresh Ubuntu, Debian, CentOS, RHEL, AlmaLinux, or Rocky Linux servers, extract **LiquidChat-v1.0.0.zip** into your target web directory (e.g., `/var/www/liquid-chat`) and run:

```sh
cd /var/www/liquid-chat
sudo bash install.sh
```

The script detects your distro, installs Nginx, PHP-FPM, MariaDB, and required extensions, creates the database and imports `database_complete.sql`, generates `APP_ENC_KEY` and VAPID keys, writes `includes/config.php` (`0600`), sets file permissions, locks the installer, and configures Nginx. Afterwards, enable HTTPS with Let's Encrypt:

```sh
sudo certbot --nginx -d yourdomain.com
```

Then visit `https://yourdomain.com/register.php` to create your first account. Note that `install.sh` refuses to run if `includes/config.php` or `installed.lock` already exists.

#### Option 3: Docker & Docker Compose (`docker-compose.yml`)

After extracting **LiquidChat-v1.0.0.zip**:

```sh
cd liquid-chat
cp .env.example .env
# Edit .env and set DB_ROOT_PASSWORD, DB_PASSWORD, and other values
docker compose up -d
```

This starts `app` (PHP 8.2-FPM Alpine), `web` (Nginx on port `8080`), and `db` (MariaDB 10.11, initialized from `database_complete.sql`). Put an HTTPS reverse proxy (Nginx, Caddy, or Traefik) in front of port `8080`, then finish setup over HTTPS via `/install.php`.

**Post-install** — Deny public access to the installer, SQL files, configuration, private directories, and backups. Back up `includes/config.php` securely and separately from the database. Sign in and open `/weba/` or `/chat?classic=1`.

**Upgrades** — Back up the database, uploads and configuration first. Keep your original `APP_ENC_KEY`. A new key cannot read existing ciphertext. If an older installation used a fallback key, migrate the data in an isolated environment using its original settings first. Use the [migration](LiquidChat-A-Migration.sql) if automatic migration stalls. Never rerun the fresh installer on an existing database.

### How a message travels

The [sequence diagram](#architecture) follows a Web A message through the PHP bridge and event polling.

- **Transport.** HTTPS with a trusted certificate encrypts the request in the browser. An ISP can normally observe traffic timing, volume and destination information but cannot read the body. TLS ends at your HTTPS endpoint. The server, its administrators and any TLS-terminating proxy can access plaintext. There is no end-to-end encryption.
- **Web A message protection.** After login, PHP creates a Sodium key pair for the session and provides its public key over authenticated HTTPS. The browser uses TweetNaCl `box` with a fresh ephemeral key pair for each bridge exchange. Requests and responses use authenticated encryption (X25519, XSalsa20, Poly1305). The server checks request time and rejects duplicate keys within the acceptance window. PHP decrypts each request and encrypts its response. This is separate from APP_ENC_KEY. See [client](web-a/src/api/liquid/transport.ts) and [server](weba/transport.php).
- **Limits.** The extra layer protects Web A bridge message bodies, conversation queries and sync events. Classic, sign-in, session bootstrap, cookies, headers and separate file transfers still depend on TLS. Never serve JavaScript or bootstrap keys over HTTP. An active attacker able to substitute either can defeat this layer. It does not protect against a compromised server or browser. Use a valid certificate even on private networks. Update the PHP and client files together, enable PHP Sodium and reload open tabs.
- **Identity.** [Authentication](includes/auth.php) uses PHP password hashing and renews the session ID at login. The [Web A bridge](weba/bridge.php) checks the session, account and dialog token. Other endpoints have their own access checks.
- **Storage.** Each fresh installation generates an independent 32-byte random APP_ENC_KEY stored as Base64. The [main send path](api/main.php) stores v2 message bodies using [AES-256-GCM](includes/encryption.php) with a random 12-byte IV and an authentication tag. The server decrypts messages for delivery. The key protects storage and is never needed by the browser. Routing data, times, events, older records and backups remain sensitive.
- **Files.** [Uploads](api/upload.php) use the LENC format with AES-256-CTR for range reads. CTR alone does not authenticate file contents. Treat signed [download URLs](api/file.php) as private. The updated upload path rejects encryption failures.
- **Other data.** [Stories](weba/community.php) store captions and media separately without message-body encryption. Expired rows are cleaned up during listing. Backups can outlive the 24-hour display window. [Link previews](weba/preview.php) expose the requested URL and server IP to the destination. Avoid private tokens in links.

[Build and licensing](#source) · [Security policy](SECURITY.md)

<a id="fa"></a>

<div dir="rtl">

## وب A در نسخهٔ ۱

لیکویید چت روی هاست خودتان اجرا می‌شود. رابط Web A بر پایهٔ کد تلگرام وب ساخته شده و برای ورود، ارسال پیام و دریافت رویدادها به سرور PHP همین پروژه وصل می‌شود. حساب‌ها و پیام‌های تلگرام را همگام نمی‌کند. تصاویر این صفحه از محیط آزمایشی با داده‌های ساختگی گرفته شده‌اند.

### از کدام نسخه استفاده کنم؟

**برای پیام‌رسانی، Web A را پیشنهاد می‌کنیم.** هر دو نسخه به HTTPS نیاز دارند. در [نسخهٔ کلاسیک](js/chat.js)، TLS از پیام‌ها در مسیر انتقال محافظت می‌کند. [Web A](web-a/src/api/liquid/transport.ts) علاوه بر آن، متن پیام را پیش از ارسال در مرورگر رمز می‌کند و پاسخ رمز‌شدهٔ [سرور](weba/transport.php) را در مرورگر باز می‌کند. بنابراین متن پیام در هر دو جهت یک لایهٔ حفاظتی بیشتر دارد.

در هر دو نسخه سرور می‌تواند پیام‌ها را بخواند و هیچ‌کدام رمزنگاری سرتاسری ندارند. انتقال جداگانهٔ فایل‌ها همچنان به HTTPS متکی است.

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

بستهٔ آمادهٔ **LiquidChat-v1.0.0.zip** را از [صفحهٔ انتشار](https://github.com/pooriyayt/liquid-messenger/releases/tag/v1.0.0) دریافت کنید (آرشیو خودکار سورس گیت‌هاب شامل کلاینت کامپایل‌شده و مدل‌ها نیست). پروژه به‌صورت آماده شامل **سه روش نصب** است:

### روش ۱: ویزارد نصب تحت وب (`install.php`) — هاست اشتراکی، cPanel و DirectAdmin

۱. یک دیتابیس خالی MySQL یا MariaDB و یک کاربر اختصاصی بسازید. از PHP 8.2 یا جدیدتر با افزونه‌های `mysqli`، `Sodium`، `OpenSSL`، `mbstring`، `fileinfo`، `cURL`، `DOM` و `GD` یا `Imagick` استفاده کنید. روی Apache پشتیبانی از rewrite و `.htaccess` را فعال کنید (یا معادل آن را روی Nginx تنظیم کنید).

۲. فایل‌ها را در ریشهٔ سایت HTTPS استخراج کنید. دسترسی نوشتن برای پوشه‌های `includes`، `storage`، `logs` و `uploads` را تنظیم کنید و تا پایان نصب دسترسی عمومی را محدود نگه دارید.

۳. صفحهٔ `https://yourdomain.com/install.php` را با HTTPS باز کنید (ویزارد بدون HTTPS اجرا نمی‌شود). این صفحه پیش‌نیازها را بررسی می‌کند، `database_complete.sql` را وارد می‌کند، کلید ۳۲ بایتی `APP_ENC_KEY` و کلیدهای VAPID را می‌سازد، حساب مدیر را ایجاد می‌کند، `includes/config.php` را با دسترسی `0600` ذخیره می‌کند و با `installed.lock` قفل می‌شود.

اگر از پروکسی معکوس استفاده می‌کنید، وضعیت HTTPS را از تنظیمات قابل‌اعتماد وب‌سرور به PHP بدهید، مسیر پروکسی تا سرور را محافظت کنید و دسترسی مستقیم HTTP را ببندید.

### روش ۲: نصب‌کنندهٔ خودکار سرور لینوکس (`install.sh`)

برای سرورهای خام Ubuntu، Debian، CentOS، RHEL، AlmaLinux و Rocky Linux، بستهٔ **LiquidChat-v1.0.0.zip** را در مسیر مورد نظر (مثلاً `/var/www/liquid-chat`) استخراج و اسکریپت زیر را اجرا کنید:

```sh
cd /var/www/liquid-chat
sudo bash install.sh
```

این اسکریپت توزیع لینوکس را تشخیص می‌دهد، Nginx، PHP-FPM، MariaDB و افزونه‌های مورد نیاز را نصب می‌کند، دیتابیس را ساخته و `database_complete.sql` را وارد می‌کند، کلیدهای `APP_ENC_KEY` و VAPID را تولید می‌کند، `includes/config.php` را با دسترسی `0600` می‌سازد، دسترسی فایل‌ها را تنظیم و Nginx را پیکربندی کرده و نصب‌کننده را قفل می‌کند. پس از آن HTTPS را با Let's Encrypt فعال کنید:

```sh
sudo certbot --nginx -d yourdomain.com
```

سپس آدرس `https://yourdomain.com/register.php` را برای ساخت اولین حساب باز کنید. این اسکریپت در صورت وجود `includes/config.php` یا `installed.lock` روی نصب قبلی اجرا نمی‌شود.

### روش ۳: استقرار با داکر (`docker-compose.yml`)

پس از استخراج **LiquidChat-v1.0.0.zip**:

```sh
cd liquid-chat
cp .env.example .env
# در فایل .env مقادیر DB_ROOT_PASSWORD و DB_PASSWORD را تنظیم کنید
docker compose up -d
```

این دستور سرویس‌های `app` (PHP 8.2-FPM Alpine)، `web` (Nginx روی پورت `8080`) و `db` (MariaDB 10.11 با مقداردهی اولیه از `database_complete.sql`) را اجرا می‌کند. یک پروکسی معکوس HTTPS (مثل Nginx، Caddy یا Traefik) جلوی پورت `8080` بگذارید و سپس از مسیر `/install.php` روی HTTPS نصب را کامل کنید.

**پس از نصب** — دسترسی عمومی به نصب‌کننده، فایل‌های SQL، تنظیمات و پوشه‌های داخلی را ببندید. از کلید رمزنگاری (`includes/config.php`) جدا از دیتابیس بکاپ بگیرید. بعد از ورود، `/weba/` یا برای رابط کلاسیک `/chat?classic=1` را باز کنید.

**ارتقا از نصب قبلی** ابتدا از دیتابیس، فایل‌های کاربر و تنظیمات بکاپ بگیرید. کلید قبلی (`APP_ENC_KEY`) را حفظ کنید. نسخهٔ عمومی به کلید معتبر ۳۲ بایتی با قالب Base64 نیاز دارد. اگر نصب قدیمی با کلید جایگزین کار می‌کرد، قبل از تغییر نسخه داده‌ها را با تنظیم قبلی در محیط جداگانه بازیابی و مهاجرت کنید. تولید کلید جدید داده‌های قدیمی را قابل خواندن نمی‌کند. اگر ارتقای خودکار ساختار دیتابیس متوقف شد، [فایل مهاجرت](LiquidChat-A-Migration.sql) را روی همان دیتابیس اجرا کنید.

<a id="architecture"></a>
## از ارسال پیام تا دریافت آن

</div>

```mermaid
sequenceDiagram
    participant A as Web A
    participant P as PHP bridge
    participant D as MariaDB / MySQL
    participant B as Recipient browser
    P-->>A: Session public key over HTTPS
    A->>P: Authenticated ciphertext over HTTPS
    P->>P: Open request and reject replays
    P->>P: Check session and request context
    P->>P: Encrypt message body on server
    P->>D: Store encrypted_content and routing metadata
    B->>P: Poll sync_events with cursor
    P->>D: Read events scoped to user
    P-->>B: Encrypted events and cursor over HTTPS
    B->>P: Fetch conversation
    P->>D: Read permitted messages
    P->>P: Decrypt on server
    P-->>B: Encrypted message response over HTTPS
```

<div dir="rtl">

### مرزهای امنیتی

در اتصال HTTPS با گواهی معتبر، مرورگر محتوای درخواست را پیش از خروج از دستگاه رمز می‌کند. اپراتور معمولاً زمان، حجم و اطلاعاتی از مقصد اتصال را می‌بیند. محتوای پیام برایش خوانا نیست. هر پروکسی که اتصال TLS را باز می‌کند به محتوا دسترسی دارد.

**لایهٔ اضافهٔ Web A** پس از ورود، سرور با Sodium یک جفت کلید برای نشست می‌سازد. مرورگر کلید عمومی را از طریق HTTPS می‌گیرد و برای هر درخواست، یک جفت کلید موقت تازه می‌سازد. [کلاینت](web-a/src/api/liquid/transport.ts) با TweetNaCl و [درگاه PHP](weba/transport.php) با Sodium از سازوکار box برای رمزنگاری و بررسی اصالت داده استفاده می‌کنند. سرور درخواست را باز می‌کند، زمان و تکراری نبودن آن را بررسی می‌کند و پاسخ را برای همان درخواست رمز می‌کند.

این لایه متن پیام‌ها، درخواست‌های گفتگو و رویدادهای همگام‌سازی Web A را پوشش می‌دهد. رابط کلاسیک، فرم ورود، دریافت کلید عمومی، کوکی‌ها، هدرها و انتقال جداگانهٔ فایل همچنان به TLS وابسته‌اند. اگر مهاجم بتواند کد صفحه یا کلید عمومی اولیه را عوض کند، حفاظت این لایه را هم می‌تواند بی‌اثر کند. استفاده از HTTPS معتبر الزامی است. هنگام ارتقا، افزونهٔ Sodium را فعال کنید، کلاینت و بک‌اند را با هم به‌روزرسانی کنید و تب‌های قبلی را دوباره بارگذاری کنید.

در هر نصب تازه، نصب‌کننده با تابع random_bytes یک کلید تصادفی ۳۲ بایتی تولید می‌کند و آن را با قالب Base64 در includes/config.php نگه می‌دارد. این کلید برای ذخیره‌سازی روی سرور است. مرورگر برای برقراری HTTPS به آن نیاز ندارد.

**این سامانه رمزنگاری سرتاسری ندارد.** سرور به متن پیام و کلید دسترسی دارد. مدیر سرور یا کسی که به برنامه و کلید دسترسی کامل پیدا کند می‌تواند پیام‌ها را بخواند. حفاظت از دیتابیس به‌تنهایی برای حفاظت از کل سامانه کافی نیست.

- [ورود](includes/auth.php) از توابع استاندارد هش و بررسی گذرواژهٔ PHP استفاده می‌کند. شناسهٔ نشست بعد از ورود تغییر می‌کند. [درگاه Web A](weba/bridge.php) نشست، شناسهٔ حساب و توکن درخواست را بررسی می‌کند. این بررسی را نباید به همهٔ مسیرهای مستقل PHP تعمیم داد.
- در [مسیر اصلی ارسال](api/main.php) ستون متن عادی خالی می‌ماند و محتوای پیام در ستون جداگانه ذخیره می‌شود. [ماژول رمزنگاری](includes/encryption.php) برای پیام‌های نسخهٔ دوم از AES-256-GCM با مقدار اولیهٔ تصادفی ۱۲ بایتی و برچسب اصالت استفاده می‌کند. کلید نصب را سرور نگه می‌دارد.
- **محدودیت مهم** در نسخهٔ جدید، خطای رمزنگاری متن و پیوست در مسیرهای اصلاح‌شده باعث توقف عملیات می‌شود. این تغییر داده‌های قدیمی را دوباره رمز نمی‌کند. شناسه‌ها، زمان‌ها، ارتباط اعضا، رویدادها و نسخه‌های پشتیبان را دادهٔ حساس در نظر بگیرید.
- [پیوست‌ها](api/upload.php) مسیر جداگانه‌ای دارند. قالب LENC از AES-256-CTR برای خواندن بخش‌های فایل استفاده می‌کند. این حالت به‌تنهایی اصالت محتوا را تضمین نمی‌کند. [مسیر دریافت فایل](api/file.php) می‌تواند لینک امضاشده را بپذیرد. لینک فایل را مانند اطلاعات دسترسی خصوصی نگه دارید.
- [استوری‌ها](weba/community.php) رسانه و توضیح را در جدول جداگانه ذخیره می‌کنند و از رمزنگاری متن پیام استفاده نمی‌کنند. محدودیت ۲۴ ساعت زمان نمایش را تعیین می‌کند. پاک‌سازی رکوردهای منقضی هنگام دریافت فهرست انجام می‌شود و شامل بکاپ‌ها نیست.
- [پیش‌نمایش لینک](weba/preview.php) درخواست را از سرور می‌فرستد. مقصد می‌تواند IP سرور و آدرس درخواستی را ببیند. URLهای حاوی توکن خصوصی را به اشتراک نگذارید.

</div>

<a id="source"></a>
## Build & licenses

<div dir="rtl">

برای نصب از بستهٔ آماده استفاده کنید. برای ساخت دوبارهٔ کلاینت، نسخهٔ Node را از فایل web-a/.node-version انتخاب کرده و فرمان‌های زیر را اجرا کنید. خروجی بیلد را در پوشهٔ weba کپی کنید. فایل‌های PHP، مدل‌ها، تصاویر، انیمیشن‌ها، مجوزها و تنظیمات سرور را نگه دارید. برای لینک‌های پیش‌نمایش، BASE_URL را روی آدرس عمومی Web A تنظیم کنید. پوشهٔ توسعه را مستقیماً روی هاست نگذارید.

کد اصلی و بک‌اند با محدودیت‌های مجوز جامعهٔ لیکویید چت منتشر می‌شوند. رابط Web A و بخش‌های برگرفته از Web K مجوزهای GPL خود را دارند. مدل‌ها و فایل‌های گرافیکی تابع شرایط سازندگانشان هستند. پیوند مجوزها در جدول زیر آمده است. این پروژه مستقل از تلگرام است.

</div>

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
