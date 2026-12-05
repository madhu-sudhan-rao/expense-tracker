import { useState } from 'react'
import { Building2, CreditCard, Wallet } from 'lucide-react'
import { useAccounts, useBalances, useCurrency } from '../lib/hooks'
import { formatMoney } from '../lib/money'
import { daysBetween, formatDate, nextDayOfMonth, today } from '../lib/dates'
import { openTxForm } from '../components/TxSheet'
import { ArrowRightLeft } from 'lucide-react'
import type { Account, AccountKind } from '../lib/types'
import { AccountLogo, accountSubtitle, NetworkMark } from '../components/brand'
import { AccountSheet } from '../components/AccountSheet'
import { ChevronLeft, ChevronRight } from '../components/Icons'

const GROUPS: { kind: AccountKind; title: string }[] = [
  { kind: 'bank', title: 'Bank accounts' },
  { kind: 'card', title: 'Credit cards' },
  { kind: 'wallet', title: 'Wallets' },
  { kind: 'cash', title: 'Cash' },
]

export function cardDue(a: Account, owed: number) {
  if (a.kind !== 'card' || !a.dueDay || owed <= 0) return null
  const date = nextDayOfMonth(a.dueDay)
  return { date, days: daysBetween(today(), date) }
}

export function AccountRow({ a, onClick, balance }: { a: Account; onClick: () => void; balance?: number }) {
  const currency = useCurrency()
  const owed = a.kind === 'card' && balance !== undefined ? -balance : 0
  const due = cardDue(a, owed)
  return (
    <li>
      <button onClick={onClick} className={a.archived ? 'dim' : ''}>
        <AccountLogo account={a} size="md" />
        <span className="account-row-main">
          <span className="account-row-name">
            {a.name}
            {a.last4 && <span className="muted"> ••{a.last4}</span>}
          </span>
          <span className="muted small">{accountSubtitle(a)}</span>
        </span>
        {balance !== undefined && (
          <span className="account-balance">
            {a.kind === 'card' ? (
              <>
                <strong className={owed > 0 ? 'expense' : ''}>{formatMoney(Math.max(0, owed), currency)}</strong>
                <small className="muted">
                  {owed < 0 ? `${formatMoney(-owed, currency)} credit` : due ? `due ${formatDate(due.date)}` : 'owed'}
                  {a.creditLimit ? ` · limit ${formatMoney(a.creditLimit, currency, { compact: true })}` : ''}
                </small>
              </>
            ) : (
              <strong className={balance < 0 ? 'expense' : ''}>{formatMoney(balance, currency)}</strong>
            )}
          </span>
        )}
        {a.kind === 'card' && balance === undefined && <NetworkMark network={a.network} />}
        <ChevronRight size={18} />
      </button>
    </li>
  )
}

export function AddAccountButtons({ onAdd }: { onAdd: (k: 'bank' | 'card' | 'wallet') => void }) {
  return (
    <div className="add-account-grid">
      <button className="btn" onClick={() => onAdd('bank')}>
        <Building2 size={18} /> Bank account
      </button>
      <button className="btn" onClick={() => onAdd('card')}>
        <CreditCard size={18} /> Credit card
      </button>
      <button className="btn" onClick={() => onAdd('wallet')}>
        <Wallet size={18} /> Wallet
      </button>
    </div>
  )
}

export function AccountsList({ showArchived, showBalances = false }: { showArchived: boolean; showBalances?: boolean }) {
  const accounts = useAccounts(true)
  const balances = useBalances()
  const currency = useCurrency()
  const [editing, setEditing] = useState<Account | null>(null)
  const [adding, setAdding] = useState<'bank' | 'card' | 'wallet' | null>(null)
  const active = (accounts ?? []).filter((a) => !a.archived)
  const archived = (accounts ?? []).filter((a) => a.archived)
  const assets = active.filter((a) => a.kind !== 'card').reduce((s, a) => s + (balances?.get(a.id) ?? 0), 0)
  const owed = active.filter((a) => a.kind === 'card').reduce((s, a) => s + Math.max(0, -(balances?.get(a.id) ?? 0)), 0)

  return (
    <>
      {showBalances && (
        <section className="card balance-summary">
          <div>
            <span className="muted small">Money you have</span>
            <strong>{formatMoney(assets, currency)}</strong>
          </div>
          <div>
            <span className="muted small">Card dues</span>
            <strong className={owed > 0 ? 'expense' : ''}>{formatMoney(owed, currency)}</strong>
          </div>
          <div>
            <span className="muted small">Net</span>
            <strong>{formatMoney(assets - owed, currency)}</strong>
          </div>
          <button className="btn small" onClick={() => openTxForm({ mode: 'transfer' })}>
            <ArrowRightLeft size={16} /> Transfer / pay card bill
          </button>
        </section>
      )}
      {GROUPS.map(({ kind, title }) => {
        const list = active.filter((a) => a.kind === kind)
        if (list.length === 0) return null
        return (
          <section key={kind} className="account-group">
            <h2 className="section-label">{title}</h2>
            <div className="card flush">
              <ul className="menu account-menu">
                {list.map((a) => (
                  <AccountRow key={a.id} a={a} onClick={() => setEditing(a)} balance={showBalances ? balances?.get(a.id) : undefined} />
                ))}
              </ul>
            </div>
          </section>
        )
      })}

      <h2 className="section-label">Add</h2>
      <AddAccountButtons onAdd={setAdding} />

      {showArchived && archived.length > 0 && (
        <section className="account-group">
          <h2 className="section-label">Removed</h2>
          <div className="card flush">
            <ul className="menu account-menu">
              {archived.map((a) => (
                <AccountRow key={a.id} a={a} onClick={() => setEditing(a)} />
              ))}
            </ul>
          </div>
          <p className="muted small pad">Removed accounts still show on past entries. Open one to restore it.</p>
        </section>
      )}

      {editing && <AccountSheet account={editing} onClose={() => setEditing(null)} />}
      {adding && <AccountSheet initialKind={adding} onClose={() => setAdding(null)} />}
    </>
  )
}

export function AccountsPage() {
  return (
    <div className="page narrow">
      <header className="page-header">
        <a href="#/more" className="back-link mobile-only">
          <ChevronLeft size={20} /> More
        </a>
      </header>
      <h1 className="page-title">Accounts & cards</h1>
      <p className="muted small">Balances update from your entries. Open an account to correct its balance.</p>
      <AccountsList showArchived showBalances />
    </div>
  )
}
