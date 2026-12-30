// Đăng nhập bằng Supabase: mật khẩu, và mã một lần gửi qua email để đặt mật khẩu.
let client;

export function checkConfig({ url, key }) {
  if (!/^https:\/\/[^/]+$/.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)) return 'The Supabase URL in config.js is not valid. It looks like https://abc.supabase.co';
  let role = ''; try { role = JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch { /* khóa kiểu mới không phải JWT */ }
  if (key.startsWith('sb_secret_') || role === 'service_role') return 'config.js contains the secret key. Delete that key in Supabase now, create a new one, and use the publishable key here instead.';
  return '';
}
export async function openClient({ url, key }) {
  if (!globalThis.supabase) {
    await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'vendor/supabase.js'; s.onload = ok; s.onerror = () => no(new Error('The sign-in library could not be loaded.')); document.head.append(s); });
  }
  client = globalThis.supabase.createClient(url, key, { auth: { storageKey: 'pm-auth', detectSessionInUrl: false } });
  return client;
}

// Đổi lỗi của Supabase thành câu người dùng hiểu và biết làm gì tiếp.
export function explain(e) {
  const code = e?.code ?? '', text = e?.message ?? '';
  // Hai lỗi này đi kèm mã 500, mà thư viện gộp mọi lỗi 5xx chung với mất mạng, nên phải xét trước.
  if (/database error|confirming user/i.test(text)) return 'The database returned an error. Ask your admin to check that the latest supabase/schema.sql has been run in Supabase.';
  if (code === 'email_address_not_authorized' || /error sending/i.test(text)) return 'The email could not be sent. Ask your admin to check the email (SMTP) settings in Supabase.';
  if (e?.status >= 500) return `The server returned error ${e.status}. Try again in a few minutes. If it continues, the free Supabase project may be paused, and the admin can resume it in the Supabase dashboard.`;
  if (e?.name === 'AuthRetryableFetchError' || /failed to fetch|networkerror|load failed/i.test(text)) return 'Could not reach the server. Check your connection. If other sites work, the company network may be blocking it.';
  if (code === 'invalid_credentials') return 'Wrong email or password. If you do not have an account yet, select “Create an account”.';
  if (code === 'email_not_confirmed') return 'This account has no password yet. Select “Forgot password” to get a code.';
  if (code === 'otp_disabled' || /signups not allowed for otp/i.test(text)) return 'There is no account with this email. Check the spelling, or select “Create an account”.';
  if (code === 'signup_disabled') return 'Creating accounts is turned off in Supabase. Ask your admin to turn on “Allow new users to sign up”.';
  if (code === 'otp_expired') return 'This code is wrong or has expired. Check it, or request a new one.';
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit' || e?.status === 429) return 'Too many attempts. Wait a minute, then try again.';
  if (code === 'same_password') return 'Choose a password that is different from the old one.';
  if (code === 'weak_password') return `This password is too weak. ${text}`;
  if (code === 'PGRST202' || code === 'PGRST205') return 'The database is not set up yet. Run supabase/schema.sql in the Supabase SQL Editor.';
  if (e?.status === 401 || /^PGRST30/.test(code)) return 'Your session has expired. Sign in again.';
  return text || 'Something went wrong. Try again.';
}
const must = async (call) => { const { data, error } = await call; if (error) throw Object.assign(new Error(explain(error)), { code: error.code }); return data; };
const clean = (email) => email.trim().toLowerCase();

export const signIn = (email, password) => must(client.auth.signInWithPassword({ email: clean(email), password }));
// Đăng ký, mời và quên mật khẩu đều dùng mã một lần. create = false: chỉ gửi cho email đã có tài khoản, để gõ nhầm không tạo tài khoản lạ.
export const sendCode = (email, { create = true, name = '' } = {}) => must(client.auth.signInWithOtp({ email: clean(email), options: { shouldCreateUser: create, ...(name ? { data: { name } } : {}) } }));
export const useCode = (email, token) => must(client.auth.verifyOtp({ email: clean(email), token, type: 'email' }));
export const setPassword = (password) => must(client.auth.updateUser({ password }));
export const signOut = () => client.auth.signOut({ scope: 'local' }).catch(() => {});
export const onSignedOut = (fn) => client.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') fn(); });

// Trả về { account }, { signedOut: true } hoặc { blocked: email, why: 'pending' | 'off' | '' }. Mất mạng thì ném lỗi để màn hình cho thử lại.
export async function whoAmI() {
  const { data, error } = await client.auth.getSession();
  if (error?.name === 'AuthRetryableFetchError') throw new Error(explain(error));
  if (!data?.session) return { signedOut: true };
  const account = await must(client.rpc('my_account'));
  if (account?.role) return { account };
  if (account?.blocked) return { blocked: data.session.user.email, why: account.blocked };
  const { error: gone } = await client.auth.getUser();
  if (gone?.name === 'AuthRetryableFetchError') throw new Error(explain(gone));
  if (gone) { await signOut(); return { signedOut: true }; } // phiên cũ đã bị hủy, ví dụ do đổi mật khẩu trên máy khác
  return { blocked: data.session.user.email, why: '' };
}

export const listAccounts = () => must(client.rpc('list_accounts'));
export const saveAccount = (a) => must(client.rpc('save_account', { p_email: a.email, p_name: a.name, p_title: a.title, p_role: a.role, p_active: a.active, p_member_id: a.memberId || null }));
export const setAutoApprove = (on) => must(client.rpc('set_auto_approve', { p_on: on }));
export const removeAccount = (email) => must(client.rpc('remove_account', { p_email: email }));
