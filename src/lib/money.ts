export const SCALE = 100

const fmtCache = new Map<string, Intl.NumberFormat>()

function localeFor(currency: string) {
  // Indian grouping (1,00,000) for rupees; otherwise the browser's locale.
  return currency === 'INR' ? 'en-IN' : undefined
}

function formatter(currency: string, compact = false) {
  const key = `${currency}|${compact}`
  let f = fmtCache.get(key)
  if (!f) {
    f = new Intl.NumberFormat(localeFor(currency), {
      style: 'currency',
      currency,
      notation: compact ? 'compact' : 'standard',
      maximumFractionDigits: compact ? 1 : undefined,
    })
    fmtCache.set(key, f)
  }
  return f
}

export function fractionDigits(currency: string) {
  return formatter(currency).resolvedOptions().maximumFractionDigits ?? 2
}

export function formatMoney(
  amount: number,
  currency: string,
  opts: { sign?: boolean; compact?: boolean; hideZeroDecimals?: boolean } = {},
) {
  const value = amount / SCALE
  let s: string
  if (opts.hideZeroDecimals && Number.isInteger(value) && !opts.compact) {
    s = new Intl.NumberFormat(localeFor(currency), { style: 'currency', currency, maximumFractionDigits: 0 }).format(
      Math.abs(value),
    )
  } else {
    s = formatter(currency, opts.compact).format(Math.abs(value))
  }
  if (value < 0) return `−${s}`
  if (opts.sign && value > 0) return `+${s}`
  return s
}

export function currencySymbol(currency: string) {
  const part = formatter(currency)
    .formatToParts(0)
    .find((p) => p.type === 'currency')
  return part?.value ?? currency
}

/** Evaluate a simple sum like "120+45×2" (supports + − × ÷ and brackets). Returns null when invalid. */
export function evaluateExpression(input: string): number | null {
  const src = input.replace(/[,\s]/g, '').replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-')
  if (!src || !/^[\d.+\-*/()]+$/.test(src)) return null
  let i = 0
  const peek = () => src[i]
  function num(): number | null {
    if (peek() === '(') {
      i++
      const v = expr()
      if (v === null || peek() !== ')') return null
      i++
      return v
    }
    if (peek() === '-') {
      i++
      const v = num()
      return v === null ? null : -v
    }
    const m = /^\d*\.?\d*/.exec(src.slice(i))
    if (!m || !m[0] || m[0] === '.') return null
    i += m[0].length
    return parseFloat(m[0])
  }
  function term(): number | null {
    let v = num()
    while (v !== null && (peek() === '*' || peek() === '/')) {
      const op = src[i++]
      const r = num()
      if (r === null || (op === '/' && r === 0)) return null
      v = op === '*' ? v * r : v / r
    }
    return v
  }
  function expr(): number | null {
    let v = term()
    while (v !== null && (peek() === '+' || peek() === '-')) {
      const op = src[i++]
      const r = term()
      if (r === null) return null
      v = op === '+' ? v + r : v - r
    }
    return v
  }
  const v = expr()
  return v !== null && i === src.length && Number.isFinite(v) ? v : null
}

/** True when the input has an operator, i.e. it's a calculation rather than a plain number. */
export const isExpression = (input: string) => /\d\s*[+\-*/×÷xX−]\s*[\d(]/.test(input)

/** Parse user input like "1,234.5" or "120+45" into a scaled integer. Returns null when invalid. */
export function parseAmount(input: string): number | null {
  const v = evaluateExpression(input)
  if (v === null) return null
  const n = Math.round(v * SCALE)
  return Number.isFinite(n) ? n : null
}

/** Scaled integer → plain editable string ("1234.5"). */
export function amountToInput(amount: number) {
  const v = amount / SCALE
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0$/, '')
}

const POPULAR = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'AUD', 'CAD', 'JPY', 'CNY', 'SAR', 'CHF']

export interface CurrencyOption {
  code: string
  name: string
  symbol: string
}

let currencyList: CurrencyOption[] | null = null

export function allCurrencies(): CurrencyOption[] {
  if (currencyList) return currencyList
  let codes: string[]
  try {
    codes = Intl.supportedValuesOf('currency')
  } catch {
    codes = POPULAR
  }
  const names = new Intl.DisplayNames(undefined, { type: 'currency' })
  const list = codes.map((code) => ({ code, name: names.of(code) ?? code, symbol: currencySymbol(code) }))
  const rank = (c: string) => {
    const i = POPULAR.indexOf(c)
    return i === -1 ? 999 : i
  }
  list.sort((a, b) => rank(a.code) - rank(b.code) || a.name.localeCompare(b.name))
  currencyList = list
  return list
}

export function isPopularCurrency(code: string) {
  return POPULAR.includes(code)
}
