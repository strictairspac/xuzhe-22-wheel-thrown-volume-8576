import type { Finding, Item, Parameters, Result } from '../core/types'

function frustumVolume(lowerRadius: number, upperRadius: number, height: number): number {
  return Math.PI * height * (lowerRadius ** 2 + lowerRadius * upperRadius + upperRadius ** 2) / 3000
}

function ml(value: number): string {
  return `${value.toFixed(1)} mL`
}

export function evaluate(items: Item[], p: Parameters): Result {
  const scale = 1 - Number(p.shrink) / 100
  const freeboard = Number(p.freeboard)
  const target = Number(p.target)
  const points = items.map(({ id, name, values }) => ({
    id, name, height: Number(values.height), radius: Number(values.diameter) / 2,
  })).sort((a, b) => a.height - b.height)
  const emptyPlot: Result['plot'] = { title: '烧后分段可用容量', unit: 'mL', variant: 'bars', marks: [] }
  if (points.length < 2) {
    return {
      headline: '至少需要两个内腔量点',
      summary: '请补录内腔底部与口沿内径，量点在两端之间按实测高度输入。',
      metrics: [], findings: [], plot: emptyPlot,
    }
  }
  if (points[0]?.height !== 0 || points.some((point, index) => !Number.isFinite(point.height + point.radius)
      || point.radius < 0 || (index > 0 && point.height === points[index - 1]?.height))) {
    return {
      headline: '请核对内腔量点',
      summary: '内底高度需为零，每个高度保留一个量点，内径不小于零。',
      metrics: [], findings: [], plot: emptyPlot,
    }
  }
  if (!(scale > 0 && scale <= 1 && freeboard >= 0 && target > 0)) {
    return {
      headline: '请输入有效的烧成参数',
      summary: '需要有可用的缩率、非负留边及大于零的目标容量。',
      metrics: [], findings: [], plot: emptyPlot,
    }
  }

  const firedHeight = (points.at(-1)?.height ?? 0) * scale
  const fillHeight = Math.max(0, firedHeight - freeboard)
  const findings: Finding[] = []
  const marks: Result['plot']['marks'] = []
  let fullVolume = 0
  let usableVolume = 0
  for (let index = 1; index < points.length; index++) {
    const low = points[index - 1]
    const high = points[index]
    if (!low || !high) continue
    const floor = low.height * scale
    const ceiling = high.height * scale
    const bottomRadius = low.radius * scale
    const rimRadius = high.radius * scale
    const span = ceiling - floor
    const filled = Math.max(0, Math.min(span, fillHeight - floor))
    const fillRadius = bottomRadius + filled / span * (rimRadius - bottomRadius)
    const totalSegment = frustumVolume(bottomRadius, rimRadius, span)
    const filledSegment = frustumVolume(bottomRadius, fillRadius, filled)
    fullVolume += totalSegment
    usableVolume += filledSegment
    marks.push({ label: high.name, value: Number(filledSegment.toFixed(2)), limit: Number(totalSegment.toFixed(2)) })
    findings.push({
      id: high.id,
      title: `${low.name} → ${high.name}`,
      value: ml(filledSegment),
      detail: `烧后高度 ${floor.toFixed(1)}–${ceiling.toFixed(1)} mm，分段满口 ${ml(totalSegment)}，计入液高 ${filled.toFixed(1)} mm。`,
      tone: filled === span ? 'good' : 'neutral',
    })
  }

  const margin = usableVolume - target
  return {
    headline: fillHeight === 0 ? '留边达到内腔总高' : margin >= 0 ? '容量达到目标' : '容量低于目标',
    summary: `按湿坯内壁等比例缩放，烧后液面位于内底上方 ${fillHeight.toFixed(1)} mm。打样时按相同留边复测。`,
    metrics: [
      { label: '烧后可用', value: ml(usableVolume), detail: `已扣除 ${freeboard} mm 口沿留边` },
      { label: '烧后满口', value: ml(fullVolume), detail: `内腔高度 ${firedHeight.toFixed(1)} mm` },
      { label: '距容量目标', value: `${margin >= 0 ? '+' : ''}${ml(margin)}`, detail: `目标 ${target} mL` },
    ],
    findings,
    plot: { ...emptyPlot, marks },
  }
}
