# Quản lý dự án

Web app tĩnh: tiến độ hàng ngày và lịch làm việc trong ngày của từng người, Kanban, Gantt, ma trận Eisenhower, báo cáo bằng biểu đồ và thư viện tài liệu dạng sơ đồ nhánh.
Giao diện app dùng tiếng Anh. Mã nguồn không chứa dữ liệu. Dữ liệu nằm trong Supabase của nhóm, hoặc trong thư mục SharePoint nếu không dùng Supabase.

## Giao diện
Màu pastel khai báo ở đầu `css/app.css` (mỗi tông có 3 mức: nền, mảng màu, chữ), icon ở `js/icons.js`. Có sẵn chế độ tối theo cài đặt của máy.

## Một công việc gồm
Tên, Assignee, Start date, Due date (CP), Time needed, Priority (Normal, High), Important (Low, High), tiến độ, trạng thái, lý do khi Blocked, thẻ (Tags), link và ghi chú.
- Dán link vào thì app đọc địa chỉ và hiện loại file (Excel, PDF, PowerPoint...). App không mở file. Link rút gọn không có dấu hiệu nào thì hiện là Web page.
- **Time needed** là tổng số giờ cần để làm xong, không bắt buộc. Bỏ trống thì Report lấy theo số giờ đã xếp trong lịch.
- Thanh tiến độ càng cao màu càng đậm. Hoạt ảnh tự tắt khi máy bật chế độ giảm chuyển động.
- Các ô nhập riêng (gợi ý tên, lịch, thời gian cần, ô link, thanh tiến độ, việc nhỏ) nằm ở `js/pickers.js`.

### Việc nhỏ (sub task)
- Mỗi việc nhỏ có ô đánh dấu, người làm và hạn riêng. Không chọn người hoặc hạn thì theo việc chính.
- Có việc nhỏ thì % của việc chính tự tính: số việc nhỏ đã xong chia cho tổng số. Xong hết thì việc chính thành Done.
- Việc nhỏ giao cho người khác hiện trong phần của người đó ở Today, và tính vào khối lượng việc của họ ở Report.
- Việc nhỏ lưu ngay trong bản ghi của việc chính (`subs`), không thành bản ghi riêng.

### Thẻ (Tags)
- Gõ thẻ gì cũng được trong ô **Tags** của New task hoặc của công việc, rồi Enter hoặc dấu phẩy. Dấu `#` không bắt buộc. Tối đa 10 thẻ một việc, mỗi thẻ 40 ký tự.
- Thẻ hay dùng hiện sẵn dưới ô để bấm. Khi gõ, app gợi ý thẻ đã có kèm số việc đang dùng. Khác chữ hoa, chữ thường vẫn là một thẻ, và app giữ cách viết đã có.
- Member gắn thẻ cho việc của mình, không cần duyệt. Supervisor và Admin gắn cho mọi việc. Đổi thẻ không gửi thông báo.
- Lọc: nhóm **Tags** ở menu trái của Kanban, Gantt, Eisenhower, Report. Tạo việc mới khi đang lọc thì việc nhận luôn thẻ đó.
- Bấm vào một thẻ trên công việc để mở Search với thẻ đó.
- Gộp thẻ: **Settings > Tags** (hoặc **Data** khi không dùng Supabase), chỉ Supervisor và Admin. Chọn các thẻ cùng nghĩa rồi bấm **Merge**, hoặc chọn một thẻ để đổi tên, bỏ khỏi mọi việc. App gợi ý sẵn các thẻ chỉ khác nhau dấu, dấu cách hoặc gạch nối. Gộp xong không hoàn tác được.
- Quy tắc của thẻ nằm ở `js/tags.js`.

### Việc lặp lại (Repeat)
- Gạt **Repeat** cạnh ô Due date trong New task hoặc trong công việc, rồi chọn hàng ngày, hàng tuần (chọn được nhiều thứ) hoặc hàng tháng. Dòng **Next** cho biết ba lần kế tiếp.
- Tới ngày, app tự tạo việc mới khi có người đầu tiên mở app, kể cả khi việc trước chưa xong. Nhiều người mở cùng lúc cũng chỉ có một việc. App đóng nhiều ngày thì chỉ tạo lần gần nhất, không tạo dồn.
- Việc mới chép tên, người làm, Time needed, Priority, Important, thẻ, link, ghi chú và việc nhỏ (chưa đánh dấu) của việc mới nhất. Sửa việc mới nhất thì các lần sau theo bản đã sửa. Việc tự tạo không gửi thông báo.
- Dừng: tắt nút gạt rồi Save. Bật lại lúc nào cũng được, lần kế tiếp luôn sau ngày bật. Xóa việc mới nhất cũng dừng lặp.
- Lịch sử nối với nhau: mở lần nào cũng thấy **Daily updates** của mọi lần, bấm vào ngày để mở lần đó.
- Kanban chỉ giữ lần đã xong gần nhất ở cột Done, Gantt xếp mọi lần vào một hàng, Search chỉ hiện lần đã xong gần nhất. Report vẫn đếm đủ.
- Member đặt lặp lại cho việc của mình, không cần duyệt. Luật tính ngày nằm ở `js/repeat.js`.

### Báo cáo ngày (Daily updates)
- Nhập được từ mọi tab: mở công việc rồi bấm **Add update**. Trong Search, chọn công việc rồi `Ctrl + Enter`. Ở Today vẫn có nút ngay trên dòng của việc.
- Quên nhập hôm trước thì đổi ô **Day** để ghi bù. Ghi bù cho ngày cũ không kéo lùi tiến độ hiện tại.

## Tab Today | Schedule
Bên trái là việc của từng người, bên phải là lịch theo giờ của ngày đang xem. Nút **Tasks, Both, Schedule** ở hàng tiêu đề chọn phần muốn xem, mỗi máy nhớ riêng.

**Xếp giờ cho một việc**
- Kéo việc từ danh sách vào lịch. Khối giờ mới dài bằng phần chưa xếp của việc đó, tối đa 4 giờ; chưa có Time needed thì theo lần trước, hoặc 1 giờ.
- Kéo khối để đổi giờ, kéo mép trên hoặc mép dưới để đổi độ dài. Mỗi bước 15 phút. Khối luôn nằm ở cột của người làm việc đó; muốn đổi người thì đổi Assignee trong công việc. Kéo trên khoảng trống để tạo khối mới, rồi chọn việc hoặc gõ tên việc mới.
- Không kéo cũng được: bấm **Plan** trên dòng của việc, nút (+) cạnh tên trong lịch, hoặc bấm vào khối để chọn ngày, giờ. Trên điện thoại thì chạm vào một giờ.
- Bàn phím: Enter mở khung chọn giờ, mũi tên lên xuống để dời, Shift và mũi tên để đổi độ dài, Delete để bỏ. Lỡ tay thì bấm **Undo** trong câu báo.
- Ngày còn trống thì có nút chép lịch của ngày gần nhất.

**Đọc lịch**
- Dưới tên mỗi người là số giờ đã xếp, giờ tăng ca, và đang bận hay rảnh tới lúc nào.
- **Planned to finish today** liệt kê việc dự kiến xong trong ngày, theo giờ. App chỉ báo giờ xong khi lịch đã đủ chỗ cho cả việc. Quá giờ mà chưa xong thì hiện **Should be done by now**.
- Mở công việc ở tab nào cũng thấy các giờ đã xếp và giờ dự kiến xong.

Member xếp lịch của mình, Supervisor và Admin xếp cho mọi người. Ai cũng xem được lịch của nhau. Cách tính nằm ở `js/plan.js`, giao diện ở `js/views/schedule.js`.

## Nút (+)
Gõ tên rồi Enter, khung vẫn mở để thêm tiếp. **More options** mở form đầy đủ với những gì đã chọn.

| Chỗ bấm | Việc mới nhận sẵn |
| --- | --- |
| Cột Kanban | Trạng thái của cột |
| Ô Eisenhower | Priority và Important của ô |
| Tên người ở Today, Gantt, Report | Người đó. Ở Today còn lấy ngày đang xem làm Start date |
| Tên người trong lịch | Khối giờ mới của người đó, ở chỗ trống gần nhất |
| Một công việc | Người, ngày, Priority, Important, thẻ của việc đó. Chọn **Sub task** để thêm việc nhỏ vào chính việc đó |
| Một ô trong Library | Nhánh mới nằm dưới ô đó. Dán link thì tên lấy theo tên file |

## Tìm nhanh
Nút **Search** ở hàng tiêu đề của mọi tab, phím `Ctrl + K`, hoặc phím `/` (riêng ở Library, phím này mở ô tìm của Library).
- Tìm công việc, việc nhỏ, thẻ, tài liệu trong Library và cả tên tab. Không phân biệt dấu, không cần đúng thứ tự từ. Gõ nhầm một hai chữ thì gợi ý tên gần giống.
- Gõ trộn được tên việc, người, trạng thái, hạn (`late`, `today`, `tomorrow`), ghi chú, lý do Blocked, nội dung Daily updates và tên file. Ví dụ: `ha blocked`.
- Gõ `#` và tên thẻ, hoặc bấm vào thẻ ở hàng dưới tên người. Chọn nhiều thẻ thì chỉ còn việc có đủ các thẻ đó.
- Không muốn gõ thì bấm Overdue, Blocked, Due in 7 days... hoặc tên một người. Số trên nút là số dòng sẽ còn lại.
- Mũi tên để chọn, Enter để mở, Esc để đóng. Ctrl + Enter: với công việc thì nhập báo cáo ngày, với tài liệu thì mở thẳng file. Không có kết quả thì Enter mở form tạo việc với tên vừa gõ.
- Khớp ở tên đứng trước, việc đã xong đứng sau. Cách tìm nằm ở `js/search.js`, giao diện ở `js/views/search.js`.

## Người xem mặc định
- Today | Schedule, Kanban, Gantt, Eisenhower và Report mở ra với việc của chính mình. Chọn **Everyone** hoặc người khác thì lựa chọn đó giữ nguyên khi đổi tab, tới khi tải lại trang.
- Ô **Find a name** ở mục People: gõ một phần tên, không cần dấu, rồi nhấn Enter để chọn người đầu tiên, hoặc bấm vào người muốn xem. Tìm được cả người đang ẩn sau nút More. Esc để xóa chữ.
- Muốn mở ra với cả nhóm như trước: tắt nút gạt **Show my tasks by default** trong **Settings** (hoặc **Data** khi không dùng Supabase). Cài đặt lưu riêng trên từng máy.
- Tên có phần trong ngoặc, ví dụ `An Nguyễn (Nguyễn Văn An)`, hiện là `An Nguyễn` ở thanh chọn người. Hai người trùng tên khi bỏ ngoặc thì vẫn hiện đủ.

## Nút gạt Summary
Mỗi tab nhớ riêng, trên từng máy. Bật lên thì mỗi việc còn một dòng gồm người, tên, hạn và %. Report còn một bảng, mỗi người một dòng. Library còn tên các ô.

## Giờ làm việc, ngày và ngày nghỉ lễ
- Giờ làm việc từng ngày trong tuần sửa ở **Settings > Working hours** (hoặc **Data** khi không dùng Supabase), chỉ Supervisor và Admin. Có sẵn: thứ Hai tới thứ Năm 08:00 – 18:00, thứ Sáu 08:00 – 17:00. Giờ đã xếp ngoài khung này, ngày nghỉ và ngày lễ đều tính là tăng ca. App không trừ giờ nghỉ trưa.
- Tuần bắt đầu từ thứ Hai. Gantt ở chế độ Week ghi số tuần theo ISO 8601: tuần 1 là tuần có thứ Năm đầu tiên của năm.
- Thứ Bảy, Chủ nhật tô đỏ. Ngày lễ kẻ sọc trên Gantt, kèm tên và ghi chú trên lịch.
- Danh sách ngày lễ sửa trong **Settings > Holidays**. Lịch Việt Nam có sẵn ở `js/holidays.js`: năm 2026, 2027 theo thông báo chính thức; năm 2028 đến 2035 tính theo âm lịch, cần đối chiếu khi có thông báo.
- Bấm vào một việc ở tab bất kỳ để xem lịch sử **Daily updates**: ngày nào, ai làm gì, có vấn đề gì.
- Màn hình rộng từ 1241px: các lựa chọn (ngày, người, tỉ lệ) nằm trong menu bên trái. Màn hình nhỏ hơn: nằm trên đầu nội dung.

## Tab Eisenhower
- Trục đứng là Priority (High ở trên), trục ngang là Important (High ở bên phải). Bốn ô: Do first, Schedule, Delegate, Later. Việc đã xong không hiện.
- Kéo thẻ sang ô khác, hoặc bấm cờ (Priority) và sao (Important) trên thẻ. Member chỉ xếp được việc của mình.

## Tab Report
Mọi người đều xem được. Chọn một người ở menu trái, hoặc bấm tên trên biểu đồ, để xem riêng người đó.

| Biểu đồ | Cách tính |
| --- | --- |
| Progress against plan | Kế hoạch: mỗi việc chạy đều từ 0 tới 100% qua các ngày làm việc từ Start tới Due (CP). Thực tế: nối các mốc % trong Daily updates và % hiện tại. Việc dài ngày có trọng số lớn hơn. |
| Task status | Số việc theo trạng thái. Phần **By tag** chia theo từng thẻ. Việc có nhiều thẻ được đếm ở mỗi thẻ, nên tổng có thể lớn hơn số việc. |
| Workload by person | Hai cột cho mỗi người: số việc chưa xong theo trạng thái, và số giờ còn phải làm (đã xếp lịch, chưa xếp). Đường đứt là mức trung bình. |
| Time per task | Mỗi việc mất bao lâu: phần đã làm, đã xếp lịch, chưa xếp, và giờ dự kiến xong. Việc xong trong 14 ngày gần nhất hiện tổng số giờ đã làm. Bấm vào một dòng để mở việc. |
| Planned hours | Giờ đã xếp của từng người trong tuần, tách riêng tăng ca. Hai khối chồng giờ nhau chỉ tính một lần. Bấm vào một ngày để mở lịch của ngày đó. |
| Who is free in the next 3 weeks | Số việc mỗi người có trong từng ngày làm việc sắp tới. Việc trễ hạn vẫn chiếm chỗ, tính từ hôm nay cho phần còn lại. |
| Daily updates | 10 ngày làm việc gần nhất. Vòng đỏ rỗng: hôm đó có việc đang làm mà không báo cáo. |
| Overdue and due soon | Việc trễ và việc tới hạn trong 7 ngày. Bấm vào một dòng để mở việc. |

Phần đã làm của một việc là số lớn hơn trong hai số: giờ đã qua trong lịch, và % tiến độ nhân với Time needed. Việc chưa có giờ nào không nằm trong Time per task; dòng đầu biểu đồ cho biết còn bao nhiêu việc như vậy.

Cuối tuần và ngày lễ trong Settings không tính là ngày làm việc. Công thức nằm ở `js/stats.js`, phần giờ ở `js/plan.js`.

Bấm một thẻ ở menu trái hoặc trong By tag để lọc báo cáo theo thẻ. Planned hours, Who is free và Daily updates vẫn đếm mọi việc, có ghi chú ngay trên biểu đồ.

## Tab Library
- Mỗi ô là một tài liệu hoặc một nhánh: tên, link, mô tả. Bấm vào ô để xem và mở file, bấm (+) để thêm nhánh, bấm số ở mép phải để mở hoặc thu gọn.
- Tìm nhanh: bấm phím `/` rồi gõ. Tìm theo tên, tên file, mô tả và nhánh cha, không phân biệt dấu. Khi gõ trong ô link của một công việc, app cũng gợi ý tài liệu trong Library.
- Di chuyển: kéo nền, cuộn chuột, Ctrl + cuộn để phóng to thu nhỏ. Bàn phím: mũi tên để đi giữa các ô, `+` và `-` để phóng.
- Admin và Supervisor sửa là có hiệu lực ngay. Mọi thay đổi của Member (thêm, sửa, chuyển, xóa) chờ Supervisor hoặc Admin duyệt; trong lúc chờ, mọi người vẫn thấy bản cũ.

## Thông báo
Chỉ có khi dùng Supabase, vì cần biết ai đang đăng nhập. Mỗi tài khoản có danh sách riêng, đã đọc ở máy này thì máy khác cũng thành đã đọc. Không ai xem được thông báo của người khác.
- **Việc của mình:** được giao việc hoặc việc nhỏ; người khác đổi ngày, Priority, Important, hoặc xóa việc của mình.
- **Phê duyệt:** có yêu cầu chờ mình duyệt; yêu cầu của mình được duyệt hay bị từ chối.
- **Vấn đề của nhóm** (Supervisor, Admin): việc bị Blocked, quá hạn, vừa hoàn thành.

Thông báo đã đọc tự xóa sau 14 ngày, chưa đọc thì sau 45 ngày. **Pop-ups on this computer** trong bảng thông báo bật thông báo nổi của Windows: chỉ hiện khi app đang mở trong một tab, kể cả khi đang làm việc ở cửa sổ khác.

## Chạy thử trên máy
`python3 -m http.server 8080`, rồi mở http://localhost:8080. Không cần cài thư viện hay build.
Kiểm tra tự động: `npm test`.

## Đưa lên GitHub Pages
Settings > Pages > Deploy from a branch > `main` / root. Repo private cần gói GitHub trả phí để dùng Pages.
Trang Pages ai có địa chỉ cũng mở được, nhưng chỉ thấy dữ liệu mẫu hoặc cổng đăng nhập.

## Đăng nhập và cơ sở dữ liệu Supabase
Điền `supabase.url` và `supabase.key` trong `config.js` thì app bắt buộc đăng nhập. Ai cũng tự đăng ký được, admin duyệt rồi mới xem được dữ liệu. App phân quyền Admin, Supervisor, Member và dùng chung một cơ sở dữ liệu. Member tạo được việc mới, tự đổi tên và bộ phận của mình; đổi ngày, xóa, giao cho người khác hoặc sửa Library thì phải được duyệt. Để trống thì app chạy như cũ với dữ liệu mẫu hoặc thư mục trên máy.
Cách cài đặt từng bước: [supabase/README.md](supabase/README.md). File đính kèm được lưu dưới dạng link trong công việc và báo cáo ngày.

## Hai cách kết nối dữ liệu khi không dùng Supabase
1. **Thư mục trên máy (không cần link, không cần IT đăng ký app).** Vào Data, bấm Choose folder rồi chọn thư mục. Muốn cả nhóm dùng chung thì chọn thư mục được OneDrive đồng bộ. Cần Chrome hoặc Edge trên máy tính.
2. **Đăng nhập Microsoft (cần IT).** IT đăng ký app loại Single-page application trong Microsoft Entra, redirect URI là `https://<địa chỉ app>/auth.html`, quyền delegated `Files.ReadWrite.All`. Điền `clientId` và `tenant` vào `config.js`. Khi đó chỉ cần dán link và đăng nhập. Phần này mới kiểm tra với máy chủ giả, chưa chạy với Microsoft thật.

Chỉ có link thì chưa đủ để đọc ghi: Microsoft Graph luôn yêu cầu đăng nhập với OneDrive for Business và SharePoint.

## Dữ liệu được lưu thế nào
Mỗi bản ghi là một file JSON: `tasks/`, `updates/`, `plans/` (lịch của một người trong một ngày), `members/`, `settings/`, `library/`.
App tự đọc lại mỗi 20 giây và báo khi có người vừa sửa cùng mục. Nếu hai máy sửa cùng mục trước khi OneDrive đồng bộ kịp, OneDrive có thể tạo bản sao file, và app sẽ báo trong mục Data.
Khi không dùng Supabase, "Who are you?" chỉ để ghi tên, không phải đăng nhập. Ai có quyền sửa thư mục đều sửa được mọi mục.
