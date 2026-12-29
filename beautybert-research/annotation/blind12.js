document.title='BeautyBERT · Kiểm tra độ nhất quán'
const renderPilot=render
render=()=>{
 const s=state
 $('error').textContent=''
 if(s.active)renderPilot()
 else{
  $('intro').hidden=false;$('workspace').hidden=true
  $('quote').textContent='';$('cards').replaceChildren()
  document.querySelector('.steps').style.display='none'
  const done=!s.available||s.used[5]>=900
  $('start').hidden=done
  $('start').textContent=s.count?'Tiếp tục':'Bắt đầu kiểm tra mù'
  $('title').textContent=done?'Đã kết thúc lượt kiểm tra.':'Tự gán lại '+s.size+' câu, không xem gợi ý'
  $('copy').textContent=done?'Đã lưu '+s.count+' lượt. Quay lại Codex để xem tổng kết.':'Đồng hồ đang dừng. Bôi đen từng ý rồi chọn khía cạnh và cảm xúc. Bấm A để lưu, Z để hoàn tác. Câu lặp chỉ để đo độ nhất quán. Tạm dừng khi nghỉ.'
 }
 $('mode').textContent=s.qa?'DỮ LIỆU GIẢ':'GATE 3 · KIỂM TRA MÙ'
 $('session').textContent='Đã lưu '+s.count+' / '+s.size+' câu'
 $('stats').textContent='Giới hạn 15 phút'
 $('next').hidden=true
 $('bar').style.width=100*s.count/s.size+'%'
}
document.querySelector('details p').textContent='Châm chích thuộc phản ứng. Lượng bọt thuộc làm sạch. Phân biệt tem nhãn của sản phẩm với gói vận chuyển. Trung lập khi có mô tả nhưng người viết không thể hiện thích hay ghét. Chưa dùng thì không suy ra cảm xúc. Với giá, mùi và độ bám, đọc cả vế giải thích. Nếu ý thay đổi, giữ từng bằng chứng riêng.'
