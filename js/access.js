// Quyền của người đang dùng app. Ở đây chỉ để ẩn hoặc khóa nút cho dễ dùng.
// Quyền thật được chặn trong supabase/schema.sql; sửa quy tắc thì phải sửa cả hai nơi.
export const ROLES = [['admin', 'Admin'], ['supervisor', 'Supervisor'], ['member', 'Member']];
// Dữ liệu mẫu và thư mục trên máy không có đăng nhập, nên mặc định được làm mọi việc.
export const access = { role: 'admin', memberId: '', email: '' };
export const isAdmin = () => access.role === 'admin';
export const isManager = () => access.role === 'admin' || access.role === 'supervisor';
export const canUpdate = (task) => isManager() || (!!access.memberId && task?.memberId === access.memberId);
