import {
  ArrowLeftOutlined,
  CalendarOutlined,
  CheckCircleOutlined,
  FileImageOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Alert,
  Button,
  Checkbox,
  DatePicker,
  Descriptions,
  Form,
  Input,
  InputNumber,
  Radio,
  Select,
  Steps,
  TimePicker,
  Upload,
  message,
} from 'antd'
import dayjs, { type Dayjs } from 'dayjs'
import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  confirmMedicationOrder,
  createMedication,
  listMedications,
  screenMedicationOrder,
  searchMedicationCandidates,
  updateMedicationDraft,
  uploadPrescriptionPhoto,
  type DrugCandidate,
  type Medication,
  type MedicationScreening,
} from '@/api/medication'
import { EmptyState } from '@/components/EmptyState'
import { ErrorState } from '@/components/ErrorState'
import { NoPermission } from '@/components/NoPermission'
import { PageLoading } from '@/components/PageLoading'
import { useSessionStore } from '@/stores/session'
import { formatDate, formatDateTime } from '@/utils/time'
import { toErrorViewModel } from '@/utils/errors'
import { DrugCandidatePicker } from './DrugCandidatePicker'
import { MedicationPageHeader, MedicationNavigation } from './MedicationPageHeader'
import { MedicationReadOnlyNotice } from './MedicationReadOnlyNotice'
import { SafetyScreeningCard } from './SafetyScreeningCard'
import {
  formatMissingFields,
  getBlockedScreening,
  getMissingFields,
  isFixedDailyOrder,
  medicationPermissionDescription,
} from './medicationUtils'
import { useMedicationAccess, useMedicationPermissionCleanup } from './useMedicationAccess'
import {
  clearPendingCreate,
  loadPendingCreate,
  savePendingCreate,
  type PendingCreate,
} from './pendingCreateStorage'

const { RangePicker } = DatePicker

type Population = NonNullable<Medication['special_populations']>[number]

type InstructionFormValues = {
  doctor?: string | null
  issued_on?: Dayjs | null
  dose_value?: number | null
  unit?: string | null
  frequency?: number | null
  route?: string | null
  course?: [Dayjs, Dayjs] | null
  daily_times?: (Dayjs | null)[]
  special_populations?: Population[]
}

const createFields = [
  'family_id', 'member_id', 'drug_id', 'source', 'doctor', 'issued_on',
  'dose_value', 'unit', 'frequency', 'route', 'course_start', 'course_end',
  'daily_times', 'special_populations',
] as const

function sameNullableValue(left: unknown, right: unknown): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

function matchesCreateAttempt(order: Medication, pending: PendingCreate): boolean {
  const createdAt = Date.parse(order.created_at)
  return order.order_status === 'draft' &&
    Number.isFinite(createdAt) && createdAt >= pending.startedAt - 5_000 &&
    createFields.every((field) => sameNullableValue(order[field], pending.body[field]))
}

const populationOptions = [
  { value: 'over_65', label: '65 岁以上' },
  { value: 'under_18', label: '18 岁以下' },
  { value: 'pregnant', label: '妊娠期' },
  { value: 'breastfeeding', label: '哺乳期' },
  { value: 'renal_impairment', label: '肾功能受损' },
  { value: 'hepatic_impairment', label: '肝功能受损' },
]

function initialValues(order: Medication | null): InstructionFormValues {
  return {
    doctor: order?.doctor ?? null,
    issued_on: order?.issued_on ? dayjs(order.issued_on) : null,
    dose_value: order?.dose_value ?? null,
    unit: order?.unit ?? null,
    frequency: order?.frequency ?? null,
    route: order?.route ?? null,
    course: order?.course_start && order.course_end
      ? [dayjs(order.course_start), dayjs(order.course_end)]
      : null,
    daily_times: order?.daily_times?.map((value) => dayjs(value, 'HH:mm')) ?? [],
    special_populations: order?.special_populations ?? [],
  }
}

function displayValue(value: string | number | null | undefined): string {
  return value === null || value === undefined || value === '' ? '未填写' : String(value)
}

export function MedicationInstructionPage() {
  const familyId = useSessionStore((state) => state.currentFamilyId)
  const memberName = useSessionStore((state) => state.currentMemberName)
  const {
    memberId,
    access,
    canReadMedications,
    canWriteMedications,
    ...accessQuery
  } = useMedicationAccess()
  const [searchParams, setSearchParams] = useSearchParams()
  const orderId = searchParams.get('order_id')
  const queryClient = useQueryClient()
  const [form] = Form.useForm<InstructionFormValues>()
  const [messageApi, contextHolder] = message.useMessage()
  const [currentOrder, setCurrentOrder] = useState<Medication | null>(null)
  const [formVersion, setFormVersion] = useState(0)
  const [query, setQuery] = useState('')
  const [candidates, setCandidates] = useState<DrugCandidate[]>([])
  const [selectedDrugId, setSelectedDrugId] = useState<string | null>(null)
  const [selectedCandidate, setSelectedCandidate] = useState<DrugCandidate | null>(null)
  const [searching, setSearching] = useState(false)
  const [searched, setSearched] = useState(false)
  const [searchError, setSearchError] = useState<unknown>(null)
  const [source, setSource] = useState<'manual' | 'prescription_photo'>('manual')
  const [scheduleMode, setScheduleMode] = useState<'fixed' | 'non_fixed'>('fixed')
  const [photo, setPhoto] = useState<File | null>(null)
  const [photoError, setPhotoError] = useState<unknown>(null)
  const [photoLocalError, setPhotoLocalError] = useState('')
  const [uploading, setUploading] = useState(false)
  const [phase, setPhase] = useState<'entry' | 'review' | 'result'>('entry')
  const [saving, setSaving] = useState(false)
  const [reviewed, setReviewed] = useState(false)
  const [planDays, setPlanDays] = useState(30)
  const [screening, setScreening] = useState<MedicationScreening | null>(null)
  const [missingFields, setMissingFields] = useState<string[]>([])
  const [actionError, setActionError] = useState<unknown>(null)
  const [recovering, setRecovering] = useState(false)
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(null)
  const [createRecoveryNotice, setCreateRecoveryNotice] = useState<{
    type: 'info' | 'warning' | 'error'
    text: string
  } | null>(null)
  const previousMemberScope = useRef<{ familyId: string; memberId: string } | null>(null)

  const ordersQuery = useQuery({
    queryKey: ['medications', 'instruction', memberId, orderId],
    queryFn: () => listMedications({ member_id: memberId!, page: 1, page_size: 100 }),
    enabled: Boolean(memberId && orderId && canReadMedications && !currentOrder),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  useMedicationPermissionCleanup(accessQuery.error, ordersQuery.error, actionError)
  const actionPermissionDenied = Boolean(actionError && toErrorViewModel(actionError).permission)

  useEffect(() => {
    if (!actionPermissionDenied) return
    if (familyId && memberId) clearPendingCreate(familyId, memberId)
    setCurrentOrder(null)
    setCandidates([])
    setSelectedCandidate(null)
    setSelectedDrugId(null)
    setScreening(null)
    setPhoto(null)
    setPendingCreate(null)
    setCreateRecoveryNotice(null)
  }, [actionPermissionDenied, familyId, memberId])

  useEffect(() => {
    const previous = previousMemberScope.current
    if (previous && (previous.familyId !== familyId || previous.memberId !== memberId)) {
      clearPendingCreate(previous.familyId, previous.memberId)
    }
    previousMemberScope.current = familyId && memberId ? { familyId, memberId } : null
    const restored = familyId && memberId ? loadPendingCreate(familyId, memberId) : null
    setCurrentOrder(null)
    setCandidates([])
    setSelectedCandidate(null)
    setSelectedDrugId(null)
    setScreening(null)
    setMissingFields([])
    setActionError(null)
    setPendingCreate(restored)
    setCreateRecoveryNotice(restored ? {
      type: 'warning',
      text: '检测到当前标签页上一次保存结果尚未确认。再次点击保存或点击回查都只会先查询原记录，不会直接再次创建。',
    } : null)
    setPhase('entry')
    setReviewed(false)
    setQuery('')
    setPhoto(null)
    setScheduleMode('fixed')
    setPlanDays(30)
    setFormVersion((version) => version + 1)
  }, [familyId, memberId])

  useEffect(() => {
    if (!orderId || currentOrder || !ordersQuery.data) return
    const order = ordersQuery.data.items.find((item) => item.order_id === orderId) ?? null
    if (order) setCurrentOrder(order)
  }, [currentOrder, orderId, ordersQuery.data])

  useEffect(() => {
    if (!currentOrder) return
    if (familyId && memberId) clearPendingCreate(familyId, memberId)
    setSelectedDrugId(currentOrder.drug_id ?? null)
    setSelectedCandidate(null)
    setCandidates([])
    setSearched(false)
    setSearchError(null)
    setQuery(currentOrder.name)
    setSource(currentOrder.source ?? 'manual')
    setScreening(currentOrder.screening ?? null)
    setMissingFields([])
    setActionError(null)
    setPendingCreate(null)
    setCreateRecoveryNotice(null)
    setReviewed(false)
    if (currentOrder.order_status !== 'draft') setPhase('result')
  }, [currentOrder, familyId, memberId])

  const frequency = Form.useWatch('frequency', form)
  const readOnlyOrder = Boolean(currentOrder && currentOrder.order_status !== 'draft')
  const activeStep = phase === 'entry' ? 0 : phase === 'review' ? 1 : 2
  const displayedScreening = screening ?? currentOrder?.screening ?? null
  const confirmedSafetyHold = Boolean(
    currentOrder?.order_status === 'confirmed' && displayedScreening &&
    (displayedScreening.blocked || displayedScreening.risk_level === 'urgent'),
  )

  function resetForNewOrder() {
    if (familyId && memberId) clearPendingCreate(familyId, memberId)
    setPendingCreate(null)
    setCreateRecoveryNotice(null)
    setCurrentOrder(null)
    setSearchParams({}, { replace: true })
    setCandidates([])
    setSelectedCandidate(null)
    setSelectedDrugId(null)
    setScreening(null)
    setMissingFields([])
    setActionError(null)
    setPhase('entry')
    setReviewed(false)
    setQuery('')
    setPhoto(null)
    setPhotoError(null)
    setSource('manual')
    setScheduleMode('fixed')
    setPlanDays(30)
    setFormVersion((version) => version + 1)
  }

  function changeMemberSafeQuery(value: string) {
    setQuery(value)
    setSelectedDrugId(null)
    setSelectedCandidate(null)
    setCandidates([])
    setSearched(false)
    setSearchError(null)
  }

  async function searchCandidates() {
    if (!query.trim()) return
    setSearching(true)
    setSearchError(null)
    setSearched(false)
    setSelectedDrugId(null)
    setSelectedCandidate(null)
    try {
      const result = await searchMedicationCandidates(
        { query: query.trim() },
        { page: 1, page_size: 100 },
      )
      setCandidates(result.items)
      setSearched(true)
    } catch (reason: unknown) {
      setCandidates([])
      setSearchError(reason)
    } finally {
      setSearching(false)
    }
  }

  async function saveOrder(nextPhase: 'entry' | 'review') {
    if (!familyId || !memberId || !canWriteMedications) return
    if (pendingCreate) {
      await recoverCreatedOrder()
      return
    }
    let values: InstructionFormValues
    try {
      values = await form.validateFields()
    } catch {
      // Ant Design 已在对应字段下展示校验反馈，不将用户输入问题作为服务异常上报。
      return
    }
    setSaving(true)
    setActionError(null)
    setCreateRecoveryNotice(null)
    setMissingFields([])
    const dailyTimes = scheduleMode === 'fixed'
      ? values.daily_times?.filter((value): value is Dayjs => Boolean(value)).map((value) => value.format('HH:mm')) ?? []
      : []
    const body = {
      drug_id: selectedDrugId,
      source,
      doctor: values.doctor?.trim() || null,
      issued_on: values.issued_on?.format('YYYY-MM-DD') ?? null,
      dose_value: values.dose_value ?? null,
      unit: values.unit?.trim() || null,
      frequency: scheduleMode === 'fixed' ? values.frequency ?? null : null,
      route: values.route?.trim() || null,
      course_start: values.course?.[0]?.format('YYYY-MM-DD') ?? null,
      course_end: values.course?.[1]?.format('YYYY-MM-DD') ?? null,
      daily_times: dailyTimes.length > 0 ? dailyTimes : null,
      special_populations: values.special_populations ?? [],
    }
    const attempt: PendingCreate = {
      body: { ...body, family_id: familyId, member_id: memberId },
      nextPhase: scheduleMode === 'non_fixed' ? 'entry' : nextPhase,
      startedAt: Date.now(),
    }
    // 在请求发出前留下会话级快照，刷新发生在响应超时前后都可回查同一次提交。
    if (!currentOrder) savePendingCreate(attempt)
    try {
      const saved = currentOrder
        ? await updateMedicationDraft(currentOrder.order_id, body)
        : await createMedication(attempt.body)
      clearPendingCreate(familyId, memberId)
      setPendingCreate(null)
      setCreateRecoveryNotice(null)
      setCurrentOrder(saved)
      setScreening(null)
      setSearchParams({ order_id: saved.order_id }, { replace: true })
      await queryClient.invalidateQueries({ queryKey: ['medications'] })
      if (nextPhase === 'review') {
        if (scheduleMode === 'non_fixed') {
          messageApi.info('草稿已保存。按需或不规则医嘱不生成服药计划。')
          return
        }
        setPhase('review')
      } else {
        messageApi.success('医嘱草稿已保存，未确认前不会生成服药计划。')
      }
    } catch (reason: unknown) {
      setActionError(reason)
      setMissingFields(getMissingFields(reason))
      if (!currentOrder && toErrorViewModel(reason).timeout) {
        setPendingCreate(attempt)
        setCreateRecoveryNotice({
          type: 'warning',
          text: '请求超时，草稿可能已经保存。再次点击保存或点击回查都只会先查询原记录，不会直接再次创建。',
        })
      } else if (!currentOrder) {
        clearPendingCreate(familyId, memberId)
        setPendingCreate(null)
      }
    } finally {
      setSaving(false)
    }
  }

  async function recoverCreatedOrder() {
    if (!familyId || !memberId || !pendingCreate) return
    const pending = pendingCreate
    setRecovering(true)
    setActionError(null)
    try {
      const result = await listMedications({ member_id: memberId, page: 1, page_size: 100 })
      if (result.total > result.items.length) {
        setCreateRecoveryNotice({
          type: 'error',
          text: '当前记录超过一页，无法完整确认本次保存结果。请返回药品清单核对；系统没有再次创建。',
        })
        return
      }
      const sameContent = result.items.filter((item) =>
        item.order_status === 'draft' &&
        createFields.every((field) => sameNullableValue(item[field], pending.body[field])),
      )
      const matches = result.items.filter((item) => matchesCreateAttempt(item, pending))
      if (matches.length > 1) {
        setCreateRecoveryNotice({
          type: 'error',
          text: '查询到多条与本次提交相同的草稿，无法安全判断应恢复哪一条。请返回药品清单按创建时间核对；系统没有再次创建。',
        })
        return
      }
      if (matches.length === 0 && sameContent.length > 0) {
        setCreateRecoveryNotice({
          type: 'error',
          text: '存在内容相同但创建时间无法对应本次请求的草稿。请返回药品清单人工核对；系统没有自动选定或再次创建。',
        })
        return
      }
      if (matches.length === 0) {
        clearPendingCreate(familyId, memberId)
        setPendingCreate(null)
        setActionError(null)
        setCreateRecoveryNotice({
          type: 'info',
          text: '本次回查未发现已保存的相同草稿，也没有再次创建。请核对表单后再次明确点击保存。',
        })
        return
      }

      const saved = matches[0]!
      clearPendingCreate(familyId, memberId)
      setPendingCreate(null)
      setCreateRecoveryNotice(null)
      setActionError(null)
      setCurrentOrder(saved)
      setSearchParams({ order_id: saved.order_id }, { replace: true })
      setPhase(pending.nextPhase)
      await queryClient.invalidateQueries({ queryKey: ['medications'] })
      messageApi.success('已恢复刚才保存的草稿，未重复创建记录。')
    } catch (reason: unknown) {
      setActionError(reason)
      const error = toErrorViewModel(reason)
      setCreateRecoveryNotice({
        type: 'error',
        text: `回查失败：${error.message}${error.requestId ? `（request_id：${error.requestId}）` : ''}。保存结果仍未确认，系统没有再次创建，请稍后再次回查。`,
      })
    } finally {
      setRecovering(false)
    }
  }

  async function uploadPhoto() {
    if (!photo || !currentOrder || !canWriteMedications) return
    setUploading(true)
    setPhotoError(null)
    try {
      const saved = await uploadPrescriptionPhoto(currentOrder.order_id, photo)
      setCurrentOrder(saved)
      messageApi.success('处方照片已保存；系统未自动抽取或补写医嘱。')
    } catch (reason: unknown) {
      setPhotoError(reason)
    } finally {
      setUploading(false)
    }
  }

  async function screenAndConfirm() {
    if (!currentOrder || !reviewed || scheduleMode === 'non_fixed') return
    setSaving(true)
    setActionError(null)
    setMissingFields([])
    setScreening(null)
    try {
      const initialScreening = await screenMedicationOrder(currentOrder.order_id)
      setScreening(initialScreening)
      setPhase('result')
      if (initialScreening.blocked || initialScreening.risk_level === 'urgent') return
      const confirmed = await confirmMedicationOrder(currentOrder.order_id, {
        instruction_confirmed: true,
        days: planDays,
      })
      setCurrentOrder(confirmed)
      setScreening(confirmed.screening ?? initialScreening)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['medications'] }),
        queryClient.invalidateQueries({ queryKey: ['medicationPlans'] }),
        queryClient.invalidateQueries({ queryKey: ['medicationAdherence'] }),
        queryClient.invalidateQueries({ queryKey: ['medicationNotifications'] }),
      ])
      messageApi.success('既有医嘱已确认，安全初筛与后续计划状态已更新。')
    } catch (reason: unknown) {
      const blockedScreening = getBlockedScreening(reason)
      if (blockedScreening) {
        setScreening(blockedScreening)
        setPhase('result')
      }
      const fields = getMissingFields(reason)
      setMissingFields(fields)
      if (fields.length > 0) {
        // 初筛可能已成功，但确认因字段不完整失败；回到逐项核对，明确保留草稿状态。
        setPhase('review')
      }
      setActionError(reason)
    } finally {
      setSaving(false)
    }
  }

  async function recoverOrder() {
    if (!memberId || !currentOrder) return
    setRecovering(true)
    try {
      const result = await listMedications({ member_id: memberId, page: 1, page_size: 100 })
      const latest = result.items.find((item) => item.order_id === currentOrder.order_id)
      if (!latest) throw new Error('未查询到原医嘱，请返回清单重新核对。')
      setCurrentOrder(latest)
      setScreening(latest.screening ?? null)
      if (latest.order_status === 'confirmed' || latest.order_status === 'ended') {
        setPhase('result')
        setActionError(null)
        messageApi.success('已查询到原医嘱的最新状态，未重复创建记录。')
      } else {
        setPhase('review')
        setActionError(null)
        messageApi.info('原医嘱仍为草稿，请核对后由你再次发起确认。')
      }
    } catch (reason: unknown) {
      setActionError(reason)
    } finally {
      setRecovering(false)
    }
  }

  const accessContent = (() => {
    if (!familyId || !memberId) return <EmptyState title="请先选择家庭与成员" description="医嘱必须归入明确的成员档案。" />
    if (accessQuery.isLoading || accessQuery.isFetching) return <PageLoading label="正在核对用药访问权限" />
    if (accessQuery.isError) {
      const error = toErrorViewModel(accessQuery.error)
      return error.permission
        ? <NoPermission description={medicationPermissionDescription(access)} />
        : <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void accessQuery.refetch()} />
    }
    if (!canReadMedications) return <NoPermission description={medicationPermissionDescription(access)} />
    if (actionPermissionDenied) {
      return <NoPermission description="用药授权可能已撤销或过期，旧医嘱、候选和选中记录已丢弃。" />
    }
    if (!canWriteMedications && !orderId) {
      return <><MedicationReadOnlyNotice /><EmptyState title="照护者不能新建或修改医嘱" description="请由成员本人录入；你仍可在药品清单中查看已授权记录。" /></>
    }
    if (orderId && !currentOrder) {
      if (ordersQuery.isLoading || ordersQuery.isFetching) return <PageLoading label="正在读取原医嘱草稿" />
      if (ordersQuery.isError) {
        const error = toErrorViewModel(ordersQuery.error)
        if (error.permission) return <NoPermission description="用药授权可能已撤销或过期，旧选中记录已丢弃。" />
        return <ErrorState message={error.message} requestId={error.requestId} timeout={error.timeout} onRetry={() => void ordersQuery.refetch()} />
      }
      return <EmptyState title="未找到这条医嘱" description="记录可能不属于当前成员，或当前授权已变化。" action={<Link className="secondary-action" to="/medications">返回药品清单</Link>} />
    }
    return null
  })()

  return (
    <div className="business-page medication-page medication-instruction-page">
      {contextHolder}
      <MedicationPageHeader
        title="医嘱录入与确认"
        description={`正在核对 ${memberName ?? '当前成员'} 的既有医嘱。候选药品、缺失字段和安全结论均来自后端，不由前端推断。`}
        actions={<Link className="secondary-action" to="/medications"><ArrowLeftOutlined />返回药品清单</Link>}
      />
      <MedicationNavigation />
      {accessContent ?? (
        <>
          {!canWriteMedications ? <MedicationReadOnlyNotice /> : null}
          <Steps
            className="medication-steps"
            current={activeStep}
            items={[
              { title: '录入与保存', description: '手工选药，保留原单位' },
              { title: '逐项核对', description: '明确确认已有医嘱' },
              { title: '初筛与计划', description: '阻断时不生成计划' },
            ]}
          />

          {phase === 'entry' && currentOrder?.order_status !== 'ended' && currentOrder?.order_status !== 'confirmed' ? (
            <section className="business-surface medication-form-surface" aria-label="药品与医嘱录入表单">
              <div className="surface-heading">
                <div><h3>{currentOrder ? '继续编辑医嘱草稿' : '录入药品与既有医嘱'}</h3><p>所有医学字段均可留空保存；确认前必须依据后端提示补齐真实内容。</p></div>
                {currentOrder ? <Button onClick={resetForNewOrder} icon={<PlusOutlined />}>新建另一条</Button> : null}
              </div>

              <div className="medication-form-section">
                <h4><span>1</span>选择药品</h4>
                <DrugCandidatePicker
                  query={query}
                  onQueryChange={changeMemberSafeQuery}
                  onSearch={() => void searchCandidates()}
                  candidates={candidates}
                  selectedDrugId={selectedDrugId}
                  onSelect={(candidate) => {
                    setSelectedDrugId(candidate.drug_id)
                    setSelectedCandidate(candidate)
                  }}
                  searching={searching}
                  searched={searched}
                  error={searchError}
                  currentSelectionLabel={currentOrder?.name}
                />
              </div>

              <Form<InstructionFormValues>
                form={form}
                key={`${memberId}-${currentOrder?.order_id ?? 'new'}-${formVersion}`}
                initialValues={initialValues(currentOrder)}
                layout="vertical"
                requiredMark={false}
                disabled={!canWriteMedications || saving || recovering}
                className="medication-order-form"
              >
                <div className="medication-form-section">
                  <h4><span>2</span>记录医嘱来源</h4>
                  <Form.Item label="记录来源">
                    <Radio.Group value={source} onChange={(event) => setSource(event.target.value as typeof source)}>
                      <Radio.Button value="manual">手工录入</Radio.Button>
                      <Radio.Button value="prescription_photo">处方照片</Radio.Button>
                    </Radio.Group>
                  </Form.Item>
                  {source === 'prescription_photo' ? (
                    <div className="prescription-photo-box">
                      <FileImageOutlined aria-hidden="true" />
                      <div>
                        <strong>保存一张私有处方照片</strong>
                        <p>仅支持单张 JPEG/PNG，最大 8 MiB；照片不用于自动抽取或补写医嘱。</p>
                      </div>
                      <Upload
                        accept="image/jpeg,image/png"
                        maxCount={1}
                        showUploadList={Boolean(photo)}
                        beforeUpload={(file) => {
                          setPhotoLocalError('')
                          if (!['image/jpeg', 'image/png'].includes(file.type)) {
                            setPhotoLocalError('仅支持 JPEG 或 PNG 图片。')
                            return Upload.LIST_IGNORE
                          }
                          if (file.size > 8 * 1024 * 1024) {
                            setPhotoLocalError('照片超过 8 MiB，请选择较小的原图。')
                            return Upload.LIST_IGNORE
                          }
                          setPhoto(file)
                          return false
                        }}
                        onRemove={() => setPhoto(null)}
                        disabled={!currentOrder || uploading || currentOrder.has_photo}
                      >
                        <Button disabled={!currentOrder || uploading || currentOrder.has_photo}>选择处方照片</Button>
                      </Upload>
                      {!currentOrder ? <small>请先保存一次草稿，再上传照片。</small> : null}
                      {currentOrder?.has_photo ? <TagSuccess /> : null}
                      {photo && currentOrder && !currentOrder.has_photo ? (
                        <Button loading={uploading} onClick={() => void uploadPhoto()}>上传所选照片</Button>
                      ) : null}
                      {photoLocalError ? <Alert type="warning" showIcon message={photoLocalError} /> : null}
                      {photoError ? <ErrorState message={toErrorViewModel(photoError).message} requestId={toErrorViewModel(photoError).requestId} timeout={toErrorViewModel(photoError).timeout} onRetry={() => void uploadPhoto()} /> : null}
                    </div>
                  ) : null}
                  <div className="medication-form-grid">
                    <Form.Item name="doctor" label="开具医生"><Input aria-label="开具医生" maxLength={100} placeholder="按原医嘱填写" /></Form.Item>
                    <Form.Item name="issued_on" label="开具日期"><DatePicker aria-label="开具日期" format="YYYY-MM-DD" /></Form.Item>
                  </div>
                </div>

                <div className="medication-form-section">
                  <h4><span>3</span>核对剂量与疗程</h4>
                  <div className="medication-form-grid medication-form-grid--dose">
                    <Form.Item name="dose_value" label="剂量数值" rules={[{ type: 'number', min: 0.000001, max: 1_000_000, message: '请核对正数剂量' }]}><InputNumber aria-label="剂量数值" placeholder="不填默认值" controls /></Form.Item>
                    <Form.Item name="unit" label="剂量原单位"><Input aria-label="剂量原单位" maxLength={32} placeholder="如医嘱原文所示" /></Form.Item>
                    <Form.Item name="route" label="用药途径"><Input aria-label="用药途径" maxLength={80} placeholder="按原医嘱填写" /></Form.Item>
                    <Form.Item label="疗程起止日期" name="course"><RangePicker aria-label="疗程起止日期" format="YYYY-MM-DD" /></Form.Item>
                  </div>
                </div>

                <div className="medication-form-section">
                  <h4><span>4</span>核对每日执行安排</h4>
                  <Form.Item label="医嘱安排类型">
                    <Radio.Group value={scheduleMode} onChange={(event) => setScheduleMode(event.target.value as typeof scheduleMode)}>
                      <Radio value="fixed">固定每日医嘱</Radio>
                      <Radio value="non_fixed">按需或不规则医嘱</Radio>
                    </Radio.Group>
                  </Form.Item>
                  {scheduleMode === 'non_fixed' ? (
                    <Alert type="info" showIcon message="按需或不规则医嘱只保存草稿，不生成服药计划" description="如需执行，请由医生明确既有医嘱后再逐项录入。" />
                  ) : (
                    <>
                      <Form.Item name="frequency" label="每日频次" rules={[{ type: 'number', min: 1, max: 12, message: '每日频次须为 1–12 次' }]}><InputNumber aria-label="每日频次" min={1} max={12} precision={0} placeholder="不填默认值" /></Form.Item>
                      <Form.Item label="每日服药时刻（上海时区）" required={false}>
                        <div className="daily-time-grid">
                          {Array.from({ length: typeof frequency === 'number' && frequency > 0 ? Math.min(frequency, 12) : 0 }, (_, index) => (
                            <Form.Item key={index} name={['daily_times', index]} noStyle>
                              <TimePicker aria-label={`第 ${index + 1} 次服药时刻`} format="HH:mm" minuteStep={1} placeholder={`第 ${index + 1} 次，待填写`} needConfirm={false} />
                            </Form.Item>
                          ))}
                        </div>
                        {!frequency ? <p className="field-help">先按原医嘱填写每日频次，再逐个手工核对上海时刻；系统不预填时刻。</p> : <p className="field-help">已显示 {Math.min(frequency, 12)} 个时刻输入框，每个都需按原医嘱手工填写。</p>}
                      </Form.Item>
                    </>
                  )}
                  <Form.Item name="special_populations" label="特殊情况（仅按已确认资料勾选）">
                    <Select mode="multiple" aria-label="特殊情况" options={populationOptions} placeholder="无已确认资料可留空" optionFilterProp="label" />
                  </Form.Item>
                </div>
              </Form>

              {missingFields.length > 0 ? <MissingFieldsAlert fields={missingFields} /> : null}
              {createRecoveryNotice ? (
                <Alert
                  className="create-recovery-alert"
                  type={createRecoveryNotice.type}
                  showIcon
                  message={pendingCreate ? '保存结果尚未确认，请先回查' : '草稿保存回查结果'}
                  description={createRecoveryNotice.text}
                  action={pendingCreate ? <Button size="small" loading={recovering} onClick={() => void recoverCreatedOrder()}>查询已保存草稿</Button> : undefined}
                />
              ) : null}
              {actionError && !pendingCreate && !createRecoveryNotice && !missingFields.length ? <ErrorState message={toErrorViewModel(actionError).message} requestId={toErrorViewModel(actionError).requestId} timeout={toErrorViewModel(actionError).timeout} onRetry={currentOrder ? () => void recoverOrder() : undefined} /> : null}
              {recovering ? <PageLoading label="正在查询本次草稿是否已保存" /> : null}
              <div className="medication-form-actions">
                <span>保存不代表确认；系统不会生成或修改医学医嘱。</span>
                <Button loading={saving || recovering} onClick={() => void saveOrder('entry')}>仅保存草稿</Button>
                <Button type="primary" icon={<SafetyCertificateOutlined />} loading={saving || recovering} onClick={() => void saveOrder('review')}>
                  {scheduleMode === 'fixed' ? '保存并逐项核对' : '保存不规则医嘱草稿'}
                </Button>
              </div>
            </section>
          ) : null}

          {phase === 'review' && currentOrder ? (
            <section className="business-surface medication-review-surface" aria-label="医嘱逐项确认">
              <div className="surface-heading">
                <div><h3>逐项核对已有医嘱</h3><p>请对照原始医嘱逐项检查。未填写内容保持为空，不由系统推测。</p></div>
                <Button icon={<ArrowLeftOutlined />} onClick={() => setPhase('entry')}>返回修改草稿</Button>
              </div>
              <Descriptions bordered column={{ xs: 1, sm: 2 }} items={[
                { key: 'drug', label: '已手工选择药品', children: selectedCandidate ? `${selectedCandidate.generic_name} ${selectedCandidate.strength}（${selectedCandidate.brand_name}）` : displayValue(currentOrder.name) },
                { key: 'drug_id', label: 'drug_id', children: displayValue(currentOrder.drug_id) },
                { key: 'doctor', label: '开具医生', children: displayValue(currentOrder.doctor) },
                { key: 'issued', label: '开具日期', children: currentOrder.issued_on ? formatDate(currentOrder.issued_on) : '未填写' },
                { key: 'dose', label: '剂量与原单位', children: currentOrder.dose_value !== null && currentOrder.dose_value !== undefined && currentOrder.unit ? `${currentOrder.dose_value} ${currentOrder.unit}` : '未填写完整' },
                { key: 'frequency', label: '每日频次', children: displayValue(currentOrder.frequency) },
                { key: 'route', label: '用药途径', children: displayValue(currentOrder.route) },
                { key: 'course', label: '疗程', children: currentOrder.course_start && currentOrder.course_end ? `${formatDate(currentOrder.course_start)} 至 ${formatDate(currentOrder.course_end)}` : '未填写完整' },
                { key: 'times', label: '每日上海时刻', children: currentOrder.daily_times?.length ? currentOrder.daily_times.join('、') : '未填写' },
                { key: 'source', label: '来源与照片', children: `${currentOrder.source === 'prescription_photo' ? '处方照片' : '手工录入'} · ${currentOrder.has_photo ? '照片已保存' : '无照片'}` },
              ]} />
              <Alert type="info" showIcon message="固定每日医嘱才可生成计划" description="确认接口按每日固定时刻生成计划；按需和不规则医嘱不进入计划。计划滚动窗口默认为 30 天，可在 1–90 天内选择。" />
              <label className="plan-window-field">计划滚动窗口（天）<InputNumber aria-label="计划滚动窗口" min={1} max={90} precision={0} value={planDays} onChange={(value) => setPlanDays(value ?? 30)} /></label>
              <Checkbox className="medication-review-checkbox" checked={reviewed} onChange={(event) => setReviewed(event.target.checked)}>
                我已逐项核对以上内容，确认它来自已有医嘱，且没有由系统补写缺失医学信息。
              </Checkbox>
              {missingFields.length > 0 ? <MissingFieldsAlert fields={missingFields} /> : null}
              {actionError && !getBlockedScreening(actionError) && !missingFields.length ? <ErrorState message={toErrorViewModel(actionError).message} requestId={toErrorViewModel(actionError).requestId} timeout={toErrorViewModel(actionError).timeout} onRetry={() => void recoverOrder()} /> : null}
              {recovering ? <PageLoading label="正在重新查询原医嘱状态" /> : null}
              <div className="medication-confirm-bar">
                <span>确认后将执行安全初筛；高风险阻断时不生成计划。</span>
                <Button type="primary" disabled={!reviewed || !canWriteMedications} loading={saving} onClick={() => void screenAndConfirm()}>
                  确认已有医嘱并进行安全初筛
                </Button>
              </div>
            </section>
          ) : null}

          {(phase === 'result' || readOnlyOrder) && currentOrder ? (
            <section className="business-surface medication-result-surface" aria-label="医嘱确认与安全初筛">
              <div className="surface-heading">
                <div><h3>{currentOrder.order_status === 'draft' ? '初筛结果已保存，医嘱仍为草稿' : currentOrder.order_status === 'ended' ? '医嘱疗程已结束' : '医嘱已确认'}</h3><p>{currentOrder.name} · 当前状态：{currentOrder.order_status === 'draft' ? '草稿' : confirmedSafetyHold ? '已确认 · 后续暂挂' : currentOrder.order_status === 'confirmed' ? '已确认' : '疗程结束'}</p></div>
                {currentOrder.order_status !== 'draft' ? <CheckCircleOutlined className="medication-result-icon" aria-hidden="true" /> : null}
              </div>
              {currentOrder.order_status === 'confirmed' && confirmedSafetyHold ? <Alert type="error" showIcon message="医嘱保持已确认，后续计划与提醒已暂挂" description="安全初筛发现新的风险；既有医嘱与历史打卡保持原样，请联系医生或药师确认后再使用。" /> : null}
              {currentOrder.order_status === 'confirmed' && !confirmedSafetyHold ? <Alert type="success" showIcon message="既有医嘱确认完成" description="安全初筛与计划均已由后端保存；请继续核对实际计划，不代表系统作出医学决策。" /> : null}
              {currentOrder.order_status === 'ended' ? <Alert type="info" showIcon message="该医嘱疗程已结束" description="保留原始医嘱与历史计划，不提供续方或修改入口。" /> : null}
              {actionError && !getBlockedScreening(actionError) ? <ErrorState message={toErrorViewModel(actionError).message} requestId={toErrorViewModel(actionError).requestId} timeout={toErrorViewModel(actionError).timeout} onRetry={() => void recoverOrder()} /> : null}
              {displayedScreening ? <SafetyScreeningCard screening={displayedScreening} orderId={currentOrder.order_id} orderStatus={currentOrder.order_status} /> : <EmptyState title="暂无安全初筛结果" description="只有已提交初筛的记录才可请求安全解释。" compact />}
              <div className="medication-result-actions">
                <Link className="secondary-action" to="/medications">返回药品清单</Link>
                {currentOrder.order_status !== 'draft' ? <Link className="primary-action" to={`/medications/calendar?order_id=${encodeURIComponent(currentOrder.order_id)}`}><CalendarOutlined />查看服药计划</Link> : <Button onClick={() => setPhase('entry')}>返回查看原草稿</Button>}
              </div>
              {!isFixedDailyOrder(currentOrder) && currentOrder.order_status !== 'draft' ? <p className="field-help">该记录没有完整固定每日频次与时刻，不会据此生成计划。</p> : null}
              <p className="medication-audit-time">记录创建：{formatDateTime(currentOrder.created_at)}</p>
            </section>
          ) : null}
        </>
      )}
    </div>
  )
}

function MissingFieldsAlert({ fields }: { fields: string[] }) {
  return (
    <Alert
      className="missing-fields-alert"
      type="warning"
      showIcon
      message="后端返回：医嘱字段尚未完整"
      description={`请依据原始医嘱补充：${formatMissingFields(fields)}。系统没有为这些字段填写默认值。`}
    />
  )
}

function TagSuccess() {
  return <span className="photo-saved"><CheckCircleOutlined />处方照片已保存</span>
}
