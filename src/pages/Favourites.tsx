import { useLiveQuery } from 'dexie-react-hooks'
import { Star } from 'lucide-react'
import { alive, db } from '../lib/db'
import { useAccountMap, useCategoryMap, useCurrency } from '../lib/hooks'
import { formatMoney } from '../lib/money'
import { deleteFavorite } from '../lib/ops'
import { today } from '../lib/dates'
import type { Favorite } from '../lib/types'
import { Empty } from '../components/ui'
import { IconTile } from '../components/brand'
import { openTxForm } from '../components/TxSheet'
import { ChevronLeft, TrashIcon } from '../components/Icons'
import { toast } from '../components/Toast'

export function FavouritesPage() {
  const currency = useCurrency()
  const cats = useCategoryMap()
  const accounts = useAccountMap()
  const favs = useLiveQuery(async () => ((await db.favorites.toArray()).filter(alive) as Favorite[]).sort((a, b) => a.order - b.order), [])

  return (
    <div className="page narrow">
      <header className="page-header">
        <a href="#/more" className="back-link">
          <ChevronLeft size={20} /> More
        </a>
      </header>
      <h1 className="page-title">Quick-add favourites</h1>
      <p className="muted small">
        Tap the star in the add form to save an entry here. Favourites appear as one-tap chips on Home and at the top of the add form,
        along with suggestions from entries you repeat often.
      </p>
      {favs && favs.length === 0 ? (
        <Empty icon={Star} title="No favourites yet">
          <p>Fill in an expense you add often, then tap the star at the top of the form.</p>
        </Empty>
      ) : (
        <section className="card flush">
          <ul className="menu">
            {(favs ?? []).map((f) => {
              const c = cats.get(f.categoryId)
              const a = f.accountId ? accounts.get(f.accountId) : undefined
              return (
                <li key={f.id} className="fav-row">
                  <button onClick={() => openTxForm({ prefill: { ...f, date: today() } })}>
                    <IconTile icon={c?.icon ?? 'tag'} color={c?.color ?? '#888'} size="sm" />
                    <span className="account-row-main">
                      <span className="account-row-name">{f.title || c?.name}</span>
                      <span className="muted small">{[c?.name, a?.name].filter(Boolean).join(' · ')}</span>
                    </span>
                    <strong className={f.type}>{formatMoney(f.amount, currency)}</strong>
                  </button>
                  <button
                    className="icon-btn danger"
                    aria-label="Remove favourite"
                    onClick={() => deleteFavorite(f.id).then(() => toast('Removed from quick add'))}
                  >
                    <TrashIcon size={18} />
                  </button>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
