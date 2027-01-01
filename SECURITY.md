# 🛡️ سیاست امنیت و گزارش آسیب‌پذیری | Security Policy

پروژه **Liquid Messenger** یک پیام‌رسان آزمایشی و سلف‌هاستد (Self-Hosted) است. امنیت اطلاعات و حفاظت از داده‌های کاربران در اولویت قرار دارد.

---

## 🔒 نسخه‌های تحت پشتیبانی | Supported Versions

تنها آخرین نسخه و کدهای شاخه اصلی (`main`) در مخزن رسمی گیت‌هاب پشتیبانی می‌شوند و اصلاحیه‌ها روی این شاخه اعمال خواهند شد:

| شاخه / نسخه | وضعیت پشتیبانی | توضیحات |
| :--- | :---: | :--- |
| `main` (آخرین نسخه مخزن) | :white_check_mark: | تمامی رفع باگ‌ها و اصلاحیه‌ها روی این برنچ پوش می‌شوند |

---

## ⚠️ نکات امنیتی مهم هنگام استقرار (Self-Hosting Best Practices)

اگر این پروژه را روی سرور شخصی یا اشتراکی میزبانی می‌کنید، رعایت موارد زیر برای حفظ امنیت ضروری است:

1. **غیرفعال‌سازی حالت دیباگ:** مقدار `APP_DEBUG` در فایل `.env` باید حتماً روی `false` تنظیم شده باشد تا خطاهای داخلی پایگاه داده برای کاربران نمایش داده نشود.
2. **کلید اختصاصی رمزنگاری سرور:** کلید `APP_ENC_KEY` را حتماً به صورت تصادفی و اختصاصی با دستور `openssl rand -base64 32` بسازید و هرگز از کلیدهای پیش‌فرض استفاده نکنید.
3. **الزام پروتکل HTTPS:** پیام‌رسان باید حتماً پشت گواهی SSL معتبر اجرا شود تا کوکی‌های نشست با فلگ `Secure` و قابلیت‌های وب‌اپ (PWA) به درستی کار کنند.
4. **حفاظت از فایل‌های حساس:** اطمینان حاصل کنید دسترسی به فایل‌های `.env` و پوشه `includes/` از طریق وب‌سرور (Nginx / Apache) به صورت مستقیم مسدود باشد (این مورد در فایل‌های پیش‌فرض `.htaccess` و `nginx.conf` تعبیه شده است).

---

## 🚨 نحوه گزارش آسیب‌پذیری‌های امنیتی | Reporting a Vulnerability

اگر آسیب‌پذیری یا مشکلی امنیتی (مانند SQL Injection، XSS، دور زدن احراز هویت یا باگ در استریم فایل‌ها) مشاهده کردید:

* **لطفاً از باز کردن Issue عمومی خودداری فرمایید.**
* گزارش خود را به صورت محرمانه از طریق بخش **[GitHub Security Advisory](https://github.com/pooriyayt/liquid-messenger/security/advisories/new)** ارسال نمایید.

### اطلاعات مورد نیاز در گزارش:
1. نوع آسیب‌پذیری و بخش مربوطه (مثلاً اندپوینت API، احراز هویت یا فایل آپلود)
2. مراحل مرحله‌به‌مرحله برای بازتولید مشکل (PoC / Steps to Reproduce)
3. میزان اثرگذاری و سناریوی احتمالی سوءاستفاده
4. پیشنهاد اصلاحی یا پچ در صورت وجود

گزارش شما بررسی شده و در صورت تایید، اصلاحیه مربوطه به شاخه `main` اضافه خواهد شد.

## Local secret scanning

Install Gitleaks 8.30.1 or a compatible v8 release from
[the official releases](https://github.com/gitleaks/gitleaks/releases).
Put the executable on PATH. From the repository root, enable the hooks once per clone:

```sh
git config --local core.hooksPath .githooks
git hook run pre-commit
```

The commit hook scans staged changes. The push hook scans outgoing commits,
including intermediate changes and merge diffs. New branches and tags can
trigger a full history scan. Both hooks block on missing Gitleaks or errors.
Review redacted findings locally. Rotate exposed credentials before cleaning
up history. Never paste secrets into issues or pull requests.

GitHub push protection remains enabled independently of these local hooks.
Review release archives separately because Git hooks only inspect Git changes.
