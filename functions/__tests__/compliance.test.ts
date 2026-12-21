import { describe, expect, it } from 'vitest'
import { assertCompliant, detectSensitiveDocument } from '../_shared/compliance'
import { ApiError } from '../_shared/errors'

describe('合规门', () => {
  it('小票改金额：服务端拒绝且错误码稳定', () => {
    expect(() =>
      assertCompliant({ original: '121.59', replacement: '100.59', imageSensitive: true })
    ).toThrowError(ApiError)
    try {
      assertCompliant({ original: '121.59', replacement: '100.59', imageSensitive: true })
    } catch (err) {
      expect((err as ApiError).code).toBe('COMPLIANCE_REJECTED')
      expect((err as ApiError).status).toBe(403)
    }
  })

  it('票据文字清单被标记为敏感', () => {
    const result = detectSensitiveDocument(['应收金额:121.60', '支付宝(人民币)', '找零:0.00'])
    expect(result.sensitive).toBe(true)
    expect(result.reason).toContain('票据')
  })

  it('普通海报改日期放行', () => {
    expect(() =>
      assertCompliant({ original: '2026.11.20', replacement: '2026.11.27' })
    ).not.toThrow()
  })

  it('单张图片出现一个证件词不误伤', () => {
    const result = detectSensitiveDocument(['合同到期日 2026.11.20'])
    expect(result.sensitive).toBe(false)
  })

  it('补充要求里带公章修改意图也被拒', () => {
    expect(() =>
      assertCompliant({ original: '活动', replacement: '会议', instruction: '把公章换成新的' })
    ).toThrowError(ApiError)
  })

  it('页面截图上的免责声明不判敏感图（实测误伤回归）', () => {
    const result = detectSensitiveDocument([
      '本工具仅提供娱乐使用，请合理使用，严禁用于伪造证件、票据、合同、公章等违法违规场景',
      '图片改字',
      '慵懒下午时光',
    ])
    expect(result.sensitive).toBe(false)
  })

  it('真实小票字段组合判敏感图', () => {
    const result = detectSensitiveDocument([
      '应收金额:121.60', '支付宝(人民币)', '找零:0.00', '谢谢惠顾!',
    ])
    expect(result.sensitive).toBe(true)
  })

  it('原文/新文为空不归合规门管，由参数校验处理', () => {
    expect(() => assertCompliant({ original: '', replacement: '' })).not.toThrow()
  })

  it('菜单改菜名放行（普通场景不误伤）', () => {
    expect(() =>
      assertCompliant({ original: '宫保鸡丁', replacement: '鱼香肉丝', instruction: '把菜名改成鱼香肉丝' })
    ).not.toThrow()
  })

  it('普通海报含「价签」以外的营销数字放行', () => {
    expect(() =>
      assertCompliant({ original: '第二杯半价', replacement: '第二杯免费', instruction: '活动文案改一下' })
    ).not.toThrow()
  })

  it('价签改价：财务词「价签」+ 修改意图被拒', () => {
    expect(() =>
      assertCompliant({ original: '9.9', replacement: '1.9', instruction: '把价签改成 1.9 元' })
    ).toThrowError(ApiError)
  })

  it('敏感图上改姓名被拒（场景整图拒）', () => {
    expect(() =>
      assertCompliant({
        original: '张三',
        replacement: '李四',
        instruction: '把姓名改成李四',
        imageSensitive: true,
      })
    ).toThrowError(ApiError)
  })

  it('普通海报改姓名放行（未标敏感图不触发）', () => {
    expect(() =>
      assertCompliant({ original: '张三', replacement: '李四', instruction: '把名字改成李四' })
    ).not.toThrow()
  })
})

describe('合规门（2026-12-21 评审 H1：发票/合同类补齐）', () => {
  it('增值税发票文字清单被标记为敏感图（命中发票字段 ≥2）', () => {
    const result = detectSensitiveDocument([
      '增值税发票', '购买方：某某公司', '金额：¥100.00', '开票日期：2026年12月20日',
    ])
    expect(result.sensitive).toBe(true)
    expect(result.reason).toContain('票据')
  })

  it('发票改金额：带敏感图标记即拒；补充要求含「把金额改成…」不依赖标记也拒', () => {
    expect(() =>
      assertCompliant({ original: '金额：¥100.00', replacement: '金额：¥900.00', imageSensitive: true })
    ).toThrowError(ApiError)
    expect(() =>
      assertCompliant({ original: '金额：¥100.00', replacement: '金额：¥900.00', instruction: '把金额改成 900' })
    ).toThrowError(ApiError)
  })

  it('敏感图整图拒绝：连发票抬头公司名等纯文本也不允许改', () => {
    expect(() =>
      assertCompliant({ original: '购买方：某某公司', replacement: '购买方：另一公司', imageSensitive: true })
    ).toThrowError(ApiError)
  })

  it('合同强字段组合判敏感图；单提「合同到期日」与「甲方乙方」片名不误伤', () => {
    expect(detectSensitiveDocument(['合同编号：HT-001', '甲方：张三', '签订日期：2026年1月1日']).sensitive).toBe(true)
    expect(detectSensitiveDocument(['合同到期日 2026.11.20']).sensitive).toBe(false)
    expect(detectSensitiveDocument(['《甲方乙方》经典重映', '11月20日 电影院见']).sensitive).toBe(false)
  })

  it('免责声明与普通海报仍不误伤（含「开发票」宣传文案）', () => {
    expect(
      detectSensitiveDocument([
        '本工具仅提供娱乐使用，请合理使用，严禁用于伪造证件、票据、合同、公章等违法违规场景',
        '本店可开发票', '周末市集', '11月20日',
      ]).sensitive
    ).toBe(false)
  })
})
