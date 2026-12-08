/**
 * 首页日期 / 天气的单行中文文案。
 *
 * 设备 locale 可能是英文（AOSP 默认 en-US）：`toLocaleDateString('zh-CN')`
 * 在部分 Android + Hermes 组合下会退化成完整英文（`Tuesday, December 8`），
 * 所以这里的日期完全本地计算，不依赖 Intl 的语言数据。
 *
 * 天气 label 本身是中文（`utils/weather.ts` 只产中文 label）；地名来自系统
 * 反查地址，可能是英文原始值，这里保留原值，只把标点固定成中文。
 */

const ZH_WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

/** 24 小时制 `HH:mm`，不依赖设备 locale。 */
export function formatChineseTime(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

/** `周二 12月8日`：星期 + 中文月日，英文 locale 下也不会出现 Tuesday / December。 */
export function formatChineseDate(date: Date): string {
  return `${ZH_WEEKDAYS[date.getDay()]} ${date.getMonth() + 1}月${date.getDate()}日`;
}

/**
 * `Ukiah，晴 11°C` / `晴 11°C`。
 * 地名与天气之间用中文逗号；地名原样保留（可能是英文），不翻译数据。
 */
export function formatChineseWeatherLine({
  placeLabel,
  label,
  temperature,
}: {
  placeLabel?: string;
  label: string;
  temperature?: number;
}): string {
  const place = placeLabel?.trim();
  const degrees = temperature === undefined ? '' : ` ${temperature}°C`;
  return `${place ? `${place}，` : ''}${label}${degrees}`;
}
