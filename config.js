export default {
  // Cơ sở dữ liệu Supabase. Để trống thì app chạy với dữ liệu mẫu, không có đăng nhập.
  // Lấy ở Supabase > Settings > API Keys. key là khóa CÔNG KHAI (sb_publishable_...), để lộ không sao vì quyền được chặn trong cơ sở dữ liệu.
  // Tuyệt đối không điền secret key, service_role hay mật khẩu vào đây: file này ai cũng xem được.
  supabase: { url: 'https://nksspjgmuxavqqyabbps.supabase.co', key: 'sb_publishable_HlPUL8oEmmlOiPxJ8UleKQ_7zjPcoHR' },

  // Kết nối SharePoint qua Microsoft, chỉ điền sau khi IT đăng ký app trong Microsoft Entra. Đây không phải mật khẩu.
  // Không ghi link thư mục hay dữ liệu công ty vào file này.
  clientId: '',
  tenant: 'organizations', // nên thay bằng tenant ID của công ty
  scopes: ['Files.ReadWrite.All'],
};
