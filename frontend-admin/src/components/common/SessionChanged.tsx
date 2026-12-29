import { Button, Result } from 'antd'
import type { AuthUser } from '../../types/auth'

interface Props {
  previous: AuthUser
  current: AuthUser
  onLogout: () => Promise<void>
}

export default function SessionChanged({ previous, current, onLogout }: Props) {
  return (
    <Result
      status="warning"
      title="Tài khoản đã đổi ở tab khác"
      subTitle={`Tab này đang dùng tài khoản ${previous.fullName}. Trình duyệt vừa đăng nhập ${current.fullName}. Mỗi trình duyệt chỉ dùng được một tài khoản.`}
      extra={[
        <Button key="go" type="primary" onClick={() => window.location.assign(`${import.meta.env.BASE_URL}admin`)}>
          Tiếp tục với {current.fullName}
        </Button>,
        <Button key="out" onClick={() => void onLogout()}>
          Đăng xuất để đổi tài khoản
        </Button>,
      ]}
    />
  )
}
