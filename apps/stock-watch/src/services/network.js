// S5 network diagnostics. Both URLs are public, read-only endpoints.
// Never attach an account token or log any response body.
export const BACKEND_PROBE_URL = 'https://api.hqzs.top/apis/position/stock/hot_list?size=1'
export const MARKET_PROBE_URL = 'https://push2.eastmoney.com/api/qt/ulist.np/get?fltt=2&fields=f12%2Cf13%2Cf14%2Cf2%2Cf3&secids=1.600000'

export function networkTypeLabel (type) {
  switch (String(type || '').toLowerCase()) {
    case 'bluetooth': return '蓝牙'
    case 'wifi': return 'Wi-Fi'
    case 'none': return '未联网'
    case '2g':
    case '3g':
    case '4g':
    case '5g': return '移动网络'
    default: return '未知'
  }
}
export function safeRequestCode (code) {
  const n = Number(code)
  return code !== undefined && code !== null &&
    Number.isInteger(n) && n >= 0 && n <= 10000 ? String(n) : '?'
}
export function describeProbe (response, code) {
  if (response && Number(response.code) >= 200 && Number(response.code) < 500) {
    return '可达'
  }
  if (response) return 'HTTP' + safeRequestCode(response.code)
  return '失败(' + safeRequestCode(code) + ')'
}
