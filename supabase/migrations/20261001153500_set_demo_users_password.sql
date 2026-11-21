-- ==============================================================================
-- TerraByte — Set Deterministic Password for Demo Nagpur Accounts
-- Migration: 20261001153500_set_demo_users_password.sql
-- Description: Sets password to 'TerraByte@2026' for demo Nagpur accounts
-- and ensures email_confirmed_at is populated for quick demo login.
-- ==============================================================================

DO $$
DECLARE
  v_ext_schema text;
BEGIN
  SELECT n.nspname INTO v_ext_schema
  FROM pg_extension e
  JOIN pg_namespace n ON n.oid = e.extnamespace
  WHERE e.extname = 'pgcrypto';

  IF v_ext_schema IS NOT NULL THEN
    EXECUTE format($sql$
      UPDATE auth.users
      SET encrypted_password = %1$I.crypt('TerraByte@2026', %1$I.gen_salt('bf', 10)),
          email_confirmed_at = COALESCE(email_confirmed_at, now())
      WHERE email IN (
        'farmer.nagpur@terrabyte.demo',
        'tech.nagpur@terrabyte.demo',
        'admin.nagpur@terrabyte.demo',
        'farmer2.nagpur@terrabyte.demo',
        'farmer3.nagpur@terrabyte.demo'
      )
    $sql$, v_ext_schema);
  END IF;
END $$;
