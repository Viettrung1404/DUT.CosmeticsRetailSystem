import { Button, Card, DatePicker, Form, Input, InputNumber, Modal, Popconfirm, Select, Space, Switch, Tag, Typography, message } from 'antd'
import Table from '../../components/common/DataTable'
import type { TablePaginationConfig } from 'antd/es/table'
import dayjs from 'dayjs'
import { useCallback, useEffect, useState } from 'react'
import { apiGet, apiPost, apiPut, errorText, money, type Page } from '../../api/sprint5Api'
import FormDrawer from '../../components/common/FormDrawer'
import PromotionStatsDrawer from './PromotionStatsDrawer'
import PageTitle from '../../components/common/PageTitle'
import { DiscountValueField, MoneyInput } from '../../components/common/DiscountFields'
import RecordSelect from '../../components/common/RecordSelect'
import DangXem from '../../components/overview/DangXem'
import { useTargetParams } from '../../lib/urlParams'
interface Promo { id:string; name:string; description:string|null; type:Values['type']; value:number; startDate:string; endDate:string; minOrderAmount:number; maxDiscountAmount:number|null; isFlashSale:boolean; isActive:boolean; usedCount:number; usageLimit:number|null; applicableProducts:string[]|null; applicableCategories:string[]|null; planId?:string|null }
interface Values {name:string;description?:string;type:'PERCENTAGE'|'FIXED_AMOUNT'|'FREE_SHIPPING';value:number;dates:[dayjs.Dayjs,dayjs.Dayjs];minOrderAmount?:number;maxDiscountAmount?:number;isFlashSale?:boolean;usageLimit?:number;applicableProducts?:string[];applicableCategories?:string[]}
const {Title,Text}=Typography
export default function PromotionsPage(){
 const [msg,holder]=message.useMessage(),[rows,setRows]=useState<Promo[]>([]),[total,setTotal]=useState(0)
 const [query,setQuery]=useState({page:1,limit:20,search:undefined as string|undefined}),[search,setSearch]=useState('')
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[editor,setEditor]=useState<Promo|'new'|null>(null)
 const fromUrl=useTargetParams()
 const [form]=Form.useForm<Values>(),[statsId,setStatsId]=useState<string|null>(null)
 const type=Form.useWatch('type',form)
 const load=useCallback(async()=>{setLoading(true);try{const r=await apiGet<Page<Promo>>('/admin/promotions',query);setRows(r.data??[]);setTotal(r.meta?.itemCount??0)}catch(e){msg.error(errorText(e))}finally{setLoading(false)}},[msg,query])
 useEffect(()=>{void load()},[load])
 const open=(row:Promo|'new')=>{setEditor(row);form.resetFields();if(row==='new')form.setFieldsValue({type:'PERCENTAGE',value:10,dates:[dayjs(),dayjs().add(7,'day')],isFlashSale:false});else form.setFieldsValue({name:row.name,description:row.description??undefined,type:row.type,value:row.value,dates:[dayjs(row.startDate),dayjs(row.endDate)],minOrderAmount:row.minOrderAmount,maxDiscountAmount:row.maxDiscountAmount??undefined,usageLimit:row.usageLimit??undefined,isFlashSale:row.isFlashSale,applicableProducts:row.applicableProducts??[],applicableCategories:row.applicableCategories??[]})}
 useEffect(()=>{
  if(!fromUrl.create)return
  open('new')
  if(fromUrl.categoryId)form.setFieldsValue({applicableCategories:[fromUrl.categoryId]})
  const setProduct=(id?:string)=>{if(id)form.setFieldsValue({applicableProducts:[id]});else msg.warning('Chưa tìm được sản phẩm, hãy chọn sản phẩm áp dụng trước khi lưu')}
  if(fromUrl.productId)setProduct(fromUrl.productId)
  else if(fromUrl.sku)apiGet<Page<{variant:{productId:string;sku:string}}>>('/admin/inventory',{search:fromUrl.sku,limit:1}).then(r=>setProduct(r.data?.[0]?.variant.productId)).catch(()=>setProduct())
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[])
 const save=async()=>{try{const v=await form.validateFields();if(v.dates[1].isBefore(v.dates[0])){msg.error('Ngày kết thúc phải sau ngày bắt đầu');return}
 setBusy(true);const {dates,...values}=v;const payload={...values,value:values.type==='FREE_SHIPPING'?0:values.value,maxDiscountAmount:values.type==='PERCENTAGE'?values.maxDiscountAmount??null:null,startDate:dates[0].toISOString(),endDate:dates[1].toISOString()}
 if(editor==='new')await apiPost('/admin/promotions',payload);else if(editor)await apiPut(`/admin/promotions/${editor.id}`,payload)
 msg.success('Đã lưu chương trình khuyến mãi');setEditor(null);fromUrl.clear();await load()}catch(e){if(!(e as {errorFields?:unknown}).errorFields)msg.error(errorText(e))}finally{setBusy(false)}}
 const change=async(row:Promo)=>{try{await apiPut(`/admin/promotions/${row.id}/${row.isActive?'deactivate':'activate'}`);msg.success('Đã cập nhật trạng thái');await load()}catch(e){msg.error(errorText(e))}}
 return <div>{holder}<div className="glowup-page-header"><div><PageTitle /><Text className="glowup-page-subtitle">Thiết lập ưu đãi; hệ thống tính giá áp dụng khi đơn hàng đủ điều kiện.</Text></div>
 <Space><Button onClick={()=>void load()}>Làm mới</Button><Button type="primary" onClick={()=>{fromUrl.clear();open('new')}}>Tạo khuyến mãi</Button></Space></div>
 <Card className="glowup-toolbar-card" style={{marginBottom:16}}><Input.Search style={{width:280}} placeholder="Tên chương trình" value={search} onChange={e=>setSearch(e.target.value)} onSearch={()=>setQuery(q=>({...q,page:1,search:search||undefined}))}/></Card>
 <Card className="glowup-table-card"><Table<Promo> rowKey="id" loading={loading} dataSource={rows} scroll={{x:1000}}
 pagination={{current:query.page,pageSize:query.limit,total,showSizeChanger:true}} onChange={(p:TablePaginationConfig)=>setQuery(q=>({...q,page:p.current??1,limit:p.pageSize??20}))}
 columns={[{title:'Chương trình',dataIndex:'name'},{title:'Loại',dataIndex:'type',render:(v:string)=>({PERCENTAGE:'Giảm theo %',FIXED_AMOUNT:'Giảm số tiền',FREE_SHIPPING:'Miễn phí vận chuyển'} as Record<string,string>)[v]??v},{title:'Giá trị',render:(_,r)=>r.type==='PERCENTAGE'?`${r.value}%`:r.type==='FREE_SHIPPING'?'—':money(r.value)},
 {title:'Bắt đầu',dataIndex:'startDate',render:(v:string)=>dayjs(v).format('DD/MM/YYYY')},{title:'Kết thúc',dataIndex:'endDate',render:(v:string)=>dayjs(v).format('DD/MM/YYYY')},
 {title:'Đã dùng',dataIndex:'usedCount'},{title:'Trạng thái',dataIndex:'isActive',render:(v:boolean)=><Tag color={v?'green':'default'}>{v?'Đang bật':'Đã tắt'}</Tag>},
 {title:'Thao tác',render:(_,r)=><Space><Button type="primary" ghost onClick={()=>setStatsId(r.id)}>Hiệu quả</Button>{r.planId?<Text type="secondary">Đổi ở đợt khuyến mãi, trang Tổng quan</Text>:<><Button onClick={()=>open(r)}>Sửa</Button><Popconfirm title="Đổi trạng thái chương trình?" onConfirm={()=>void change(r)}><Button danger={r.isActive}>{r.isActive?'Tắt':'Bật'}</Button></Popconfirm></>}</Space>}]} /></Card>
 <PromotionStatsDrawer promotionId={statsId} onClose={()=>setStatsId(null)}/>
 <FormDrawer open={editor!==null} title={editor==='new'?'Tạo khuyến mãi':'Sửa khuyến mãi'} onCancel={()=>setEditor(null)} onOk={()=>void save()} okText="Lưu" confirmLoading={busy} width={780}>
 <DangXem name={editor==='new'?fromUrl.name??fromUrl.categoryName:undefined}/>
 <Form form={form} layout="vertical">
 <Form.Item name="name" label="Tên chương trình" rules={[{required:true,min:2}]}><Input maxLength={200}/></Form.Item>
 <Form.Item name="description" label="Mô tả"><Input.TextArea maxLength={2000}/></Form.Item>
 <Space wrap align="start">
 <Form.Item name="type" label="Loại giảm" rules={[{required:true}]}><Select style={{width:185}} onChange={()=>form.setFieldsValue({value:undefined,maxDiscountAmount:undefined})} options={[{label:'Giảm theo %',value:'PERCENTAGE'},{label:'Giảm số tiền',value:'FIXED_AMOUNT'},{label:'Miễn phí vận chuyển',value:'FREE_SHIPPING'}]}/></Form.Item>
 <DiscountValueField typeName="type" name="value"/>
 <Form.Item name="dates" label="Hiệu lực" rules={[{required:true}]}><DatePicker.RangePicker showTime/></Form.Item></Space>
 <Space wrap align="start"><Form.Item name="minOrderAmount" label="Đơn tối thiểu"><MoneyInput/></Form.Item>
 {type==='PERCENTAGE'&&<Form.Item name="maxDiscountAmount" label="Giảm tối đa mỗi đơn"><MoneyInput placeholder="Không giới hạn"/></Form.Item>}
 <Form.Item name="usageLimit" label="Giới hạn sử dụng"><InputNumber min={1} precision={0} suffix="lượt" style={{width:150}}/></Form.Item>
 <Form.Item name="isFlashSale" label="Flash sale" valuePropName="checked"><Switch/></Form.Item></Space>
 <Form.Item name="applicableProducts" label="Sản phẩm áp dụng (để trống: tất cả)"><RecordSelect kind="product" multiple placeholder="Tìm tên hoặc mã sản phẩm"/></Form.Item>
 <Form.Item name="applicableCategories" label="Danh mục áp dụng"><RecordSelect kind="category" multiple placeholder="Tìm danh mục"/></Form.Item>
 </Form></FormDrawer></div>
}
