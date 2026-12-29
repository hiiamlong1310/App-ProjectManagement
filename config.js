// Chỉ điền sau khi IT đăng ký app trong Microsoft Entra. Đây không phải mật khẩu.
// Không ghi link thư mục hay dữ liệu công ty vào file này.
export default {
  clientId: '',
  tenant: 'organizations', // nên thay bằng tenant ID của công ty
  scopes: ['Files.ReadWrite.All'],
};
