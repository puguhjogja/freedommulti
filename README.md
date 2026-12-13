# FREEDOM-MULTI

Hotel PMS multi-cabang dengan Room Types, Front Desk, Housekeeping, POS, Channel Manager, dan Analytics.

## Deploy

1. **Supabase**: Jalankan `supabase/schema.sql` di SQL Editor
2. **Auth**: Enable Email → URL Config (Site URL + Redirect)
3. **Edge Functions**:
   ```bash
   supabase secrets set OTA_WEBHOOK_SECRET="$(openssl rand -hex 32)"
   supabase secrets set CRON_SECRET="$(openssl rand -hex 32)"
   supabase secrets set ALLOWED_ORIGINS="https://username.github.io"
   supabase functions deploy ota-webhook --no-verify-jwt
   supabase functions deploy sync-ota-cron --no-verify-jwt
