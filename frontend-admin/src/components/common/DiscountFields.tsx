import { Form, InputNumber } from 'antd'
import type { InputNumberProps } from 'antd'

const grouped = (v: number | string | undefined) => `${v ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

// Ô tiền nguyên đồng: 100.000 đ
export function MoneyInput(props: InputNumberProps<number>) {
  return (
    <InputNumber<number>
      min={0}
      precision={0}
      suffix="đ"
      style={{ width: 170 }}
      formatter={grouped}
      parser={(v) => Number((v ?? '').replace(/\D/g, ''))}
      {...props}
    />
  )
}

// Giá trị giảm đổi đơn vị và giới hạn theo loại giảm; miễn phí ship không cần giá trị
export function DiscountValueField({ typeName, name }: { typeName: string; name: string }) {
  const type = Form.useWatch(typeName) as string | undefined
  if (type === 'FREE_SHIPPING') return null
  const byPercent = type === 'PERCENTAGE'
  return (
    <Form.Item
      name={name}
      label={byPercent ? 'Giảm bao nhiêu %' : 'Giảm bao nhiêu tiền'}
      dependencies={[typeName]}
      rules={[
        { required: true, message: 'Nhập mức giảm' },
        {
          validator: (_, v: number | null | undefined) =>
            v === null || v === undefined
              ? Promise.resolve()
              : v <= 0
                ? Promise.reject(new Error('Mức giảm phải lớn hơn 0'))
                : byPercent && v > 100
                  ? Promise.reject(new Error('Không giảm quá 100%'))
                  : !byPercent && v < 1000
                    ? Promise.reject(new Error('Số tiền giảm từ 1.000 đ trở lên'))
                    : Promise.resolve(),
        },
      ]}
    >
      {byPercent ? <InputNumber min={0} suffix="%" style={{ width: 140 }} /> : <MoneyInput />}
    </Form.Item>
  )
}
