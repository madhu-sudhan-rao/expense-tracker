import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { alive, db } from './db'
import { accountMovements, favKey, getSettings, DEFAULT_SETTINGS, personBalance } from './ops'
import { monthRange, type MonthKey } from './dates'
import type { Account, Attachment, Category, Favorite, Goal, GoalEntry, Person, Settings, Tag, Transaction, TxType } from './types'

export function useSettings(): Settings | undefined {
  return useLiveQuery(getSettings, [], undefined)
}

export function useCurrency() {
  return useSettings()?.currency ?? DEFAULT_SETTINGS.currency ?? 'USD'
}

export function useCategories(type?: TxType, includeArchived = false) {
  return useLiveQuery(async () => {
    const all = (await db.categories.toArray()).filter(alive)
    return all
      .filter((c) => (!type || c.type === type) && (includeArchived || !c.archived))
      .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name))
  }, [type, includeArchived])
}

/** All categories (including archived/deleted) keyed by id, for labelling historical transactions. */
export function useCategoryMap() {
  const all = useLiveQuery(() => db.categories.toArray(), [])
  return useMemo(() => new Map<string, Category>((all ?? []).map((c) => [c.id, c])), [all])
}

export function useAccounts(includeArchived = false) {
  return useLiveQuery(async () => {
    const all = (await db.accounts.toArray()).filter(alive)
    const kindOrder = { bank: 0, card: 1, wallet: 2, cash: 3 }
    return all
      .filter((a) => includeArchived || !a.archived)
      .sort((a, b) => kindOrder[a.kind] - kindOrder[b.kind] || a.order - b.order)
  }, [includeArchived])
}

/** All accounts (including archived/deleted) keyed by id, for labelling historical transactions. */
export function useAccountMap() {
  const all = useLiveQuery(() => db.accounts.toArray(), [])
  return useMemo(() => new Map<string, Account>((all ?? []).map((a) => [a.id, a])), [all])
}

export function useTransactionsInRange(from: string, to: string) {
  return useLiveQuery(
    async () =>
      (await db.transactions.where('date').between(from, to, true, true).toArray())
        .filter(alive)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
    [from, to],
  )
}

export function useMonthTransactions(month: MonthKey) {
  const [from, to] = monthRange(month)
  return useTransactionsInRange(from, to)
}

export function useGoals() {
  return useLiveQuery(async () => {
    const [goals, entries] = await Promise.all([db.goals.toArray(), db.goalEntries.toArray()])
    const balances = new Map<string, number>()
    for (const e of entries) {
      if (!alive(e)) continue
      balances.set(e.goalId, (balances.get(e.goalId) ?? 0) + (e.type === 'deposit' ? e.amount : -e.amount))
    }
    return goals
      .filter(alive)
      .map((g) => ({ ...g, balance: balances.get(g.id) ?? 0 }))
      .sort((a, b) => b.createdAt - a.createdAt)
  }, [])
}

export type GoalWithBalance = Goal & { balance: number }

export function useGoalEntries(goalId: string) {
  return useLiveQuery(
    async () =>
      (await db.goalEntries.where('goalId').equals(goalId).toArray())
        .filter(alive)
        .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt) as GoalEntry[],
    [goalId],
  )
}

export function useBudgets() {
  return useLiveQuery(async () => (await db.budgets.toArray()).filter(alive), [])
}

export function useRecurring() {
  return useLiveQuery(async () => (await db.recurring.toArray()).filter(alive), [])
}

// ---------- Tiny hash router ----------

function subscribeHash(cb: () => void) {
  window.addEventListener('hashchange', cb)
  return () => window.removeEventListener('hashchange', cb)
}

export function useRoute() {
  const hash = useSyncExternalStore(subscribeHash, () => location.hash)
  const path = hash.replace(/^#/, '') || '/'
  return path.split('?')[0]
}

export function navigate(path: string) {
  location.hash = path
}

// ---------- Misc ----------

export function useMediaQuery(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const handler = () => setMatches(m.matches)
    m.addEventListener('change', handler)
    return () => m.removeEventListener('change', handler)
  }, [query])
  return matches
}

// ---------- Transfers & balances ----------

export function useTransfersInRange(from: string, to: string) {
  return useLiveQuery(
    async () =>
      (await db.transfers.where('date').between(from, to, true, true).toArray())
        .filter(alive)
        .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt),
    [from, to],
  )
}

/** Current balance per account (asset view: a card's amount owed is negative). */
export function useBalances() {
  return useLiveQuery(async () => {
    const [accounts, txs, transfers] = await Promise.all([
      db.accounts.toArray(),
      db.transactions.where('accountId').above('').toArray(),
      db.transfers.toArray(),
    ])
    const moved = accountMovements(txs, transfers)
    return new Map<string, number>(accounts.map((a) => [a.id, (a.openingBalance ?? 0) + (moved.get(a.id) ?? 0)]))
  }, [])
}

// ---------- People ----------

export type PersonWithBalance = Person & { balance: number; lastDate: string | null }

export function usePeople(includeArchived = false) {
  return useLiveQuery(async () => {
    const [people, txs] = await Promise.all([db.people.toArray(), db.transactions.where('personId').above('').toArray()])
    const byPerson = new Map<string, Transaction[]>()
    for (const t of txs) {
      if (!t.personId || t.deletedAt) continue
      const l = byPerson.get(t.personId) ?? []
      l.push(t)
      byPerson.set(t.personId, l)
    }
    return people
      .filter((p) => alive(p) && (includeArchived || !p.archived))
      .map((p) => {
        const l = byPerson.get(p.id) ?? []
        return {
          ...p,
          balance: personBalance(l),
          lastDate: l.reduce<string | null>((d, t) => (!d || t.date > d ? t.date : d), null),
        }
      })
      .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance) || a.name.localeCompare(b.name))
  }, [includeArchived])
}

export function usePersonMap() {
  const all = useLiveQuery(() => db.people.toArray(), [])
  return useMemo(() => new Map<string, Person>((all ?? []).map((p) => [p.id, p])), [all])
}

// ---------- Tags ----------

export function useTags(includeArchived = false) {
  return useLiveQuery(async () => {
    const all = (await db.tags.toArray()).filter(alive)
    return all
      .filter((t) => includeArchived || !t.archived)
      .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? '') || a.name.localeCompare(b.name))
  }, [includeArchived])
}

export function useTagMap() {
  const all = useLiveQuery(() => db.tags.toArray(), [])
  return useMemo(() => new Map<string, Tag>((all ?? []).filter(alive).map((t) => [t.id, t])), [all])
}

// ---------- Photos ----------

export function useAttachments(transactionId: string | undefined) {
  return useLiveQuery(
    async () =>
      transactionId
        ? ((await db.attachments.where('transactionId').equals(transactionId).toArray()).filter(alive) as Attachment[])
        : [],
    [transactionId],
  )
}

/** Ids of transactions that have at least one photo. */
export function useAttachmentIndex() {
  return useLiveQuery(async () => {
    const set = new Set<string>()
    await db.attachments.each((a) => {
      if (!a.deletedAt) set.add(a.transactionId)
    })
    return set
  }, [])
}

/** An object URL for a blob, revoked when it changes or the component unmounts. */
export function useObjectUrl(blob: Blob | undefined) {
  const url = useMemo(() => (blob ? URL.createObjectURL(blob) : undefined), [blob])
  useEffect(() => () => {
    if (url) URL.revokeObjectURL(url)
  }, [url])
  return url
}

// ---------- Favourites & suggestions ----------

export type QuickItem = Pick<Favorite, 'type' | 'amount' | 'categoryId' | 'accountId' | 'via' | 'title' | 'note'> & {
  id?: string
  pinned: boolean
}

/** Pinned favourites first, then up to 4 suggestions from entries you repeat often (last 90 days). */
export function useQuickItems() {
  return useLiveQuery(async () => {
    const favs = ((await db.favorites.toArray()).filter(alive) as Favorite[]).sort((a, b) => a.order - b.order)
    const since = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10)
    const recent = (await db.transactions.where('date').aboveOrEqual(since).toArray()).filter(
      (t) => alive(t) && !t.goalEntryId && !t.debt && !t.splitId,
    )
    const counts = new Map<string, { n: number; t: Transaction }>()
    for (const t of recent) {
      const k = favKey(t)
      const c = counts.get(k)
      if (c) {
        c.n++
        if (t.date > c.t.date) c.t = t
      } else counts.set(k, { n: 1, t })
    }
    const pinnedKeys = new Set(favs.map(favKey))
    const suggestions = [...counts.entries()]
      .filter(([k, c]) => c.n >= 3 && !pinnedKeys.has(k))
      .sort((a, b) => b[1].n - a[1].n)
      .slice(0, 4)
      .map(([, { t }]) => ({
        type: t.type,
        amount: t.amount,
        categoryId: t.categoryId,
        accountId: t.accountId ?? null,
        via: t.via ?? null,
        title: t.title ?? '',
        note: '',
        pinned: false,
      }))
    return [...favs.map((f) => ({ ...f, pinned: true })), ...suggestions] as QuickItem[]
  }, [])
}
