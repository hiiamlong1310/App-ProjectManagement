// Ngày nghỉ lễ. Danh sách nằm trong bản ghi settings/holidays; chưa ai sửa thì dùng lịch Việt Nam có sẵn ở đây.
import { store } from './store.js';
import { isDate } from './util.js';

const h = (start, end, name, note = '') => ({ id: `vn-${start}`, start, end, name, note });
const TET = 'Lunar New Year (Tet)', HUNG = 'Hung Kings Commemoration Day', APRIL = 'Reunification Day and Labour Day', JULY = 'War Invalids and Martyrs Day', NATIONAL = 'National Day', CULTURE = 'Vietnam Culture Day';
// Lịch chính thức. 2026: Thông báo 9441/TB-BNV. 2027: Thông báo 11483/TB-BNV và Bộ luật Lao động sửa đổi ngày 21/11/2026 (thêm 27/7 và 24/11).
const OFFICIAL = {
  2026: [h('2026-01-01', '2026-01-01', "New Year's Day"), h('2026-02-16', '2026-02-20', TET, 'First day of the lunar year: 17 Feb'), h('2026-04-26', '2026-04-27', HUNG, 'Mon 27 Apr is the day off in lieu'), h('2026-04-30', '2026-05-01', APRIL), h('2026-09-01', '2026-09-02', NATIONAL), h('2026-11-24', '2026-11-24', CULTURE, 'New public holiday from 2026')],
  2027: [h('2027-01-01', '2027-01-01', "New Year's Day"), h('2027-02-04', '2027-02-10', TET, 'First day of the lunar year: 6 Feb. Includes 2 days off in lieu'), h('2027-04-16', '2027-04-16', HUNG), h('2027-04-30', '2027-05-03', APRIL, 'Mon 3 May is the day off in lieu'), h('2027-07-27', '2027-07-27', JULY, 'New public holiday from 2027'), h('2027-09-02', '2027-09-03', NATIONAL), h('2027-11-24', '2027-11-24', CULTURE)],
};
// Năm chưa có thông báo: [ngày nghỉ đầu, mùng 1, mùng 4, 10/3 âm lịch], tính theo âm lịch Việt Nam (UTC+7).
const LUNAR = {
  2028: ['01-25', '26 Jan', '01-29', '04-04'], 2029: ['02-12', '13 Feb', '02-16', '04-23'], 2030: ['02-01', '2 Feb', '02-05', '04-12'], 2031: ['01-22', '23 Jan', '01-26', '04-01'],
  2032: ['02-10', '11 Feb', '02-14', '04-19'], 2033: ['01-30', '31 Jan', '02-03', '04-09'], 2034: ['02-18', '19 Feb', '02-22', '04-28'], 2035: ['02-07', '8 Feb', '02-11', '04-17'],
};
const EXPECTED = 'Expected dates. Check the official notice';
export function vietnam(y) {
  if (OFFICIAL[y]) return OFFICIAL[y];
  const [eve, first, fourth, hung] = LUNAR[y] ?? []; if (!eve) return [];
  return [['01-01', '01-01', "New Year's Day"], [eve, fourth, TET, `First day of the lunar year: ${first}. `], [hung, hung, HUNG], ['04-30', '05-01', APRIL], ['07-27', '07-27', JULY], ['09-02', '09-03', NATIONAL], ['11-24', '11-24', CULTURE]].map(([a, b, name, note = '']) => h(`${y}-${a}`, `${y}-${b}`, name, note + EXPECTED));
}

const fine = (x) => x && typeof x.name === 'string' && isDate(x.start) && isDate(x.end) && x.start <= x.end;
export const holidays = () => { const list = store.get('settings', 'holidays')?.list; return (Array.isArray(list) ? list.filter(fine) : [...vietnam(2026), ...vietnam(2027)]).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)); };
export const holidayOn = (day, list = holidays()) => list.find((x) => x.start <= day && day <= x.end);
// Năm gần nhất còn thiếu lịch Việt Nam, để nút trong Settings thêm một lần bấm.
export const missingYear = (from) => [...Object.keys(OFFICIAL), ...Object.keys(LUNAR)].find((y) => y >= String(from) && !holidays().some((x) => x.id.startsWith(`vn-${y}`)));
// change nhận danh sách mới nhất rồi trả về danh sách sau khi sửa, nên hai người sửa hai ngày lễ khác nhau không đè lên nhau.
export async function saveHolidays(change, force) {
  if (force) await store.refresh();
  return store.save('settings', { ...store.get('settings', 'holidays'), id: 'holidays', list: change(holidays()) });
}
