# Quản lý dự án

Web app tĩnh: tiến độ hàng ngày của từng người, Kanban, Gantt, layout thiết bị, kế hoạch sản xuất và tỉ lệ lỗi.
Giao diện app dùng tiếng Anh. Mã nguồn không chứa dữ liệu. Dữ liệu nằm trong thư mục SharePoint của công ty.

## Giao diện
Màu pastel khai báo ở đầu `css/app.css` (mỗi tông có 3 mức: nền, mảng màu, chữ), icon ở `js/icons.js`. Có sẵn chế độ tối theo cài đặt của máy.

## Chạy thử trên máy
`python3 -m http.server 8080`, rồi mở http://localhost:8080. Không cần cài thư viện hay build.
Kiểm tra tự động: `npm test`.

## Đưa lên GitHub Pages
Settings > Pages > Deploy from a branch > `main` / root. Repo private cần gói GitHub trả phí để dùng Pages.
Trang Pages ai có địa chỉ cũng mở được, nhưng chỉ thấy dữ liệu mẫu nếu không có quyền vào thư mục.

## Hai cách kết nối dữ liệu
1. **Thư mục trên máy (không cần link, không cần IT đăng ký app).** Vào Data, bấm Choose folder rồi chọn thư mục. Muốn cả nhóm dùng chung thì chọn thư mục được OneDrive đồng bộ. Cần Chrome hoặc Edge trên máy tính.
2. **Đăng nhập Microsoft (cần IT).** IT đăng ký app loại Single-page application trong Microsoft Entra, redirect URI là `https://<địa chỉ app>/auth.html`, quyền delegated `Files.ReadWrite.All`. Điền `clientId` và `tenant` vào `config.js`. Khi đó chỉ cần dán link và đăng nhập. Phần này mới kiểm tra với máy chủ giả, chưa chạy với Microsoft thật.

Chỉ có link thì chưa đủ để đọc ghi: Microsoft Graph luôn yêu cầu đăng nhập với OneDrive for Business và SharePoint.

## Dữ liệu được lưu thế nào
Mỗi bản ghi là một file JSON: `tasks/`, `updates/`, `daily/`, `equipment/`, `eqlog/`, `members/`, `lines/`, `settings/`.
App tự đọc lại mỗi 20 giây và báo khi có người vừa sửa cùng mục. Nếu hai máy sửa cùng mục trước khi OneDrive đồng bộ kịp, OneDrive có thể tạo bản sao file, và app sẽ báo trong mục Data.
"Who are you?" chỉ để ghi tên, không phải đăng nhập. Ai có quyền sửa thư mục đều sửa được mọi mục.
