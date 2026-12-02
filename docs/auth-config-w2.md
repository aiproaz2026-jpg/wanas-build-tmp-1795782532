# W2: Supabase Auth config (apply live via Management API; needs the project token, kept in server secrets)
PATCH https://api.supabase.com/v1/projects/$REF/config/auth  (Authorization: Bearer $SBP_TOKEN)
Body (free-tier safe keys):
{
 "jwt_exp": 3600,
 "refresh_token_rotation_enabled": true,
 "security_refresh_token_reuse_interval": 60,
 "rate_limit_token_refresh": 150,
 "rate_limit_otp": 30,
 "rate_limit_verify": 30,
 "security_update_password_require_reauthentication": true,
 "mfa_totp_enroll_enabled": true,
 "mfa_totp_verify_enabled": true,
 "password_min_length": 8,
 "sessions_timebox": 0,
 "sessions_inactivity_timeout": 0
}
Notes: sessions_timebox/inactivity_timeout (and single-session) are Pro-only; 0 = never expire (default). If PATCH rejects a key as plan-gated, drop it and report.
Reuse interval 60s protects against the kill-mid-rotation race (app killed after server rotates, before storage write).
Live checks: GET same URL and compare; then run the test steps in the W2 report.
