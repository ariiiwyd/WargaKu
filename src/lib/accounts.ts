/**
 * Akun username (untuk warga tanpa email) disimpan di Supabase Auth dengan alamat internal
 * <username>@akun.wargaku.invalid. Domain .invalid tidak pernah menerima email.
 * Harus sama dengan USERNAME_DOMAIN di supabase/functions/invite-user/index.ts.
 */
export const USERNAME_DOMAIN = 'akun.wargaku.invalid';

/** 3–30 karakter: huruf kecil, angka, titik, garis bawah, tanda hubung; diawali & diakhiri huruf/angka. */
export const USERNAME_RE = /^[a-z0-9](?:[a-z0-9._-]{1,28}[a-z0-9])$/;

export const isUsernameAccount = (email: string | null | undefined) => !!email?.toLowerCase().endsWith(`@${USERNAME_DOMAIN}`);

/** Isian login tanpa "@" dianggap username. */
export const isUsernameInput = (input: string) => !input.includes('@');

/** Alamat yang dikirim ke Supabase Auth untuk isian login (email atau username). */
export const loginEmail = (input: string) => {
  const v = input.trim().toLowerCase();
  return isUsernameInput(v) ? `${v}@${USERNAME_DOMAIN}` : v;
};

/** Yang ditampilkan ke pengguna: username untuk akun username, selain itu emailnya. */
export const accountName = (email: string | null | undefined) =>
  !email ? '' : isUsernameAccount(email) ? email.slice(0, email.indexOf('@')) : email;
