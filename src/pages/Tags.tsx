import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Tags as TagsIcon } from 'lucide-react'
import { alive, db } from '../lib/db'
import { useAccountMap, useCategoryMap, useCurrency, usePersonMap, useTags } from '../lib/hooks'
import { formatDate, today } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { deleteTag, saveTag } from '../lib/ops'
import type { Tag } from '../lib/types'
import { ColorPicker, Empty, Field, IconPicker, PageHeader } from '../components/ui'
import { Sheet } from '../components/Sheet'
import { IconTile } from '../components/brand'
import { TxRow } from '../components/TxRow'
import { ChevronLeft, ChevronRight, EditIcon, PlusIcon } from '../components/Icons'
import { toast } from '../components/Toast'

function useTagTotals() {
  return useLiveQuery(async () => {
    const m = new Map<string, { spent: number; count: number }>()
    const txs = (await db.transactions.where('tagIds').above('').toArray()).filter(alive)
    const seen = new Set<string>()
    for (const t of txs) {
      // multiEntry queries can return a row once per tag; count each transaction once per tag.
      for (const id of t.tagIds ?? []) {
        const k = `${t.id}|${id}`
        if (seen.has(k)) continue
        seen.add(k)
        const v = m.get(id) ?? { spent: 0, count: 0 }
        v.spent += t.type === 'expense' ? t.amount : -t.amount
        v.count++
        m.set(id, v)
      }
    }
    return m
  }, [])
}

export function TagSheet({ tag, onClose }: { tag?: Tag; onClose: () => void }) {
  const [name, setName] = useState(tag?.name ?? '')
  const [icon, setIcon] = useState(tag?.icon ?? 'palmtree')
  const [color, setColor] = useState(tag?.color ?? '#06b6d4')
  const [startDate, setStartDate] = useState(tag?.startDate ?? '')
  const [endDate, setEndDate] = useState(tag?.endDate ?? '')
  const [autoApply, setAutoApply] = useState(tag?.autoApply ?? false)
  const [error, setError] = useState('')

  async function save() {
    if (!name.trim()) return setError('Give it a name')
    if (startDate && endDate && endDate < startDate) return setError('End date is before the start date')
    const id = await saveTag({
      id: tag?.id,
      name: name.trim(),
      icon,
      color,
      startDate: startDate || null,
      endDate: endDate || null,
      autoApply: autoApply && !!startDate,
      archived: tag?.archived ?? false,
    })
    toast(tag ? 'Tag saved' : 'Tag created')
    onClose()
    if (!tag) location.hash = `/tags/${id}`
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={tag ? 'Edit tag' : 'New tag or trip'}
      headerAction={
        tag && (
          <button
            className="btn small ghost danger"
            onClick={async () => {
              if (!confirm(`Delete the tag "${tag.name}"? Entries are kept; only the tag is removed from them.`)) return
              await deleteTag(tag.id)
              onClose()
              location.hash = '/tags'
              toast('Tag deleted')
            }}
          >
            Delete
          </button>
        )
      }
      footer={
        <button className="btn primary block" onClick={save}>
          {tag ? 'Save' : 'Create'}
        </button>
      }
    >
      <form className="tx-form" onSubmit={(e) => { e.preventDefault(); save() }}>
        <div className="cat-preview">
          <IconTile icon={icon} color={color} size="lg" />
        </div>
        <Field label="Name">
          <input value={name} onChange={(e) => { setName(e.target.value); setError('') }} placeholder="e.g. Goa trip, Wedding, Home renovation" autoFocus={!tag} maxLength={40} />
        </Field>
        <div className="field-row">
          <Field label="Starts (optional)">
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </Field>
          <Field label="Ends (optional)">
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </Field>
        </div>
        <label className="check">
          <input type="checkbox" checked={autoApply} disabled={!startDate} onChange={(e) => setAutoApply(e.target.checked)} />
          Tag new entries automatically between these dates
        </label>
        <div className="field">
          <span className="field-label">Icon</span>
          <IconPicker value={icon} onChange={setIcon} color={color} />
        </div>
        <div className="field">
          <span className="field-label">Colour</span>
          <ColorPicker value={color} onChange={setColor} />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  )
}

const dateSpan = (t: Tag) =>
  t.startDate ? `${formatDate(t.startDate)}${t.endDate ? ` – ${formatDate(t.endDate)}` : ' onwards'}` : ''

export function TagsPage() {
  const currency = useCurrency()
  const tags = useTags(true)
  const totals = useTagTotals()
  const [adding, setAdding] = useState(false)
  const t0 = today()

  return (
    <div className="page narrow">
      <header className="page-header">
        <a href="#/more" className="back-link mobile-only">
          <ChevronLeft size={20} /> More
        </a>
      </header>
      <PageHeader title="Tags & trips">
        <button className="btn primary icon-label" onClick={() => setAdding(true)}>
          <PlusIcon size={18} /> <span>New</span>
        </button>
      </PageHeader>
      <p className="muted small">Group spending across categories, e.g. a trip, a wedding or a home project.</p>
      {tags && tags.length === 0 ? (
        <Empty icon={TagsIcon} title="No tags yet">
          <button className="btn small primary" onClick={() => setAdding(true)}>
            Create a tag
          </button>
        </Empty>
      ) : (
        <section className="card flush">
          <ul className="menu">
            {(tags ?? []).map((t) => {
              const live = t.autoApply && (!t.startDate || t.startDate <= t0) && (!t.endDate || t0 <= t.endDate)
              const tot = totals?.get(t.id)
              return (
                <li key={t.id}>
                  <a href={`#/tags/${t.id}`}>
                    <IconTile icon={t.icon} color={t.color} size="md" />
                    <span className="account-row-main">
                      <span className="account-row-name">
                        {t.name} {live && <span className="pill">Active</span>}
                      </span>
                      <span className="muted small">{[dateSpan(t), `${tot?.count ?? 0} ${tot?.count === 1 ? 'entry' : 'entries'}`].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="account-balance">
                      <strong>{formatMoney(tot?.spent ?? 0, currency, { hideZeroDecimals: true })}</strong>
                    </span>
                    <ChevronRight size={18} />
                  </a>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {adding && <TagSheet onClose={() => setAdding(false)} />}
    </div>
  )
}

export function TagDetailPage({ id }: { id: string }) {
  const currency = useCurrency()
  const tag = useLiveQuery(() => db.tags.get(id), [id])
  const txs = useLiveQuery(
    async () =>
      (await db.transactions.where('tagIds').equals(id).toArray())
        .filter(alive)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
    [id],
  )
  const cats = useCategoryMap()
  const accounts = useAccountMap()
  const people = usePersonMap()
  const [editing, setEditing] = useState(false)

  const { spent, income, byCat } = useMemo(() => {
    let spent = 0
    let income = 0
    const byCat = new Map<string, number>()
    for (const t of txs ?? []) {
      if (t.type === 'expense') {
        spent += t.amount
        byCat.set(t.categoryId, (byCat.get(t.categoryId) ?? 0) + t.amount)
      } else income += t.amount
    }
    return { spent, income, byCat: [...byCat.entries()].sort((a, b) => b[1] - a[1]) }
  }, [txs])

  if (tag === undefined) return null
  if (!tag || tag.deletedAt)
    return (
      <div className="page">
        <Empty icon={TagsIcon} title="Tag not found">
          <a className="btn small" href="#/tags">Back to tags</a>
        </Empty>
      </div>
    )

  return (
    <div className="page narrow">
      <header className="page-header">
        <a href="#/tags" className="back-link">
          <ChevronLeft size={20} /> Tags
        </a>
        <button className="icon-btn" onClick={() => setEditing(true)} aria-label="Edit tag">
          <EditIcon />
        </button>
      </header>
      <section className="card person-hero">
        <IconTile icon={tag.icon} color={tag.color} size="lg" />
        <h1>{tag.name}</h1>
        {dateSpan(tag) && <span className="muted">{dateSpan(tag)}</span>}
        <strong className="big-number">{formatMoney(spent, currency)}</strong>
        <span className="muted small">
          spent across {txs?.length ?? 0} {txs?.length === 1 ? 'entry' : 'entries'}{income > 0 ? ` · ${formatMoney(income, currency)} received` : ''}
        </span>
      </section>
      {byCat.length > 0 && (
        <section className="card">
          <h2 className="card-title">By category</h2>
          <ul className="top-cats">
            {byCat.map(([cid, v]) => {
              const c = cats.get(cid)
              return (
                <li key={cid}>
                  <div className="top-cat-row">
                    <IconTile icon={c?.icon ?? 'tag'} color={c?.color ?? '#888'} size="sm" />
                    <span className="top-cat-main">
                      <span className="budget-top">
                        <span>{c?.name}</span>
                        <strong>{formatMoney(v, currency, { hideZeroDecimals: true })}</strong>
                      </span>
                      <span className="top-cat-bar">
                        <span style={{ width: `${(v / byCat[0][1]) * 100}%`, background: c?.color }} />
                      </span>
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}
      <section className="card flush">
        <h2 className="card-title pad">Entries</h2>
        {(txs ?? []).length === 0 ? (
          <p className="muted small pad">No entries tagged yet. Pick this tag when adding an expense.</p>
        ) : (
          <div className="tx-list">
            {(txs ?? []).map((t) => (
              <TxRow
                key={t.id}
                tx={t}
                category={cats.get(t.categoryId)}
                account={t.accountId ? accounts.get(t.accountId) : undefined}
                person={t.personId ? people.get(t.personId) : undefined}
                currency={currency}
                showDate={formatDate(t.date)}
              />
            ))}
          </div>
        )}
      </section>
      {editing && <TagSheet tag={tag} onClose={() => setEditing(false)} />}
    </div>
  )
}
