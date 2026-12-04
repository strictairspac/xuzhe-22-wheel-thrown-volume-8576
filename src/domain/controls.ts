import type { Field, Scenario } from '../core/types'

export const controls: Field[] = [
  {"key": "shrink", "label": "试片线性缩率", "type": "number", "unit": "%", "min": 0, "max": 35, "step": 0.1},
  {"key": "freeboard", "label": "烧成后口沿留边", "type": "number", "unit": "mm", "min": 0, "max": 100, "step": 1},
  {"key": "target", "label": "可用容量目标", "type": "number", "unit": "mL", "min": 1, "max": 50000, "step": 1},
]

export const scenarios: Scenario[] = [
  {"name": "原坯少缩", "description": "按同批试片 8% 缩率，保留 10 mm 口沿留边。", "values": {"shrink": 8, "freeboard": 10, "target": 335}},
  {"name": "备选坯高缩", "description": "缩率改为 15%，沿用上一套内壁量点和容量目标。", "values": {"shrink": 15, "freeboard": 10, "target": 335}},
  {"name": "外带留边", "description": "回到原坯口径，增加杯口留边以便打样复核。", "values": {"shrink": 8, "freeboard": 22, "target": 335}},
]
