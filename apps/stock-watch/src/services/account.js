// 股票基金管家现有 Nest 后端（接口需要 /apis 前缀）
export const API_HOST = 'https://api.hqzs.top'
export const LOGIN_URL = API_HOST + '/apis/account/login'
export const POSITIONS_URL = API_HOST + '/apis/position/info?type=1'

// @system.fetch 返回 HTTP code + data，Nest 成功业务状态为字符串 '000'。
export const parseResponse = (response) => {
  const httpCode = response && (response.code != null ? response.code : response.statusCode)
  if (Number(httpCode) !== 200) {
    const error = new Error('HTTP请求失败 ' + (httpCode == null ? '未知' : httpCode))
    error.authExpired = Number(httpCode) === 401
    throw error
  }
  const value = typeof response.data === 'string' ? JSON.parse(response.data) : response.data
  if (!value || String(value.status) !== '000') {
    const error = new Error((value && value.message) || '服务返回失败')
    error.authExpired = value && ['001', '002', '401'].indexOf(String(value.status)) !== -1
    throw error
  }
  return value.data
}

function quoteMarket (item) {
  const raw = item.info_market
  // 东方财富证券代码用 市场ID.代码，沪市=1，深/京市=0；明确的其他市场ID保留。
  if (raw !== null && raw !== undefined && raw !== '') {
    const market = Number(raw)
    // A 股行情的东方财富市场 ID 是沪市 1、深市/京市 0。
    if (market === 0 || market === 1) return market
  }
  const exchange = item.info_exchange == null ? NaN : Number(item.info_exchange)
  if (exchange === 1) return 1
  if (exchange === 2 || exchange === 3) return 0
  // 部分旧持仓把深市交易所代码 2/3 存成 info_market。
  if (Number(raw) === 2 || Number(raw) === 3) return 0
  if (raw !== null && raw !== undefined && raw !== '') {
    const market = Number(raw)
    if (Number.isInteger(market) && market >= 0 && market <= 200) return market
  }
  return null
}

// Nest PositionService.getPositions(account_id, 1) -> {curGroup, groups: [{group_id,
// group_name, group_type, isDefault, position: UserPositionInfo[] | null}]}。
// 手表只显示当前股票分组，不读、不修改云备份及真实仓位数量/成本。
export const parsePositions = (payload, selectedGroupId) => {
  const source = typeof payload === 'string' ? JSON.parse(payload) : payload
  if (!source || !Array.isArray(source.groups)) {
    throw new Error('持仓接口返回格式不正确')
  }
  const groups = source.groups.filter(g => g && Number(g.group_type) === 1)
  const active = groups.find(g => selectedGroupId != null && String(g.group_id) === String(selectedGroupId))
    || groups.find(g => String(g.group_id) === String(source.curGroup))
    || groups.find(g => Number(g.isDefault) === 1)
    || groups[0]
  if (!active) return { groupName: '自选', groupId: null, groups: [], symbols: [] }
  const seen = {}
  const positions = Array.isArray(active.position) ? active.position.slice() : []
  positions.sort((a, b) => Number(a.info_sort || 0) - Number(b.info_sort || 0))
  const symbols = positions.filter(p => p && Number(p.info_type) === 1)
    .map(p => ({
      market: quoteMarket(p),
      code: p.info_code == null ? '' : String(p.info_code).trim(),
      name: p.info_name || (p.info_code == null ? '' : String(p.info_code))
    }))
    .filter(p => {
      if (p.market === null || !/^[0-9A-Za-z]{1,20}$/.test(p.code)) return false
      const key = p.market + '.' + p.code
      if (seen[key]) return false
      seen[key] = true
      return true
    })
  return { groupName: String(active.group_name || '自选'), groupId: active.group_id,
    groups: groups.map(g => ({ id: g.group_id, name: String(g.group_name || '自选') })), symbols }
}

export const POSITIONS_LAST_URL = API_HOST + '/apis/position/info/last'

// Persist only watch display fields, never token, quantity or cost.
export const sanitizePortfolio = (source) => {
  if (!source || !Array.isArray(source.groups)) throw new Error('Invalid portfolio')
  const scalar = value => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))
  const fields = ['info_type', 'info_code', 'info_market', 'info_exchange', 'info_name', 'info_sort']
  return {
    curGroup: scalar(source.curGroup) ? source.curGroup : null,
    groups: source.groups.filter(g => g && Number(g.group_type) === 1).map(g => {
      if (!scalar(g.group_id) || (g.position != null && !Array.isArray(g.position))) throw new Error('Invalid group')
      return { group_id: g.group_id, group_name: String(g.group_name || '自选'), group_type: 1,
        isDefault: Number(g.isDefault) === 1 ? 1 : 0,
        position: (g.position || []).filter(p => p && Number(p.info_type) === 1).map(p => {
          const item = {}
          fields.forEach(key => { if (scalar(p[key])) item[key] = p[key] })
          return item
        }) }
    })
  }
}
export const parsePortfolioCache = (raw) => {
  try {
    const record = JSON.parse(raw)
    if (!record || record.version !== 1 || typeof record.stock !== 'string' || !record.stock) return null
    const portfolio = sanitizePortfolio(record.portfolio)
    parsePositions(portfolio)
    return { stock: record.stock, portfolio: portfolio }
  } catch (error) { return null }
}
