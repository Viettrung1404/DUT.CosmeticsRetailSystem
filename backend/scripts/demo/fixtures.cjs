const {id}=require('../catalog/normalize.cjs');
const demoId=(kind,key)=>id(`demo-v1:${kind}:${key}`);
const ANCHOR=new Date('2026-10-27T03:00:00Z');
const ACTIVE_START=new Date('2026-10-01T00:00:00Z');
const ACTIVE_END=new Date('2027-10-27T00:00:00Z');
const FLASH_SALE_END=new Date('2030-12-31T16:59:59.999Z');

const SETTINGS=[
  {key:'loyalty_config',group:'loyalty',value:{point_rate:0.01,point_value_vnd:1}},
  {key:'loyalty_rewards',group:'loyalty',value:{rewards:[
    {code:'GLOWUP-5K',version:'demo-v1',pointsCost:5000,discountType:'FIXED_AMOUNT',discountValue:5000,minOrderAmount:100000,validityDays:30},
    {code:'GLOWUP-20K',version:'demo-v1',pointsCost:20000,discountType:'FIXED_AMOUNT',discountValue:20000,minOrderAmount:200000,validityDays:30},
  ]}},
  {key:'return_policy',group:'returns',value:{version:'demo-v1',allocation:'PROPORTIONAL',refundPointsAs:'POINTS',exchangeShippingFee:30000,quoteMinutes:30,allowDifferenceCod:true}},
  {key:'return_accounting',group:'returns',value:{earnedPointsReversal:'PROPORTIONAL',allowPointDebt:true,stats:'NET_CASH_VALUE',totalOrdersMode:'KEEP_COMPLETED_PURCHASES'}},
  {key:'carrier_tracking_urls',group:'shipping',value:{}},
];

const page=(slug,title,paragraphs)=>({id:demoId('page',slug),slug,title,content:paragraphs.map(p=>`<p>${p}</p>`).join(''),metaTitle:title+' | GlowUp',metaDescription:paragraphs[0].slice(0,160),isPublished:true});
const PAGES=[
  page('gioi-thieu','Về GlowUp',[
    'GlowUp là không gian mua sắm mỹ phẩm kết hợp website và hệ thống năm cửa hàng. Bạn có thể khám phá sản phẩm theo danh mục, thương hiệu và các lựa chọn dung tích, màu sắc.',
    'Mỗi trang sản phẩm hiển thị thông tin quy cách, giá và bộ ảnh để bạn đối chiếu trước khi đặt hàng. Thông tin thành phần được trình bày theo dữ liệu công bố của sản phẩm.',
    'Đội ngũ tại cửa hàng hỗ trợ kiểm tra biến thể, tra cứu đơn mua và tiếp nhận yêu cầu sau bán hàng. Các quyền lợi thành viên được quản lý trong tài khoản GlowUp của bạn.',
  ]),
  page('lien-he','Liên hệ và hệ thống cửa hàng',[
    'Bạn có thể gửi yêu cầu hỗ trợ từ tài khoản GlowUp, kèm mã đơn hàng và nội dung cần xử lý. Không gửi mật khẩu, mã xác thực hoặc thông tin thẻ trong nội dung yêu cầu.',
    'Hệ thống có cửa hàng tại Hai Bà Trưng, Cầu Giấy, Quận 1, Hải Châu và Thủ Đức. Kho tổng phục vụ nhập hàng và điều phối; kho không mở quầy bán lẻ.',
    'Vui lòng xem địa chỉ và giờ hoạt động của từng chi nhánh trước khi đến. Đối với đổi trả, chuẩn bị mã đơn và thông tin sản phẩm để nhân viên tra cứu nhanh hơn.',
  ]),
  page('huong-dan-mua-hang','Hướng dẫn mua hàng',[
    'Chọn danh mục hoặc thương hiệu, mở trang sản phẩm và kiểm tra đúng dung tích, màu sắc, quy cách. Thêm biến thể cần mua vào giỏ hoặc danh sách yêu thích.',
    'Ở bước thanh toán, kiểm tra số lượng, địa chỉ nhận hàng, ưu đãi và số tiền cuối cùng. Mã giảm giá và điểm được áp dụng theo điều kiện hiển thị; giá được xác nhận lại trước khi tạo đơn.',
    'Sau khi đặt hàng, vào mục đơn hàng để theo dõi tiến độ. Khách có thể hủy đơn đang chờ xác nhận. Nếu đơn đã sang bước xử lý tiếp theo, gửi yêu cầu để cửa hàng hỗ trợ.',
  ]),
  page('phuong-thuc-thanh-toan','Phương thức thanh toán',[
    'Đơn hàng trực tuyến hiện hỗ trợ thanh toán khi nhận hàng (COD). Chỉ lựa chọn phương thức đang được hiển thị ở bước thanh toán.',
    'Tại cửa hàng, nhân viên thông báo các phương thức được chấp nhận tại quầy và xác nhận tổng tiền trước khi hoàn tất giao dịch. Giữ lại thông tin đơn và chứng từ thanh toán để đối chiếu.',
    'Không chuyển tiền qua đường dẫn hoặc tài khoản do người lạ gửi. Khi cần kiểm tra giao dịch, sử dụng thông tin đơn được lưu trong tài khoản GlowUp.',
  ]),
  page('chinh-sach-giao-hang','Giao hàng và phí vận chuyển',[
    'Phí vận chuyển chuẩn là 30.000 đồng. Tính trên tiền hàng sau ưu đãi, mã giảm giá và điểm, GlowUp hỗ trợ 15.000 đồng từ 129.000 đồng, hỗ trợ 25.000 đồng từ 359.000 đồng và miễn phí từ 459.000 đồng. Chương trình miễn phí riêng có thể áp dụng. Phí thực tế theo báo giá tại bước thanh toán.',
    'Địa chỉ và số điện thoại nhận hàng phải đầy đủ để hỗ trợ bàn giao. Phí và tổng tiền được hiển thị ở bước xác nhận đơn trước khi bạn đặt hàng.',
    'Bạn có thể theo dõi các mốc xác nhận, xử lý, đang giao và đã giao trong tài khoản. Thời gian nhận hàng phụ thuộc khu vực và tình trạng bàn giao; GlowUp không cam kết thời gian khi đơn chưa được xác nhận.',
  ]),
  page('chinh-sach-doi-tra','Hỗ trợ đổi trả',[
    'Thời hạn gửi yêu cầu đổi trả phụ thuộc lý do và phiên bản chính sách của đơn. Theo chính sách hiện hành, tính từ khi giao hàng theo ghi nhận của hệ thống, hàng hỏng khi vận chuyển có hạn 2 ngày, giao nhầm hoặc đổi ý 7 ngày, sản phẩm lỗi hoặc dị ứng 14 ngày, hàng hết hạn 30 ngày. Mở đơn đã giao hoặc hoàn tất để kiểm tra lý do, số lượng, tình trạng sử dụng và bằng chứng cần cung cấp cho từng mặt hàng trước khi gửi yêu cầu.',
    'Yêu cầu được kiểm tra trước khi chấp thuận. Giữ nguyên bao bì, phụ kiện và thông tin lô nếu còn; tình trạng thực nhận quyết định khả năng nhập lại kho hoặc phương án xử lý.',
    'Số tiền được tính theo phần giá trị thực trả của mặt hàng, sau phân bổ ưu đãi và điểm. Điểm và quyền lợi được đối soát khi yêu cầu hoàn tất; đổi sang mặt hàng khác cần xác nhận báo giá mới.',
  ]),
  page('chinh-sach-bao-mat','Thông tin tài khoản và quyền riêng tư',[
    'GlowUp sử dụng thông tin tài khoản, địa chỉ và đơn mua để phục vụ đăng nhập, giao hàng, chăm sóc sau bán hàng và chương trình thành viên.',
    'Bạn nên sử dụng mật khẩu riêng, không chia sẻ mã xác thực và đăng xuất trên thiết bị dùng chung. Chỉ cập nhật địa chỉ nhận hàng trong phiên đăng nhập của chính bạn.',
    'Khi cần tra cứu hoặc đề nghị xử lý thông tin của mình, gửi yêu cầu hỗ trợ từ tài khoản để được xác minh. Không công khai địa chỉ, số điện thoại hoặc thông tin giao dịch trong đánh giá sản phẩm.',
  ]),
  page('dieu-khoan-su-dung','Điều kiện sử dụng GlowUp',[
    'Vui lòng kiểm tra sản phẩm, biến thể, số lượng và thông tin nhận hàng trước khi xác nhận mua. Giá và quyền lợi được áp dụng theo thông tin xác nhận của đơn.',
    'Ảnh giúp nhận diện sản phẩm; sắc độ hiển thị có thể khác theo thiết bị và ánh sáng. Kiểm tra tên màu, dung tích và quy cách thay vì chỉ dựa vào ảnh.',
    'Đánh giá cần liên quan đến giao dịch và không chứa thông tin riêng tư của người khác. Yêu cầu hỗ trợ về giao dịch nên gửi qua mục đơn hàng để có đầy đủ dữ liệu đối chiếu.',
  ]),
];

const FAQS=[
 ['Cam kết chính hãng & Nguồn gốc','Làm sao GlowUp đảm bảo 100% sản phẩm là hàng chính hãng?','GlowUp hợp tác trực tiếp với các thương hiệu mỹ phẩm và nhà phân phối độc quyền chính thức tại Việt Nam (L\'Oréal, Cocoon, Banila Co, Clio, Goodal...). 100% sản phẩm có hóa đơn VAT và chứng từ nhập khẩu chính ngạch. GlowUp cam kết đền bù 200% nếu phát hiện sản phẩm không chính hãng.'],
 ['Cam kết chính hãng & Nguồn gốc','Làm thế nào để kiểm tra hạn sử dụng (EXP) và hạn mở nắp (PAO)?','Hạn sử dụng (EXP) được in dập nổi hoặc in laser rõ nét trên bao bì gốc và tem phụ tiếng Việt. Với mỹ phẩm đã mở nắp niêm phong, hãy lưu ý ký hiệu chiếc hộp mở nắp (PAO - Period After Opening) như 6M (6 tháng), 12M (12 tháng). Đây là khoảng thời gian hoạt chất phát huy hiệu quả dưỡng da tối ưu nhất.'],
 ['Cam kết chính hãng & Nguồn gốc','Sản phẩm có đầy đủ tem phụ tiếng Việt và tem niêm phong không?','Theo quy chuẩn của Bộ Y Tế, mọi sản phẩm nhập khẩu chính ngạch tại GlowUp đều có tem phụ tiếng Việt thể hiện rõ thành phần công thức, công dụng, hướng dẫn sử dụng, hạn dùng và đơn vị nhập khẩu. Sản phẩm còn có tem chống hàng giả hoặc tem niêm phong hologram của nhãn hàng.'],
 ['Cam kết chính hãng & Nguồn gốc','Vì sao bao bì hoặc mùi hương sản phẩm có thể khác đôi chút so với trước đây?','Các thương hiệu mỹ phẩm thường xuyên cải tiến bao bì hoặc tinh chỉnh công thức (reformulation) để tăng hiệu quả và tuân thủ quy chuẩn dược mỹ phẩm mới. Ngoài ra, các sản phẩm thuần chay hoặc chứa chiết xuất thiên nhiên có thể có độ đậm nhạt mùi tự nhiên giữa các đợt thu hoạch nguyên liệu.'],
 ['Giao nhận & Đồng kiểm','GlowUp có hỗ trợ giao nhanh hỏa tốc 2H (GlowUp Now 2H) không?','Giao hỏa tốc 2 giờ là thời gian dự kiến. Hệ thống cần xác định được địa chỉ giao và tìm được chi nhánh trong phạm vi 10 km, đang mở cửa, còn khả năng xử lý và đủ hàng cho cả đơn. Bạn kiểm tra xem tùy chọn hỏa tốc có khả dụng và xem phí ở bước thanh toán. Giờ đặt hàng không bảo đảm giao đúng 120 phút.'],
 ['Giao nhận & Đồng kiểm','Tôi có được mở hộp kiểm tra hàng (đồng kiểm) khi shipper giao tới không?','Có. GlowUp áp dụng chính sách ĐỒNG KIỂM 100%. Quý khách có quyền mở thùng carton kiểm tra ngoại quan (đúng sản phẩm, đúng biến thể, nguyên vẹn tem seal, không móp méo đổ vỡ) trước khi ký nhận hoặc thanh toán tiền thu hộ COD cho nhân viên giao hàng.'],
 ['Giao nhận & Đồng kiểm','Quy cách đóng gói mỹ phẩm của GlowUp như thế nào để tránh va đập vỡ hỏng?','Mỗi sản phẩm đều được quấn 3-4 lớp màng xốp khí chống sốc chuyên dụng, đặt trong thùng carton chịu lực và dán băng keo niêm phong thương hiệu GlowUp. Các sản phẩm nhạy cảm nhiệt độ như Serum Vitamin C hay Retinol luôn được bảo quản trong kho lạnh tiêu chuẩn dưới 25°C trước khi giao.'],
 ['Giao nhận & Đồng kiểm','Phí vận chuyển toàn quốc và chính sách Freeship tính như thế nào?','Phí vận chuyển chuẩn là 30.000 đồng. Tính trên tiền hàng sau ưu đãi, mã giảm giá và điểm, GlowUp hỗ trợ 15.000 đồng từ 129.000 đồng, hỗ trợ 25.000 đồng từ 359.000 đồng và miễn phí từ 459.000 đồng. Chương trình miễn phí riêng có thể áp dụng. Phí thực tế theo báo giá tại bước thanh toán.'],
 ['Chính sách đổi trả & Làn da','GlowUp có chính sách bảo hành gì nếu da tôi bị kích ứng hoặc dị ứng mỹ phẩm?','Nếu nghi kích ứng hoặc dị ứng, bạn nên ngừng sử dụng và hỏi chuyên gia y tế khi cần. Theo chính sách hiện hành, yêu cầu trả do dị ứng có thời hạn 14 ngày tính từ mốc giao hàng hệ thống ghi nhận, cần ít nhất một ảnh và lượng đã dùng không quá 20%. Hồ sơ cần được xét duyệt thủ công. Bạn mở đơn để kiểm tra điều kiện của từng sản phẩm theo phiên bản chính sách áp dụng. Việc gửi yêu cầu không bảo đảm được hoàn tiền.'],
 ['Chính sách đổi trả & Làn da','Nếu sản phẩm bị lỗi vòi xịt, nứt vỡ hoặc giao nhầm thì đổi trả thế nào?','Thời hạn yêu cầu đổi trả được tính từ mốc giao hàng hệ thống ghi nhận. Theo chính sách hiện hành, hàng vỡ hỏng khi vận chuyển có hạn 2 ngày, cần ảnh và video, chưa qua sử dụng. Giao nhầm có hạn 7 ngày, cần ảnh, chưa qua sử dụng. Lỗi sản phẩm có hạn 14 ngày, cần ảnh và video, đã dùng không quá 10% và phải xét duyệt thủ công. Mở chi tiết đơn để xem điều kiện áp dụng từng sản phẩm. Không tự động đổi mới khi gửi yêu cầu.'],
 ['Chính sách đổi trả & Làn da','Điều kiện để đổi trả sản phẩm do không ưng ý hoặc đổi ý là gì?','Sản phẩm đổi trả do nhu cầu cá nhân cần giữ nguyên màng co seal, tem niêm phong của nhà sản xuất, chưa qua sử dụng, kèm đầy đủ vỏ hộp và quà tặng (nếu có). Quý khách có thể gửi yêu cầu đổi trả ngay trên mục Quản lý đơn hàng trong tài khoản.'],
 ['Chính sách đổi trả & Làn da','Thời gian nhận lại tiền hoàn sau khi hủy đơn hoặc đổi trả là bao lâu?','Không có thời hạn nhận tiền hoàn cố định cho mọi trường hợp. Thời điểm tiền về còn phụ thuộc tình trạng xử lý và phương thức thanh toán. Với đơn hủy hoặc đổi trả, bạn kiểm tra trạng thái trong tài khoản và liên hệ hỗ trợ nếu cần đối soát. Gửi yêu cầu khác với việc đã hoàn tiền thành công.'],
 ['Thành viên & Tích điểm GlowUp Xu','Cách thức tích lũy điểm thưởng GlowUp Xu và các hạng thành viên?','Điểm thưởng của đơn đủ điều kiện được tính bằng tổng tiền đơn nhân tỷ lệ tích điểm và hệ số hạng thành viên, làm tròn xuống. Cấu hình hiện tại dùng tỷ lệ 1% và hệ số 1 cho cả bốn hạng Bronze, Silver, Gold và Diamond. Bạn xem số điểm thực nhận trong lịch sử tích điểm của tài khoản.'],
 ['Thành viên & Tích điểm GlowUp Xu','1 điểm GlowUp Xu quy đổi được bao nhiêu tiền và cách dùng ra sao?','Khi quy đổi, 1 điểm GlowUp Xu bằng 1 đồng. Bạn cần đăng nhập để dùng điểm khi thanh toán trên web. Có thể dùng cùng mã giảm giá hợp lệ. Số điểm dùng không vượt quá số dư và phần tiền hàng còn lại sau khuyến mãi và mã giảm giá. Điểm không trừ vào cước vận chuyển.'],
 ['Thành viên & Tích điểm GlowUp Xu','Thành viên GlowUp được nhận quà tặng sinh nhật như thế nào?','Trong tháng sinh nhật, quý khách sẽ nhận được một mã voucher giảm 20% độc quyền (tối đa 200.000đ) gửi vào ví ưu đãi, kèm một phần quà mỹ phẩm mini size đặc biệt khi ghé trải nghiệm mua hàng tại bất kỳ showroom GlowUp nào.'],
 ['Thành viên & Tích điểm GlowUp Xu','Điểm tích lũy có bị hết hạn sử dụng không?','Bạn kiểm tra thời hạn của từng giao dịch trong lịch sử điểm của tài khoản. Nếu giao dịch không ghi ngày hết hạn, hãy liên hệ hỗ trợ để xác minh. Không có căn cứ áp dụng một thời hạn cố định cho mọi lần tích điểm hoặc cam kết nhắc hạn tự động.'],
 ['Showroom & Dịch vụ Soi da','Dịch vụ soi da chuyên sâu tại Showroom GlowUp có tính phí không?','Dịch vụ soi da phân tích đa tầng bằng máy soi da chuyên dụng tại tất cả showroom GlowUp là hoàn toàn MIỄN PHÍ 100%. Máy sẽ phân tích độ ẩm, sắc tố melanin, mật độ collagen và tình trạng bã nhờn, kèm lời khuyên routine chuẩn khoa học từ chuyên viên mà không bắt buộc phải mua hàng.'],
 ['Showroom & Dịch vụ Soi da','Tôi có thể đến cửa hàng dùng thử mẫu thử (tester) trước khi mua không?','Có. 100% dòng sản phẩm son môi, cushion, phấn mắt, kem dưỡng và kem chống nắng tại quầy trưng bày đều có mẫu thử Tester chính hãng, kèm cọ, bông mút và cồn khử khuẩn dùng một lần để quý khách an tâm trải nghiệm.'],
 ['Showroom & Dịch vụ Soi da','Giá bán tại Showroom có đồng nhất với trên Website không?','Bạn nên đối chiếu giá của cùng phiên bản sản phẩm và ưu đãi tại bước thanh toán trên website với báo giá tại quầy. Hệ thống tính khuyến mãi theo sản phẩm, số lượng và điều kiện của mã ở thời điểm mua. Không nên mặc định giá cuối cùng, quà và mã giảm giá luôn đồng nhất giữa website và showroom.'],
 ['Showroom & Dịch vụ Soi da','Dịch vụ Đặt hàng Online - Nhận tại Showroom (Click & Collect) hoạt động thế nào?','Nhận tại showroom chỉ áp dụng khi có tùy chọn nhận tại cửa hàng cho đơn của bạn. Bạn cần đăng nhập, chọn cửa hàng nếu hệ thống cho phép và kiểm tra xác nhận của cửa hàng trước khi đến. Đơn khách chưa đăng nhập không hỗ trợ nhận tại showroom. Thời gian chuẩn bị cần được xác minh theo đơn.'],
].map(([category,question,answer],i)=>({id:demoId('faq',i),category,question,answer:`<p>${answer}</p>`,sortOrder:i}));

const BLOG_CATEGORIES=[
 ['cham-soc-da','Chăm sóc da'],
 ['thanh-phan-hoat-chat','Thành phần hoạt chất'],
 ['xu-huong-trang-diem','Xu hướng trang điểm'],
 ['review-so-sanh','Review & So sánh'],
 ['meo-lam-dep','Cẩm nang làm đẹp'],
].map(([slug,name])=>({id:demoId('blog-category',slug),slug,name}));

const BLOGS=[
 ["routine-phuc-hoi-da-treatment","Chăm sóc da khi dùng BHA và retinol","cham-soc-da","Cách kiểm tra hướng dẫn trên từng sản phẩm và nhận biết lúc cần hỏi chuyên gia.",[["Kiểm tra lại chu trình chăm sóc","Khi cân nhắc phục hồi da sau khi dùng BHA hoặc retinol, hãy xem hướng dẫn và cảnh báo của từng sản phẩm. Ghi lại những món vừa thêm vào chu trình và tần suất sử dụng. Không suy ra thời gian phục hồi chung chỉ từ tên hoạt chất."],["Khi da khó chịu","Nếu da rát hoặc bong tróc khi dùng BHA hay retinol, hãy ngừng dùng sản phẩm nghi gây kích ứng và hỏi bác sĩ da liễu. Mang theo nhãn sản phẩm khi đi khám. Nếu đang dùng thuốc theo đơn, hãy hỏi người kê đơn trước khi thay đổi cách dùng."]]],
 ["bi-quyet-chon-kem-chong-nang-cho-da-dau-mun","Cách chọn kem chống nắng cho da dầu mụn","review-so-sanh","Gợi ý đối chiếu kết cấu, nhãn sản phẩm và hướng dẫn sử dụng trước khi chọn mua.",[["Chọn kết cấu theo sở thích","Khi chọn kem chống nắng cho da dầu mụn, bạn có thể so sánh dạng gel, sữa và kem. Nếu thích cảm giác nhẹ mặt, hãy tìm mô tả về độ ráo và lớp nền sau khi thoa. Tên kết cấu không bảo đảm sản phẩm phù hợp với mọi làn da."],["Đọc thông tin trên nhãn","Với kem chống nắng cho da dầu mụn, hãy kiểm tra chỉ số SPF, thông tin bảo vệ UVA và danh sách thành phần trên bao bì. Dùng và thoa lại theo hướng dẫn của nhà sản xuất. Tránh thành phần bạn đã biết mình nhạy cảm."]]],
 ["hoat-chat-niacinamide-va-vitamin-c","Niacinamide và vitamin C có dùng chung được không?","thanh-phan-hoat-chat","Cách đối chiếu hướng dẫn của hai công thức và các lưu ý trước khi kết hợp.",[["Đối chiếu từng sản phẩm","Không thể kết luận niacinamide và vitamin C luôn kỵ nhau hoặc luôn dùng chung được chỉ dựa trên tên thành phần. Hãy xem hướng dẫn phối hợp và cảnh báo trên nhãn của cả hai sản phẩm. Nếu thông tin chưa rõ, hãy hỏi nhà sản xuất hoặc chuyên gia da liễu trước khi kết hợp."],["Khi thay đổi chu trình","Nếu đang cân nhắc niacinamide và vitamin C, hãy ghi lại từng sản phẩm mới cùng cách dùng. Không tự tăng tần suất để mong có kết quả nhanh hơn. Khi xuất hiện kích ứng, ngừng sản phẩm nghi ngờ và hỏi chuyên gia y tế."]]],
 ['phong-cach-trang-diem-glass-skin-tu-nhien','Bí Quyết Tạo Lớp Nền Căng Bóng Glass Skin Chuẩn Hàn Không Bị Mốc Nền','xu-huong-trang-diem','Cách chuẩn bị làn da (skin prep), kỹ thuật tán cushion mỏng nhẹ và mẹo xịt khóa nền giúp lớp makeup trong suốt, lâu trôi suốt cả ngày.',[
   ['Glass Skin - Vẻ Đẹp Căng Bóng Khỏe Mạnh Từ Bên Trong','Xu hướng Glass Skin không đến từ việc thoa thật nhiều phấn hay kem bắt sáng, mà bắt nguồn từ một làn da được cấp ẩm ngậm nước từ sâu bên trong. Lớp nền mỏng trong suốt sẽ tôn vinh vẻ đẹp tươi tắn tự nhiên của làn da.'],
   ['3 Bước Chuẩn Bị Da (Skin Prep) Trước Khi Trang Điểm','1. Tẩy tế bào chết dịu nhẹ với Toner Pad để làm phẳng mịn bề mặt da; 2. Cấp ẩm tức thì với Serum Hyaluronic Acid giúp phấn bám chặt không bị cakey; 3. Thoa kem lót nâng tông bắt sáng nhẹ tạo hiệu ứng phát sáng tự nhiên.'],
   ['Kỹ Thuật Tán Cushion Đúng Cách','Nhẹ nhàng chấm mút lên khay cushion để điều tiết lượng phấn vừa đủ. Bắt đầu tán từ gò má ra ngoài theo thao tác vỗ nhẹ (tap-tap), tuyệt đối không miết mạnh tay. Cố định toàn diện bằng xịt khóa nền dewy mist để lớp nền bền đẹp suốt 12 tiếng.'],
 ]],
 ['cach-kiem-tra-han-su-dung-va-date-pao','Đọc Vị Hạn Mở Nắp (PAO) Và Batch Code: Cách Bảo Quản Mỹ Phẩm Tránh Hư Hỏng','meo-lam-dep','Vì sao mỹ phẩm còn date 3 năm nhưng mở nắp 6 tháng đã biến chất? Cẩm nang đọc ký hiệu PAO 6M/12M và mẹo bảo quản serum, kem dưỡng luôn tươi mới.',[
   ['Sự Khác Biệt Giữa Hạn Sử Dụng (EXP) Và Hạn Mở Nắp (PAO)','Hạn sử dụng (EXP) cho biết thời hạn sản phẩm khi còn nguyên niêm phong kín. Khi bạn đã bóc seal mở nắp, không khí và vi khuẩn bắt đầu xâm nhập. Ký hiệu chiếc hộp mở nắp (PAO) kèm số tháng như 6M, 12M quy định thời gian tối đa nên dùng hết sản phẩm.'],
   ['Thời Hạn Mở Nắp Của Các Nhóm Sản Phẩm Phổ Biến','Mascara và kẻ mắt nước: 3 - 6 tháng; Serum Vitamin C nguyên chất: 2 - 3 tháng (rất dễ oxy hóa chuyển màu sẫm); Kem dưỡng da và kem mắt: 6 - 12 tháng; Kem chống nắng: 6 - 12 tháng; Son thỏi và phấn nén: 12 - 24 tháng.'],
   ['Mẹo Bảo Quản Mỹ Phẩm Luôn Đạt Chuẩn Hoạt Tính','Tránh để mỹ phẩm trong phòng tắm ẩm ướt hoặc cạnh cửa sổ có ánh nắng rọi trực tiếp. Các dòng serum Vitamin C, Retinol hoặc peptide nhạy cảm nhiệt độ nên được bảo quản trong ngăn mát tủ lạnh từ 10 - 15°C để kéo dài độ tươi mới.'],
 ]],
 ['so-sanh-tay-trang-dang-nuoc-va-sap-tay-trang','Nước Tẩy Trang (Micellar Water) Hay Sáp Tẩy Trang (Cleansing Balm): Đâu Là Chân Ái?','review-so-sanh','Đặt lên bàn cân khả năng làm sạch mascara chống nước, độ dịu nhẹ với da nhạy cảm và cách nhũ hóa sáp đúng chuẩn để không gây mụn ẩn.',[
   ['Làm Sạch Kép - Bước Khởi Đầu Quyết Định Mọi Hiệu Quả Dưỡng Da','Dù chỉ thoa kem chống nắng hay trang điểm đậm mỗi ngày, làm sạch kép (Double Cleansing) vẫn là chìa khóa để ngăn ngừa bít tắc lỗ chân lông. Nước tẩy trang micellar và sáp tẩy trang đều có những thế mạnh riêng phù hợp với từng nhu cầu.'],
   ['Ưu Và Nhược Điểm Của Từng Dạng Tẩy Trang','Nước tẩy trang micellar: Cực kỳ tiện lợi, dịu nhẹ cho da mụn viêm nhưng khó làm sạch mascara chống trôi. Sáp tẩy trang: Hòa tan mọi lớp makeup chống nước êm ái, massage thư giãn nhưng bắt buộc phải nhũ hóa kỹ với nước ấm để tránh đọng dầu.'],
   ['Lời Khuyên Từ Chuyên Gia GlowUp','Nếu bạn chỉ thoa kem chống nắng hàng ngày hoặc có mụn viêm: Hãy chọn Nước tẩy trang micellar dịu nhẹ. Nếu bạn thường xuyên makeup đậm, dùng son lì hoặc có nhiều sợi bã nhờn vùng mũi: Hãy chọn Sáp tẩy trang và chú ý nhũ hóa trong 60 giây.'],
 ]],
 ['routine-cham-soc-da-dau-lo-chan-long-to','Quy Trình Chăm Sóc Da Dầu Giảm Tiết Bã Nhờn Và Thu Nhỏ Lỗ Chân Lông Tại Nhà','cham-soc-da','Hiểu đúng về cơ chế giãn nở của lỗ chân lông và bộ ba hoạt chất vàng: Salicylic Acid (BHA), Zinc PCA và Niacinamide.',[
   ['Hiểu Đúng Về Cơ Chế Khiến Lỗ Chân Lông Giãn Nở','Lỗ chân lông không có cơ bắp để đóng mở. Hiện tượng lỗ chân lông to thường do tuyến bã nhờn hoạt động quá mức gây ứ đọng cổ nang lông, hoặc do thành nang lông suy giảm collagen khiến cấu trúc nâng đỡ bị lỏng lẻo.'],
   ['Bộ Ba Hoạt Chất Vàng Cải Thiện Bề Mặt Da Dầu','BHA (Salicylic Acid 2%) tan trong dầu, đi sâu vào lỗ chân lông để quét sạch dầu thừa; Zinc PCA giúp điều hòa bài tiết bã nhờn và giảm viêm; Niacinamide (Vitamin B3) kích thích sản sinh ceramide củng cố thành lỗ chân lông săn chắc.'],
   ['Quy Trình Chăm Sóc Da Dầu Chuẩn Khoa Học','Buổi sáng: Sữa rửa mặt dịu nhẹ -> Nước hoa hồng kiềm dầu -> Serum Niacinamide -> Gel dưỡng ẩm mỏng nhẹ -> Kem chống nắng ráo mịn. Buổi tối: Tẩy trang kép -> Rửa mặt sạch sâu -> Dung dịch BHA 2% (2-3 lần/tuần) -> Kem dưỡng ẩm phục hồi dạng gel.'],
 ]],
 ['cach-xac-dinh-undertone-chon-mau-son','Xác Định Skintone & Undertone: Tuyệt Chiêu Chọn Màu Son Và Kem Nền Tôn Da Tuyệt Đối','xu-huong-trang-diem','Test đường gân cổ tay, phản ứng dưới ánh nắng và trang sức kim loại để nhận biết bạn thuộc Warm, Cool hay Neutral Undertone.',[
   ['Phân Biệt Skintone Và Undertone Làn Da','Skintone là tông màu da bề mặt bên ngoài (sáng, trung bình, ngăm) và có thể thay đổi do thời tiết hay dưỡng trắng. Undertone là sắc thái ẩn sâu dưới biểu bì do gen di truyền quyết định và hoàn toàn không bao giờ thay đổi.'],
   ['3 Cách Test Undertone Nhanh Nhất Tại Nhà','1. Quan sát gân cổ tay: Gân xanh lá là Warm (ấm); gân xanh dương hoặc tím là Cool (lạnh); có cả hai màu là Neutral (trung tính). 2. Test trang sức: Đeo trang sức bạc sáng da là Cool; đeo vàng gold rạng rỡ là Warm; cả hai đều đẹp là Neutral. 3. Phản ứng ánh nắng: Dễ đỏ rát cháy nắng là Cool; dễ rám ngăm là Warm.'],
   ['Gợi Ý Màu Son Tôn Da Theo Từng Undertone','Warm Undertone: Rực rỡ với son gốc ấm như đỏ gạch, cam cháy, cam đất, đỏ san hô. Cool Undertone: Quyến rũ với son gốc lạnh như đỏ mận, đỏ cherry, hồng ruby, đỏ hồng lạnh. Neutral Undertone: Thỏa sức diện mọi màu son từ đỏ thuần đến cam nude.'],
 ]],
].map(([slug,title,categorySlug,excerpt,sections],i)=>({id:demoId('blog',slug),slug,title,categorySlug,excerpt,content:sections.map(([heading,text])=>`<h2>${heading}</h2><p>${text}</p>`).join(''),publishedAt:new Date(ANCHOR.getTime()-(i+1)*86400000)}));

module.exports={demoId,ANCHOR,ACTIVE_START,ACTIVE_END,FLASH_SALE_END,SETTINGS,PAGES,FAQS,BLOG_CATEGORIES,BLOGS};
