import { ReloadOutlined } from '@ant-design/icons'
import { Button, Empty, Result, Skeleton } from 'antd'
import type { ReactNode } from 'react'

export function TrangThaiDangTai({ rows = 4 }: { rows?: number }) {
  return <Skeleton active paragraph={{ rows }} />
}

// Trống: nói rõ vì sao trống và gợi ý việc làm tiếp (nếu có)
export function TrangThaiTrong({ lyDo, goiY }: { lyDo: string; goiY?: ReactNode }) {
  return <Empty description={lyDo}>{goiY}</Empty>
}

export function TrangThaiLoi({ thongBao, onThuLai }: { thongBao: string; onThuLai?: () => void }) {
  return (
    <Result
      status="error"
      title="Không tải được dữ liệu"
      subTitle={thongBao}
      extra={onThuLai && <Button type="primary" icon={<ReloadOutlined />} onClick={onThuLai}>Thử lại</Button>}
    />
  )
}

export function TrangThaiKhongQuyen() {
  return <Result status="403" title="Không đủ quyền" subTitle="Tài khoản này chưa được cấp quyền xem nội dung này." />
}
