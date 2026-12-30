# Quản lý dự án

Web app tĩnh: tiến độ hàng ngày của từng người, Kanban, Gantt, ma trận Eisenhower và báo cáo bằng biểu đồ.
Giao diện app dùng tiếng Anh. Mã nguồn không chứa dữ liệu. Dữ liệu nằm trong Supabase của nhóm, hoặc trong thư mục SharePoint nếu không dùng Supabase.

## Giao diện
Màu pastel khai báo ở đầu `css/app.css` (mỗi tông có 3 mức: nền, mảng màu, chữ), icon ở `js/icons.js`. Có sẵn chế độ tối theo cài đặt của máy.

## Một công việc gồm
Tên, Assignee, Start date, Due date (CP), Priority (Normal, High), Important (Low, High), tiến độ, trạng thái, lý do khi Blocked, link và ghi chú.
- Dán link vào thì app đọc địa chỉ và hiện loại file (Excel, PDF, PowerPoint...). App không mở file. Link rút gọn không có dấu hiệu nào thì hiện là Web page.
- Thanh tiến độ càng cao màu càng đậm. Hoạt ảnh tự tắt khi máy bật chế độ giảm chuyển động.
- Các ô nhập riêng (gợi ý tên, lịch, ô link, thanh tiến độ) nằm ở `js/pickers.js`.

## Ngày và ngày nghỉ lễ
- Tuần bắt đầu từ thứ Hai. Gantt ở chế độ Week ghi số tuần theo ISO 8601: tuần 1 là tuần có thứ Năm đầu tiên của năm.
- Thứ Bảy, Chủ nhật tô đỏ. Ngày lễ kẻ sọc trên Gantt, kèm tên và ghi chú trên lịch.
- Danh sách ngày lễ sửa trong **Settings > Holidays**. Lịch Việt Nam có sẵn ở `js/holidays.js`: năm 2026, 2027 theo thông báo chính thức; năm 2028 đến 2035 tính theo âm lịch, cần đối chiếu khi có thông báo.
- Bấm vào một việc ở Today, Kanban hay Gantt để xem lịch sử **Daily updates**: ngày nào, ai làm gì, có vấn đề gì.
- Màn hình rộng từ 1241px: các lựa chọn (ngày, người, tỉ lệ) nằm trong menu bên trái. Màn hình nhỏ hơn: nằm trên đầu nội dung.

## Tab Eisenhower
- Trục đứng là Priority (High ở trên), trục ngang là Important (High ở bên phải). Bốn ô: Do first, Schedule, Delegate, Later. Việc đã xong không hiện.
- Kéo thẻ sang ô khác, hoặc bấm cờ (Priority) và sao (Important) trên thẻ. Member chỉ xếp được việc của mình.

## Tab Report
Mọi người đều xem được. Chọn một người ở menu trái, hoặc bấm tên trên biểu đồ, để xem riêng người đó.

| Biểu đồ | Cách tính |
| --- | --- |
| Progress against plan | Kế hoạch: mỗi việc chạy đều từ 0 tới 100% qua các ngày làm việc từ Start tới Due (CP). Thực tế: nối các mốc % trong Daily updates và % hiện tại. Việc dài ngày có trọng số lớn hơn. |
| Task status | Số việc theo trạng thái. |
| Workload by person | Số việc chưa xong của từng người, chia theo trạng thái, kèm mức trung bình. |
| Who is free in the next 3 weeks | Số việc mỗi người có trong từng ngày làm việc sắp tới. Việc trễ hạn vẫn chiếm chỗ, tính từ hôm nay cho phần còn lại. |
| Daily updates | 10 ngày làm việc gần nhất. Vòng đỏ rỗng: hôm đó có việc đang làm mà không báo cáo. |
| Overdue and due soon | Việc trễ và việc tới hạn trong 7 ngày. Bấm vào một dòng để mở việc. |

Cuối tuần và ngày lễ trong Settings không tính là ngày làm việc. Công thức nằm ở `js/stats.js`.

## Chạy thử trên máy
`python3 -m http.server 8080`, rồi mở http://localhost:8080. Không cần cài thư viện hay build.
Kiểm tra tự động: `npm test`.

## Đưa lên GitHub Pages
Settings > Pages > Deploy from a branch > `main` / root. Repo private cần gói GitHub trả phí để dùng Pages.
Trang Pages ai có địa chỉ cũng mở được, nhưng chỉ thấy dữ liệu mẫu hoặc cổng đăng nhập.

## Đăng nhập và cơ sở dữ liệu Supabase
Điền `supabase.url` và `supabase.key` trong `config.js` thì app bắt buộc đăng nhập. Ai cũng tự đăng ký được, admin duyệt rồi mới xem được dữ liệu. App phân quyền Admin, Supervisor, Member và dùng chung một cơ sở dữ liệu. Member tạo được việc mới; đổi ngày, xóa hoặc giao cho người khác thì phải được duyệt. Để trống thì app chạy như cũ với dữ liệu mẫu hoặc thư mục trên máy.
Cách cài đặt từng bước: [supabase/README.md](supabase/README.md). File đính kèm được lưu dưới dạng link trong công việc và báo cáo ngày.

## Hai cách kết nối dữ liệu khi không dùng Supabase
1. **Thư mục trên máy (không cần link, không cần IT đăng ký app).** Vào Data, bấm Choose folder rồi chọn thư mục. Muốn cả nhóm dùng chung thì chọn thư mục được OneDrive đồng bộ. Cần Chrome hoặc Edge trên máy tính.
2. **Đăng nhập Microsoft (cần IT).** IT đăng ký app loại Single-page application trong Microsoft Entra, redirect URI là `https://<địa chỉ app>/auth.html`, quyền delegated `Files.ReadWrite.All`. Điền `clientId` và `tenant` vào `config.js`. Khi đó chỉ cần dán link và đăng nhập. Phần này mới kiểm tra với máy chủ giả, chưa chạy với Microsoft thật.

Chỉ có link thì chưa đủ để đọc ghi: Microsoft Graph luôn yêu cầu đăng nhập với OneDrive for Business và SharePoint.

## Dữ liệu được lưu thế nào
Mỗi bản ghi là một file JSON: `tasks/`, `updates/`, `members/`, `settings/`.
App tự đọc lại mỗi 20 giây và báo khi có người vừa sửa cùng mục. Nếu hai máy sửa cùng mục trước khi OneDrive đồng bộ kịp, OneDrive có thể tạo bản sao file, và app sẽ báo trong mục Data.
Khi không dùng Supabase, "Who are you?" chỉ để ghi tên, không phải đăng nhập. Ai có quyền sửa thư mục đều sửa được mọi mục.
