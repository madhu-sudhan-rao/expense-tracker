import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowDownLeft, ArrowUpRight, HandCoins, Users } from 'lucide-react'
import { alive, db } from '../lib/db'
import { useAccountMap, useCategoryMap, useCurrency, usePeople, useTagMap } from '../lib/hooks'
import { formatDate } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { debtTx, personBalance } from '../lib/ops'
import type { DebtKind, Person } from '../lib/types'
import { Empty, PageHeader, Segmented } from '../components/ui'
import { PersonAvatar, PersonSheet } from '../components/pickers'
import { TxRow } from '../components/TxRow'
import { openTxForm } from '../components/TxSheet'
import { ChevronLeft, ChevronRight, EditIcon, PlusIcon } from '../components/Icons'

function openDebt(kind: DebtKind, personId: string, amount?: number) {
  openTxForm({ prefill: { ...debtTx(kind, personId), amount } })
}

export function PeoplePage() {
  const currency = useCurrency()
  const [showArchived, setShowArchived] = useState<'active' | 'all'>('active')
  const people = usePeople(showArchived === 'all')
  const [adding, setAdding] = useState(false)
  const owedToMe = (people ?? []).filter((p) => p.balance > 0).reduce((s, p) => s + p.balance, 0)
  const iOwe = (people ?? []).filter((p) => p.balance < 0).reduce((s, p) => s - p.balance, 0)

  return (
    <div className="page narrow">
      <header className="page-header">
        <a href="#/more" className="back-link mobile-only">
          <ChevronLeft size={20} /> More
        </a>
      </header>
      <PageHeader title="People">
        <button className="btn primary icon-label" onClick={() => setAdding(true)}>
          <PlusIcon size={18} /> <span>Add person</span>
        </button>
      </PageHeader>
      <p className="muted small">Money you lend or borrow, and bills you split. Lending counts as an expense; getting it back counts as income.</p>

      <section className="summary two">
        <div className="summary-card income">
          <span className="summary-label">
            <ArrowDownLeft size={16} /> Owed to you
          </span>
          <strong>{formatMoney(owedToMe, currency)}</strong>
        </div>
        <div className="summary-card expense">
          <span className="summary-label">
            <ArrowUpRight size={16} /> You owe
          </span>
          <strong>{formatMoney(iOwe, currency)}</strong>
        </div>
      </section>

      {people && people.length === 0 ? (
        <Empty icon={Users} title="No people yet">
          <p>Add a friend to track money you lend, borrow, or split with them.</p>
          <button className="btn small primary" onClick={() => setAdding(true)}>
            Add person
          </button>
        </Empty>
      ) : (
        <section className="card flush">
          <ul className="menu">
            {(people ?? []).map((p) => (
              <li key={p.id}>
                <a href={`#/people/${p.id}`} className={p.archived ? 'dim' : ''}>
                  <PersonAvatar person={p} size={36} />
                  <span className="account-row-main">
                    <span className="account-row-name">{p.name}</span>
                    <span className="muted small">{p.lastDate ? `Last: ${formatDate(p.lastDate)}` : 'No entries yet'}</span>
                  </span>
                  <span className="account-balance">
                    <strong className={p.balance > 0 ? 'income' : p.balance < 0 ? 'expense' : 'muted'}>
                      {p.balance === 0 ? 'Settled' : formatMoney(Math.abs(p.balance), currency)}
                    </strong>
                    {p.balance !== 0 && <small className="muted">{p.balance > 0 ? 'owes you' : 'you owe'}</small>}
                  </span>
                  <ChevronRight size={18} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
      <Segmented
        value={showArchived}
        onChange={setShowArchived}
        options={[
          { value: 'active', label: 'Active' },
          { value: 'all', label: 'Include archived' },
        ]}
      />
      {adding && <PersonSheet onClose={() => setAdding(false)} onSaved={(id) => (location.hash = `/people/${id}`)} />}
    </div>
  )
}

export function PersonDetailPage({ id }: { id: string }) {
  const currency = useCurrency()
  const person = useLiveQuery(() => db.people.get(id), [id])
  const txs = useLiveQuery(
    async () =>
      (await db.transactions.where('personId').equals(id).toArray())
        .filter(alive)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
    [id],
  )
  const cats = useCategoryMap()
  const accounts = useAccountMap()
  const tags = useTagMap()
  const [editing, setEditing] = useState<Person | null>(null)

  if (person === undefined) return null
  if (!person || person.deletedAt)
    return (
      <div className="page">
        <Empty icon={Users} title="Person not found">
          <a className="btn small" href="#/people">Back to people</a>
        </Empty>
      </div>
    )

  const balance = personBalance(txs ?? [])
  return (
    <div className="page narrow">
      <header className="page-header">
        <a href="#/people" className="back-link">
          <ChevronLeft size={20} /> People
        </a>
        <button className="icon-btn" onClick={() => setEditing(person)} aria-label="Edit person">
          <EditIcon />
        </button>
      </header>
      <section className="card person-hero">
        <PersonAvatar person={person} size={56} />
        <h1>{person.name}</h1>
        <strong className={`big-number ${balance > 0 ? 'income' : balance < 0 ? 'expense' : ''}`}>
          {balance === 0 ? 'All settled' : formatMoney(Math.abs(balance), currency)}
        </strong>
        {balance !== 0 && <span className="muted">{balance > 0 ? `${person.name} owes you` : `You owe ${person.name}`}</span>}
        {balance !== 0 && (
          <button
            className="btn primary"
            onClick={() => openDebt(balance > 0 ? 'got_back' : 'paid_back', person.id, Math.abs(balance))}
          >
            <HandCoins size={18} /> Settle up
          </button>
        )}
        <div className="debt-actions">
          <button className="btn small" onClick={() => openDebt('lent', person.id)}>
            <ArrowUpRight size={16} /> I lent
          </button>
          <button className="btn small" onClick={() => openDebt('borrowed', person.id)}>
            <ArrowDownLeft size={16} /> I borrowed
          </button>
          <button className="btn small" onClick={() => openDebt('got_back', person.id)}>
            Got back
          </button>
          <button className="btn small" onClick={() => openDebt('paid_back', person.id)}>
            Paid back
          </button>
        </div>
      </section>

      <section className="card flush">
        <h2 className="card-title pad">History</h2>
        {(txs ?? []).length === 0 ? (
          <p className="muted small pad">Nothing yet.</p>
        ) : (
          <div className="tx-list">
            {(txs ?? []).map((t) => (
              <TxRow
                key={t.id}
                tx={t}
                category={cats.get(t.categoryId)}
                account={t.accountId ? accounts.get(t.accountId) : undefined}
                tags={(t.tagIds ?? []).map((x) => tags.get(x)!).filter(Boolean)}
                currency={currency}
                showDate={formatDate(t.date)}
              />
            ))}
          </div>
        )}
      </section>
      {editing && <PersonSheet person={editing} onClose={() => setEditing(null)} />}
    </div>
  )
}
