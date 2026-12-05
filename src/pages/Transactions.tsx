import { useMemo, useState } from 'react'
import { SearchX } from 'lucide-react'
import {
  useAccountMap,
  useAccounts,
  useAttachmentIndex,
  useCategories,
  useCategoryMap,
  useCurrency,
  usePeople,
  usePersonMap,
  useTagMap,
  useTags,
  useTransactionsInRange,
  useTransfersInRange,
} from '../lib/hooks'
import { currentMonth, dayLabel, monthRange, today } from '../lib/dates'
import { formatMoney, parseAmount } from '../lib/money'
import type { Transaction, Transfer, TxType } from '../lib/types'
import { Empty, Field, MonthSwitcher, PageHeader, Segmented } from '../components/ui'
import { TransferRow, TxRow } from '../components/TxRow'
import { openTxForm } from '../components/TxSheet'
import { FilterIcon, SearchIcon } from '../components/Icons'
import { accountLabel, VIA_OPTIONS } from '../components/brand'

type Period = 'month' | 'all' | 'range'
type Item = { kind: 'tx'; t: Transaction } | { kind: 'transfer'; t: Transfer }

/** Read "?tag=…&person=…" from the hash, so other pages can link to a filtered list. */
function hashQuery() {
  const q = location.hash.split('?')[1] ?? ''
  return new URLSearchParams(q)
}

export function TransactionsPage() {
  const query = hashQuery()
  const [period, setPeriod] = useState<Period>(query.get('tag') || query.get('person') ? 'all' : 'month')
  const [month, setMonth] = useState(currentMonth())
  const [rangeFrom, setRangeFrom] = useState(monthRange(currentMonth())[0])
  const [rangeTo, setRangeTo] = useState(today())
  const [type, setType] = useState<'all' | TxType | 'transfer'>('all')
  const [q, setQ] = useState('')
  const [showFilters, setShowFilters] = useState(!!(query.get('tag') || query.get('person')))
  const [categoryId, setCategoryId] = useState('')
  const [pmId, setPmId] = useState('')
  const [viaF, setViaF] = useState('')
  const [personF, setPersonF] = useState(query.get('person') ?? '')
  const [tagF, setTagF] = useState(query.get('tag') ?? '')
  const [minAmt, setMinAmt] = useState('')
  const [maxAmt, setMaxAmt] = useState('')

  const [from, to] =
    period === 'month' ? monthRange(month) : period === 'all' ? ['0000-01-01', '9999-12-31'] : [rangeFrom || '0000-01-01', rangeTo || '9999-12-31']

  const currency = useCurrency()
  const txs = useTransactionsInRange(from, to)
  const transfers = useTransfersInRange(from, to)
  const cats = useCategoryMap()
  const accounts = useAccountMap()
  const people = usePersonMap()
  const tagMap = useTagMap()
  const photos = useAttachmentIndex()
  const catList = useCategories(type === 'expense' || type === 'income' ? type : undefined, true)
  const accList = useAccounts(true)
  const peopleList = usePeople(true)
  const tagList = useTags(true)

  const items = useMemo(() => {
    const s = q.trim().toLowerCase()
    const min = parseAmount(minAmt)
    const max = parseAmount(maxAmt)
    const out: Item[] = []
    const amountOk = (a: number) => (min === null || a >= min) && (max === null || a <= max)
    if (type !== 'transfer') {
      for (const t of txs ?? []) {
        if (type !== 'all' && t.type !== type) continue
        if (categoryId && t.categoryId !== categoryId) continue
        if (pmId && t.accountId !== pmId) continue
        if (viaF && t.via !== viaF) continue
        if (personF && t.personId !== personF) continue
        if (tagF && !(t.tagIds ?? []).includes(tagF)) continue
        if (!amountOk(t.amount)) continue
        if (s) {
          const hay = [
            t.title,
            t.note,
            cats.get(t.categoryId)?.name,
            t.accountId ? accounts.get(t.accountId)?.name : '',
            t.personId ? people.get(t.personId)?.name : '',
            ...(t.tagIds ?? []).map((id) => tagMap.get(id)?.name),
          ]
            .join(' ')
            .toLowerCase()
          if (!hay.includes(s)) continue
        }
        out.push({ kind: 'tx', t })
      }
    }
    // Transfers aren't income or expense, so category/person/tag/via filters exclude them.
    if ((type === 'all' || type === 'transfer') && !categoryId && !viaF && !personF && !tagF) {
      for (const t of transfers ?? []) {
        if (pmId && t.fromAccountId !== pmId && t.toAccountId !== pmId) continue
        if (!amountOk(t.amount)) continue
        if (s) {
          const hay = [t.note, accounts.get(t.fromAccountId)?.name, accounts.get(t.toAccountId)?.name, 'transfer'].join(' ').toLowerCase()
          if (!hay.includes(s)) continue
        }
        out.push({ kind: 'transfer', t })
      }
    }
    return out.sort((a, b) => b.t.date.localeCompare(a.t.date) || b.t.createdAt - a.t.createdAt)
  }, [txs, transfers, type, categoryId, pmId, viaF, personF, tagF, minAmt, maxAmt, q, cats, accounts, people, tagMap])

  const groups = useMemo(() => {
    const map = new Map<string, Item[]>()
    for (const it of items) {
      const list = map.get(it.t.date) ?? []
      list.push(it)
      map.set(it.t.date, list)
    }
    return [...map.entries()]
  }, [items])

  const totals = items.reduce(
    (acc, it) => {
      if (it.kind === 'tx') acc[it.t.type] += it.t.amount
      return acc
    },
    { income: 0, expense: 0 },
  )
  const activeFilterCount = [categoryId, pmId, viaF, personF, tagF, minAmt, maxAmt].filter(Boolean).length
  const loading = !txs || !transfers

  function clearFilters() {
    setCategoryId('')
    setPmId('')
    setViaF('')
    setPersonF('')
    setTagF('')
    setMinAmt('')
    setMaxAmt('')
  }

  return (
    <div className="page">
      <PageHeader title="Transactions">
        {period === 'month' && <MonthSwitcher month={month} onChange={setMonth} />}
      </PageHeader>

      <Segmented
        value={period}
        onChange={setPeriod}
        ariaLabel="Period"
        options={[
          { value: 'month', label: 'Month' },
          { value: 'all', label: 'All time' },
          { value: 'range', label: 'Date range' },
        ]}
      />
      {period === 'range' && (
        <div className="field-row">
          <Field label="From">
            <input type="date" value={rangeFrom} onChange={(e) => setRangeFrom(e.target.value)} />
          </Field>
          <Field label="To">
            <input type="date" value={rangeTo} onChange={(e) => setRangeTo(e.target.value)} />
          </Field>
        </div>
      )}

      <div className="toolbar">
        <div className="search-box grow">
          <SearchIcon size={18} />
          <input placeholder="Search names, notes, people, tags…" value={q} onChange={(e) => setQ(e.target.value)} type="search" />
        </div>
        <button
          className={`btn icon-label ${showFilters || activeFilterCount ? 'active' : ''}`}
          onClick={() => setShowFilters((v) => !v)}
          aria-expanded={showFilters}
        >
          <FilterIcon size={18} />
          <span>Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}</span>
        </button>
      </div>

      <Segmented
        value={type}
        onChange={(v) => {
          setType(v)
          setCategoryId('')
        }}
        ariaLabel="Type"
        options={[
          { value: 'all', label: 'All' },
          { value: 'expense', label: 'Expenses', tone: 'expense' },
          { value: 'income', label: 'Income', tone: 'income' },
          { value: 'transfer', label: 'Transfers' },
        ]}
      />

      {showFilters && (
        <div className="card filters">
          <div className="field-row">
            <Field label="Category">
              <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">All categories</option>
                {(catList ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                    {type === 'all' ? ` (${c.type})` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Account">
              <select value={pmId} onChange={(e) => setPmId(e.target.value)}>
                <option value="">Any</option>
                {(accList ?? []).map((a) => (
                  <option key={a.id} value={a.id}>
                    {accountLabel(a)}
                    {a.archived ? ' (removed)' : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="field-row">
            <Field label="Via">
              <select value={viaF} onChange={(e) => setViaF(e.target.value)}>
                <option value="">Any</option>
                {VIA_OPTIONS.map((v) => (
                  <option key={v.value} value={v.value}>
                    {v.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Tag">
              <select value={tagF} onChange={(e) => setTagF(e.target.value)}>
                <option value="">Any</option>
                {(tagList ?? []).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div className="field-row">
            <Field label="Person">
              <select value={personF} onChange={(e) => setPersonF(e.target.value)}>
                <option value="">Anyone</option>
                {(peopleList ?? []).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            <span />
          </div>
          <div className="field-row">
            <Field label="Min amount">
              <input inputMode="decimal" value={minAmt} onChange={(e) => setMinAmt(e.target.value)} placeholder="0" />
            </Field>
            <Field label="Max amount">
              <input inputMode="decimal" value={maxAmt} onChange={(e) => setMaxAmt(e.target.value)} placeholder="Any" />
            </Field>
          </div>
          {activeFilterCount > 0 && (
            <button className="btn small ghost" onClick={clearFilters}>
              Clear filters
            </button>
          )}
        </div>
      )}

      <div className="totals-strip">
        <span>
          In <strong className="income">{formatMoney(totals.income, currency)}</strong>
        </span>
        <span>
          Out <strong className="expense">{formatMoney(totals.expense, currency)}</strong>
        </span>
        <span className="muted">{items.length} items</span>
      </div>

      {!loading && groups.length === 0 ? (
        <Empty
          icon={SearchX}
          title={(txs?.length ?? 0) + (transfers?.length ?? 0) === 0 ? 'No transactions in this period' : 'Nothing matches your filters'}
        >
          {(txs?.length ?? 0) === 0 && (
            <button className="btn small primary" onClick={() => openTxForm()}>
              Add transaction
            </button>
          )}
        </Empty>
      ) : (
        groups.map(([date, list]) => {
          const dayNet = list.reduce((s, it) => (it.kind === 'tx' ? s + (it.t.type === 'income' ? it.t.amount : -it.t.amount) : s), 0)
          return (
            <section key={date} className="day-group">
              <header className="day-header">
                <span>{dayLabel(date)}</span>
                {dayNet !== 0 && <span className={dayNet < 0 ? 'expense' : 'income'}>{formatMoney(dayNet, currency, { sign: true })}</span>}
              </header>
              <div className="tx-list card flush">
                {list.map((it) =>
                  it.kind === 'tx' ? (
                    <TxRow
                      key={it.t.id}
                      tx={it.t}
                      category={cats.get(it.t.categoryId)}
                      account={it.t.accountId ? accounts.get(it.t.accountId) : undefined}
                      person={it.t.personId ? people.get(it.t.personId) : undefined}
                      tags={(it.t.tagIds ?? []).map((id) => tagMap.get(id)!).filter(Boolean)}
                      hasPhoto={photos?.has(it.t.id)}
                      currency={currency}
                    />
                  ) : (
                    <TransferRow
                      key={it.t.id}
                      t={it.t}
                      from={accounts.get(it.t.fromAccountId)}
                      to={accounts.get(it.t.toAccountId)}
                      currency={currency}
                    />
                  ),
                )}
              </div>
            </section>
          )
        })
      )}
    </div>
  )
}
