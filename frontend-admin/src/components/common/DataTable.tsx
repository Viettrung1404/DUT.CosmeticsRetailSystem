import { SettingOutlined } from '@ant-design/icons'
import { Button, Checkbox, Popover, Table } from 'antd'
import type { TableProps } from 'antd'
import type { ColumnType } from 'antd/es/table'
import { useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { readPref, writePref } from '../../lib/permissions'

export type DataColumn<T> = ColumnType<T> & { defaultHidden?: boolean; children?: DataColumn<T>[] }

interface DataTableProps<T> extends Omit<TableProps<T>, 'columns'> {
  columns?: DataColumn<T>[]
  tableId?: string
  noIndex?: boolean
}

const colKey = <T,>(c: DataColumn<T>, i: number) =>
  String(c.key ?? (Array.isArray(c.dataIndex) ? c.dataIndex.join('.') : c.dataIndex) ?? (typeof c.title === 'string' ? c.title : `col${i}`))

// Bảng chung: cột STT liên tục theo trang, cắt gọn chữ dài, nút "Chọn cột" khi có cột mặc định ẩn
export default function DataTable<T extends object>({ columns = [], pagination, tableId, noIndex, scroll, ...rest }: DataTableProps<T>) {
  const { pathname } = useLocation()
  const storeKey = `glowup_cols_${pathname}_${tableId ?? 'main'}`
  const optional = useMemo(() => columns.map((c, i) => ({ c, key: colKey(c, i) })).filter((x) => x.c.defaultHidden), [columns])
  const [shown, setShown] = useState<string[]>(() => {
    try {
      const raw = readPref(storeKey)
      if (raw) return JSON.parse(raw) as string[]
    } catch {
      // bỏ qua, dùng mặc định
    }
    return []
  })

  const offset = pagination && typeof pagination === 'object' && pagination.current && pagination.pageSize ? (pagination.current - 1) * pagination.pageSize : 0

  const visible = columns
    .map((c, i) => ({ ...c, key: colKey(c, i) }))
    .filter((c) => !c.defaultHidden || shown.includes(c.key))
    .map((c) => ({ ...c, ellipsis: c.ellipsis ?? (c.dataIndex !== undefined && !c.render ? { showTitle: true } : undefined) }))

  const finalColumns: ColumnType<T>[] = noIndex
    ? visible
    : [
        {
          title: 'STT',
          key: '__stt',
          width: 64,
          align: 'center',
          className: 'glowup-stt',
          render: (_: unknown, __: T, index: number) => offset + index + 1,
        },
        ...visible,
      ]

  const toggle = (key: string, on: boolean) => {
    const next = on ? [...shown, key] : shown.filter((k) => k !== key)
    setShown(next)
    writePref(storeKey, JSON.stringify(next))
  }

  return (
    <>
      {optional.length > 0 && (
        <div className="glowup-table-tools">
          <Popover
            trigger="click"
            placement="bottomRight"
            title="Hiện thêm cột"
            content={
              <div style={{ display: 'grid', gap: 6 }}>
                {optional.map(({ c, key }) => (
                  <Checkbox key={key} checked={shown.includes(key)} onChange={(e) => toggle(key, e.target.checked)}>
                    {typeof c.title === 'string' ? c.title : key}
                  </Checkbox>
                ))}
              </div>
            }
          >
            <Button size="small" icon={<SettingOutlined />}>
              Chọn cột
            </Button>
          </Popover>
        </div>
      )}
      <Table<T> {...(rest as TableProps<T>)} pagination={pagination} columns={finalColumns} scroll={scroll} />
    </>
  )
}
