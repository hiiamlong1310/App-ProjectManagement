// Quyền của người đang dùng app. Ở đây chỉ để ẩn hoặc khóa nút cho dễ dùng.
// Quyền thật được chặn trong supabase/schema.sql; sửa quy tắc thì phải sửa cả hai nơi.
export const ROLES = [['admin', 'Admin'], ['supervisor', 'Supervisor'], ['member', 'Member']];
// Dữ liệu mẫu và thư mục trên máy không có đăng nhập, nên mặc định được làm mọi việc.
export const access = { role: 'admin', memberId: '', email: '' };
export const isAdmin = () => access.role === 'admin';
export const isManager = () => access.role === 'admin' || access.role === 'supervisor';
// Bản schema.sql cũ (chưa có số schema) không cho Member tạo việc và không có bước duyệt.
export const hasRequests = () => access.schema >= 2;
// Bản 3 thêm Important và lý do Blocked cho Member.
export const hasExtras = () => isManager() || access.schema >= 3;
export const canCreate = () => isManager() || hasRequests();
// Bản 4 thêm việc nhỏ, Library và thông báo. Dữ liệu mẫu và thư mục trên máy không có đăng nhập nên luôn dùng được.
export const hasNew = () => !access.email || access.schema >= 4;
// Bản 5 cho mỗi người tự đổi tên và bộ phận của mình trong Settings, không cần duyệt, và cho Member gắn thẻ (tag) vào việc của mình.
export const canRename = () => isManager() || access.schema >= 5;
export const hasTags = canRename;
// Bản 6 thêm việc lặp lại và gộp thẻ. Cả hai cần hàm ở máy chủ, nên bản cũ thì ẩn với mọi người.
export const hasRepeat = () => !access.email || access.schema >= 6;
// Bản 7 thêm lịch trong ngày (plans) và giờ cần cho mỗi việc (need). Ai cũng xem được lịch của mọi người, Member chỉ xếp lịch của mình.
export const hasPlans = () => !access.email || access.schema >= 7;
export const canPlan = (who) => hasPlans() && !!who && (isManager() || access.memberId === who);
export const oldDatabase = () => isAdmin() && !!access.email && !(access.schema >= 7);
export const canUpdate = (task) => isManager() || (!!access.memberId && task?.memberId === access.memberId);
// Người giữ một việc nhỏ đánh dấu xong được, dù công việc là của người khác.
export const canTick = (task, sub) => canUpdate(task) || (!!access.memberId && sub.memberId === access.memberId);
