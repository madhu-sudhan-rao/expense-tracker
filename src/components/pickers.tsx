import { useEffect, useRef, useState } from 'react'
import { Camera, Plus, Star, X } from 'lucide-react'
import { useAttachments, useCategoryMap, useCurrency, useObjectUrl, usePeople, useQuickItems, useTags, type QuickItem } from '../lib/hooks'
import { formatMoney, amountToInput, parseAmount } from '../lib/money'
import { compressImage, deleteAttachment, savePerson } from '../lib/ops'
import type { Attachment, Person } from '../lib/types'
import { Sheet } from './Sheet'
import { Field, PALETTE } from './ui'
import { IconTile } from './brand'
import { toast } from './Toast'

// ---------- People ----------

export function PersonAvatar({ person, size = 28 }: { person?: Pick<Person, 'name' | 'color'>; size?: number }) {
  const initials = (person?.name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
  return (
    <span className="avatar" style={{ width: size, height: size, background: person?.color ?? '#94a3b8', fontSize: size * 0.4 }} aria-hidden="true">
      {initials}
    </span>
  )
}

export function PersonSheet({ person, onClose, onSaved }: { person?: Person; onClose: () => void; onSaved?: (id: string) => void }) {
  const [name, setName] = useState(person?.name ?? '')
  async function save() {
    if (!name.trim()) return
    const id = await savePerson({
      id: person?.id,
      name: name.trim(),
      color: person?.color ?? PALETTE[Math.floor(Math.random() * PALETTE.length)],
    })
    onSaved?.(id)
    onClose()
  }
  return (
    <Sheet
      open
      onClose={onClose}
      title={person ? 'Edit person' : 'Add person'}
      footer={
        <div className="btn-row">
          {person && (
            <button
              className="btn ghost"
              onClick={() =>
                savePerson({ ...person, archived: !person.archived }).then(() => {
                  toast(person.archived ? 'Restored' : 'Archived')
                  onClose()
                })
              }
            >
              {person.archived ? 'Restore' : 'Archive'}
            </button>
          )}
          <button className="btn primary grow" onClick={save} disabled={!name.trim()}>
            Save
          </button>
        </div>
      }
    >
      <form className="tx-form" onSubmit={(e) => { e.preventDefault(); save() }}>
        <Field label="Name">
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. Ravi" maxLength={40} />
        </Field>
        <button type="submit" hidden />
      </form>
    </Sheet>
  )
}

/** Choose one or several people, with an inline "Add" button. */
export function PersonPicker({
  value,
  onChange,
  multiple,
  label,
}: {
  value: string[]
  onChange: (ids: string[]) => void
  multiple?: boolean
  label: string
}) {
  const people = usePeople()
  const [adding, setAdding] = useState(false)
  function toggle(id: string) {
    if (multiple) onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])
    else onChange(value[0] === id ? [] : [id])
  }
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="chip-row wrap">
        {(people ?? []).map((p) => (
          <button
            type="button"
            key={p.id}
            className={`chip person-chip ${value.includes(p.id) ? 'active' : ''}`}
            aria-pressed={value.includes(p.id)}
            onClick={() => toggle(p.id)}
          >
            <PersonAvatar person={p} size={22} /> {p.name}
          </button>
        ))}
        <button type="button" className="chip add-chip" onClick={() => setAdding(true)}>
          <Plus size={16} /> Person
        </button>
      </div>
      {adding && (
        <PersonSheet
          onClose={() => setAdding(false)}
          onSaved={(id) => onChange(multiple ? [...value, id] : [id])}
        />
      )}
    </div>
  )
}

// ---------- Split ----------

export interface SplitState {
  on: boolean
  paidBy: string | null
  with: string[]
  mode: 'equal' | 'custom'
  custom: Record<string, string>
}

export const emptySplit: SplitState = { on: false, paidBy: null, with: [], mode: 'equal', custom: {} }

/** Shares in scaled units, keyed by person id ('me' for you). Equal shares put any rounding remainder on you. */
export function computeShares(total: number, s: SplitState): Record<string, number> | null {
  const ids = ['me', ...s.with]
  if (s.mode === 'equal') {
    const each = Math.floor(total / ids.length)
    const out: Record<string, number> = {}
    for (const id of ids) out[id] = each
    out.me += total - each * ids.length
    return out
  }
  const out: Record<string, number> = {}
  let sum = 0
  for (const id of ids) {
    const v = s.custom[id]?.trim() ? parseAmount(s.custom[id]) : 0
    if (v === null || v < 0) return null
    out[id] = v
    sum += v
  }
  return sum === total ? out : null
}

export function SplitEditor({ total, value, onChange }: { total: number | null; value: SplitState; onChange: (s: SplitState) => void }) {
  const currency = useCurrency()
  const people = usePeople()
  const name = (id: string) => (id === 'me' ? 'You' : (people?.find((p) => p.id === id)?.name ?? '?'))
  const shares = total ? computeShares(total, value) : null
  const customSum =
    value.mode === 'custom'
      ? ['me', ...value.with].reduce((s, id) => s + (parseAmount(value.custom[id] ?? '') ?? 0), 0)
      : 0

  return (
    <div className="split-box">
      <PersonPicker
        label="Split with"
        multiple
        value={value.with}
        onChange={(ids) => onChange({ ...value, with: ids, paidBy: value.paidBy && !ids.includes(value.paidBy) ? null : value.paidBy })}
      />
      {value.with.length > 0 && (
        <>
          <div className="field">
            <span className="field-label">Paid by</span>
            <div className="chip-row wrap">
              {[null, ...value.with].map((id) => (
                <button
                  type="button"
                  key={id ?? 'me'}
                  className={`chip ${value.paidBy === id ? 'active' : ''}`}
                  aria-pressed={value.paidBy === id}
                  onClick={() => onChange({ ...value, paidBy: id })}
                >
                  {id ? name(id) : 'You'}
                </button>
              ))}
            </div>
          </div>
          <div className="segmented small-seg">
            {(['equal', 'custom'] as const).map((m) => (
              <button type="button" key={m} className={value.mode === m ? 'active' : ''} onClick={() => onChange({ ...value, mode: m })}>
                {m === 'equal' ? 'Split equally' : 'Custom amounts'}
              </button>
            ))}
          </div>
          <ul className="share-list">
            {['me', ...value.with].map((id) => (
              <li key={id}>
                <span>{name(id)}</span>
                {value.mode === 'custom' ? (
                  <input
                    inputMode="decimal"
                    value={value.custom[id] ?? ''}
                    placeholder="0"
                    onChange={(e) => onChange({ ...value, custom: { ...value.custom, [id]: e.target.value.replace(/[^\d.,+\-*/×÷]/g, '') } })}
                  />
                ) : (
                  <strong>{shares ? formatMoney(shares[id] ?? 0, currency) : '—'}</strong>
                )}
              </li>
            ))}
          </ul>
          {value.mode === 'custom' && total !== null && customSum !== total && (
            <p className="muted small">
              {formatMoney(customSum, currency)} of {formatMoney(total, currency)} assigned
              {customSum < total && (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="link"
                    onClick={() => {
                      const rest = total - customSum + (parseAmount(value.custom.me ?? '') ?? 0)
                      onChange({ ...value, custom: { ...value.custom, me: amountToInput(rest) } })
                    }}
                  >
                    Put the rest on you
                  </button>
                </>
              )}
            </p>
          )}
          <p className="muted small">
            {value.paidBy === null
              ? 'Your share counts as your expense; the others’ shares are recorded as money you lent.'
              : `Your share counts as your expense and as money you borrowed from ${name(value.paidBy)}.`}
          </p>
        </>
      )}
    </div>
  )
}

// ---------- Tags ----------

export function TagPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const tags = useTags()
  if (!tags || tags.length === 0) return null
  return (
    <div className="field">
      <span className="field-label">Tags</span>
      <div className="chip-row wrap">
        {tags.map((t) => {
          const on = value.includes(t.id)
          return (
            <button
              type="button"
              key={t.id}
              className={`chip tag-chip ${on ? 'active' : ''}`}
              style={{ ['--c' as string]: t.color }}
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((x) => x !== t.id) : [...value, t.id])}
            >
              <IconTile icon={t.icon} color={t.color} size="xs" /> {t.name}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ---------- Photos ----------

export interface PendingPhoto {
  key: string
  blob: Blob
  width: number
  height: number
}

function Thumb({ blob, onOpen, onRemove }: { blob: Blob; onOpen: () => void; onRemove: () => void }) {
  const url = useObjectUrl(blob)
  return (
    <div className="thumb">
      <button type="button" onClick={onOpen} aria-label="View photo">
        {url && <img src={url} alt="" />}
      </button>
      <button type="button" className="thumb-remove" onClick={onRemove} aria-label="Remove photo">
        <X size={14} />
      </button>
    </div>
  )
}

export function PhotoViewer({ blob, onClose }: { blob: Blob; onClose: () => void }) {
  const url = useObjectUrl(blob)
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', k)
    return () => document.removeEventListener('keydown', k)
  }, [onClose])
  return (
    <div className="photo-viewer" onClick={onClose} role="dialog" aria-label="Photo">
      {url && <img src={url} alt="Receipt" />}
      <button className="icon-btn" aria-label="Close">
        <X />
      </button>
    </div>
  )
}

export function PhotoPicker({
  transactionId,
  pending,
  onPending,
}: {
  transactionId?: string
  pending: PendingPhoto[]
  onPending: (p: PendingPhoto[]) => void
}) {
  const saved = useAttachments(transactionId)
  const fileRef = useRef<HTMLInputElement>(null)
  const [viewing, setViewing] = useState<Blob | null>(null)
  const [busy, setBusy] = useState(false)

  async function onFiles(files: FileList | null) {
    if (!files?.length) return
    setBusy(true)
    try {
      const out: PendingPhoto[] = []
      for (const f of Array.from(files)) {
        const img = await compressImage(f)
        out.push({ key: crypto.randomUUID(), ...img })
      }
      onPending([...pending, ...out])
    } catch {
      toast('Could not read that image')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="field">
      <span className="field-label">Photos</span>
      <div className="thumbs">
        {(saved ?? []).map((a: Attachment) => (
          <Thumb key={a.id} blob={a.blob} onOpen={() => setViewing(a.blob)} onRemove={() => deleteAttachment(a.id)} />
        ))}
        {pending.map((p) => (
          <Thumb key={p.key} blob={p.blob} onOpen={() => setViewing(p.blob)} onRemove={() => onPending(pending.filter((x) => x.key !== p.key))} />
        ))}
        <button type="button" className="thumb add" onClick={() => fileRef.current?.click()} disabled={busy}>
          <Camera size={20} />
          <span>{busy ? 'Adding…' : 'Add'}</span>
        </button>
        <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = '' }} />
      </div>
      {viewing && <PhotoViewer blob={viewing} onClose={() => setViewing(null)} />}
    </div>
  )
}

// ---------- Quick add ----------

export function QuickAddRow({ onPick, type }: { onPick: (q: QuickItem) => void; type?: 'expense' | 'income' }) {
  const items = useQuickItems()
  const cats = useCategoryMap()
  const currency = useCurrency()
  const list = (items ?? []).filter((q) => !type || q.type === type)
  if (list.length === 0) return null
  return (
    <div className="quick-row" role="list" aria-label="Quick add">
      {list.map((q, i) => {
        const c = cats.get(q.categoryId)
        return (
          <button type="button" role="listitem" key={q.id ?? `s${i}`} className="quick-chip" onClick={() => onPick(q)}>
            <IconTile icon={c?.icon ?? 'tag'} color={c?.color ?? '#888'} size="xs" />
            <span className="quick-text">
              <span>{q.title || c?.name}</span>
              <small>{formatMoney(q.amount, currency, { hideZeroDecimals: true })}</small>
            </span>
            {q.pinned && <Star size={12} className="quick-star" />}
          </button>
        )
      })}
    </div>
  )
}
