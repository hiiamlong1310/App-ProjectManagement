import { esc } from '../util.js';
import { icon } from '../icons.js';
import * as auth from '../auth.js';

const LOGO = '<svg viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="11" fill="#c3bcf7"/><rect x="7" y="9" width="15" height="5" rx="2.5" fill="#fff"/><rect x="12" y="16" width="15" height="5" rx="2.5" fill="#fff3d1"/><rect x="18" y="23" width="11" height="5" rx="2.5" fill="#9fdcbc"/></svg>';
const input = (name, label, attrs, hint = '') => `<label><span>${label}</span><input id="g-${name}" name="${name}" required ${attrs}${hint ? ` aria-describedby="g-${name}-hint"` : ''}></label>${hint ? `<small id="g-${name}-hint">${hint}</small>` : ''}`;
const emailBox = (v) => input('email', 'Email', `type="email" autocomplete="username" inputmode="email" autocapitalize="none" spellcheck="false" maxlength="200" value="${esc(v)}"`);
const newPass = () => input('password', 'New password', 'type="password" autocomplete="new-password" minlength="8" maxlength="72"', 'At least 8 characters.') + input('again', 'Repeat new password', 'type="password" autocomplete="new-password" maxlength="72"') + '<label class="check"><input type="checkbox" id="g-show"> Show passwords</label>';

// Hiện cổng đăng nhập trong box và chờ đến khi vào được. Trả về tài khoản đã đăng nhập.
export function gate(box, start = {}) {
  return new Promise((resolve) => {
    let email = '', name = '', creating = false, why = '', resendAt = 0, timer, verified = false;
    const show = (mode, note = '', error = '') => {
      clearInterval(timer);
      const S = {
        signin: { title: 'Sign in', text: '', body: emailBox(email) + input('password', 'Password', 'type="password" autocomplete="current-password" maxlength="72"') + '<label class="check"><input type="checkbox" id="g-show"> Show password</label>', go: 'Sign in', links: [['signup', 'Create an account'], ['code', 'Forgot password'], ['set', 'I have a code']] },
        signup: { title: 'Create an account', text: 'We will email you a code to confirm your address. You then choose a password.', body: input('name', 'Your name', `autocomplete="name" maxlength="80" value="${esc(name)}"`) + emailBox(email), go: 'Send code', links: [['set', 'I already have a code'], ['signin', 'Back to sign in']] },
        code: { title: 'Forgot password', text: 'We will email you a one-time code. Use it to set a new password.', body: emailBox(email), go: 'Send code', links: [['set', 'I already have a code'], ['signin', 'Back to sign in']] },
        set: verified
          ? { title: 'Set your password', text: 'Your code was accepted. Choose a password to finish.', body: newPass(), go: 'Save password and continue', links: [] }
          : { title: 'Enter your code', text: 'The code is in the email we sent you. Check the spam folder too.', body: emailBox(email) + input('token', 'Code from the email', 'inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]{6,12}" maxlength="12"') + newPass(), go: 'Save password and continue', links: [['resend', 'Send a new code'], ['signin', 'Back to sign in']] },
        blocked: { title: why === 'pending' ? 'Waiting for approval' : 'No access', text: why === 'pending' ? `Your account <b>${esc(email)}</b> is ready. An admin needs to approve it before you can see the project.` : `<b>${esc(email)}</b> has no access to this project. Ask your admin to turn the account on.`, body: '', go: 'Check again', links: [['out', 'Sign in with another account']] },
        offline: { title: 'Could not connect', text: '', body: '', go: 'Try again', links: [['out', 'Sign out']] },
        config: { title: 'Setup needed', text: '', body: '', go: '', links: [] },
      }[mode];
      box.innerHTML = `<div class="gate">${LOGO}<h1>Project Management</h1><form novalidate class="panel"><h2>${S.title}</h2>${S.text ? `<p>${S.text}</p>` : ''}${note ? `<p class="okbox" role="status">${esc(note)}</p>` : ''}${S.body}
        <p class="err" role="alert">${esc(error)}</p>${S.go ? `<button class="primary">${S.go}</button>` : ''}
        ${S.links.map(([k, l]) => `<button type="button" class="link" data-go="${k}">${l}</button>`).join('')}</form></div>`;
      const f = box.querySelector('form'), err = f.querySelector('.err'), val = (n) => f.elements[n]?.value ?? '';
      const fail = (text, field) => { err.innerHTML = `${icon('alert')}<span>${esc(text)}</span>`; if (field) { f.elements[field].setAttribute('aria-invalid', 'true'); f.elements[field].focus(); } };
      if (error) fail(error);
      const busy = async (fn) => {
        const b = [...f.querySelectorAll('button')]; b.forEach((x) => { x.disabled = true; }); f.setAttribute('aria-busy', 'true'); err.textContent = '';
        try { await fn(); } catch (e) { fail(e.message); } finally { f.removeAttribute('aria-busy'); b.forEach((x) => { x.disabled = false; }); }
      };
      const send = () => busy(async () => { await auth.sendCode(email, creating ? { name } : { create: false }); resendAt = Date.now() + 60000; show('set', `A code is on its way to ${email}. It can take a few minutes.`); });
      f.addEventListener('input', (e) => { e.target.removeAttribute('aria-invalid'); });
      f.querySelector('#g-show')?.addEventListener('change', (e) => { for (const n of ['password', 'again']) if (f.elements[n]) f.elements[n].type = e.target.checked ? 'text' : 'password'; });
      const again = f.querySelector('[data-go=resend]');
      if (again) { const tick = () => { const s = Math.ceil((resendAt - Date.now()) / 1000); again.disabled = s > 0; again.textContent = s > 0 ? `Send a new code (${s}s)` : 'Send a new code'; if (s <= 0) clearInterval(timer); }; timer = setInterval(tick, 1000); tick(); }
      f.addEventListener('click', async (e) => {
        const go = e.target.closest('[data-go]')?.dataset.go; if (!go) return;
        if (f.elements.email) email = val('email').trim(); if (f.elements.name) name = val('name').trim();
        if (go === 'signup') creating = true; else if (go === 'code') creating = false;
        if (go === 'out') { await auth.signOut(); show('signin'); } else if (go === 'resend') { if (!email) fail('Enter your email first.', 'email'); else await send(); } else show(go);
      });
      f.onsubmit = async (e) => {
        e.preventDefault();
        const bad = [...f.elements].find((x) => x.willValidate && !x.checkValidity());
        if (bad) { fail(bad.name === 'name' ? 'Enter your name.' : bad.name === 'email' ? 'Enter a valid email address.' : bad.name === 'token' ? 'Enter the code of at least 6 digits from the email.' : bad.name === 'password' && mode === 'set' ? 'The password needs at least 8 characters.' : 'Fill in this field.', bad.name); return; }
        if (f.elements.email) email = val('email').trim(); if (f.elements.name) name = val('name').trim();
        if (mode === 'code' || mode === 'signup') { await send(); return; }
        if (mode === 'set') {
          if (val('password') !== val('again')) { fail('The two passwords do not match.', 'again'); return; }
          await busy(async () => {
            const pass = val('password');
            if (!verified) { await auth.useCode(email, val('token').replace(/\s/g, '')); verified = true; }
            // Mã chỉ dùng được một lần, nên nếu mật khẩu bị từ chối thì chỉ hỏi lại mật khẩu.
            try { await auth.setPassword(pass); } catch (x) { show('set', '', x.message); return; }
            verified = false; await enter();
          });
          return;
        }
        await busy(async () => { if (mode === 'signin') await auth.signIn(email, val('password')); await enter(); });
      };
      (f.querySelector('input:not([type=checkbox])[value=""],input:not([type=checkbox]):not([value])') ?? f.querySelector('.primary'))?.focus();
    };
    const enter = async () => {
      let r; try { r = await auth.whoAmI(); } catch (e) { show('offline', '', e.message); return; }
      if (r.account) { clearInterval(timer); resolve(r.account); } else if (r.blocked) { const again = why === r.why && box.querySelector('[data-go=out]'); email = r.blocked; why = r.why; show('blocked', again && why === 'pending' ? 'Not approved yet. Please check again later.' : ''); } else show('signin');
    };
    if (start.error) show('config', '', start.error); else enter();
  });
}
