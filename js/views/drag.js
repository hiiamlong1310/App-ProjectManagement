// Kéo thả thẻ Kanban và Eisenhower bằng chuột: thẻ nhấc lên theo con trỏ, các thẻ khác trượt ra nhường chỗ, tự cuộn mượt khi kéo gần mép.
// Trên màn hình cảm ứng dùng ô trạng thái ở cuối thẻ, để không vướng thao tác vuốt.
export const EASE = 'cubic-bezier(.2,.8,.2,1)';
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const slide = (el, dx, dy) => { if (!calm() && (Math.abs(dx) > 1 || Math.abs(dy) > 1)) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: 240, easing: EASE }); };

// Sau khi vẽ lại màn hình: thẻ cùng cột trượt về chỗ mới, thẻ vừa sang cột khác thì hiện dần (cột có thanh cuộn nên không bay ngang được).
// Thanh tiến độ chạy từ số cũ tới số mới, nhãn mới (High priority, Important...) nảy nhẹ ra.
const ROWS = '.card,.rows li[data-id]';
const bar = (el) => (el.matches('.slim') ? el : el.querySelector('.meter')); // thẻ một dòng (Summary) giữ tiến độ ngay trên thẻ
const look = (el) => ({ p: bar(el)?.style.getPropertyValue('--p'), marks: [...el.querySelectorAll('.mark')].map((x) => x.textContent) });
// fly: thẻ sang ô khác thì bay từ chỗ cũ tới chỗ mới (Eisenhower, mọi ô cùng nằm trên một màn hình).
export function remember(root, fly = false) {
  const seen = new Map([...root.querySelectorAll(ROWS)].map((x) => [x.dataset.id, look(x)]));
  const old = new Map([...root.querySelectorAll('.card')].map((c) => [c.dataset.id, [c.getBoundingClientRect(), c.closest('.col')?.dataset.drop]]));
  return (next) => {
    if (calm()) return;
    for (const x of next.querySelectorAll(ROWS)) {
      const was = seen.get(x.dataset.id), now = look(x); if (!was) continue;
      if (was.p !== now.p) bar(x)?.animate([{ '--p': was.p }, { '--p': now.p }], { duration: 700, easing: EASE });
      x.querySelectorAll('.mark').forEach((m) => { if (!was.marks.includes(m.textContent)) m.animate([{ opacity: 0, transform: 'scale(.6)' }, { transform: 'scale(1.08)', offset: .65 }, { opacity: 1, transform: 'none' }], { duration: 380, easing: 'ease-out' }); });
    }
    if (!old.size) return;
    for (const c of next.querySelectorAll('.card')) {
      const [r, col] = old.get(c.dataset.id) ?? [], now = c.getBoundingClientRect();
      if (r && col === c.closest('.col').dataset.drop) slide(c, r.left - now.left, r.top - now.top);
      else if (fly && r && r.width) flyTo(c, r, now);
      else c.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
    }
  };
}

function flyTo(card, from, to) {
  const g = card.cloneNode(true); g.inert = true; g.classList.add('ghost', card.closest('.col').dataset.drop); g.querySelectorAll('[id]').forEach((e) => e.removeAttribute('id'));
  Object.assign(g.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  document.body.append(g); card.style.opacity = 0;
  g.animate([{ transform: 'none' }, { transform: `translate(${(to.left - from.left) / 2}px,${(to.top - from.top) / 2}px) scale(1.05)`, offset: .5 }, { transform: `translate(${to.left - from.left}px,${to.top - from.top}px)` }], { duration: 420, easing: EASE }).finished.catch(() => {}).finally(() => { g.remove(); card.style.opacity = ''; });
}

const EDGE = 96, SPEED = 1100; // vùng mép bắt đầu cuộn (px) và tốc độ tối đa (px mỗi giây)
export const pull = (p, from, to, edge = EDGE) => { const k = p < from + edge ? (p - from - edge) / edge : p > to - edge ? (p - to + edge) / edge : 0; const c = Math.max(-1, Math.min(1, k)); return c * Math.abs(c); };

// Một lần kéo: đi quá 6 px mới tính là kéo, nên bấm vẫn là bấm. begin(): bắt đầu kéo, trả về { to(x, y), end(giữ) }. Esc hoặc rời cửa sổ thì hủy.
export function session(e, begin) {
  const stop = new AbortController(), on = (type, fn) => addEventListener(type, fn, { signal: stop.signal }); let drag = null;
  const finish = (keep) => { stop.abort(); drag?.end(keep); };
  on('pointermove', (ev) => {
    if (ev.pointerId !== e.pointerId) return;
    if (!drag) { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 6) return; drag = begin(); try { document.documentElement.setPointerCapture(e.pointerId); } catch { /* chuột đã nhả */ } }
    drag.to(ev.clientX, ev.clientY);
  });
  on('pointerup', () => finish(true)); on('pointercancel', () => finish(false)); on('blur', () => finish(false));
  on('keydown', (ev) => { if (ev.key === 'Escape' && drag) { ev.preventDefault(); finish(false); } });
}

export function dragCards(root, { setBusy, onMove }) {
  root.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.card[data-move]');
    if (card && !e.button && e.pointerType !== 'touch' && !e.target.closest('a,select')) session(e, () => lift(root, card, e.clientX, e.clientY, { setBusy, onMove }));
  });
}

function lift(root, card, x0, y0, { setBusy, onMove }) {
  const board = root.querySelector('.board,.matrix'), cols = [...root.querySelectorAll('.col')], base = card.getBoundingClientRect();
  const home = { col: card.closest('.col'), next: card.nextElementSibling }, ghost = card.cloneNode(true);
  let x = x0, y = y0, col = home.col, frame = 0, last = performance.now(); const carry = new Map();
  setBusy(true); getSelection()?.removeAllRanges(); document.documentElement.classList.add('dragging');
  ghost.inert = true; ghost.classList.add('ghost', col.dataset.drop); Object.assign(ghost.style, { left: `${base.left}px`, top: `${base.top}px`, width: `${base.width}px`, height: `${base.height}px` });
  document.body.append(ghost); card.classList.add('slot'); col.classList.add('over');
  const at = () => `translate(${x - x0}px,${y - y0}px) rotate(1.2deg)`;

  // Chuyển chỗ trống sang cột mới, đúng vị trí theo ngày hạn, các thẻ còn lại trượt theo.
  const enter = (next) => {
    if (next === col) return;
    const rest = [...col.querySelectorAll('.card'), ...next.querySelectorAll('.card')].filter((c) => c !== card), was = rest.map((c) => c.getBoundingClientRect()), list = next.querySelector('.cards');
    const before = next === home.col ? home.next : [...list.querySelectorAll('.card')].find((c) => c.dataset.end > card.dataset.end);
    list.insertBefore(card, before ?? null);
    col.classList.remove('over'); next.classList.add('over'); ghost.classList.replace(col.dataset.drop, next.dataset.drop); col = next;
    rest.forEach((c, i) => { const r = c.getBoundingClientRect(); slide(c, was[i].left - r.left, was[i].top - r.top); });
    for (const c of cols) c.querySelector('h3 b').textContent = c.querySelectorAll('.card').length;
  };
  const scroll = (el, axis, speed) => { // giữ phần lẻ để cuộn chậm vẫn mượt
    const k = `${axis}${cols.indexOf(el)}${el === board}`, sum = (carry.get(k) ?? 0) + speed, whole = Math.trunc(sum); carry.set(k, sum - whole); if (whole) el[axis] += whole;
  };
  const step = (now) => {
    const px = SPEED * Math.min(50, now - last) / 1000, b = board.getBoundingClientRect(); last = now;
    const inside = x >= b.left - 40 && x <= b.right + 40;
    enter(inside ? cols.reduce((best, c) => { const r = c.getBoundingClientRect(), far = Math.hypot(Math.max(r.left - x, x - r.right, 0), Math.max(r.top - y, y - r.bottom, 0)); return far < best[1] ? [c, far] : best; }, [home.col, Infinity])[0] : home.col);
    const list = col.querySelector('.cards'), r = list.getBoundingClientRect();
    if (inside && list.scrollHeight > list.clientHeight) scroll(list, 'scrollTop', pull(y, r.top, r.bottom) * px);
    if (board.scrollWidth > board.clientWidth) scroll(board, 'scrollLeft', pull(x, b.left, b.right) * px);
    const page = document.scrollingElement; if (page.scrollHeight > innerHeight) scroll(page, 'scrollTop', pull(y, 0, innerHeight) * px);
    ghost.style.transform = at(); frame = requestAnimationFrame(step);
  };
  frame = requestAnimationFrame(step);

  return {
    to(nx, ny) { x = nx; y = ny; },
    async end(keep) {
      cancelAnimationFrame(frame); if (keep) step(performance.now()), cancelAnimationFrame(frame); else enter(home.col);
      card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      const to = card.getBoundingClientRect();
      if (!calm()) await ghost.animate([{ transform: at() }, { transform: `translate(${to.left - base.left}px,${to.top - base.top}px)` }], { duration: 220, easing: EASE, fill: 'forwards' }).finished.catch(() => {});
      ghost.remove(); card.classList.remove('slot'); col.classList.remove('over'); document.documentElement.classList.remove('dragging');
      // Giữ thẻ ở cột mới trong lúc lưu. Lưu lỗi thì màn hình vẽ lại và thẻ tự về chỗ cũ.
      try { if (col !== home.col) await onMove(card.dataset.id, col.dataset.drop); } finally { setBusy(false); }
    },
  };
}
