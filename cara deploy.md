# 1. Setup Supabase
- Buat project → jalankan schema.sql di SQL Editor
- Enable Email Auth → URL Config (Site URL + Redirect)
- Copy Project URL & anon key

# 2. Deploy Edge Functions
supabase login
supabase link --project-ref YOUR-REF
supabase secrets set OTA_WEBHOOK_SECRET="$(openssl rand -hex 32)"
supabase secrets set CRON_SECRET="$(openssl rand -hex 32)"
supabase secrets set ALLOWED_ORIGINS="https://USERNAME.github.io"
supabase functions deploy ota-webhook --no-verify-jwt
supabase functions deploy sync-ota-cron --no-verify-jwt

# 3. Edit config.js dengan URL & anon key

# 4. Push ke GitHub → aktifkan Pages

# 5. Bootstrap Super Admin
- Buka login.html → Register
- Verifikasi email
- SQL: UPDATE user_roles SET role='super_admin' WHERE user_id=(SELECT id FROM auth.users WHERE email='email-anda@example.com');
- Login → masuk dashboard
