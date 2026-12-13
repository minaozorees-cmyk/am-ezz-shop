# عم عز — نظام إدارة المحل (PWA + Supabase)

تطبيق إدارة محل أكلات جاهزة متعدد الفروع، يعمل بدون إنترنت، على Supabase وGitHub.

الحالة: **المرحلة 1 من 7 — قاعدة البيانات والصلاحيات** (انظر `docs/PHASE1.md`).

```
supabase/
  config.toml
  migrations/   ← 8 ملفات SQL مرقّمة بالترتيب
  tests/        ← اختبارات pgTAP
  bootstrap.sql ← تهيئة أولية (مرة واحدة)
.github/workflows/db-tests.yml
docs/PHASE1.md
```
