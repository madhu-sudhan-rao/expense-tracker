import { ArrowRightLeft, Paperclip } from 'lucide-react'
import { formatMoney } from '../lib/money'
import type { Account, Category, Person, Tag, Transaction, Transfer } from '../lib/types'
import { openTxForm } from './TxSheet'
import { RepeatIcon } from './Icons'
import { AccountLogo, IconTile, viaLabel } from './brand'

export function TxRow({
  tx,
  category,
  account,
  currency,
  showDate,
  person,
  tags,
  hasPhoto,
}: {
  tx: Transaction
  category?: Category
  account?: Account
  currency: string
  showDate?: string
  person?: Person
  tags?: Tag[]
  hasPhoto?: boolean
}) {
  const source = [account?.name, viaLabel(tx.via)].filter(Boolean).join(' · ')
  const name = tx.title?.trim()
  const debtLabel = tx.debt && person ? `${category?.name} · ${person.name}` : null
  const sub = [showDate, debtLabel ?? (name ? category?.name : null), source, tx.note].filter(Boolean).join(' · ')
  return (
    <button className="tx-row" onClick={() => openTxForm({ tx })}>
      <IconTile icon={category?.icon ?? 'tag'} color={category?.color ?? '#888'} size="md" />
      <span className="tx-main">
        <span className="tx-title">
          <span className="tx-title-text">{name || (tx.debt && person ? person.name : category?.name) || 'Unknown'}</span>
          {tx.recurringId && <RepeatIcon size={13} className="tx-badge" aria-label="Recurring" />}
          {hasPhoto && <Paperclip size={13} className="tx-badge" aria-label="Has photo" />}
        </span>
        {sub && <span className="tx-sub">{sub}</span>}
        {tags && tags.length > 0 && (
          <span className="tx-tags">
            {tags.map((t) => (
              <span key={t.id} className="tx-tag" style={{ ['--c' as string]: t.color }}>
                {t.name}
              </span>
            ))}
          </span>
        )}
      </span>
      <span className="tx-right">
        <span className={`tx-amount ${tx.type}`}>
          {formatMoney(tx.type === 'expense' ? -tx.amount : tx.amount, currency, { sign: true })}
        </span>
        {account && <AccountLogo account={account} size="xs" />}
      </span>
    </button>
  )
}

export function TransferRow({
  t,
  from,
  to,
  currency,
  showDate,
}: {
  t: Transfer
  from?: Account
  to?: Account
  currency: string
  showDate?: string
}) {
  const title = to?.kind === 'card' ? `${to.name} bill payment` : to?.kind === 'cash' && from?.kind !== 'cash' ? 'Cash withdrawal' : 'Transfer'
  const sub = [showDate, `${from?.name ?? '?'} → ${to?.name ?? '?'}`, t.note].filter(Boolean).join(' · ')
  return (
    <button className="tx-row" onClick={() => openTxForm({ transfer: t })}>
      <span className="icon-tile" style={{ width: 40, height: 40, ['--c' as string]: '#64748b' }}>
        <ArrowRightLeft size={20} />
      </span>
      <span className="tx-main">
        <span className="tx-title">
          <span className="tx-title-text">{title}</span>
        </span>
        <span className="tx-sub">{sub}</span>
      </span>
      <span className="tx-right">
        <span className="tx-amount transfer">{formatMoney(t.amount, currency)}</span>
        <span className="transfer-logos">
          {from && <AccountLogo account={from} size="xs" />}
          {to && <AccountLogo account={to} size="xs" />}
        </span>
      </span>
    </button>
  )
}
