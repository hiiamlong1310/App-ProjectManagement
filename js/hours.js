// Giờ làm việc của công ty. Nằm trong bản ghi settings/hours; chưa ai sửa thì dùng khung có sẵn ở đây.
// Ngoài khung này, cuối tuần và ngày lễ đều tính là tăng ca.
import { store } from './store.js';
import { parse } from './util.js';
import { holidayOn } from './holidays.js';
import { blocks, byTask, momentOf } from './plan.js';

// Từ thứ Hai tới Chủ nhật: [bắt đầu, kết thúc] tính bằng phút, null là ngày nghỉ.
const LONG = [480, 1080], USUAL = [LONG, LONG, LONG, LONG, [480, 1020], null, null];
const fine = (x) => (Array.isArray(x) && x.length === 2 && x.every(Number.isInteger) && x[0] >= 0 && x[0] < x[1] && x[1] <= 1440 ? x : null);
export const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export const workHours = () => { const days = store.get('settings', 'hours')?.days; return Array.isArray(days) && days.length === 7 ? days.map(fine) : USUAL; };
export const shiftOn = (day, off, week = workHours()) => (holidayOn(day, off) ? null : week[(parse(day).getDay() + 6) % 7]);
// Khung giờ để mở lịch: ngày nghỉ thì mượn khung của ngày thường, để vẫn thấy từ sáng.
export const usualShift = () => workHours().find(Boolean) ?? LONG;
export const saveHours = (days) => store.save('settings', { ...store.get('settings', 'hours'), id: 'hours', days });

// Khối giờ của mọi người, dùng chung cho Today, form công việc và Report. Chỉ tính lại khi dữ liệu đổi hoặc sang phút mới.
//   now: phút hiện tại (plan.js), list: mọi khối giờ, of: khối giờ của từng công việc.
let memo = null; store.addEventListener('change', () => { memo = null; });
export function planNow() { const now = momentOf(); if (memo?.now !== now) { const list = blocks(store.all('plans'), store.all('tasks'), now); memo = { now, list, of: byTask(list) }; } return memo; }
