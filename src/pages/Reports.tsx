import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useCategories, useCategoryMap, useCurrency, useMediaQuery, useSettings, useTransactionsInRange } from '../lib/hooks'
import { currentMonth, formatMonth, monthOf, monthRange, shiftMonth, type MonthKey } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { PageHeader, Segmented, Field } from '../components/ui'
import { IconTile } from '../components/brand'

type Range = '6' | '12' | 'year'

/** Short axis label: "Aug", or "Jan '27" at a year boundary. */
function axisLabel(m: MonthKey) {
  const [y, mo] = m.split('-').map(Number)
  const name = new Date(y, mo - 1, 1).toLocaleDateString(undefined, { month: 'short' })
  return mo === 1 ? `${name} '${String(y).slice(2)}` : name
}

function useChartColors() {
  const settings = useSettings()
  const systemDark = useMediaQuery('(prefers-color-scheme: dark)')
  const dark = settings?.theme === 'dark' || (settings?.theme !== 'light' && systemDark)
  // Validated with the dataviz palette checker for both surfaces.
  return dark
    ? { income: '#10b981', expense: '#ef4444', grid: '#2a2f38', text: '#9198a5', cursor: 'rgba(255,255,255,0.06)' }
    : { income: '#059669', expense: '#dc2626', grid: '#e3e5ea', text: '#6b7280', cursor: 'rgba(15,23,42,0.05)' }
}

interface Row {
  month: MonthKey
  label: string
  income: number
  expense: number
}

export function ReportsPage() {
  const currency = useCurrency()
  const cats = useCategoryMap()
  const expenseCats = useCategories('expense', true)
  const colors = useChartColors()
  const [range, setRange] = useState<Range>('6')
  const [year, setYear] = useState(new Date().getFullYear())
  const [catId, setCatId] = useState('')

  const months = useMemo(() => {
    if (range === 'year') return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`)
    const n = Number(range)
    const cur = currentMonth()
    return Array.from({ length: n }, (_, i) => shiftMonth(cur, i - n + 1))
  }, [range, year])
  const from = monthRange(months[0])[0]
  const to = monthRange(months[months.length - 1])[1]
  const txs = useTransactionsInRange(from, to)

  const { rows, byCat, totals } = useMemo(() => {
    const map = new Map<MonthKey, Row>(months.map((m) => [m, { month: m, label: axisLabel(m), income: 0, expense: 0 }]))
    const byCat = new Map<string, Map<MonthKey, number>>()
    let income = 0
    let expense = 0
    for (const t of txs ?? []) {
      const m = monthOf(t.date)
      const r = map.get(m)
      if (!r) continue
      if (t.type === 'income') {
        r.income += t.amount
        income += t.amount
      } else {
        r.expense += t.amount
        expense += t.amount
        const cm = byCat.get(t.categoryId) ?? new Map<MonthKey, number>()
        cm.set(m, (cm.get(m) ?? 0) + t.amount)
        byCat.set(t.categoryId, cm)
      }
    }
    return { rows: [...map.values()], byCat, totals: { income, expense } }
  }, [txs, months])

  const topCats = useMemo(
    () =>
      [...byCat.entries()]
        .map(([id, m]) => ({ id, total: [...m.values()].reduce((a, b) => a + b, 0) }))
        .sort((a, b) => b.total - a.total),
    [byCat],
  )
  const selectedCat = catId || topCats[0]?.id || ''
  const catRows = months.map((m) => ({ label: axisLabel(m), value: byCat.get(selectedCat)?.get(m) ?? 0 }))
  const cat = cats.get(selectedCat)
  const n = months.length
  const money = (v: number) => formatMoney(v, currency, { compact: true })

  return (
    <div className="page reports">
      <PageHeader title="Reports" />
      <Segmented
        value={range}
        onChange={setRange}
        ariaLabel="Range"
        options={[
          { value: '6', label: '6 months' },
          { value: '12', label: '12 months' },
          { value: 'year', label: 'Year' },
        ]}
      />
      {range === 'year' && (
        <div className="year-switch">
          <button className="btn small" onClick={() => setYear(year - 1)}>
            ‹ {year - 1}
          </button>
          <strong>{year}</strong>
          <button className="btn small" onClick={() => setYear(year + 1)} disabled={year >= new Date().getFullYear()}>
            {year + 1} ›
          </button>
        </div>
      )}

      <section className="summary">
        <div className="summary-card income">
          <span className="summary-label">Income</span>
          <strong>{formatMoney(totals.income, currency)}</strong>
          <small className="muted">avg {formatMoney(Math.round(totals.income / n), currency, { hideZeroDecimals: true })}/month</small>
        </div>
        <div className="summary-card expense">
          <span className="summary-label">Expense</span>
          <strong>{formatMoney(totals.expense, currency)}</strong>
          <small className="muted">avg {formatMoney(Math.round(totals.expense / n), currency, { hideZeroDecimals: true })}/month</small>
        </div>
        <div className={`summary-card net ${totals.income - totals.expense < 0 ? 'negative' : ''}`}>
          <span className="summary-label">Saved</span>
          <strong>{formatMoney(totals.income - totals.expense, currency, { sign: true })}</strong>
          {totals.income > 0 && (
            <small className="muted">{Math.round(((totals.income - totals.expense) / totals.income) * 100)}% of income</small>
          )}
        </div>
      </section>

      <div className="reports-grid">
        <section className="card">
          <div className="card-title-row">
            <h2 className="card-title">Income vs expense</h2>
            <div className="legend-inline">
              <span><i style={{ background: colors.income }} /> Income</span>
              <span><i style={{ background: colors.expense }} /> Expense</span>
            </div>
          </div>
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rows} barGap={2} barCategoryGap="28%" margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={colors.grid} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: colors.text, fontSize: 12 }} interval={n > 8 ? 1 : 0} />
                <YAxis tickLine={false} axisLine={false} width={56} tick={{ fill: colors.text, fontSize: 12 }} tickFormatter={money} />
                <Tooltip
                  cursor={{ fill: colors.cursor }}
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <div className="chart-tip">
                        <strong>{label}</strong>
                        <span><i style={{ background: colors.income }} /> Income {formatMoney(Number(payload[0]?.value ?? 0), currency)}</span>
                        <span><i style={{ background: colors.expense }} /> Expense {formatMoney(Number(payload[1]?.value ?? 0), currency)}</span>
                        <span className="muted">Net {formatMoney(Number(payload[0]?.value ?? 0) - Number(payload[1]?.value ?? 0), currency, { sign: true })}</span>
                      </div>
                    ) : null
                  }
                />
                <Bar dataKey="income" name="Income" fill={colors.income} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
                <Bar dataKey="expense" name="Expense" fill={colors.expense} radius={[4, 4, 0, 0]} maxBarSize={18} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="card">
          <div className="card-title-row">
            <h2 className="card-title">Category trend</h2>
          </div>
          <Field label="Category">
            <select value={selectedCat} onChange={(e) => setCatId(e.target.value)}>
              {(expenseCats ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={catRows} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={colors.grid} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: colors.text, fontSize: 12 }} interval={n > 8 ? 1 : 0} />
                <YAxis tickLine={false} axisLine={false} width={56} tick={{ fill: colors.text, fontSize: 12 }} tickFormatter={money} />
                <Tooltip
                  cursor={{ fill: colors.cursor }}
                  content={({ active, payload, label }) =>
                    active && payload?.length ? (
                      <div className="chart-tip">
                        <strong>{label}</strong>
                        <span>{cat?.name}: {formatMoney(Number(payload[0]?.value ?? 0), currency)}</span>
                      </div>
                    ) : null
                  }
                />
                <Bar dataKey="value" fill={cat?.color ?? colors.expense} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="muted small">
            Total {formatMoney([...(byCat.get(selectedCat)?.values() ?? [])].reduce((a, b) => a + b, 0), currency)} · avg{' '}
            {formatMoney(Math.round([...(byCat.get(selectedCat)?.values() ?? [])].reduce((a, b) => a + b, 0) / n), currency)}/month
          </p>
        </section>

        <section className="card">
          <h2 className="card-title">Top categories</h2>
          {topCats.length === 0 ? (
            <p className="muted small">No expenses in this period.</p>
          ) : (
            <ul className="top-cats">
              {topCats.slice(0, 8).map(({ id, total }) => {
                const c = cats.get(id)
                return (
                  <li key={id}>
                    <button onClick={() => setCatId(id)} className={id === selectedCat ? 'active' : ''}>
                      <IconTile icon={c?.icon ?? 'tag'} color={c?.color ?? '#888'} size="sm" />
                      <span className="top-cat-main">
                        <span className="budget-top">
                          <span>{c?.name}</span>
                          <strong>{formatMoney(total, currency, { hideZeroDecimals: true })}</strong>
                        </span>
                        <span className="top-cat-bar">
                          <span style={{ width: `${(total / topCats[0].total) * 100}%`, background: c?.color }} />
                        </span>
                        <span className="muted small">
                          {Math.round((total / totals.expense) * 100)}% · avg {formatMoney(Math.round(total / n), currency, { hideZeroDecimals: true })}/month
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section className="card flush">
          <h2 className="card-title pad">Month by month</h2>
          <div className="table-wrap">
            <table className="report-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Income</th>
                  <th>Expense</th>
                  <th>Net</th>
                  <th>Saved</th>
                </tr>
              </thead>
              <tbody>
                {[...rows].reverse().map((r) => (
                  <tr key={r.month}>
                    <td>{formatMonth(r.month)}</td>
                    <td className="income">{formatMoney(r.income, currency, { hideZeroDecimals: true })}</td>
                    <td className="expense">{formatMoney(r.expense, currency, { hideZeroDecimals: true })}</td>
                    <td className={r.income - r.expense < 0 ? 'expense' : ''}>{formatMoney(r.income - r.expense, currency, { sign: true, hideZeroDecimals: true })}</td>
                    <td className="muted">{r.income > 0 ? `${Math.round(((r.income - r.expense) / r.income) * 100)}%` : '—'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total</td>
                  <td className="income">{formatMoney(totals.income, currency, { hideZeroDecimals: true })}</td>
                  <td className="expense">{formatMoney(totals.expense, currency, { hideZeroDecimals: true })}</td>
                  <td>{formatMoney(totals.income - totals.expense, currency, { sign: true, hideZeroDecimals: true })}</td>
                  <td className="muted">{totals.income > 0 ? `${Math.round(((totals.income - totals.expense) / totals.income) * 100)}%` : '—'}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      </div>
    </div>
  )
}
