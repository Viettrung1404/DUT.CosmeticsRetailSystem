import { Typography, theme } from 'antd'
import type { CSSProperties } from 'react'
import { Bar, BarChart, CartesianGrid, Cell, ErrorBar, LabelList, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

const { Text } = Typography
type Row = Record<string, unknown>
type Format = (v: number) => string

function useChartStyle() {
  const { token } = theme.useToken()
  return {
    token,
    main: token.colorInfo,
    compare: token.colorTextQuaternary,
    negative: token.colorError,
    tick: { fill: token.colorTextSecondary, fontSize: token.fontSizeSM },
    label: { fill: token.colorText, fontSize: token.fontSizeSM } as CSSProperties & { fill: string },
    grid: token.colorBorderSecondary,
    tooltip: {
      contentStyle: { background: token.colorBgElevated, border: `1px solid ${token.colorBorderSecondary}`, borderRadius: token.borderRadius, fontSize: token.fontSizeSM },
      labelStyle: { color: token.colorText, fontWeight: 600 },
      itemStyle: { color: token.colorText },
      cursor: { fill: token.colorFillQuaternary },
      isAnimationActive: false,
    },
  }
}

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text)

// Cột đứng theo thời gian hoặc khung giờ; tối đa hai chuỗi: kỳ này và mốc so
export function ColumnChart({ data, x, series, format, axisFormat, height = 220, highlight }: {
  data: Row[]
  x: string
  series: { key: string; label: string; compare?: boolean }[]
  format: Format
  axisFormat?: Format
  height?: number
  highlight?: (row: Row) => boolean
}) {
  const s = useChartStyle()
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke={s.grid} />
          <XAxis dataKey={x} tick={s.tick} tickLine={false} axisLine={{ stroke: s.grid }} minTickGap={12} />
          <YAxis tick={s.tick} tickLine={false} axisLine={false} width={58} tickFormatter={axisFormat ?? format} />
          <Tooltip {...s.tooltip} formatter={(v) => format(Number(v))} />
          {series.length > 1 && <Legend iconType="square" iconSize={10} formatter={(v) => <Text>{v}</Text>} />}
          {series.map((it) => (
            <Bar key={it.key} dataKey={it.key} name={it.label} fill={it.compare ? s.compare : s.main} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {highlight && data.map((row, i) => <Cell key={i} fillOpacity={highlight(row) ? 0.45 : 1} />)}
            </Bar>
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// Cột doanh thu các tháng đã có + tháng dự báo (nhạt màu, kèm khoảng thấp–cao)
export function ForecastChart({ data, format, height = 230 }: { data: { period: string; value: number; range?: [number, number]; forecast?: boolean }[]; format: Format; height?: number }) {
  const s = useChartStyle()
  return (
    <div style={{ width: '100%', height }}>
      <ResponsiveContainer>
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke={s.grid} />
          <XAxis dataKey="period" tick={s.tick} tickLine={false} axisLine={{ stroke: s.grid }} minTickGap={8} />
          <YAxis tick={s.tick} tickLine={false} axisLine={false} width={58} tickFormatter={format} />
          <Tooltip {...s.tooltip} formatter={(v, _n, item) => [format(Number(v)), (item?.payload as { forecast?: boolean })?.forecast ? 'Dự báo' : 'Doanh thu']} />
          <Bar dataKey="value" name="Doanh thu" fill={s.main} maxBarSize={24} radius={[4, 4, 0, 0]} isAnimationActive={false}>
            {data.map((row) => <Cell key={row.period} fillOpacity={row.forecast ? 0.4 : 1} />)}
            <ErrorBar dataKey="range" width={8} strokeWidth={1.5} stroke={s.token.colorTextSecondary} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// Thanh ngang so độ lớn giữa vài mục; diverging = có phần tăng và phần giảm quanh mốc 0
export function BarRows({ data, format, diverging, reference, labelWidth = 130, max }: {
  data: { name: string; value: number; muted?: boolean }[]
  format: Format
  diverging?: boolean
  reference?: { value: number; label: string }
  labelWidth?: number
  max?: number
}) {
  const s = useChartStyle()
  const top = reference ? 22 : 4
  const chars = Math.floor(labelWidth / 7)
  const room = max ?? 0
  return (
    <div style={{ width: '100%', height: data.length * 34 + top + 6 }}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top, right: 64, left: diverging ? 64 : 0, bottom: 0 }}>
          <XAxis type="number" hide domain={[(min: number) => Math.min(0, min), (value: number) => Math.max(value, reference?.value ?? 0, room)]} />
          <YAxis
            type="category"
            dataKey="name"
            width={labelWidth}
            tickLine={false}
            axisLine={false}
            interval={0}
            tick={({ x, y, payload }) => (
              <text x={Number(x) - labelWidth + 8 - (diverging ? 56 : 0)} y={Number(y)} dy={4} fill={s.token.colorText} fontSize={s.token.fontSizeSM}>
                <title>{String(payload.value)}</title>
                {clip(String(payload.value), chars)}
              </text>
            )}
          />
          <Tooltip {...s.tooltip} formatter={(v) => [format(Number(v)), 'Giá trị']} />
          {diverging && <ReferenceLine x={0} stroke={s.token.colorBorder} />}
          {reference && (
            <ReferenceLine x={reference.value} stroke={s.token.colorTextSecondary} strokeDasharray="6 4" strokeWidth={1.5} label={{ value: reference.label, position: 'top', fill: s.token.colorTextSecondary, fontSize: s.token.fontSizeSM }} />
          )}
          <Bar dataKey="value" barSize={18} radius={4} minPointSize={1} isAnimationActive={false}>
            {data.map((row) => <Cell key={row.name} fill={row.value < 0 ? s.negative : row.muted ? s.compare : s.main} />)}
            <LabelList dataKey="value" position="right" formatter={(v) => format(Number(v))} style={s.label} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

// Hai tỷ trọng cạnh nhau cho từng nhóm (vd. % số khách và % chi tiêu)
export function PairRows({ data, a, b, format, labelWidth = 130 }: { data: { name: string; a: number; b: number }[]; a: string; b: string; format: Format; labelWidth?: number }) {
  const s = useChartStyle()
  return (
    <div style={{ width: '100%', height: data.length * 44 + 32 }}>
      <ResponsiveContainer>
        <BarChart data={data} layout="vertical" margin={{ top: 0, right: 48, left: 0, bottom: 0 }} barGap={2}>
          <XAxis type="number" hide />
          <YAxis type="category" dataKey="name" width={labelWidth} tickLine={false} axisLine={false} interval={0} tick={{ ...s.tick, fill: s.token.colorText }} />
          <Tooltip {...s.tooltip} formatter={(v) => format(Number(v))} />
          <Legend verticalAlign="top" iconType="square" iconSize={10} formatter={(v) => <Text>{v}</Text>} />
          <Bar dataKey="a" name={a} fill={s.compare} barSize={12} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey="a" position="right" formatter={(v) => format(Number(v))} style={s.label} />
          </Bar>
          <Bar dataKey="b" name={b} fill={s.main} barSize={12} radius={[0, 4, 4, 0]} isAnimationActive={false}>
            <LabelList dataKey="b" position="right" formatter={(v) => format(Number(v))} style={s.label} />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']

// Lưới thứ × khung 2 giờ, đậm dần theo số đơn
export function HourHeatmap({ cells }: { cells: { weekday: number; hour: number; orders: number }[] }) {
  const { token } = theme.useToken()
  const bands = Array.from({ length: 12 }, (_, i) => i * 2)
  const at = (weekday: number, start: number) => cells.filter((c) => c.weekday === weekday && c.hour >= start && c.hour < start + 2).reduce((n, c) => n + c.orders, 0)
  const top = Math.max(1, ...WEEKDAYS.flatMap((_, d) => bands.map((h) => at(d, h))))
  return (
    <div role="table" aria-label="Số đơn theo thứ và khung giờ" style={{ display: 'grid', gridTemplateColumns: '32px repeat(12, minmax(0, 1fr))', gap: 2, fontSize: token.fontSizeSM }}>
      <span />
      {bands.map((h) => <Text key={h} type="secondary" style={{ textAlign: 'center', fontSize: token.fontSizeSM }}>{h}h</Text>)}
      {WEEKDAYS.map((name, d) => [
        <Text key={name} type="secondary" style={{ fontSize: token.fontSizeSM, lineHeight: '28px' }}>{name}</Text>,
        ...bands.map((h) => {
          const value = at(d, h)
          const share = value / top
          return (
            <div
              key={`${name}-${h}`}
              title={`${name}, ${h}–${h + 2}h: ${value} đơn`}
              style={{
                height: 28,
                lineHeight: '28px',
                textAlign: 'center',
                borderRadius: token.borderRadiusSM / 2,
                background: `color-mix(in srgb, ${token.colorInfo} ${Math.round(share * 85)}%, ${token.colorFillQuaternary})`,
                color: share > 0.55 ? token.colorTextLightSolid : token.colorText,
              }}
            >
              {value || ''}
            </div>
          )
        }),
      ])}
    </div>
  )
}
