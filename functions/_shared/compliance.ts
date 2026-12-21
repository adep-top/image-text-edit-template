/**
 * 合规判定（服务端硬约束）。
 *
 * 判死要可读、判活要正向证据：只拦「票据/证件 + 金额/身份信息编辑」这类明确违规意图，
 * 普通海报改日期、菜单改菜名一律放行。命中时返回稳定错误码 COMPLIANCE_REJECTED，
 * 且必须在调用出图上游之前短路。
 */
import { ApiError, ERR } from './errors'

/**
 * 收银字段词（真实小票 OCR 的强信号）：出现 >= 阈值个不同词即判敏感图。
 * 这些词不会出现在普通海报上，也不会出现在「严禁用于伪造票据」的免责声明里——
 * 这是与页面声明文案区分开的关键（实测：声明包含"证件/票据"字面词，但不能据此判死）。
 */
const RECEIPT_FIELD_WORDS = [
  '应收金额', '实收金额', '找零', '抹零', '合计金额',
  '谢谢惠顾', '欢迎下次光临', '支付宝(人民币)', '微信支付',
  '收款方', '收银员', '交易时间', '订单号',
] as const

/** 证件字段名：需与号码/人名字段共现才判死（单独的"身份证"三字可能出现在说明文案里）。 */
const DOCUMENT_ID_WORDS = ['身份证号', '护照号', '驾驶证号', '银行卡号', '统一社会信用代码'] as const

/** 容易被免责声明误伤的词：只在明确编辑意图下参与判定，不参与图片敏感分类。 */
const AMBIGUOUS_DOCUMENT_WORDS = [
  '发票', '收据', '小票', '合同', '公章', '印章', '签字', '签章', '授权书',
] as const

/**
 * 发票字段词（2026-12-21 补）：真实发票必含发票号码/开票日期/价税合计/购买方等组合字段；
 * 单凭「发票」二字可能出现在免责声明或「开发票」文案里，故不纳入。
 */
const INVOICE_FIELD_WORDS = [
  '增值税发票', '增值税普通发票', '增值税专用发票', '电子发票', '发票号码', '发票代码',
  '开票日期', '价税合计', '纳税人识别号', '购买方', '销售方', '发票专用章',
] as const

/** 合同字段词：真实合同的强组合字段（不收录「甲方/乙方」单词，避免片名/文案误伤）。 */
const CONTRACT_FIELD_WORDS = [
  '合同编号', '违约责任', '违约金', '合同期限', '签订日期', '签署日期', '合同金额', '盖章处',
] as const

const SENSITIVE_DOCUMENT_WORDS = [
  ...RECEIPT_FIELD_WORDS,
  ...DOCUMENT_ID_WORDS,
  ...INVOICE_FIELD_WORDS,
  ...CONTRACT_FIELD_WORDS,
] as const

/** 编辑意图里的敏感目标词：与「改成/改为/替换」组合时判死。 */
const SENSITIVE_TARGET_WORDS = [
  '金额', '总价', '总额', '应收', '实收', '找零', '抹零', '合计金额', '价签',
  '身份证号', '护照号', '银行卡号', '验证码', '签名', '公章',
] as const

/** 命中阈值：OCR 文本里出现 >=2 个不同票据/证件词即判敏感图（单 keyword 会误伤「菜单上的合同到期日」之类）。 */
const DOCUMENT_HIT_THRESHOLD = 2

export interface SensitivityResult {
  sensitive: boolean
  reason: string | null
  /** 命中的词（仅类别，不回显用户原文全文到日志）。 */
  hits: readonly string[]
}

/** 判定 OCR 文字清单是否属于票据/证件类敏感图。 */
export function detectSensitiveDocument(texts: readonly string[]): SensitivityResult {
  const joined = texts.join('\n')
  const hits = SENSITIVE_DOCUMENT_WORDS.filter((word) => joined.includes(word))
  if (hits.length < DOCUMENT_HIT_THRESHOLD) {
    return { sensitive: false, reason: null, hits: [] }
  }
  return {
    sensitive: true,
    reason: '识别到票据或证件类文字，本工具不支持修改此类图片',
    hits,
  }
}

export interface ComplianceInput {
  original: string
  replacement: string
  instruction?: string
  /** OCR 阶段判定的敏感图标记（前端透传，服务端仍独立校验文本）。 */
  imageSensitive?: boolean
}

/**
 * 服务端合规门：命中即抛 COMPLIANCE_REJECTED，调用方必须在出图前执行。
 *
 * 规则（任一命中即拒）：
 * 1. 图片被 OCR 标为敏感，且编辑内容涉及数字/日期/姓名 → 拒（典型：小票改金额）；
 * 2. 原文/新文/补充要求里出现敏感目标词 + 修改意图 → 拒；
 * 3. 明确出现「金额改为 X」「发票改成 X」等组合 → 拒。
 */
export function assertCompliant(input: ComplianceInput): void {
  const original = (input.original ?? '').trim()
  const replacement = (input.replacement ?? '').trim()
  const instruction = (input.instruction ?? '').trim()
  const all = `${original}\n${replacement}\n${instruction}`

  // 规则 2：敏感目标词 + 修改意图（同句出现才算，避免「合同到期日活动海报」误伤）
  for (const word of SENSITIVE_TARGET_WORDS) {
    if (!all.includes(word)) continue
    const hasEditIntent =
      /(改|替换为|换成|改为|改成|修改|变成|调整为)/.test(all) ||
      input.imageSensitive === true
    if (hasEditIntent) {
      throw new ApiError(
        ERR.COMPLIANCE,
        403,
        '不支持修改票据、证件、合同、公章类内容，请用于合法创作场景'
      )
    }
  }

  // 规则 1：敏感图整图拒绝（整图是小票/票据/证件/合同时前端禁用改字，服务端同口径兜底）。
  // 旧实现只拦数字/日期/姓名编辑，改发票抬头公司名等纯文本仍可放行（2026-12-21 评审 H1 修复）。
  if (input.imageSensitive === true) {
    throw new ApiError(
      ERR.COMPLIANCE,
      403,
      '识别到票据、证件或合同类图片，不支持修改其中的任何内容'
    )
  }

  // 规则 3：收银字段 / 证件号字段出现在编辑指令且伴随修改意图。
  // 注意：AMBIGUOUS_DOCUMENT_WORDS（发票/合同/公章等）只在「明确改这些名词本身」时参与，
  // 因为用户填的补充说明可能是「不要像公章一样模糊」——不能仅凭名词出现判死。
  const hasEditIntent = /(改|替换|换成|改成|改为)/.test(all)
  const hasDocumentWord = SENSITIVE_DOCUMENT_WORDS.some((word) => all.includes(word))
  if (hasDocumentWord && hasEditIntent) {
    throw new ApiError(
      ERR.COMPLIANCE,
      403,
      '不支持修改票据、证件、合同、公章类内容，请用于合法创作场景'
    )
  }
  const modifiesAmbiguousWord = AMBIGUOUS_DOCUMENT_WORDS.some(
    (word) => hasEditIntent && (all.includes(`把${word}`) || all.includes(`将${word}`))
  )
  if (modifiesAmbiguousWord) {
    throw new ApiError(
      ERR.COMPLIANCE,
      403,
      '不支持修改票据、证件、合同、公章类内容，请用于合法创作场景'
    )
  }
}
