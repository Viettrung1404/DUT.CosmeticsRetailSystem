import {
  DeleteOutlined,
  EditOutlined,
  InboxOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  TagsOutlined,
} from '@ant-design/icons'
import { ProCard } from '@ant-design/pro-components'
import {
  Alert,
  Button,
  Card,
  Col,
  Divider,
  Form,
  Image,
  Input,
  InputNumber,
  Popconfirm,
  Row,
  Select,
  Space,
  Switch,
  Tag,
  Typography,
  Upload,
  message,
  theme,
} from 'antd'
import Table from '../../components/common/DataTable'
import type { ColumnsType } from 'antd/es/table'
import axios from 'axios'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { urlParam } from '../../lib/urlParams'
import { getBrands } from '../../api/brandsApi'
import { getCategoryTree } from '../../api/categoriesApi'
import {
  createProduct,
  createProductVariant,
  deleteProduct,
  deleteProductVariant,
  getProduct,
  getProducts,
  getProductVariants,
  updateProduct,
  updateProductVariant,
} from '../../api/productsApi'
import { uploadImage } from '../../api/uploadApi'
import { apiGet } from '../../api/sprint5Api'
import RichTextEditor from '../../components/common/RichTextEditor'
import type {
  Brand,
  Category,
  Product,
  ProductImagePayload,
  ProductPayload,
  ProductVariant,
  ProductVariantPayload,
} from '../../types/catalog'
import FormDrawer from '../../components/common/FormDrawer'
import { Flag } from '../../components/common/StatusTag'
import { DaiSoLieu, TrangKhung, TrangThaiTrong } from '../../components/khung'

interface ProductFormValues extends Omit<ProductPayload, 'images' | 'variants'> {
  variants?: ProductVariantPayload[]
}

function errorText(error: unknown) {
  if (axios.isAxiosError(error)) {
    const body = error.response?.data as
      | { message?: string | string[]; data?: { message?: string | string[] } }
      | undefined
    const value = body?.message ?? body?.data?.message
    if (Array.isArray(value)) return value.join(', ')
    return value ?? 'Có lỗi xảy ra'
  }
  return error instanceof Error ? error.message : 'Có lỗi xảy ra'
}

function toSlug(value: string) {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}

function flattenCategories(nodes: Category[]): Category[] {
  return nodes.flatMap((node) => [node, ...flattenCategories(node.children ?? [])])
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section style={{ marginBottom: 24 }}>
      <Typography.Text strong style={{ display: 'block', marginBottom: 12 }}>{title}</Typography.Text>
      {children}
    </section>
  )
}

function money(value?: number | null) {
  if (value == null) return '—'
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(value)
}

export default function ProductsPage() {
  const { token } = theme.useToken()
  const [form] = Form.useForm<ProductFormValues>()
  const [variantForm] = Form.useForm<ProductVariantPayload>()
  const [items, setItems] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [brands, setBrands] = useState<Brand[]>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [uploadingImages, setUploadingImages] = useState(false)
  const [page, setPage] = useState(1)
  const [limit, setLimit] = useState(20)
  const [total, setTotal] = useState(0)
  const [search, setSearch] = useState(() => urlParam('search') ?? '')
  const [categoryId, setCategoryId] = useState<string>()
  const [brandId, setBrandId] = useState<string>()
  const [status, setStatus] = useState<boolean>()
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Product | null>(null)
  const [images, setImages] = useState<ProductImagePayload[]>([])
  const [tagOptions, setTagOptions] = useState<string[]>([])

  const [variantProduct, setVariantProduct] = useState<Product | null>(null)
  const [variants, setVariants] = useState<ProductVariant[]>([])
  const [variantLoading, setVariantLoading] = useState(false)
  const [variantOpen, setVariantOpen] = useState(false)
  const [variantEditing, setVariantEditing] = useState<ProductVariant | null>(null)
  const [variantSaving, setVariantSaving] = useState(false)

  const categoryOptions = useMemo(
    () =>
      flattenCategories(categories).map((item) => ({
        label: item.name,
        value: item.id,
        disabled: !item.isActive,
      })),
    [categories],
  )

  const brandOptions = useMemo(
    () =>
      brands.map((item) => ({
        label: item.name,
        value: item.id,
        disabled: !item.isActive,
      })),
    [brands],
  )

  const loadLookups = async () => {
    try {
      const [categoryTree, brandResult] = await Promise.all([
        getCategoryTree(),
        getBrands({ page: 1, limit: 100, order: 'ASC' }),
      ])
      setCategories(categoryTree)
      setBrands(brandResult.data)
      try {
        const tags = await apiGet<{ name: string }[] | string[]>('/admin/product-tags', { limit: 50 })
        setTagOptions(tags.map((item) => typeof item === 'string' ? item : item.name))
      } catch { /* tag suggestions are optional */ }
    } catch (error) {
      message.error(errorText(error))
    }
  }

  const load = async () => {
    setLoading(true)
    try {
      const result = await getProducts({
        page,
        limit,
        search: search || undefined,
        categoryId,
        brandId,
        isActive: status,
      })
      setItems(result.data)
      setTotal(result.meta.itemCount)
      setSelectedIds([])
    } catch (error) {
      message.error(errorText(error))
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadLookups()
  }, [])

  useEffect(() => {
    void load()
  }, [page, limit, search, categoryId, brandId, status])

  const openCreate = () => {
    setEditing(null)
    setImages([])
    form.resetFields()
    form.setFieldsValue({
      isActive: true,
      isFeatured: false,
      tags: [],
      variants: [{ sku: '', price: 0, costPrice: 0, isActive: true }],
    })
    setOpen(true)
  }

  const openEdit = async (row: Product) => {
    setSaving(true)
    try {
      const product = await getProduct(row.id)
      setEditing(product)
      setImages(
        (product.images ?? []).map((image, index) => ({
          imageUrl: image.imageUrl,
          altText: image.altText,
          sortOrder: image.sortOrder ?? index,
          isPrimary: image.isPrimary,
        })),
      )
      form.setFieldsValue({
        categoryId: product.categoryId,
        brandId: product.brandId ?? null,
        name: product.name,
        slug: product.slug,
        tags: product.tags ?? [],
        sku: product.sku,
        description: product.description,
        shortDescription: product.shortDescription,
        basePrice: product.basePrice,
        salePrice: product.salePrice,
        option1Name: product.option1Name,
        option2Name: product.option2Name,
        option3Name: product.option3Name,
        isActive: product.isActive,
        isFeatured: product.isFeatured,
      })
      setOpen(true)
    } catch (error) {
      message.error(errorText(error))
    } finally {
      setSaving(false)
    }
  }

  const uploadProductImage = async (file: File) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      message.warning('Chỉ hỗ trợ JPG, PNG hoặc WEBP')
      return
    }
    if (file.size > 5 * 1024 * 1024) {
      message.warning('Ảnh tối đa 5 MB')
      return
    }

    setUploadingImages(true)
    try {
      const url = await uploadImage(file, 'products')
      setImages((current) => [
        ...current,
        {
          imageUrl: url,
          altText: form.getFieldValue('name') || file.name,
          sortOrder: current.length,
          isPrimary: current.length === 0,
        },
      ])
    } catch (error) {
      message.error(errorText(error))
    } finally {
      setUploadingImages(false)
    }
  }

  const saveProduct = async () => {
    const values = await form.validateFields()
    if (!editing && (!values.variants || values.variants.length < 1)) {
      message.warning('Sản phẩm phải có ít nhất một biến thể')
      return
    }

    const normalizedImages = images.map((image, index) => ({
      ...image,
      sortOrder: index,
      isPrimary: image.isPrimary || (index === 0 && !images.some((item) => item.isPrimary)),
    }))

    setSaving(true)
    try {
      if (editing) {
        const { variants: _variants, ...updateValues } = values
        await updateProduct(editing.id, {
          ...updateValues,
          brandId: updateValues.brandId || null,
          salePrice: updateValues.salePrice ?? null,
          images: normalizedImages,
        })
        message.success('Cập nhật sản phẩm thành công')
      } else {
        await createProduct({
          ...values,
          brandId: values.brandId || null,
          salePrice: values.salePrice ?? null,
          variants: values.variants ?? [],
          images: normalizedImages,
        })
        message.success('Thêm sản phẩm thành công')
      }
      setOpen(false)
      await load()
    } catch (error) {
      message.error(errorText(error))
    } finally {
      setSaving(false)
    }
  }

  const bulkSetStatus = async (isActive: boolean) => {
    if (!selectedIds.length) return
    setLoading(true)
    try {
      await Promise.all(selectedIds.map((id) => updateProduct(id, { isActive })))
      message.success(isActive ? `Đã bật ${selectedIds.length} sản phẩm` : `Đã ngừng kinh doanh ${selectedIds.length} sản phẩm`)
      await load()
    } catch (error) {
      message.error(errorText(error))
    } finally {
      setLoading(false)
    }
  }

  const loadVariants = async (product: Product) => {
    setVariantProduct(product)
    setVariantLoading(true)
    try {
      setVariants(await getProductVariants(product.id))
    } catch (error) {
      message.error(errorText(error))
    } finally {
      setVariantLoading(false)
    }
  }

  const openVariantCreate = () => {
    if (!variantProduct) return
    setVariantEditing(null)
    variantForm.resetFields()
    variantForm.setFieldsValue({
      price: variantProduct.salePrice ?? variantProduct.basePrice,
      costPrice: 0,
      isActive: true,
    })
    setVariantOpen(true)
  }

  const openVariantEdit = (variant: ProductVariant) => {
    setVariantEditing(variant)
    variantForm.setFieldsValue({
      sku: variant.sku,
      barcode: variant.barcode,
      option1Value: variant.option1Value,
      option2Value: variant.option2Value,
      option3Value: variant.option3Value,
      price: variant.price,
      costPrice: variant.costPrice ?? 0,
      weight: variant.weight,
      unit: variant.unit,
      isActive: variant.isActive ?? true,
    })
    setVariantOpen(true)
  }

  const saveVariant = async () => {
    if (!variantProduct) return
    const values = await variantForm.validateFields()
    setVariantSaving(true)
    try {
      if (variantEditing?.id) {
        await updateProductVariant(variantEditing.id, values)
        message.success('Cập nhật biến thể thành công')
      } else {
        await createProductVariant(variantProduct.id, values)
        message.success('Thêm biến thể thành công')
      }
      setVariantOpen(false)
      await loadVariants(variantProduct)
      await load()
    } catch (error) {
      message.error(errorText(error))
    } finally {
      setVariantSaving(false)
    }
  }

  const columns = useMemo<ColumnsType<Product>>(
    () => [
      {
        title: 'Sản phẩm & SKU',
        dataIndex: 'name',
        width: 320,
        render: (_, row) => (
          <Space size={10}>
            {row.primaryImage ? (
              <Image src={row.primaryImage} width={28} height={28} preview={false} style={{ objectFit: 'cover', borderRadius: token.borderRadius }} />
            ) : (
              <div style={{ width: 28, height: 28, borderRadius: token.borderRadius, background: token.colorFillTertiary }} />
            )}
            <div style={{ display: 'grid', minWidth: 0, maxWidth: 250 }}>
              <Typography.Text strong ellipsis={{ tooltip: row.name }}>{row.name}</Typography.Text>
              <span className="glowup-muted" style={{ whiteSpace: 'nowrap' }}>{row.sku}</span>
            </div>
          </Space>
        ),
      },
      { title: 'Danh mục', dataIndex: 'categoryName', width: 150, render: (value) => value || '—' },
      { title: 'Thương hiệu', dataIndex: 'brandName', width: 150, defaultHidden: true, render: (value) => value || '—' },
      {
        title: 'Giá bán',
        key: 'price',
        width: 145,
        render: (_, row) => (
          <div>
            <div style={{ fontWeight: 800, fontSize: 15 }}>{money(row.salePrice ?? row.basePrice)}</div>
            {row.salePrice != null && <Typography.Text delete type="secondary">{money(row.basePrice)}</Typography.Text>}
          </div>
        ),
      },
      {
        title: 'Biến thể',
        key: 'variants',
        defaultHidden: true,
        width: 95,
        align: 'center',
        render: (_, row) => <Tag>{row.variants?.length ?? 0} SKU</Tag>,
      },
      {
        title: 'Trạng thái',
        dataIndex: 'isActive',
        width: 125,
        render: (value) => value ? <span className="glowup-calm"><i className="glowup-dot is-ok" />Đang bán</span> : <Flag tone="warn">Đã ẩn</Flag>,
      },
      {
        title: 'Thao tác',
        key: 'actions',
        width: 150,
        fixed: 'right',
        render: (_, row) => (
          <Space size={2}>
            <Button type="text" title="Biến thể" icon={<TagsOutlined />} onClick={() => void loadVariants(row)} />
            <Button type="text" title="Sửa" icon={<EditOutlined />} onClick={() => void openEdit(row)} />
            <Popconfirm
              title="Ngừng kinh doanh sản phẩm?"
              onConfirm={async () => {
                try {
                  await deleteProduct(row.id)
                  message.success('Đã ngừng kinh doanh sản phẩm')
                  await load()
                } catch (error) {
                  message.error(errorText(error))
                }
              }}
            >
              <Button type="text" danger icon={<DeleteOutlined />} disabled={!row.isActive} />
            </Popconfirm>
          </Space>
        ),
      },
    ],
    [],
  )

  const watchedOption1 = Form.useWatch('option1Name', form)
  const watchedOption2 = Form.useWatch('option2Name', form)
  const watchedOption3 = Form.useWatch('option3Name', form)
  const [statusCounts, setStatusCounts] = useState<{ active: number | null; hidden: number | null }>({ active: null, hidden: null })
  useEffect(() => {
    let alive = true
    const base = { page: 1, limit: 1, search: search || undefined, categoryId, brandId }
    getProducts({ ...base, isActive: true }).then((r) => alive && setStatusCounts((c) => ({ ...c, active: r.meta.itemCount }))).catch(() => alive && setStatusCounts((c) => ({ ...c, active: null })))
    getProducts({ ...base, isActive: false }).then((r) => alive && setStatusCounts((c) => ({ ...c, hidden: r.meta.itemCount }))).catch(() => alive && setStatusCounts((c) => ({ ...c, hidden: null })))
    return () => {
      alive = false
    }
  }, [search, categoryId, brandId, items.length])
  const countText = (n: number | null) => (n === null ? '—' : n.toLocaleString('vi-VN'))

  return (
    <>
      <TrangKhung
        subTitle="Quản lý catalog mỹ phẩm, giá bán, trạng thái và biến thể theo SKU."
        extra={<Button type="primary" icon={<PlusOutlined />} onClick={openCreate}>Thêm sản phẩm</Button>}
      >
        <div style={{ display: 'grid', gap: token.marginLG, gridTemplateColumns: 'minmax(0, 1fr)' }}>
          <DaiSoLieu
            items={[
              { title: 'Tổng sản phẩm', value: total.toLocaleString('vi-VN'), note: 'Theo bộ lọc hiện tại' },
              { title: 'Đang bán', value: countText(statusCounts.active), note: 'Theo tìm kiếm, danh mục, thương hiệu' },
              { title: 'Đã ẩn', value: countText(statusCounts.hidden), note: 'Không còn hiển thị bán' },
            ]}
          />
          <ProCard variant="outlined">
            <div style={{ display: 'grid', gap: token.margin, gridTemplateColumns: 'minmax(0, 1fr)' }}>
              <Space wrap>
                <Input
                  allowClear
                  defaultValue={search}
                  prefix={<SearchOutlined />}
                  placeholder="Tìm tên sản phẩm hoặc SKU..."
                  style={{ width: 280 }}
                  onPressEnter={(event) => { setPage(1); setSearch(event.currentTarget.value.trim()) }}
                  onChange={(event) => { if (!event.target.value) { setPage(1); setSearch('') } }}
                />
                <Select allowClear showSearch optionFilterProp="label" placeholder="Danh mục" style={{ width: 190 }} options={categoryOptions} onChange={(value) => { setPage(1); setCategoryId(value) }} />
                <Select allowClear showSearch optionFilterProp="label" placeholder="Thương hiệu" style={{ width: 190 }} options={brandOptions} onChange={(value) => { setPage(1); setBrandId(value) }} />
                <Select allowClear placeholder="Trạng thái" style={{ width: 160 }} options={[{ label: 'Đang bán', value: true }, { label: 'Đã ẩn', value: false }]} onChange={(value) => { setPage(1); setStatus(value) }} />
                <Button icon={<ReloadOutlined />} onClick={() => void load()}>Tải lại</Button>
              </Space>
              {selectedIds.length > 0 && (
                <Alert
                  showIcon
                  type="info"
                  title={`Đã chọn ${selectedIds.length} sản phẩm`}
                  action={
                    <Space wrap>
                      <Button size="small" onClick={() => void bulkSetStatus(true)}>Bật kinh doanh</Button>
                      <Button size="small" danger onClick={() => void bulkSetStatus(false)}>Ngừng kinh doanh</Button>
                    </Space>
                  }
                />
              )}
              <Table<Product>
                rowKey="id"
                loading={loading}
                columns={columns}
                dataSource={items}
                scroll={{ x: 1150 }}
                locale={{ emptyText: <TrangThaiTrong lyDo={search || categoryId || brandId || status !== undefined ? 'Không có sản phẩm nào khớp bộ lọc hiện tại.' : 'Chưa có sản phẩm nào.'} goiY={<Button type="primary" onClick={openCreate}>Thêm sản phẩm</Button>} /> }}
                rowSelection={{ selectedRowKeys: selectedIds, onChange: (keys) => setSelectedIds(keys.map(String)) }}
                pagination={{
                  current: page,
                  pageSize: limit,
                  total,
                  showSizeChanger: true,
                  showTotal: (value) => `Tổng ${value} sản phẩm`,
                  onChange: (nextPage, nextLimit) => { setPage(nextPage); setLimit(nextLimit) },
                }}
              />
            </div>
          </ProCard>
        </div>
      </TrangKhung>

      <FormDrawer
        className="glowup-product-modal"
        title={editing ? 'Chỉnh sửa sản phẩm' : 'Thêm sản phẩm mới'}
        open={open}
        onCancel={() => setOpen(false)}
        onOk={() => void saveProduct()}
        okText={editing ? 'Lưu thay đổi' : 'Tạo sản phẩm'}
        confirmLoading={saving}
        width="min(1180px, 94vw)"
        destroyOnHidden
      >
        <Form
          form={form}
          layout="vertical"
          onValuesChange={(changed) => {
            if (!editing && changed.name && !form.isFieldTouched('slug')) form.setFieldValue('slug', toSlug(changed.name))
          }}
        >
          <Section title="1. Thông tin sản phẩm">
            <Row gutter={14}>
              <Col xs={24} md={12}><Form.Item name="name" label="Tên sản phẩm" rules={[{ required: true, message: 'Nhập tên sản phẩm' }]}><Input maxLength={255} /></Form.Item></Col>
              <Col xs={24}><Form.Item name="tags" label="Nhãn sản phẩm (tags)"><Select mode="tags" tokenSeparators={[',']} maxCount={20} options={tagOptions.map(t => ({label:t,value:t}))} placeholder="Tìm hoặc thêm tag, Enter để lưu"/></Form.Item></Col>
              <Col xs={24} md={12}><Form.Item name="slug" label="Slug" rules={[{ required: true, message: 'Nhập slug' }, { pattern: /^[a-z0-9]+(?:-[a-z0-9]+)*$/, message: 'Slug không hợp lệ' }]}><Input maxLength={255} /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item name="sku" label="SKU sản phẩm" rules={[{ required: true, message: 'Nhập SKU' }]}><Input maxLength={50} /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item name="categoryId" label="Danh mục" rules={[{ required: true, message: 'Chọn danh mục' }]}><Select showSearch optionFilterProp="label" options={categoryOptions} /></Form.Item></Col>
              <Col xs={24} md={8}><Form.Item name="brandId" label="Thương hiệu"><Select allowClear showSearch optionFilterProp="label" options={brandOptions} /></Form.Item></Col>
            </Row>
            <Form.Item name="shortDescription" label="Mô tả ngắn"><Input.TextArea rows={2} /></Form.Item>
            <Form.Item name="description" label="Mô tả chi tiết"><RichTextEditor /></Form.Item>
          </Section>

          <Section title="2. Hình ảnh sản phẩm">
            <Upload.Dragger multiple accept="image/jpeg,image/png,image/webp" showUploadList={false} disabled={uploadingImages} beforeUpload={(file) => { void uploadProductImage(file as File); return false }}>
              <p className="ant-upload-drag-icon"><InboxOutlined /></p>
              <p className="ant-upload-text">Kéo thả hoặc bấm để tải ảnh sản phẩm</p>
              <p className="ant-upload-hint">JPG / PNG / WEBP, tối đa 5 MB mỗi ảnh</p>
            </Upload.Dragger>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginTop: 12 }}>
              {images.map((image, index) => (
                <Card key={`${image.imageUrl}-${index}`} size="small" style={{ width: 150 }}>
                  <Image src={image.imageUrl} width="100%" height={90} style={{ objectFit: 'cover' }} />
                  <Space direction="vertical" size={4} style={{ width: '100%', marginTop: 8 }}>
                    <Button size="small" type={image.isPrimary ? 'primary' : 'default'} block onClick={() => setImages((current) => current.map((item, itemIndex) => ({ ...item, isPrimary: itemIndex === index })))}>{image.isPrimary ? 'Ảnh chính' : 'Đặt ảnh chính'}</Button>
                    <Button size="small" danger block onClick={() => setImages((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Xóa</Button>
                  </Space>
                </Card>
              ))}
            </div>
          </Section>

          <Row gutter={14}>
            <Col xs={24} lg={15}>
              <Section title="3. Giá bán & biến thể">
                <Row gutter={14}>
                  <Col xs={24} md={12}><Form.Item name="basePrice" label="Giá gốc" rules={[{ required: true, message: 'Nhập giá gốc' }]}><InputNumber min={0} style={{ width: '100%' }} addonAfter="₫" /></Form.Item></Col>
                  <Col xs={24} md={12}><Form.Item name="salePrice" label="Giá khuyến mãi"><InputNumber min={0} style={{ width: '100%' }} addonAfter="₫" /></Form.Item></Col>
                  <Col xs={24} md={8}><Form.Item name="option1Name" label="Thuộc tính 1"><Input placeholder="Màu sắc" /></Form.Item></Col>
                  <Col xs={24} md={8}><Form.Item name="option2Name" label="Thuộc tính 2"><Input placeholder="Dung tích" /></Form.Item></Col>
                  <Col xs={24} md={8}><Form.Item name="option3Name" label="Thuộc tính 3"><Input /></Form.Item></Col>
                </Row>

                {editing ? (
                  <Typography.Text type="secondary">Quản lý các SKU con bằng nút Biến thể tại danh sách sản phẩm.</Typography.Text>
                ) : (
                  <Form.List name="variants">
                    {(fields, { add, remove }) => (
                      <Space direction="vertical" style={{ width: '100%' }}>
                        {fields.map((field, index) => (
                          <Card key={field.key} size="small" title={`Biến thể #${index + 1}`} extra={fields.length > 1 ? <Button danger type="text" onClick={() => remove(field.name)}>Xóa</Button> : null}>
                            <Row gutter={10}>
                              <Col xs={24} md={6}><Form.Item name={[field.name, 'sku']} label="SKU" rules={[{ required: true, message: 'Nhập SKU biến thể' }]}><Input /></Form.Item></Col>
                              <Col xs={24} md={6}><Form.Item name={[field.name, 'barcode']} label="Mã vạch"><Input /></Form.Item></Col>
                              <Col xs={24} md={6}><Form.Item name={[field.name, 'price']} label="Giá bán" rules={[{ required: true, message: 'Nhập giá bán' }]}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
                              <Col xs={24} md={6}><Form.Item name={[field.name, 'costPrice']} label="Giá vốn" rules={[{ required: true, message: 'Nhập giá vốn' }]}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
                              {watchedOption1 && <Col xs={24} md={8}><Form.Item name={[field.name, 'option1Value']} label={watchedOption1}><Input /></Form.Item></Col>}
                              {watchedOption2 && <Col xs={24} md={8}><Form.Item name={[field.name, 'option2Value']} label={watchedOption2}><Input /></Form.Item></Col>}
                              {watchedOption3 && <Col xs={24} md={8}><Form.Item name={[field.name, 'option3Value']} label={watchedOption3}><Input /></Form.Item></Col>}
                              <Col xs={12} md={6}><Form.Item name={[field.name, 'weight']} label="Khối lượng"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
                              <Col xs={12} md={6}><Form.Item name={[field.name, 'unit']} label="Đơn vị"><Input placeholder="g, ml..." /></Form.Item></Col>
                              <Col xs={12} md={6}><Form.Item name={[field.name, 'isActive']} label="Đang bán" valuePropName="checked"><Switch /></Form.Item></Col>
                            </Row>
                          </Card>
                        ))}
                        <Button block type="dashed" icon={<PlusOutlined />} onClick={() => add({ price: 0, costPrice: 0, isActive: true })}>Thêm biến thể</Button>
                      </Space>
                    )}
                  </Form.List>
                )}
              </Section>
            </Col>
            <Col xs={24} lg={9}>
              <Section title="4. Phân loại & xuất bản">
                <Space size="large">
                  <Form.Item name="isActive" label="Đang bán" valuePropName="checked"><Switch /></Form.Item>
                  <Form.Item name="isFeatured" label="Nổi bật" valuePropName="checked"><Switch /></Form.Item>
                </Space>
                <Divider />
                <Typography.Text strong>SEO</Typography.Text>
                <Form.Item name="metaTitle" label="Meta title" style={{ marginTop: 12 }}><Input maxLength={255} /></Form.Item>
                <Form.Item name="metaDescription" label="Meta description"><Input.TextArea rows={3} /></Form.Item>
                <Form.Item name="metaKeywords" label="Meta keywords"><Input maxLength={255} placeholder="son môi, mỹ phẩm, ..." /></Form.Item>
              </Section>
            </Col>
          </Row>
        </Form>
      </FormDrawer>

      <FormDrawer
        className="glowup-variant-modal"
        title={variantProduct ? `Quản lý biến thể — ${variantProduct.name}` : 'Quản lý biến thể'}
        open={!!variantProduct}
        onCancel={() => setVariantProduct(null)}
        footer={null}
        width="min(1080px, 94vw)"
        destroyOnHidden
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', marginBottom: 14, flexWrap: 'wrap' }}>
          <div>
            <Typography.Text strong>{variantProduct?.sku}</Typography.Text>
            <br />
            <Typography.Text type="secondary">{variants.length} biến thể</Typography.Text>
          </div>
          <Button type="primary" icon={<PlusOutlined />} onClick={openVariantCreate}>Thêm biến thể</Button>
        </div>
        <Table<ProductVariant>
          rowKey={(row) => row.id ?? row.sku}
          loading={variantLoading}
          dataSource={variants}
          pagination={false}
          scroll={{ x: 860 }}
          columns={[
            { title: 'SKU', dataIndex: 'sku' },
            { title: 'Mã vạch', dataIndex: 'barcode', render: (value) => value || '—' },
            { title: 'Thuộc tính', key: 'options', render: (_, row) => [row.option1Value, row.option2Value, row.option3Value].filter(Boolean).join(' / ') || '—' },
            { title: 'Giá bán', dataIndex: 'price', render: money },
            { title: 'Tồn kho', dataIndex: 'stockQuantity', width: 90 },
            { title: 'Trạng thái', dataIndex: 'isActive', render: (value) => value ? <Tag color="green">Đang bán</Tag> : <Tag>Đã ẩn</Tag> },
            {
              title: 'Thao tác',
              key: 'actions',
              render: (_, row) => (
                <Space>
                  <Button type="text" icon={<EditOutlined />} onClick={() => openVariantEdit(row)} />
                  <Popconfirm title="Ngừng bán biến thể?" onConfirm={async () => {
                    if (!row.id || !variantProduct) return
                    try {
                      await deleteProductVariant(row.id)
                      message.success('Đã ngừng bán biến thể')
                      await loadVariants(variantProduct)
                    } catch (error) {
                      message.error(errorText(error))
                    }
                  }}>
                    <Button type="text" danger icon={<DeleteOutlined />} disabled={!row.isActive} />
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </FormDrawer>

      <FormDrawer
        title={variantEditing ? 'Sửa biến thể' : 'Thêm biến thể'}
        open={variantOpen}
        onCancel={() => setVariantOpen(false)}
        onOk={() => void saveVariant()}
        confirmLoading={variantSaving}
        width={720}
        destroyOnHidden
      >
        <Form form={variantForm} layout="vertical">
          <Row gutter={14}>
            <Col xs={24} md={12}><Form.Item name="sku" label="SKU biến thể" rules={[{ required: true, message: 'Nhập SKU' }]}><Input maxLength={50} /></Form.Item></Col>
            <Col xs={24} md={12}><Form.Item name="barcode" label="Mã vạch"><Input maxLength={100} /></Form.Item></Col>
            {variantProduct?.option1Name && <Col xs={24} md={8}><Form.Item name="option1Value" label={variantProduct.option1Name}><Input maxLength={100} /></Form.Item></Col>}
            {variantProduct?.option2Name && <Col xs={24} md={8}><Form.Item name="option2Value" label={variantProduct.option2Name}><Input maxLength={100} /></Form.Item></Col>}
            {variantProduct?.option3Name && <Col xs={24} md={8}><Form.Item name="option3Value" label={variantProduct.option3Name}><Input maxLength={100} /></Form.Item></Col>}
            <Col xs={24} md={12}><Form.Item name="price" label="Giá bán" rules={[{ required: true, message: 'Nhập giá bán' }]}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
            <Col xs={24} md={12}><Form.Item name="costPrice" label="Giá vốn" rules={[{ required: true, message: 'Nhập giá vốn' }]}><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
            <Col xs={24} md={8}><Form.Item name="weight" label="Khối lượng"><InputNumber min={0} style={{ width: '100%' }} /></Form.Item></Col>
            <Col xs={24} md={8}><Form.Item name="unit" label="Đơn vị"><Input maxLength={20} /></Form.Item></Col>
            <Col xs={24} md={8}><Form.Item name="isActive" label="Đang bán" valuePropName="checked"><Switch /></Form.Item></Col>
          </Row>
        </Form>
      </FormDrawer>
    </>
  )
}
