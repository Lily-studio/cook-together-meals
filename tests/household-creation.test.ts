import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';

const sql = readFileSync(new URL('../drizzle/migrations/0000_lock_household_creation.sql', import.meta.url), 'utf8');

describe('household creation security migration', () => {
  test('removes unrestricted household insertion', () => {
    expect(sql).toContain('DROP POLICY IF EXISTS "households_insert" ON public.households;');
    expect(sql).toContain('REVOKE INSERT ON public.households FROM anon, authenticated;');
  });
  test('leaves the automatic signup function and trigger unchanged', () => {
    expect(sql.trim().split(';').filter(s => s.trim()).length).toBe(2);
    expect(sql).not.toMatch(/handle_new_user|on_auth_user_created/);
  });
});
