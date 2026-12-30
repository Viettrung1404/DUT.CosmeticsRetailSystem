import {
  AppstoreOutlined,
  AuditOutlined,
  BankOutlined,
  BarChartOutlined,
  BellOutlined,
  CalendarOutlined,
  ClusterOutlined,
  ContainerOutlined,
  CreditCardOutlined,
  CrownOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  DeploymentUnitOutlined,
  DollarOutlined,
  FieldTimeOutlined,
  FileDoneOutlined,
  FileTextOutlined,
  GiftOutlined,
  HistoryOutlined,
  ImportOutlined,
  InboxOutlined,
  MailOutlined,
  PercentageOutlined,
  PictureOutlined,
  QuestionCircleOutlined,
  ReadOutlined,
  SafetyCertificateOutlined,
  ScheduleOutlined,
  SearchOutlined,
  SettingOutlined,
  ShoppingCartOutlined,
  ShoppingOutlined,
  SolutionOutlined,
  StarOutlined,
  SwapOutlined,
  TagsOutlined,
  TeamOutlined,
  WalletOutlined,
} from '@ant-design/icons'
import type { ReactNode } from 'react'

export interface MenuLeaf {
  path: string
  label: string
  icon: ReactNode
  perms?: string[]
  title?: string
}
export interface MenuGroup {
  key: string
  label: string
  icon: ReactNode
  children: MenuLeaf[]
}

export const dashboardLeaf: MenuLeaf = {
  path: '/admin/dashboard',
  label: 'Tổng quan',
  icon: <DashboardOutlined />,
  perms: ['REPORT_VIEW_BASIC'],
}

export const menuGroups: MenuGroup[] = [
  {
    key: 'sales',
    label: 'Bán hàng',
    icon: <ShoppingCartOutlined />,
    children: [
      { path: '/admin/sales/overview', label: 'Tổng quan', title: 'Tổng quan bán hàng', icon: <BarChartOutlined />, perms: ['REPORT_VIEW_BASIC'] },
      { path: '/admin/pos', label: 'Bán tại quầy (POS)', icon: <ShoppingOutlined />, perms: ['ORDER_POS_CREATE'] },
      { path: '/admin/pos/sessions', label: 'Ca bán hàng', icon: <FieldTimeOutlined />, perms: ['ORDER_POS_CREATE', 'PAYMENT_RECONCILE'] },
      { path: '/admin/orders', label: 'Đơn hàng', icon: <ContainerOutlined />, perms: ['ORDER_ONLINE_VIEW'] },
      { path: '/admin/customers', label: 'Khách hàng', icon: <TeamOutlined />, perms: ['CUSTOMER_VIEW'] },
      { path: '/admin/payments', label: 'Lịch sử thanh toán', icon: <CreditCardOutlined />, perms: ['PAYMENT_RECONCILE', 'PAYMENT_REFUND'] },
      { path: '/admin/reconciliation', label: 'Đối soát thanh toán', icon: <FileDoneOutlined />, perms: ['PAYMENT_RECONCILE'] },
    ],
  },
  {
    key: 'catalog',
    label: 'Hàng hóa',
    icon: <AppstoreOutlined />,
    children: [
      { path: '/admin/catalog/overview', label: 'Tổng quan', title: 'Tổng quan hàng hóa', icon: <BarChartOutlined />, perms: ['REPORT_VIEW_BASIC'] },
      { path: '/admin/products', label: 'Sản phẩm', icon: <AppstoreOutlined />, perms: ['PRODUCT_VIEW'] },
      { path: '/admin/bundles', label: 'Combo', icon: <GiftOutlined />, perms: ['PRODUCT_VIEW'] },
      { path: '/admin/categories', label: 'Danh mục', icon: <TagsOutlined />, perms: ['PRODUCT_VIEW'] },
      { path: '/admin/brands', label: 'Thương hiệu', icon: <CrownOutlined />, perms: ['PRODUCT_VIEW'] },
      { path: '/admin/products/import', label: 'Nhập sản phẩm từ Excel', icon: <ImportOutlined />, perms: ['PRODUCT_IMPORT_EXPORT'] },
    ],
  },
  {
    key: 'warehouse',
    label: 'Kho',
    icon: <DatabaseOutlined />,
    children: [
      { path: '/admin/inventory/overview', label: 'Tổng quan', title: 'Tổng quan kho', icon: <BarChartOutlined />, perms: ['REPORT_VIEW_BASIC', 'INVENTORY_VIEW'] },
      { path: '/admin/inventory', label: 'Tồn kho', icon: <DatabaseOutlined />, perms: ['INVENTORY_VIEW'] },
      { path: '/admin/inventory/receive', label: 'Nhập / điều chỉnh kho', icon: <InboxOutlined />, perms: ['PO_RECEIVE', 'INVENTORY_CHECK'] },
      { path: '/admin/inventory/transfers', label: 'Chuyển kho', icon: <SwapOutlined />, perms: ['INVENTORY_TRANSFER', 'INVENTORY_TRANSFER_MANAGE'] },
      { path: '/admin/stocktakes', label: 'Kiểm kê', icon: <AuditOutlined />, perms: ['INVENTORY_STOCKTAKE_MANAGE'] },
      { path: '/admin/batches', label: 'Lô hàng & hạn dùng', icon: <HistoryOutlined />, perms: ['INVENTORY_BATCH_MANAGE'] },
    ],
  },
  {
    key: 'suppliers',
    label: 'Nhà cung cấp',
    icon: <BankOutlined />,
    children: [
      { path: '/admin/suppliers/overview', label: 'Tổng quan', title: 'Tổng quan nhà cung cấp', icon: <BarChartOutlined />, perms: ['REPORT_VIEW_BASIC', 'INVENTORY_VIEW', 'REPORT_REVENUE'] },
      { path: '/admin/suppliers', label: 'Nhà cung cấp', icon: <BankOutlined />, perms: ['SUPPLIER_MANAGE'] },
      { path: '/admin/purchase-orders', label: 'Đơn mua hàng', icon: <DeploymentUnitOutlined />, perms: ['PO_CREATE', 'PO_APPROVE'] },
      { path: '/admin/supplier-payments', label: 'Công nợ nhà cung cấp', icon: <WalletOutlined />, perms: ['SUPPLIER_MANAGE', 'PO_APPROVE'] },
    ],
  },
  {
    key: 'hr',
    label: 'Nhân sự',
    icon: <SolutionOutlined />,
    children: [
      { path: '/admin/hr/overview', label: 'Tổng quan', title: 'Tổng quan nhân sự', icon: <BarChartOutlined />, perms: ['EMPLOYEE_VIEW', 'REPORT_STAFF_PERF'] },
      { path: '/admin/employees', label: 'Nhân viên', icon: <SolutionOutlined />, perms: ['EMPLOYEE_VIEW'] },
      { path: '/admin/departments', label: 'Phòng ban', icon: <ClusterOutlined />, perms: ['EMPLOYEE_VIEW'] },
      { path: '/admin/shifts', label: 'Ca làm việc', icon: <ScheduleOutlined />, perms: ['EMPLOYEE_VIEW'] },
      { path: '/admin/attendance', label: 'Chấm công', icon: <CalendarOutlined />, perms: ['EMPLOYEE_ATTENDANCE', 'EMPLOYEE_VIEW'] },
      { path: '/admin/commissions', label: 'Hoa hồng', icon: <DollarOutlined />, perms: ['EMPLOYEE_COMMISSION_VIEW'] },
    ],
  },
  {
    key: 'marketing',
    label: 'Khuyến mãi & nội dung',
    icon: <GiftOutlined />,
    children: [
      { path: '/admin/marketing/overview', label: 'Tổng quan', title: 'Tổng quan khuyến mãi', icon: <BarChartOutlined />, perms: ['MARKETING_PROMO_VIEW', 'REPORT_REVENUE', 'REPORT_FORECAST'] },
      { path: '/admin/promotions', label: 'Khuyến mãi', icon: <PercentageOutlined />, perms: ['MARKETING_PROMO_VIEW', 'MARKETING_PROMO_MANAGE'] },
      { path: '/admin/coupons', label: 'Mã giảm giá', icon: <GiftOutlined />, perms: ['MARKETING_PROMO_VIEW', 'MARKETING_PROMO_MANAGE'] },
      { path: '/admin/marketing/email', label: 'Email marketing', icon: <MailOutlined />, perms: ['MARKETING_PROMO_VIEW', 'MARKETING_PROMO_MANAGE'] },
      { path: '/admin/notifications/push', label: 'Thông báo đẩy', icon: <BellOutlined />, perms: ['MARKETING_PROMO_MANAGE'] },
      { path: '/admin/reviews', label: 'Đánh giá sản phẩm', icon: <StarOutlined />, perms: ['CUSTOMER_FEEDBACK_MANAGE'] },
      { path: '/admin/blog', label: 'Bài viết (Blog)', icon: <ReadOutlined />, perms: ['MARKETING_BLOG_MANAGE'] },
      { path: '/admin/pages', label: 'Trang nội dung', icon: <FileTextOutlined />, perms: ['MARKETING_BLOG_MANAGE'] },
      { path: '/admin/faqs', label: 'Câu hỏi thường gặp', icon: <QuestionCircleOutlined />, perms: ['MARKETING_BLOG_MANAGE'] },
      { path: '/admin/banners', label: 'Banner quảng cáo', icon: <PictureOutlined />, perms: ['MARKETING_BANNER_MANAGE'] },
    ],
  },
  {
    key: 'system',
    label: 'Hệ thống',
    icon: <SettingOutlined />,
    children: [
      { path: '/admin/users', label: 'Người dùng & phân quyền', icon: <SafetyCertificateOutlined />, perms: ['SYSTEM_USER_MANAGE'] },
      { path: '/admin/settings/seo', label: 'Cấu hình SEO', icon: <SearchOutlined />, perms: ['SYSTEM_SETTING_UPDATE'] },
    ],
  },
]

export interface ReportLeaf {
  path: string
  label: string
  perms: string[]
  owner: string
}

// Trang báo cáo chi tiết: không nằm trong menu, mở từ nút "Xem chi tiết" của trang Tổng quan cùng mục (owner)
export const reportLeaves: ReportLeaf[] = [
  { path: '/admin/reports/revenue', label: 'Báo cáo doanh thu', perms: ['REPORT_REVENUE', 'REPORT_VIEW_BASIC'], owner: 'sales' },
  { path: '/admin/reports/break-even', label: 'Hòa vốn theo tháng', perms: ['REPORT_REVENUE'], owner: 'dashboard' },
  { path: '/admin/reports/products', label: 'Phân tích sản phẩm', perms: ['REPORT_VIEW_BASIC'], owner: 'catalog' },
  { path: '/admin/reports/bundles', label: 'Bán combo', perms: ['REPORT_VIEW_BASIC'], owner: 'catalog' },
  { path: '/admin/reports/stock-coverage', label: 'Tốc độ bán & hàng sắp thiếu', perms: ['REPORT_VIEW_BASIC', 'INVENTORY_VIEW'], owner: 'warehouse' },
  { path: '/admin/reports/abc', label: 'Phân loại ABC', perms: ['REPORT_VIEW_BASIC', 'INVENTORY_VIEW'], owner: 'catalog' },
  { path: '/admin/reports/inventory-capital', label: 'Vốn trong tồn kho', perms: ['REPORT_REVENUE'], owner: 'warehouse' },
  { path: '/admin/reports/dead-stock', label: 'Hàng chết & cận date', perms: ['REPORT_VIEW_BASIC', 'INVENTORY_VIEW'], owner: 'warehouse' },
  { path: '/admin/reports/clearance', label: 'Thanh lý hàng', perms: ['REPORT_REVENUE'], owner: 'marketing' },
  { path: '/admin/reports/cash-outflow', label: 'Tiền sắp phải chi', perms: ['REPORT_REVENUE'], owner: 'suppliers' },
  { path: '/admin/reports/co-purchase', label: 'Cặp hay mua cùng', perms: ['REPORT_FORECAST'], owner: 'catalog' },
  { path: '/admin/reports/seasonal-forecast', label: 'Dự báo theo mùa', perms: ['REPORT_FORECAST'], owner: 'catalog' },
  { path: '/admin/reports/repurchase', label: 'Tỷ lệ mua lại', perms: ['REPORT_FORECAST'], owner: 'sales' },
  { path: '/admin/reports/trends', label: 'Xu hướng mua hàng', perms: ['REPORT_FORECAST', 'REPORT_VIEW_BASIC'], owner: 'sales' },
  { path: '/admin/reports/forecast', label: 'Dự báo doanh thu', perms: ['REPORT_FORECAST'], owner: 'dashboard' },
  { path: '/admin/reports/customers', label: 'Phân tích khách hàng (RFM)', perms: ['REPORT_FORECAST'], owner: 'sales' },
  { path: '/admin/customers/segments', label: 'Nhóm khách hàng', perms: ['REPORT_FORECAST'], owner: 'sales' },
  { path: '/admin/reports/staff-kpi', label: 'Hiệu suất nhân viên', perms: ['REPORT_STAFF_PERF'], owner: 'hr' },
  { path: '/admin/reports/hr', label: 'Báo cáo nhân sự', perms: ['EMPLOYEE_VIEW'], owner: 'hr' },
]

export interface RouteMeta {
  title: string
  group?: MenuGroup
  leaf?: MenuLeaf
  trail: { title: string; path?: string; groupKey?: string }[]
  perms?: string[]
  menuPath?: string
  back?: { title: string; path: string; perms?: string[] }
}

export function resolveRoute(pathname: string): RouteMeta {
  if (pathname === dashboardLeaf.path) return { title: dashboardLeaf.label, perms: dashboardLeaf.perms, leaf: dashboardLeaf, trail: [{ title: dashboardLeaf.label }] }
  for (const group of menuGroups) {
    const leaf = group.children.find((c) => c.path === pathname)
    if (leaf) return { title: leaf.title ?? leaf.label, perms: leaf.perms, group, leaf, trail: [{ title: group.label, groupKey: group.key }, { title: leaf.label }] }
  }
  const report = reportLeaves.find((r) => r.path === pathname)
  if (report) {
    const group = menuGroups.find((g) => g.key === report.owner)
    const overview = group ? group.children[0] : dashboardLeaf
    return {
      title: report.label,
      perms: report.perms,
      group,
      menuPath: overview.path,
      back: { title: overview.title ?? overview.label, path: overview.path, perms: overview.perms },
      trail: [
        ...(group ? [{ title: group.label, groupKey: group.key }] : []),
        { title: overview.label, path: overview.path },
        { title: report.label },
      ],
    }
  }
  if (/^\/admin\/orders\/[^/]+$/.test(pathname)) {
    const group = menuGroups[0]
    const parent = group.children.find((c) => c.path === '/admin/orders')!
    return {
      title: 'Chi tiết đơn hàng',
      perms: parent.perms,
      group,
      leaf: parent,
      trail: [{ title: group.label, groupKey: group.key }, { title: parent.label, path: parent.path }, { title: 'Chi tiết đơn hàng' }],
    }
  }
  return { title: 'Quản trị', trail: [{ title: 'Quản trị' }] }
}
