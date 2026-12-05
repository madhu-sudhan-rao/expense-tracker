import { alive, db, stamp } from './db'
import { occurrenceDate, today } from './dates'
import {
  SAVINGS_CATEGORY_ID,
  SAVINGS_WITHDRAWAL_CATEGORY_ID,
  type Budget,
  type Category,
  type Goal,
  type GoalEntry,
  type GoalEntryType,
  type Account,
  type Recurring,
  type Settings,
  type Transaction,
  type Transfer,
  type Person,
  type Tag,
  type Favorite,
  type DebtKind,
  type PayVia,
  DEBT_CATEGORY,
} from './types'

const now = () => Date.now()

// ---------- Settings ----------

export const DEFAULT_SETTINGS: Settings = {
  currency: null,
  theme: 'system',
  lastBackupAt: null,
  onboarded: false,
  monthStartDay: 1,
}

export async function setSetting<K extends keyof Settings>(key: K, value: Settings[K]) {
  await db.meta.put({ key, value })
}

export async function getSettings(): Promise<Settings> {
  const rows = await db.meta.toArray()
  const s: Record<string, unknown> = { ...DEFAULT_SETTINGS }
  for (const r of rows) s[r.key] = r.value
  return s as unknown as Settings
}

// ---------- Transactions ----------

export type TxInput = Pick<Transaction, 'type' | 'amount' | 'categoryId' | 'date'> &
  Partial<Pick<Transaction, 'accountId' | 'via' | 'title' | 'note' | 'recurringId' | 'personId' | 'debt' | 'splitId' | 'tagIds'>>

export async function addTransaction(input: TxInput) {
  const tx = stamp({ accountId: null, via: null, title: '', note: '', goalEntryId: null, recurringId: null, personId: null, debt: null, splitId: null, tagIds: [], ...input }) as Transaction
  await db.transactions.add(tx)
  return tx.id
}

export async function updateTransaction(id: string, changes: Partial<TxInput>) {
  await db.transaction('rw', db.transactions, db.goalEntries, async () => {
    const tx = await db.transactions.get(id)
    if (!tx) return
    await db.transactions.update(id, { ...changes, updatedAt: now() })
    // Keep a linked goal entry in sync (amount/date/note only; category stays locked).
    if (tx.goalEntryId) {
      const sync: Partial<GoalEntry> = { updatedAt: now() }
      if (changes.amount !== undefined) sync.amount = changes.amount
      if (changes.date !== undefined) sync.date = changes.date
      // Don't copy the auto-generated "To goal: …" label into the goal's own history note.
      if (changes.note !== undefined) sync.note = /^(To|From) goal: /.test(changes.note) ? '' : changes.note
      await db.goalEntries.update(tx.goalEntryId, sync)
    }
  })
}

/** Soft-deletes a transaction (and its linked goal entry). Returns an undo function. */
export async function deleteTransaction(id: string) {
  const t = now()
  let entryId: string | null = null
  await db.transaction('rw', db.transactions, db.goalEntries, async () => {
    const tx = await db.transactions.get(id)
    if (!tx) return
    entryId = tx.goalEntryId ?? null
    await db.transactions.update(id, { deletedAt: t, updatedAt: t })
    if (entryId) await db.goalEntries.update(entryId, { deletedAt: t, updatedAt: t })
  })
  return async () => {
    await db.transaction('rw', db.transactions, db.goalEntries, async () => {
      await db.transactions.update(id, { deletedAt: null, updatedAt: now() })
      if (entryId) await db.goalEntries.update(entryId, { deletedAt: null, updatedAt: now() })
    })
  }
}

// ---------- Goals ----------

export type GoalInput = Pick<Goal, 'name' | 'targetAmount' | 'savingIn' | 'deadline' | 'icon' | 'color'>

export async function createGoal(input: GoalInput) {
  const goal = stamp({ ...input, status: 'active' }) as Goal
  await db.goals.add(goal)
  return goal.id
}

export async function updateGoal(id: string, changes: Partial<Goal>) {
  await db.transaction('rw', db.goals, db.goalEntries, db.transactions, async () => {
    const prev = await db.goals.get(id)
    await db.goals.update(id, { ...changes, updatedAt: now() })
    // Linked transactions are named after the goal; keep them in step on rename.
    if (prev && changes.name && changes.name !== prev.name) {
      const entries = await db.goalEntries.where('goalId').equals(id).toArray()
      for (const e of entries) {
        const tx = await db.transactions.get(e.transactionId)
        if (tx && tx.title === prev.name) await db.transactions.update(tx.id, { title: changes.name, updatedAt: now() })
      }
    }
  })
}

/** Deletes a goal, its history, and the linked transactions. */
export async function deleteGoal(id: string) {
  const t = now()
  await db.transaction('rw', db.goals, db.goalEntries, db.transactions, async () => {
    const entries = await db.goalEntries.where('goalId').equals(id).toArray()
    for (const e of entries) {
      await db.goalEntries.update(e.id, { deletedAt: t, updatedAt: t })
      await db.transactions.update(e.transactionId, { deletedAt: t, updatedAt: t })
    }
    await db.goals.update(id, { deletedAt: t, updatedAt: t })
  })
}

export function goalBalance(entries: GoalEntry[]) {
  return entries.filter(alive).reduce((sum, e) => sum + (e.type === 'deposit' ? e.amount : -e.amount), 0)
}

export interface GoalEntryInput {
  type: GoalEntryType
  amount: number
  date: string
  note?: string
  accountId?: string | null
  via?: Transaction['via']
}

/**
 * Adds money to / takes money from a goal. Deposits are recorded as an expense in "Savings";
 * withdrawals as income in "Savings withdrawal". Both sides are linked.
 */
export async function addGoalEntry(goalId: string, input: GoalEntryInput) {
  await db.transaction('rw', db.goals, db.goalEntries, db.transactions, async () => {
    const goal = await db.goals.get(goalId)
    if (!goal) throw new Error('Goal not found')
    const entry = stamp({
      goalId,
      type: input.type,
      amount: input.amount,
      date: input.date,
      note: input.note ?? '',
      transactionId: '',
    }) as GoalEntry
    const tx = stamp({
      type: input.type === 'deposit' ? 'expense' : 'income',
      amount: input.amount,
      categoryId: input.type === 'deposit' ? SAVINGS_CATEGORY_ID : SAVINGS_WITHDRAWAL_CATEGORY_ID,
      date: input.date,
      title: goal.name,
      note: input.note ?? '',
      accountId: input.accountId ?? null,
      via: input.via ?? null,
      goalEntryId: entry.id,
      recurringId: null,
    }) as Transaction
    entry.transactionId = tx.id
    await db.goalEntries.add(entry)
    await db.transactions.add(tx)
  })
}

export async function updateGoalEntry(id: string, changes: Partial<GoalEntryInput>) {
  await db.transaction('rw', db.goalEntries, db.transactions, async () => {
    const entry = await db.goalEntries.get(id)
    if (!entry) return
    const { accountId, via, ...entryChanges } = changes
    await db.goalEntries.update(id, { ...entryChanges, updatedAt: now() })
    const txChanges: Partial<Transaction> = { updatedAt: now() }
    if (changes.amount !== undefined) txChanges.amount = changes.amount
    if (changes.date !== undefined) txChanges.date = changes.date
    if (changes.note !== undefined) txChanges.note = changes.note
    if (accountId !== undefined) txChanges.accountId = accountId
    if (via !== undefined) txChanges.via = via
    await db.transactions.update(entry.transactionId, txChanges)
  })
}

export async function deleteGoalEntry(id: string) {
  const entry = await db.goalEntries.get(id)
  if (!entry) return async () => {}
  return deleteTransaction(entry.transactionId)
}

// ---------- Categories & payment methods ----------

export async function saveCategory(c: Partial<Category> & Pick<Category, 'name' | 'type' | 'icon' | 'color'>) {
  if (c.id) {
    await db.categories.update(c.id, { ...c, updatedAt: now() })
    return c.id
  }
  const count = await db.categories.where('type').equals(c.type).count()
  const cat = stamp({ ...c, order: count, archived: false }) as Category
  await db.categories.add(cat)
  return cat.id
}

export type AccountInput = Omit<Account, keyof import('./types').SyncFields | 'order'> & { id?: string }

export async function saveAccount(a: AccountInput) {
  if (a.id) {
    await db.accounts.update(a.id, { ...a, updatedAt: now() })
    return a.id
  }
  const count = await db.accounts.count()
  const acc = stamp({ ...a, order: count, archived: false }) as Account
  await db.accounts.add(acc)
  return acc.id
}

/** "Removing" an account archives it so past transactions keep their label and logo. */
export async function setAccountArchived(id: string, archived: boolean) {
  await db.accounts.update(id, { archived, updatedAt: now() })
}

// ---------- Budgets ----------

export async function setBudget(categoryId: string, monthlyLimit: number | null) {
  const existing = (await db.budgets.where('categoryId').equals(categoryId).toArray()).filter(alive)
  const t = now()
  if (monthlyLimit === null || monthlyLimit <= 0) {
    for (const b of existing) await db.budgets.update(b.id, { deletedAt: t, updatedAt: t })
    return
  }
  if (existing[0]) await db.budgets.update(existing[0].id, { monthlyLimit, updatedAt: t })
  else await db.budgets.add(stamp({ categoryId, monthlyLimit }) as Budget)
}

// ---------- Recurring ----------

export type RecurringInput = Omit<Recurring, keyof import('./types').SyncFields | 'count'>

export async function saveRecurring(input: RecurringInput, id?: string) {
  if (id) {
    const prev = await db.recurring.get(id)
    // If the schedule changed, restart counting from the first occurrence that is still upcoming.
    const scheduleChanged =
      prev &&
      (prev.startDate !== input.startDate || prev.frequency !== input.frequency || prev.interval !== input.interval)
    let count = prev?.count ?? 0
    // Resuming a paused rule (or changing its schedule) skips occurrences that are already in the past.
    if (scheduleChanged || (prev?.paused && !input.paused)) {
      count = 0
      const t = today()
      while (occurrenceDate(input.startDate, input.frequency, input.interval, count) < t) count++
    }
    await db.recurring.update(id, { ...input, count, updatedAt: now() })
    return id
  }
  const r = stamp({ ...input, count: 0 }) as Recurring
  await db.recurring.add(r)
  return r.id
}

export async function deleteRecurring(id: string) {
  await db.recurring.update(id, { deletedAt: now(), updatedAt: now() })
}

export function nextDue(r: Recurring): string | null {
  const d = occurrenceDate(r.startDate, r.frequency, r.interval, r.count)
  if (r.endDate && d > r.endDate) return null
  return d
}

/** Creates any auto-mode transactions that have come due (including ones missed while the app was closed). */
export async function processRecurring() {
  const t = today()
  let created = 0
  await db.transaction('rw', db.recurring, db.transactions, async () => {
    const rules = (await db.recurring.toArray()).filter((r) => alive(r) && r.mode === 'auto' && !r.paused)
    for (const r of rules) {
      let count = r.count
      let guard = 0
      for (;;) {
        const d = occurrenceDate(r.startDate, r.frequency, r.interval, count)
        if (d > t || (r.endDate && d > r.endDate) || guard++ > 1000) break
        await db.transactions.add(
          stamp({
            type: r.type,
            amount: r.amount,
            categoryId: r.categoryId,
            accountId: r.accountId ?? null,
            via: r.via ?? null,
            title: r.title ?? '',
            note: r.note ?? '',
            date: d,
            goalEntryId: null,
            recurringId: r.id,
          }) as Transaction,
        )
        count++
        created++
      }
      if (count !== r.count) await db.recurring.update(r.id, { count, updatedAt: now() })
    }
  })
  return created
}

/** For remind-mode rules: record the due occurrence as a transaction. */
export async function confirmDue(r: Recurring) {
  const d = nextDue(r)
  if (!d) return
  await db.transaction('rw', db.recurring, db.transactions, async () => {
    await addTransaction({
      type: r.type,
      amount: r.amount,
      categoryId: r.categoryId,
      accountId: r.accountId ?? null,
      via: r.via ?? null,
      title: r.title ?? '',
      note: r.note ?? '',
      date: d,
      recurringId: r.id,
    })
    await db.recurring.update(r.id, { count: r.count + 1, updatedAt: now() })
  })
}

export async function skipDue(r: Recurring) {
  await db.recurring.update(r.id, { count: r.count + 1, updatedAt: now() })
}

// ---------- Transfers ----------

export type TransferInput = Pick<Transfer, 'fromAccountId' | 'toAccountId' | 'amount' | 'date' | 'note'>

export async function saveTransfer(input: TransferInput, id?: string) {
  if (id) {
    await db.transfers.update(id, { ...input, updatedAt: now() })
    return id
  }
  const t = stamp(input) as Transfer
  await db.transfers.add(t)
  return t.id
}

export async function deleteTransfer(id: string) {
  const t = now()
  await db.transfers.update(id, { deletedAt: t, updatedAt: t })
  return async () => {
    await db.transfers.update(id, { deletedAt: null, updatedAt: now() })
  }
}

// ---------- Balances ----------

/** Net movement per account from all live transactions and transfers (asset view: cards go negative). */
export function accountMovements(txs: Transaction[], transfers: Transfer[]) {
  const m = new Map<string, number>()
  const add = (id: string | null | undefined, v: number) => {
    if (id) m.set(id, (m.get(id) ?? 0) + v)
  }
  for (const t of txs) if (!t.deletedAt) add(t.accountId, t.type === 'income' ? t.amount : -t.amount)
  for (const t of transfers) {
    if (t.deletedAt) continue
    add(t.fromAccountId, -t.amount)
    add(t.toAccountId, t.amount)
  }
  return m
}

/** Set an account's current balance; the opening balance is worked out from its history. */
export async function setCurrentBalance(accountId: string, balance: number) {
  const [txs, transfers] = await Promise.all([
    db.transactions.where('accountId').equals(accountId).toArray(),
    db.transfers.toArray(),
  ])
  const moved = accountMovements(txs, transfers.filter((t) => t.fromAccountId === accountId || t.toAccountId === accountId)).get(accountId) ?? 0
  await db.accounts.update(accountId, { openingBalance: balance - moved, updatedAt: now() })
}

// ---------- People (lend / borrow) ----------

export async function savePerson(p: Pick<Person, 'name' | 'color'> & { id?: string; archived?: boolean }) {
  if (p.id) {
    await db.people.update(p.id, { ...p, updatedAt: now() })
    return p.id
  }
  const person = stamp({ ...p, archived: false }) as Person
  await db.people.add(person)
  return person.id
}

/** Positive: they owe you. Negative: you owe them. */
export function personBalance(txs: Transaction[]) {
  let b = 0
  for (const t of txs) {
    if (t.deletedAt || !t.debt) continue
    if (t.debt === 'lent' || t.debt === 'paid_back') b += t.amount
    else b -= t.amount
  }
  return b
}

export function debtTx(kind: DebtKind, personId: string) {
  const c = DEBT_CATEGORY[kind]
  return { type: c.type, categoryId: c.id, personId, debt: kind }
}

export interface SplitInput {
  total: number
  /** null = you paid. */
  paidBy: string | null
  /** Shares by person id; 'me' for your own share. */
  shares: Record<string, number>
  categoryId: string
  date: string
  title: string
  note: string
  accountId: string | null
  via: PayVia | null
  tagIds: string[]
}

/**
 * Split a bill. Your share is an expense in the chosen category.
 * If you paid, everyone else's share is money you lent them.
 * If someone else paid, your share is money you borrowed from them.
 */
export async function addSplit(input: SplitInput) {
  const splitId = crypto.randomUUID()
  const label = input.title || 'Split bill'
  const ids: string[] = []
  await db.transaction('rw', db.transactions, async () => {
    const mine = input.shares.me ?? 0
    if (mine > 0)
      ids.push(
        await addTransaction({
          type: 'expense',
          amount: mine,
          categoryId: input.categoryId,
          date: input.date,
          title: input.title,
          note: input.note,
          accountId: input.paidBy ? null : input.accountId,
          via: input.paidBy ? null : input.via,
          splitId,
          tagIds: input.tagIds,
        }),
      )
    if (input.paidBy === null) {
      for (const [pid, amt] of Object.entries(input.shares)) {
        if (pid === 'me' || amt <= 0) continue
        ids.push(
          await addTransaction({
            ...debtTx('lent', pid),
            amount: amt,
            date: input.date,
            title: label,
            note: input.note,
            accountId: input.accountId,
            via: input.via,
            splitId,
            tagIds: input.tagIds,
          }),
        )
      }
    } else if (mine > 0) {
      ids.push(
        await addTransaction({
          ...debtTx('borrowed', input.paidBy),
          amount: mine,
          date: input.date,
          title: label,
          note: input.note,
          splitId,
          tagIds: input.tagIds,
        }),
      )
    }
  })
  return ids
}

// ---------- Tags ----------

export async function saveTag(t: Omit<Tag, keyof import('./types').SyncFields> & { id?: string }) {
  if (t.id) {
    await db.tags.update(t.id, { ...t, updatedAt: now() })
    return t.id
  }
  const tag = stamp(t) as Tag
  await db.tags.add(tag)
  return tag.id
}

export async function deleteTag(id: string) {
  const t = now()
  await db.transaction('rw', db.tags, db.transactions, async () => {
    await db.tags.update(id, { deletedAt: t, updatedAt: t })
    await db.transactions
      .where('tagIds')
      .equals(id)
      .modify((tx) => {
        tx.tagIds = (tx.tagIds ?? []).filter((x) => x !== id)
        tx.updatedAt = t
      })
  })
}

/** Tags that should be applied automatically to a new entry on this date. */
export async function autoTagsFor(date: string) {
  const tags = (await db.tags.toArray()).filter(
    (t) => !t.deletedAt && !t.archived && t.autoApply && (!t.startDate || t.startDate <= date) && (!t.endDate || date <= t.endDate),
  )
  return tags.map((t) => t.id)
}

// ---------- Receipt photos ----------

export async function compressImage(file: Blob, max = 1600, quality = 0.75) {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale)
  const h = Math.round(bitmap.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Could not read image'))), 'image/jpeg', quality))
  return { blob, width: w, height: h }
}

export async function addAttachments(transactionId: string, images: { blob: Blob; width: number; height: number }[]) {
  for (const img of images)
    await db.attachments.add(stamp({ transactionId, blob: img.blob, type: img.blob.type, width: img.width, height: img.height }) as never)
}

export async function deleteAttachment(id: string) {
  await db.attachments.update(id, { deletedAt: now(), updatedAt: now() })
}

// ---------- Favourites ----------

export type FavoriteInput = Pick<Favorite, 'type' | 'amount' | 'categoryId' | 'accountId' | 'via' | 'title' | 'note'>

export async function saveFavorite(f: FavoriteInput) {
  const count = await db.favorites.count()
  const fav = stamp({ ...f, order: count }) as Favorite
  await db.favorites.add(fav)
  return fav.id
}

export async function deleteFavorite(id: string) {
  await db.favorites.update(id, { deletedAt: now(), updatedAt: now() })
}

/** A key that identifies "the same" entry for favourites and suggestions. */
export const favKey = (f: { type: string; amount: number; categoryId: string; accountId?: string | null; title?: string }) =>
  [f.type, f.amount, f.categoryId, f.accountId ?? '', (f.title ?? '').trim().toLowerCase()].join('|')
