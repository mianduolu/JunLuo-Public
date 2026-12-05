import { sanitizeTechnicalErrorMessage } from './chatCompletionTransport';

function record(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown> : undefined;
}

// Only connection tests use this presentation; ordinary chat keeps its own diagnostics.
export function formatConnectionTestHttpError(input: {
  status: number;
  payload: unknown;
  raw: string;
  apiKey: string;
  bodyReadFailed?: boolean;
}): string {
  const { status, apiKey } = input;
  const roots = Array.isArray(input.payload) ? input.payload : [input.payload];
  const parts: string[] = [];
  const add = (value: unknown) => {
    if (typeof value !== 'string' && typeof value !== 'number') return;
    const text = String(value).trim();
    if (text && !parts.includes(text)) parts.push(text);
  };
  for (const root of roots.slice(0, 3)) {
    const object = record(root);
    if (!object) continue;
    const error = record(object.error);
    add(error?.status);
    add(error?.code);
    add(error?.message);
    if (!error) add(object.error);
    add(object.message);
    if (Array.isArray(error?.details)) {
      for (const detail of error.details.slice(0, 3)) {
        const fields = record(detail);
        add(fields?.reason);
        add(fields?.message);
      }
    }
  }
  // Redact before truncating so a key crossing the excerpt boundary stays hidden.
  const summary = sanitizeTechnicalErrorMessage(parts.join('；') || input.raw, apiKey);
  const heading = `连接测试失败（HTTP ${status}）`;
  if (summary?.message) {
    return `${heading}：${summary.message}${summary.truncated ? '…（响应已截短）' : ''}`;
  }
  if (input.bodyReadFailed) return `${heading}：错误响应正文读取失败。`;
  if (status === 401 || status === 403) return `${heading}：服务未提供具体原因，请检查 API Key 与调用权限。`;
  return `${heading}：服务未提供具体错误说明，请检查 Base URL 或模型参数。`;
}
