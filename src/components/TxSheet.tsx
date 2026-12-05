import { useEffect, useState, useSyncExternalStore } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { ArrowRightLeft, Copy, HandCoins, PiggyBank, Split, Star } from 'lucide-react'
import { db } from '../lib/db'
import { useAccountMap, useCategories, useCurrency, usePersonMap, type QuickItem } from '../lib/hooks'
import { amountToInput, parseAmount } from '../lib/money'
import {
  addAttachments,
  addSplit,
  addTransaction,
  autoTagsFor,
  deleteTransaction,
  deleteTransfer,
  favKey,
  saveFavorite,
  saveRecurring,
  saveTransfer,
  updateTransaction,
} from '../lib/ops'
import { today } from '../lib/dates'
import {
  SYSTEM_CATEGORY_IDS,
  type DebtKind,
  type Frequency,
  type PayVia,
  type Transaction,
  type Transfer,
  type TxType,
} from '../lib/types'
import { Sheet } from './Sheet'
import { AmountField, CategoryGrid, Field, Segmented } from './ui'
import { AccountPicker, ViaPicker } from './AccountPicker'
import { fitVia, usesVia } from './brand'
import { TrashIcon } from './Icons'
import { toast } from './Toast'
import {
  computeShares,
  emptySplit,
  PersonPicker,
  PhotoPicker,
  QuickAddRow,
  SplitEditor,
  TagPicker,
  type PendingPhoto,
  type SplitState,
} from './pickers'

// ----- global open/close store -----
export interface TxPrefill extends Partial<Omit<Transaction, 'id'>> {
  type?: TxType
}
type OpenState = { tx?: Transaction; transfer?: Transfer; mode?: 'transfer'; prefill?: TxPrefill; transferPrefill?: Partial<Transfer> } | null
let state: OpenState = null
let seq = 0
const subs = new Set<() => void>()
export function openTxForm(s: NonNullable<OpenState> | { type?: TxType } = {}) {
  const st = s as NonNullable<OpenState> & { type?: TxType }
  state = st.type && !st.prefill ? { ...st, prefill: { type: st.type } } : st
  seq++
  subs.forEach((f) => f())
}
function closeTxForm() {
  state = null
  subs.forEach((f) => f())
}

export function TxSheetHost() {
  const s = useSyncExternalStore(
    (cb) => {
      subs.add(cb)
      return () => subs.delete(cb)
    },
    () => state,
  )
  if (!s) return null
  if (s.transfer || s.mode === 'transfer') return <TransferForm key={`t${seq}`} transfer={s.transfer} prefill={s.transferPrefill} />
  return <TxForm key={`x${seq}`} initial={s} />
}

const LAST_ACCOUNT_KEY = 'ft:lastAccount'

const DEBT_LABEL: Record<DebtKind, string> = {
  lent: 'You lent',
  borrowed: 'You borrowed',
  got_back: 'You got back',
  paid_back: 'You paid back',
}

function TxForm({ initial }: { initial: NonNullable<OpenState> }) {
  const editing = initial.tx
  const pre: TxPrefill = editing ?? initial.prefill ?? {}
  const currency = useCurrency()
  const [type, setType] = useState<TxType>(pre.type ?? 'expense')
  const [amount, setAmount] = useState(pre.amount ? amountToInput(pre.amount) : '')
  const [categoryId, setCategoryId] = useState(pre.categoryId ?? '')
  const [date, setDate] = useState(editing?.date ?? pre.date ?? today())
  const [accountId, setAccountId] = useState<string | null>(
    pre.accountId !== undefined ? (pre.accountId ?? null) : localStorage.getItem(LAST_ACCOUNT_KEY),
  )
  const [via, setVia] = useState<PayVia | null>(pre.via !== undefined ? (pre.via ?? null) : 'upi')
  const [title, setTitle] = useState(pre.title ?? '')
  const [note, setNote] = useState(pre.note ?? '')
  const [tagIds, setTagIds] = useState<string[]>(pre.tagIds ?? [])
  const [tagsTouched, setTagsTouched] = useState(!!editing || !!pre.tagIds)
  const [repeat, setRepeat] = useState<Frequency | ''>('')
  const [split, setSplit] = useState<SplitState>(emptySplit)
  const [photos, setPhotos] = useState<PendingPhoto[]>([])
  const [personIds, setPersonIds] = useState<string[]>(pre.personId ? [pre.personId] : [])
  const [error, setError] = useState('')
  const debt = pre.debt ?? null
  const accountMap = useAccountMap()
  const personMap = usePersonMap()
  const account = accountId ? accountMap.get(accountId) : undefined
  // Ignore a remembered account that was removed since.
  const validAccount = account && !account.deletedAt && (!account.archived || editing?.accountId === account.id)
  const effectiveAccountId = validAccount ? accountId : null
  const effectiveVia = validAccount ? fitVia(account, via) : null
  const value = parseAmount(amount)

  // Trips/tags marked "auto" apply to new entries dated within them.
  useEffect(() => {
    if (tagsTouched || editing) return
    let live = true
    autoTagsFor(date).then((ids) => live && setTagIds(ids))
    return () => {
      live = false
    }
  }, [date, tagsTouched, editing])

  function pickAccount(id: string | null) {
    setAccountId(id)
    // Banks and cards default to UPI; cash and wallets have no "via".
    setVia(id && usesVia(accountMap.get(id)) ? 'upi' : null)
  }

  function applyQuick(q: QuickItem) {
    setType(q.type)
    setAmount(amountToInput(q.amount))
    setCategoryId(q.categoryId)
    setTitle(q.title ?? '')
    setNote(q.note ?? '')
    if (q.accountId !== undefined) {
      setAccountId(q.accountId ?? null)
      setVia(q.via ?? null)
    }
    setError('')
  }

  const allCats = useCategories(type)
  const linkedGoal = useLiveQuery(async () => {
    if (!editing?.goalEntryId) return null
    const e = await db.goalEntries.get(editing.goalEntryId)
    return e ? ((await db.goals.get(e.goalId)) ?? null) : null
  }, [editing?.goalEntryId])
  const isLinked = !!editing?.goalEntryId
  const isDebt = !!debt
  const categories = (allCats ?? []).filter((c) => !SYSTEM_CATEGORY_IDS.includes(c.id))
  const canSplit = !editing && !isDebt && type === 'expense'
  const isFav = useLiveQuery(async () => {
    if (!value || !categoryId) return false
    const k = favKey({ type, amount: value, categoryId, accountId: effectiveAccountId, title })
    return (await db.favorites.toArray()).some((f) => !f.deletedAt && favKey(f) === k)
  }, [value, categoryId, type, effectiveAccountId, title])

  async function save() {
    if (!value || value <= 0) return setError('Enter an amount')
    if (!isDebt && !isLinked && !categoryId) return setError('Pick a category')
    if (isDebt && personIds.length === 0) return setError('Pick a person')
    const base = {
      date,
      accountId: effectiveAccountId,
      via: effectiveVia,
      title: title.trim(),
      note: note.trim(),
      tagIds,
    }
    let savedId: string | undefined = editing?.id

    if (editing) {
      await updateTransaction(editing.id, {
        ...base,
        amount: value,
        ...(isDebt ? { personId: personIds[0] } : isLinked ? {} : { type, categoryId }),
      })
      toast('Saved')
    } else if (isDebt) {
      const c = debt!
      savedId = await addTransaction({
        ...base,
        amount: value,
        type: c === 'lent' || c === 'paid_back' ? 'expense' : 'income',
        categoryId: pre.categoryId!,
        personId: personIds[0],
        debt: c,
      })
      toast('Saved')
    } else if (canSplit && split.on && split.with.length > 0) {
      const shares = computeShares(value, split)
      if (!shares) return setError('The split amounts must add up to the total')
      const ids = await addSplit({ ...base, total: value, paidBy: split.paidBy, shares, categoryId })
      savedId = ids[0]
      toast('Split saved')
    } else {
      let recurringId: string | null = null
      if (repeat) {
        recurringId = await saveRecurring({
          type,
          amount: value,
          categoryId,
          accountId: effectiveAccountId,
          via: effectiveVia,
          title: title.trim(),
          note: note.trim(),
          frequency: repeat,
          interval: 1,
          startDate: date,
          endDate: null,
          mode: 'auto',
        })
        // The first occurrence is this transaction.
        await db.recurring.update(recurringId, { count: 1 })
      }
      savedId = await addTransaction({ ...base, amount: value, type, categoryId, recurringId })
      toast(type === 'expense' ? 'Expense added' : 'Income added')
    }
    if (savedId && photos.length) await addAttachments(savedId, photos)
    if (effectiveAccountId) localStorage.setItem(LAST_ACCOUNT_KEY, effectiveAccountId)
    closeTxForm()
  }

  async function remove() {
    if (!editing) return
    const undo = await deleteTransaction(editing.id)
    closeTxForm()
    toast('Transaction deleted', { label: 'Undo', run: undo })
  }

  function duplicate() {
    if (!editing) return
    const { id: _id, createdAt: _c, updatedAt: _u, deletedAt: _d, goalEntryId: _g, recurringId: _r, splitId: _s, ...rest } = editing
    void _id, _c, _u, _d, _g, _r, _s
    openTxForm({ prefill: { ...rest, date: today() } })
    toast('Copied — change anything and save')
  }

  async function favourite() {
    if (!value || !categoryId) return setError('Enter an amount and category first')
    if (isFav) return
    await saveFavorite({ type, amount: value, categoryId, accountId: effectiveAccountId, via: effectiveVia, title: title.trim(), note: note.trim() })
    toast('Added to quick add')
  }

  const titleText = editing ? 'Edit transaction' : isDebt ? DEBT_LABEL[debt!] : 'Add transaction'
  const person = personIds[0] ? personMap.get(personIds[0]) : undefined

  return (
    <Sheet
      open
      onClose={closeTxForm}
      title={titleText}
      headerAction={
        <>
          {!isLinked && !isDebt && (
            <button className={`icon-btn ${isFav ? 'starred' : ''}`} onClick={favourite} aria-label={isFav ? 'In quick add' : 'Add to quick add'} title="Add to quick add">
              <Star size={20} />
            </button>
          )}
          {editing && !isLinked && !editing.splitId && (
            <button className="icon-btn" onClick={duplicate} aria-label="Duplicate" title="Duplicate">
              <Copy size={20} />
            </button>
          )}
          {editing && (
            <button className="icon-btn danger" onClick={remove} aria-label="Delete transaction">
              <TrashIcon />
            </button>
          )}
        </>
      }
      footer={
        <button className="btn primary block" onClick={save}>
          {editing ? 'Save changes' : isDebt ? 'Save' : split.on && canSplit && split.with.length ? 'Save split' : `Add ${type}`}
        </button>
      }
    >
      <form
        className="tx-form"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        {!editing && !isDebt && (
          <>
            <Segmented
              value={type as TxType | 'transfer'}
              onChange={(v) => {
                if (v === 'transfer') return openTxForm({ mode: 'transfer', transferPrefill: { amount: value ?? undefined } })
                setType(v)
                setCategoryId('')
              }}
              ariaLabel="Type"
              options={[
                { value: 'expense', label: 'Expense', tone: 'expense' },
                { value: 'income', label: 'Income', tone: 'income' },
                { value: 'transfer', label: 'Transfer' },
              ]}
            />
            <QuickAddRow onPick={applyQuick} type={type} />
          </>
        )}
        {editing && !isLinked && !isDebt && (
          <Segmented
            value={type}
            onChange={(v) => {
              setType(v)
              setCategoryId('')
            }}
            ariaLabel="Type"
            options={[
              { value: 'expense', label: 'Expense', tone: 'expense' },
              { value: 'income', label: 'Income', tone: 'income' },
            ]}
          />
        )}
        <AmountField value={amount} onChange={(v) => { setAmount(v); setError('') }} currency={currency} autoFocus={!editing} tone={type} />

        {isDebt ? (
          <>
            <p className="linked-note">
              <HandCoins size={16} />
              {debt === 'lent' && 'Money you gave. Counts as an expense; they owe you this.'}
              {debt === 'borrowed' && 'Money you received. Counts as income; you owe them this.'}
              {debt === 'got_back' && 'They paid you back. Counts as income.'}
              {debt === 'paid_back' && 'You paid them back. Counts as an expense.'}
            </p>
            <PersonPicker label="Person" value={personIds} onChange={setPersonIds} />
          </>
        ) : (
          <Field label="Name">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={type === 'expense' ? 'e.g. Lunch with team (optional)' : 'e.g. November salary (optional)'}
              maxLength={80}
              enterKeyHint="next"
            />
          </Field>
        )}

        {isLinked ? (
          <p className="linked-note">
            <PiggyBank size={16} /> Linked to goal <strong>{linkedGoal?.name ?? '…'}</strong>. Amount, date and note stay in sync with the goal history.
          </p>
        ) : (
          !isDebt && (
            <div className="field">
              <span className="field-label">Category</span>
              <CategoryGrid categories={categories} value={categoryId} onChange={(id) => { setCategoryId(id); setError('') }} />
            </div>
          )
        )}

        {editing?.splitId && (
          <p className="linked-note">
            <Split size={16} /> Part of a split bill{person ? ` with ${person.name}` : ''}. Each part is edited on its own.
          </p>
        )}

        <div className="field-row">
          <Field label="Date">
            <input type="date" value={date} max="9999-12-31" onChange={(e) => e.target.value && setDate(e.target.value)} />
          </Field>
          {!editing && !isDebt && !split.on && (
            <Field label="Repeat">
              <select value={repeat} onChange={(e) => setRepeat(e.target.value as Frequency | '')}>
                <option value="">Never</option>
                <option value="daily">Daily</option>
                <option value="weekly">Weekly</option>
                <option value="monthly">Monthly</option>
                <option value="yearly">Yearly</option>
              </select>
            </Field>
          )}
        </div>

        {!(split.on && split.paidBy) && (
          <>
            <AccountPicker
              label={type === 'expense' ? 'Paid from' : 'Received in'}
              value={effectiveAccountId}
              onChange={pickAccount}
              current={editing?.accountId ? accountMap.get(editing.accountId) : undefined}
            />
            {usesVia(account) && validAccount && <ViaPicker account={account} value={effectiveVia} onChange={setVia} />}
          </>
        )}

        {canSplit && (
          <div className="field">
            <label className="check">
              <input
                type="checkbox"
                checked={split.on}
                onChange={(e) => {
                  setSplit({ ...split, on: e.target.checked })
                  if (e.target.checked) setRepeat('')
                }}
              />
              <Split size={16} /> Split this bill
            </label>
            {split.on && <SplitEditor total={value && value > 0 ? value : null} value={split} onChange={setSplit} />}
          </div>
        )}

        <TagPicker
          value={tagIds}
          onChange={(ids) => {
            setTagIds(ids)
            setTagsTouched(true)
          }}
        />

        <Field label="Note">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" maxLength={200} />
        </Field>

        <PhotoPicker transactionId={editing?.id} pending={photos} onPending={setPhotos} />

        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  )
}

// ---------- Transfers ----------

function TransferForm({ transfer, prefill }: { transfer?: Transfer; prefill?: Partial<Transfer> }) {
  const currency = useCurrency()
  const accountMap = useAccountMap()
  const pre = transfer ?? prefill ?? {}
  const [amount, setAmount] = useState(pre.amount ? amountToInput(pre.amount) : '')
  const [from, setFrom] = useState<string | null>(pre.fromAccountId ?? null)
  const [to, setTo] = useState<string | null>(pre.toAccountId ?? null)
  const [date, setDate] = useState(pre.date ?? today())
  const [note, setNote] = useState(pre.note ?? '')
  const [error, setError] = useState('')
  const toAcc = to ? accountMap.get(to) : undefined
  const fromAcc = from ? accountMap.get(from) : undefined

  async function save() {
    const value = parseAmount(amount)
    if (!value || value <= 0) return setError('Enter an amount')
    if (!from || !to) return setError('Pick both accounts')
    if (from === to) return setError('Pick two different accounts')
    await saveTransfer({ fromAccountId: from, toAccountId: to, amount: value, date, note: note.trim() }, transfer?.id)
    toast(transfer ? 'Saved' : toAcc?.kind === 'card' ? 'Card payment recorded' : 'Transfer recorded')
    closeTxForm()
  }

  async function remove() {
    if (!transfer) return
    const undo = await deleteTransfer(transfer.id)
    closeTxForm()
    toast('Transfer deleted', { label: 'Undo', run: undo })
  }

  const hint =
    toAcc?.kind === 'card'
      ? 'Credit card bill payment: lowers what you owe on the card.'
      : toAcc?.kind === 'cash' && fromAcc?.kind === 'bank'
        ? 'Cash withdrawal (ATM).'
        : fromAcc?.kind === 'cash' && toAcc?.kind === 'bank'
          ? 'Cash deposit.'
          : 'Moves money between your accounts. Not counted as income or expense.'

  return (
    <Sheet
      open
      onClose={closeTxForm}
      title={transfer ? 'Edit transfer' : 'Add transfer'}
      headerAction={
        transfer && (
          <button className="icon-btn danger" onClick={remove} aria-label="Delete transfer">
            <TrashIcon />
          </button>
        )
      }
      footer={
        <button className="btn primary block" onClick={save}>
          {transfer ? 'Save changes' : 'Add transfer'}
        </button>
      }
    >
      <form className="tx-form" onSubmit={(e) => { e.preventDefault(); save() }}>
        {!transfer && (
          <Segmented
            value="transfer"
            onChange={(v) => v !== 'transfer' && openTxForm({ prefill: { type: v as TxType } })}
            ariaLabel="Type"
            options={[
              { value: 'expense', label: 'Expense', tone: 'expense' },
              { value: 'income', label: 'Income', tone: 'income' },
              { value: 'transfer', label: 'Transfer' },
            ]}
          />
        )}
        <AmountField value={amount} onChange={(v) => { setAmount(v); setError('') }} currency={currency} autoFocus={!transfer} tone="transfer" />
        <AccountPicker label="From" value={from} onChange={(id) => { setFrom(id); setError('') }} current={transfer ? accountMap.get(transfer.fromAccountId) : undefined} />
        <div className="transfer-arrow" aria-hidden="true">
          <ArrowRightLeft size={18} />
        </div>
        <AccountPicker label="To" value={to} onChange={(id) => { setTo(id); setError('') }} current={transfer ? accountMap.get(transfer.toAccountId) : undefined} />
        <p className="muted small">{hint}</p>
        <Field label="Date">
          <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} />
        </Field>
        <Field label="Note">
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" maxLength={200} />
        </Field>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  )
}
