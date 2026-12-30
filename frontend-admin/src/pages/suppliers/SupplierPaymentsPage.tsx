import { Button, Card, DatePicker, Form, Input, InputNumber, Modal, Select, Space, Typography, message } from 'antd'
import Table from '../../components/common/DataTable'
import type { TablePaginationConfig } from 'antd/es/table'
import dayjs from 'dayjs'
import { useCallback, useEffect, useState } from 'react'
import { apiGet, apiPost, errorText, money, type Page } from '../../api/sprint4Api'
import RecordSelect from '../../components/common/RecordSelect'
import PageTitle from '../../components/common/PageTitle'
interface Payment { id:string; supplierName:string; poNumber:string|null; amount:number; paymentMethod:string; paymentDate:string; status:string; createdByName:string|null }
interface NewPayment { supplierId:string; purchaseOrderId?:string; amount:number; paymentMethod:'CASH'|'BANK_TRANSFER'; paymentDate:string; note?:string }
const { Title,Text }=Typography
export default function SupplierPaymentsPage(){
 const [msg,holder]=message.useMessage()
 const [query,setQuery]=useState({page:1,limit:20,supplierId:undefined as string|undefined})
 const [rows,setRows]=useState<Payment[]>([]),[total,setTotal]=useState(0),[loading,setLoading]=useState(false)
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(false)
 const [form]=Form.useForm<NewPayment>()
 const load=useCallback(async()=>{setLoading(true);try{const p=await apiGet<Page<Payment>>('/admin/supplier-payments',query);setRows(p.data??[]);setTotal(p.meta?.itemCount??0)}catch(e){msg.error(errorText(e))}finally{setLoading(false)}},[query,msg])
 useEffect(()=>{void load()},[load])
 const save=async()=>{try{const v=await form.validateFields();setBusy(true);await apiPost('/admin/supplier-payments',v);msg.success('Đã ghi nhận thanh toán nhà cung cấp');setOpen(false);form.resetFields();await load()}catch(e){if(!(e as {errorFields?:unknown}).errorFields)msg.error(errorText(e))}finally{setBusy(false)}}
 return <div>{holder}<div className="glowup-page-header"><div><PageTitle /><Text className="glowup-page-subtitle">Ghi nhận các khoản thanh toán, hệ thống kiểm tra không vượt quá công nợ.</Text></div><Space><Button onClick={()=>void load()}>Làm mới</Button><Button type="primary" onClick={()=>{form.resetFields();form.setFieldsValue({paymentDate:dayjs().format('YYYY-MM-DD'),paymentMethod:'BANK_TRANSFER'});setOpen(true)}}>Ghi thanh toán</Button></Space></div>
 <Card className="glowup-table-card"><Table<Payment> rowKey="id" loading={loading} dataSource={rows} scroll={{x:850}} pagination={{current:query.page,pageSize:query.limit,total,showSizeChanger:true}} onChange={(p:TablePaginationConfig)=>setQuery(q=>({...q,page:p.current??1,limit:p.pageSize??20}))}
 columns={[{title:'Nhà cung cấp',dataIndex:'supplierName'},{title:'PO',dataIndex:'poNumber',render:(v:string|null)=>v??'—'},{title:'Số tiền',dataIndex:'amount',render:(v:number)=>money(v)},{title:'Phương thức',dataIndex:'paymentMethod'},{title:'Ngày trả',dataIndex:'paymentDate',render:(v:string)=>dayjs(v).format('DD/MM/YYYY')},{title:'Trạng thái',dataIndex:'status'}]}/></Card>
 <Modal title="Ghi nhận thanh toán NCC" open={open} onCancel={()=>setOpen(false)} onOk={()=>void save()} okText="Xác nhận" confirmLoading={busy}><Form form={form} layout="vertical">
 <Form.Item label="Nhà cung cấp" name="supplierId" rules={[{required:true,message:'Chọn nhà cung cấp'}]}><RecordSelect kind="supplier" placeholder="Tìm nhà cung cấp" onChange={v=>form.setFieldsValue({supplierId:v as string,purchaseOrderId:undefined})}/></Form.Item>
 <Form.Item noStyle shouldUpdate={(a,b)=>a.supplierId!==b.supplierId}>{({getFieldValue})=><Form.Item label="Đơn mua hàng (tùy chọn)" name="purchaseOrderId"><RecordSelect kind="purchaseOrder" supplierId={getFieldValue('supplierId') as string|undefined} placeholder="Tìm mã đơn mua"/></Form.Item>}</Form.Item>
 <Form.Item label="Số tiền" name="amount" rules={[{required:true,message:'Nhập số tiền'}]}><InputNumber min={1} precision={2} style={{width:'100%'}}/></Form.Item>
 <Form.Item label="Phương thức" name="paymentMethod" rules={[{required:true}]}><Select options={[{value:'BANK_TRANSFER',label:'Chuyển khoản'},{value:'CASH',label:'Tiền mặt'}]}/></Form.Item>
 <Form.Item label="Ngày thanh toán" name="paymentDate" rules={[{required:true,message:'Chọn ngày thanh toán'}]} getValueProps={(v:string|undefined) => ({ value: v ? dayjs(v) : undefined })} normalize={(v:dayjs.Dayjs|null) => (v ? v.format('YYYY-MM-DD') : undefined)}><DatePicker style={{width:'100%'}} format="DD/MM/YYYY"/></Form.Item>
 <Form.Item label="Ghi chú" name="note"><Input.TextArea maxLength={500}/></Form.Item>
 </Form></Modal></div>
}
