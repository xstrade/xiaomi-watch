const SOURCE_TIMEOUT = 2500
const SOURCE_MEMORY_TTL = 120000
const MAX_PREFERRED_SOURCES = 64
function query (url, name) {
  const match = url.match(new RegExp('[?&]' + name + '=([^&]*)'))
  return match ? decodeURIComponent(match[1]) : ''
}
function date (value) { return value.slice(0, 4) + '-' + value.slice(4, 6) + '-' + value.slice(6, 8) }
export function marketInfo (url) {
  if (!/^https:\/\/(push2|push2his|push2delay)\.eastmoney\.com\//.test(url)) return null
  if (url.indexOf('/api/qt/ulist.np/get?') >= 0) {
    const items = query(url, 'secids').split(',').map(function (id) {
      const parts = id.split('.')
      if (parts.length !== 2 || !/^\d+$/.test(parts[0]) || !/^[a-zA-Z0-9]+$/.test(parts[1])) throw new Error('Invalid security')
      return { market: parts[0], code: parts[1] }
    })
    return { type: 'quote', items: items }
  }
  const type = url.indexOf('/stock/trends2/get?') >= 0 ? 'intraday' : url.indexOf('/stock/kline/get?') >= 0 ? 'history' : ''
  if (!type) return null
  const symbol = query(url, 'secid').split('.')
  return { type: type, market: symbol[0], code: symbol[1], window: { start: date(query(url, 'beg')), end: date(query(url, 'end')) } }
}
export function eastmoneySources (url) {
  const origin = url.match(/^https:\/\/[^/]+/)[0]
  const other = origin === 'https://push2his.eastmoney.com' ? 'https://push2.eastmoney.com' : 'https://push2his.eastmoney.com'
  return [
    {id:'eastmoney-primary',url:url,responseType:'text'},
    {id:'eastmoney-secondary',url:url.replace(origin,other),responseType:'text'},
    {id:'eastmoney-delay',url:url.replace(origin,'https://push2delay.eastmoney.com'),responseType:'text'},
  ]
}

// Transport state is scoped to one factory instance. This shares concurrent
// market calls from that client without leaking preferred sources across tests.
export function createMarketTransport (nativeFetch) {
  const inFlight = Object.create(null)
  const preferred = Object.create(null)
  function currentTime () { return Date.now() }

  function orderedSources (sources, key) {
    const remembered = preferred[key]
    if (!remembered) return sources
    if (currentTime() - remembered.at >= SOURCE_MEMORY_TTL) { delete preferred[key]; return sources }
    const index = sources.findIndex(function (source) { return source.id === remembered.id })
    if (index <= 0) return sources
    return [sources[index]].concat(sources.slice(0,index),sources.slice(index + 1))
  }

  function run (options, sources, validate, key) {
    const requestKey = key + '\n' + options.url + '\n' + (options.responseType || 'json')
    let task = inFlight[requestKey]
    const subscriber = { active:true, options:options }
    function remove () {
      if (!subscriber.active) return
      subscriber.active = false
      if (task) {
        const index = task.subscribers.indexOf(subscriber)
        if (index >= 0) task.subscribers.splice(index,1)
        if (!task.subscribers.length && !task.ended) {
          task.ended = true
          if (task.timer !== null) clearTimeout(task.timer)
          task.timer = null
          delete inFlight[requestKey]
        }
      }
    }
    function current () { return subscriber.active && (!options.isCurrent || options.isCurrent()) }
    if (task) task.subscribers.push(subscriber)
    else {
      task = { subscribers:[subscriber], timer:null, ended:false }
      inFlight[requestKey] = task
      const list = orderedSources(sources,key)
      let index = 0
      let empty = null
      function clear () { if (task.timer !== null) clearTimeout(task.timer); task.timer = null }
      function notifySuccess (body) {
        if (task.ended) return
        task.ended = true; clear(); delete inFlight[requestKey]
        task.subscribers.slice().forEach(function (item) {
          if (!item.active || (item.options.isCurrent && !item.options.isCurrent())) return
          item.active = false
          if (item.options.success) {
            try { item.options.success({ code:200, data:item.options.responseType === 'text' ? JSON.stringify(body) : body }) } catch (error) {}
          }
        })
        task.subscribers.length = 0
      }
      function notifyFailure () {
        if (task.ended) return
        task.ended = true; clear(); delete inFlight[requestKey]
        task.subscribers.slice().forEach(function (item) {
          if (!item.active || (item.options.isCurrent && !item.options.isCurrent())) return
          item.active = false
          if (item.options.fail) {
            try { item.options.fail({ message:'行情数据源暂不可用' },1000) } catch (error) {}
          }
        })
        task.subscribers.length = 0
      }
      function next () {
        clear()
        if (task.ended) return
        if (!task.subscribers.some(function (item) { return item.active && (!item.options.isCurrent || item.options.isCurrent()) })) {
          task.ended = true; delete inFlight[requestKey]; return
        }
        if (index >= list.length) { if (empty) notifySuccess(empty); else notifyFailure(); return }
        const source = list[index++]
        let settled = false
        function failed () { if (settled || task.ended) return; settled = true; next() }
        task.timer = setTimeout(failed,SOURCE_TIMEOUT)
        try { nativeFetch.fetch({
          url:source.url, method:'GET', responseType:source.responseType || 'text',
          success:function (response) {
            if (settled || task.ended) return
            let body
            let hasData
            try {
              if (!response || Number(response.code) !== 200) throw new Error('Market HTTP error')
              const raw = response.data
              body = source.convert ? source.convert(raw) : typeof raw === 'string' ? JSON.parse(raw) : raw
              hasData = validate(body)
            } catch (error) { failed(); return }
            settled = true; clear()
            if (hasData) {
              if (!preferred[key] || preferred[key].id !== source.id) {
                if (!preferred[key] && Object.keys(preferred).length >= MAX_PREFERRED_SOURCES) {
                  let oldestKey = null; let oldestAt = Infinity
                  Object.keys(preferred).forEach(function (candidate) {
                    if (preferred[candidate].at < oldestAt) { oldestKey = candidate; oldestAt = preferred[candidate].at }
                  })
                  if (oldestKey !== null) delete preferred[oldestKey]
                }
                preferred[key] = { id:source.id, at:currentTime() }
              }
              notifySuccess(body)
            } else { empty = body; next() }
          }, fail:failed
        }) } catch (error) { failed() }
      }
      next()
    }
    // A stale consumer leaves the shared request available to other consumers.
    if (!current()) remove()
    return remove
  }
  return { run:run }
}
