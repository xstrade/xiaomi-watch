'use strict'

const DETAIL_BOX = { left: 65, right: 415, top: 208, bottom: 343 }

function analyzeLine(image, range = DETAIL_BOX) {
  if (!image || !Buffer.isBuffer(image.data) || !Number.isInteger(image.width) ||
      !Number.isInteger(image.height) || image.data.length !== image.width * image.height * 4) {
    throw new Error('Invalid detail screenshot')
  }
  const sx = image.width / 480
  const sy = image.height / 480
  const left = Math.floor(range.left * sx)
  const right = Math.ceil(range.right * sx)
  const top = Math.floor(range.top * sy)
  const bottom = Math.ceil(range.bottom * sy)
  const points = []
  const bins = new Set()
  for (let y = top; y < bottom; y++) {
    for (let x = left; x < right; x++) {
      const offset = (y * image.width + x) * 4
      const r = image.data[offset]
      const g = image.data[offset + 1]
      const b = image.data[offset + 2]
      // Red is the rising-market palette used by the increasing test fixtures.
      if (r < 115 || r < g * 1.42 || r < b * 1.2 || g > 175) continue
      points.push({ x, y })
      bins.add(Math.floor((x - left) / Math.max(1, (right - left) / 10)))
    }
  }
  const xs = points.map(point => point.x)
  const ys = points.map(point => point.y)
  const bounds = points.length ? {
    left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys)
  } : null
  const horizontalSpan = bounds ? bounds.right - bounds.left : 0
  const verticalSpan = bounds ? bounds.bottom - bounds.top : 0
  return {
    pixels: points.length,
    xBins: bins.size,
    bounds,
    horizontalSpan,
    verticalSpan,
    chartWidth: right - left,
    chartHeight: bottom - top,
    lineVisible: points.length >= 24 && bins.size >= 9 &&
      horizontalSpan >= (right - left) * 0.85 && verticalSpan >= 8,
  }
}

function analyzeDetailChart(image) {
  return analyzeLine(image)
}

function assertDetailChart(image) {
  const result = analyzeDetailChart(image)
  if (!result.lineVisible) {
    throw new Error('Daily-close line must span the full chart: ' + JSON.stringify(result))
  }
  return result
}

function analyzeIntradayChart(image) {
  const result = analyzeLine(image)
  const leftRatio = result.bounds ? (result.bounds.left - Math.floor(DETAIL_BOX.left * image.width / 480)) / result.chartWidth : 0
  const rightRatio = result.bounds ? (result.bounds.right - Math.floor(DETAIL_BOX.left * image.width / 480)) / result.chartWidth : 1
  const future = result.bounds ? analyzeLine(image, {
    left: Math.ceil(DETAIL_BOX.left + result.chartWidth / (image.width / 480) * 0.40),
    right: DETAIL_BOX.right,
    top: DETAIL_BOX.top,
    bottom: DETAIL_BOX.bottom
  }) : null
  const futureBlank = !future || future.pixels === 0
  return {
    ...result,
    leftRatio,
    rightRatio,
    futureBlank,
    intradayVisible: result.pixels >= 8 && result.horizontalSpan >= result.chartWidth * 0.25 &&
      leftRatio <= 0.03 && rightRatio >= 0.27 && rightRatio <= 0.37 &&
      result.verticalSpan >= 3 && futureBlank
  }
}

function assertIntradayChart(image) {
  const result = analyzeIntradayChart(image)
  if (!result.intradayVisible) {
    throw new Error('Intraday line must end near 10:45 with the 10:45–15:00 axis blank: ' + JSON.stringify(result))
  }
  return result
}

module.exports = {
  analyzeLine,
  analyzeDetailChart,
  assertDetailChart,
  analyzeIntradayChart,
  assertIntradayChart
}
