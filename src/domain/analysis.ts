import type { Finding, Item, Parameters, Result } from '../core/types'
import { computeVolume, toProfile } from './volume'

function ml(value: number): string {
  return `${value.toFixed(1)} mL`
}

export function evaluate(items: Item[], p: Parameters): Result {
  const scale = 1 - Number(p.shrink) / 100
  const freeboard = Number(p.freeboard)
  const target = Number(p.target)
  const points = toProfile(items)
  const emptyPlot: Result['plot'] = { title: '烧后分段可用容量', unit: 'mL', variant: 'bars', marks: [] }
  if (points.length < 2) {
    return {
      headline: '至少需要两个内腔量点',
      summary: '请补录内腔底部与口沿内径，量点在两端之间按实测高度输入。',
      metrics: [], findings: [], plot: emptyPlot,
    }
  }
  if (points[0]?.height !== 0 || points.some((point, index) => !Number.isFinite(point.height + point.diameter)
      || point.diameter < 0 || (index > 0 && point.height === points[index - 1]?.height))) {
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

  const breakdown = computeVolume(points, { shrink: Number(p.shrink), freeboard })
  const findings: Finding[] = []
  const marks: Result['plot']['marks'] = []
  for (const segment of breakdown.segments) {
    const { filledVolume, total, filled, floor, ceiling, highName, id, label } = segment
    marks.push({ label: highName, value: Number(filledVolume.toFixed(2)), limit: Number(total.toFixed(2)) })
    findings.push({
      id,
      title: label,
      value: ml(filledVolume),
      detail: `烧后高度 ${floor.toFixed(1)}–${ceiling.toFixed(1)} mm，分段满口 ${ml(total)}，计入液高 ${filled.toFixed(1)} mm。`,
      tone: filled === segment.span ? 'good' : 'neutral',
    })
  }

  const usableVolume = breakdown.usableVolume
  const fullVolume = breakdown.fullVolume
  const firedHeight = breakdown.firedHeight
  const fillHeight = breakdown.fillHeight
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
