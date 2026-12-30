import {
  ArrowLeftOutlined,
  DownOutlined,
  LogoutOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  UpOutlined,
  UserOutlined,
} from '@ant-design/icons'
import { Avatar, Breadcrumb, Button, Dropdown, Layout, Menu, Result, Segmented, Space, Tooltip } from 'antd'
import type { MenuProps } from 'antd'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { canAccess, readPermissions, readPref, writePref } from '../lib/permissions'
import { useUiPrefs, type FontScale } from '../theme/UiPrefs'
import { dashboardLeaf, menuGroups, resolveRoute, type MenuGroup } from './menuConfig'

const { Header, Sider, Content } = Layout

const MIN_WIDTH = 200
const MAX_WIDTH = 320
const DEFAULT_WIDTH = 284
const COLLAPSED_WIDTH = 72

const roleLabels: Record<string, string> = {
  admin: 'Quản trị hệ thống',
  store_manager: 'Quản lý cửa hàng',
  sales_staff: 'Nhân viên bán hàng',
  warehouse_staff: 'Nhân viên kho',
  accountant: 'Kế toán',
  customer: 'Khách hàng',
}

function clampWidth(value: number) {
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, value))
}

export default function AdminLayout() {
  const [collapsed, setCollapsed] = useState(() => readPref('glowup_sider_collapsed') === '1')
  const [width, setWidth] = useState(() => clampWidth(Number(readPref('glowup_sider_width')) || DEFAULT_WIDTH))
  const [dragging, setDragging] = useState(false)
  const { user, logout } = useAuth()
  const { fontScale, setFontScale } = useUiPrefs()
  const location = useLocation()
  const navigate = useNavigate()
  const widthRef = useRef(width)
  widthRef.current = width

  const granted = useMemo(() => readPermissions(), [user])
  const route = useMemo(() => resolveRoute(location.pathname), [location.pathname])

  const visibleGroups = useMemo(
    () =>
      menuGroups
        .map((g) => ({ ...g, children: g.children.filter((c) => canAccess(granted, c.perms)) }))
        .filter((g) => g.children.length > 0),
    [granted],
  )
  const denied = !canAccess(granted, route.perms)
  const showDashboard = canAccess(granted, dashboardLeaf.perms)
  const firstPathOf = useCallback(
    (group: MenuGroup) => visibleGroups.find((g) => g.key === group.key)?.children[0]?.path,
    [visibleGroups],
  )

  const [openKeys, setOpenKeys] = useState<string[]>(() => (route.group ? [route.group.key] : []))
  useEffect(() => {
    if (route.group && !collapsed) setOpenKeys((keys) => (keys.includes(route.group!.key) ? keys : [...keys, route.group!.key]))
  }, [route.group, collapsed])

  const toggleGroup = (key: string) => setOpenKeys((keys) => (keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]))

  const toggleCollapsed = useCallback(() => {
    setCollapsed((value) => {
      writePref('glowup_sider_collapsed', value ? '0' : '1')
      return !value
    })
  }, [])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'b') {
        event.preventDefault()
        toggleCollapsed()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleCollapsed])

  const startDrag = (event: React.MouseEvent) => {
    event.preventDefault()
    setDragging(true)
    const move = (e: MouseEvent) => setWidth(clampWidth(e.clientX))
    const up = () => {
      setDragging(false)
      writePref('glowup_sider_width', String(widthRef.current))
      document.removeEventListener('mousemove', move)
      document.removeEventListener('mouseup', up)
    }
    document.addEventListener('mousemove', move)
    document.addEventListener('mouseup', up)
  }

  const menuItems: MenuProps['items'] = [
    ...(showDashboard ? [{ key: dashboardLeaf.path, icon: dashboardLeaf.icon, label: dashboardLeaf.label }] : []),
    ...(showDashboard && visibleGroups.length > 0 ? [{ type: 'divider' as const }] : []),
    ...visibleGroups.map((g) => ({
      key: g.key,
      icon: g.icon,
      label: g.label,
      // bấm chữ/biểu tượng: sang trang đầu của nhóm và mở nhóm; mũi tên chỉ thu/mở
      onTitleClick: () => {
        const target = g.children[0]?.path
        setOpenKeys((keys) => (keys.includes(g.key) ? keys : [...keys, g.key]))
        if (target) navigate(target)
      },
      expandIcon: (
        <span
          className="glowup-menu-arrow"
          role="button"
          aria-label={`Thu hoặc mở nhóm ${g.label}`}
          title="Thu / mở nhóm"
          onClick={(e) => {
            e.stopPropagation()
            toggleGroup(g.key)
          }}
        >
          {openKeys.includes(g.key) ? <UpOutlined /> : <DownOutlined />}
        </span>
      ),
      children: g.children.map((c) => ({ key: c.path, icon: c.icon, label: c.label })),
    })),
  ]

  const handleLogout = async () => {
    await logout()
    navigate('/admin/login', { replace: true })
  }

  const breadcrumbItems = route.trail.map((item, index) => {
    const isLast = index === route.trail.length - 1
    if (isLast) return { title: item.title }
    const group = item.groupKey ? menuGroups.find((g) => g.key === item.groupKey) : undefined
    const target = item.path ?? (group ? firstPathOf(group) : undefined)
    return { title: target ? <a onClick={() => navigate({ pathname: target, search: route.back ? location.search : '' })}>{item.title}</a> : item.title }
  })

  const userMenu = { items: [{ key: 'logout', icon: <LogoutOutlined />, label: 'Đăng xuất', onClick: handleLogout }] }
  const roleName = roleLabels[user?.roleName ?? ''] ?? user?.roleName ?? 'Quản trị viên'
  const siderWidth = collapsed ? COLLAPSED_WIDTH : width

  return (
    <Layout className={`glowup-admin-shell${dragging ? ' is-resizing' : ''}`}>
      <Sider
        trigger={null}
        collapsible
        collapsed={collapsed}
        collapsedWidth={COLLAPSED_WIDTH}
        width={width}
        breakpoint="lg"
        onBreakpoint={(broken) => {
          if (broken) setCollapsed(true)
        }}
        className="glowup-sider"
      >
        <div className="glowup-brand">
          <div className="glowup-brand-mark">GU</div>
          {!collapsed && (
            <div className="glowup-brand-copy">
              <div className="glowup-brand-name">GlowUp</div>
              <div className="glowup-brand-subtitle">Quản trị cửa hàng</div>
            </div>
          )}
        </div>

        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[route.menuPath ?? route.leaf?.path ?? location.pathname]}
          openKeys={collapsed ? undefined : openKeys}
          onOpenChange={() => undefined}
          items={menuItems}
          onClick={({ key }) => {
            if (key.startsWith('/')) navigate(key)
          }}
        />

        <Dropdown trigger={['click']} menu={userMenu}>
          <div className="glowup-user-panel">
            <Space size={10}>
              <Avatar size={34} src={user?.avatarUrl ?? undefined} icon={<UserOutlined />} style={{ background: '#BE123C' }} />
              {!collapsed && (
                <div style={{ minWidth: 0 }}>
                  <div className="glowup-user-name">{user?.fullName || 'Quản trị viên'}</div>
                  <div className="glowup-user-role">{roleName}</div>
                </div>
              )}
            </Space>
          </div>
        </Dropdown>

        {!collapsed && (
          <div
            className="glowup-sider-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label="Kéo để đổi độ rộng menu"
            title="Kéo để đổi độ rộng menu"
            onMouseDown={startDrag}
            onDoubleClick={() => {
              setWidth(DEFAULT_WIDTH)
              writePref('glowup_sider_width', String(DEFAULT_WIDTH))
            }}
          />
        )}
      </Sider>

      <Layout style={{ minWidth: 0, marginInlineStart: 0 }} data-sider-width={siderWidth}>
        <Header className="glowup-header">
          <Tooltip title={collapsed ? 'Mở rộng menu (Ctrl+B)' : 'Thu gọn menu (Ctrl+B)'}>
            <Button
              type="text"
              aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
              icon={collapsed ? <MenuUnfoldOutlined /> : <MenuFoldOutlined />}
              onClick={toggleCollapsed}
            />
          </Tooltip>

          <Space size={16}>
            <Space size={8}>
              <span className="glowup-header-label">Cỡ chữ</span>
              <Segmented<FontScale>
                size="small"
                value={fontScale}
                onChange={setFontScale}
                options={[
                  { value: 'sm', label: 'Nhỏ' },
                  { value: 'md', label: 'Vừa' },
                  { value: 'lg', label: 'Lớn' },
                ]}
              />
            </Space>
            <Dropdown trigger={['click']} menu={userMenu}>
              <Space size={8} style={{ cursor: 'pointer' }}>
                <Avatar src={user?.avatarUrl ?? undefined} icon={<UserOutlined />} style={{ background: '#BE123C' }} />
                <span className="glowup-header-user">{user?.fullName}</span>
              </Space>
            </Dropdown>
          </Space>
        </Header>

        <Content className="glowup-content">
          {route.trail.length > 1 && <Breadcrumb className="glowup-breadcrumb" items={breadcrumbItems} />}
          {route.back && canAccess(granted, route.back.perms) && (
            <Link to={{ pathname: route.back.path, search: location.search }} className="glowup-back-link">
              <ArrowLeftOutlined /> Quay lại {route.back.title === 'Tổng quan' ? 'Tổng quan chung' : route.back.title}
            </Link>
          )}
          <div className="glowup-page-surface">
            {denied ? (
              <Result status="403" title="Bạn chưa được phân quyền xem trang này" subTitle="Nếu cần dùng, hãy liên hệ quản trị viên để được cấp quyền." extra={<Button type="primary" onClick={() => navigate('/admin')}>Về trang đầu tiên của tôi</Button>} />
            ) : (
              <Outlet />
            )}
          </div>
        </Content>
      </Layout>
    </Layout>
  )
}
