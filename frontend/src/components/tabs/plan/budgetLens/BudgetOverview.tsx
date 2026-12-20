import { useEffect, useMemo, useState } from 'react'
import { fetchBudgetView } from './api'
import { currentYm } from './period'
import type { BudgetRow, BudgetViewModel } from './types'
import './budgetOverview.css'

type Props = { engineId: string }

const monthLabel = (ym: string) => {
  const [year, month] = ym.split('-').map(Number)
  return new Intl.DateTimeFormat(undefined, { month: 'short', year: '2-digit' }).format(
    new Date(year, month - 1, 1),
  )
}

const shiftMonth = (ym: string, delta: number) => {
  const [year, month] = ym.split('-').map(Number)
  const date = new Date(year, month - 1 + delta, 1)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
}

const measure = (row: BudgetRow, key: string) =>
  row.measures.find((item) => item.key === key)?.amount_base ?? null

const rowActivity = (row: BudgetRow) => measure(row, 'activity') ?? 0
const rowLimit = (row: BudgetRow) => measure(row, 'cap') ?? measure(row, 'assigned')

function money(value: number, currency: string) {
  return new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency: currency || 'EUR',
    maximumFractionDigits: 0,
  }).format(value)
}

function rowsOf(view: BudgetViewModel): BudgetRow[] {
  return view.groups.flatMap((group) => group.rows)
}

function monthTotals(view: BudgetViewModel) {
  const rows = rowsOf(view)
  const spent = rows.reduce((sum, row) => sum + rowActivity(row), 0)
  const planned = rows.reduce((sum, row) => sum + Math.max(0, rowLimit(row) ?? 0), 0)
  const tracked = rows.filter((row) => rowLimit(row) !== null).length
  return { spent, planned, tracked, count: rows.length }
}

export function BudgetOverview({ engineId }: Props) {
  const [month, setMonth] = useState(currentYm)
  const [view, setView] = useState<BudgetViewModel | null>(null)
  const [history, setHistory] = useState<BudgetViewModel[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<'spent' | 'remaining' | 'name'>('spent')

  useEffect(() => {
    let live = true
    setLoading(true)
    setError(null)
    Promise.all([
      fetchBudgetView(engineId, month),
      ...Array.from({ length: 6 }, (_, index) =>
        fetchBudgetView(engineId, shiftMonth(month, -(index + 1))),
      ),
    ])
      .then(([current, ...past]) => {
        if (!live) return
        setView(current)
        setHistory(past)
      })
      .catch((cause: unknown) => {
        if (!live) return
        setError(cause instanceof Error ? cause.message : 'Could not load budget overview.')
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [engineId, month])

  const totals = useMemo(() => (view ? monthTotals(view) : null), [view])
  const rows = useMemo(() => {
    if (!view) return []
    const needle = query.trim().toLocaleLowerCase()
    return rowsOf(view)
      .filter((row) => !needle || row.label.toLocaleLowerCase().includes(needle))
      .sort((a, b) => {
        if (sort === 'name') return a.label.localeCompare(b.label)
        if (sort === 'remaining') {
          const leftA = (rowLimit(a) ?? 0) - rowActivity(a)
          const leftB = (rowLimit(b) ?? 0) - rowActivity(b)
          return leftA - leftB
        }
        return rowActivity(b) - rowActivity(a)
      })
  }, [query, sort, view])

  if (loading && !view) return <div className="bo-overview__state">Loading budget overview…</div>
  if (error && !view) return <div className="bo-overview__state bo-overview__state--error">{error}</div>
  if (!view || !totals) return null

  const currency = view.base_currency || 'EUR'
  const forecast = month === currentYm()
    ? totals.spent / Math.max(1, new Date().getDate()) * new Date().getDate() * 1
    : totals.spent
  const trackedRows = rowsOf(view).filter((row) => rowLimit(row) !== null)
  const overCount = trackedRows.filter((row) => rowActivity(row) > (rowLimit(row) ?? 0)).length

  return (
    <section className="bo-overview" aria-busy={loading}>
      <header className="bo-overview__header">
        <div>
          <p className="bo-overview__eyebrow">Budget overview</p>
          <h2>{monthLabel(month)}</h2>
          <p className="bo-overview__muted">A read-only overview of your existing budget and transactions.</p>
        </div>
        <div className="bo-overview__month">
          <button type="button" aria-label="Previous month" onClick={() => setMonth((value) => shiftMonth(value, -1))}>‹</button>
          <button type="button" aria-label="Current month" onClick={() => setMonth(currentYm())}>This month</button>
          <button type="button" aria-label="Next month" disabled={month >= currentYm()} onClick={() => setMonth((value) => shiftMonth(value, 1))}>›</button>
        </div>
      </header>

      <div className="bo-overview__metrics">
        <article className="bo-overview__metric bo-overview__metric--primary">
          <span>Spent this month</span>
          <strong>{money(totals.spent, currency)}</strong>
          <small>{totals.count} budget categories</small>
        </article>
        <article className="bo-overview__metric">
          <span>Planned / assigned</span>
          <strong>{money(totals.planned, currency)}</strong>
          <small>{totals.tracked} categories with a limit or assignment</small>
        </article>
        <article className="bo-overview__metric">
          <span>Projected spend</span>
          <strong>{money(forecast, currency)}</strong>
          <small>{month === currentYm() ? 'Month-to-date pace extrapolated to month-end' : 'Closed-month actual'}</small>
        </article>
        <article className="bo-overview__metric">
          <span>Over plan</span>
          <strong>{overCount}</strong>
          <small>Categories above their current limit</small>
        </article>
      </div>

      <div className="bo-overview__section-head">
        <div>
          <h3>Categories</h3>
          <p className="bo-overview__muted">Sorted from the same category activity used by your budget engine.</p>
        </div>
        <div className="bo-overview__filters">
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search categories" aria-label="Search categories" />
          <select value={sort} onChange={(event) => setSort(event.target.value as typeof sort)} aria-label="Sort categories">
            <option value="spent">Highest spend</option>
            <option value="remaining">Lowest remaining</option>
            <option value="name">Name</option>
          </select>
        </div>
      </div>

      <div className="bo-overview__categories">
        {rows.map((row) => {
          const spent = rowActivity(row)
          const limit = rowLimit(row)
          const ratio = limit !== null && limit > 0 ? Math.min(1, spent / limit) : 0
          const over = limit !== null && spent > limit
          return (
            <article className="bo-overview__category" key={row.id}>
              <div className="bo-overview__category-top">
                <span className="bo-overview__swatch" style={{ background: row.color || 'var(--muted)' }} />
                <strong>{row.label}</strong>
                <span className="bo-overview__amount">{money(spent, currency)}</span>
              </div>
              <div className="bo-overview__bar"><span className={over ? 'is-over' : ''} style={{ width: `${ratio * 100}%` }} /></div>
              <div className="bo-overview__category-foot">
                <span>{limit === null ? 'No limit set' : `Plan: ${money(limit, currency)}`}</span>
                <span>{limit === null ? 'Uncapped' : money(limit - spent, currency) + ' remaining'}</span>
              </div>
            </article>
          )
        })}
        {rows.length === 0 && <p className="bo-overview__empty">No categories match this search.</p>}
      </div>

      <section className="bo-overview__history">
        <div>
          <h3>Track record</h3>
          <p className="bo-overview__muted">Previous six months, based on the historical budget view returned by the selected engine.</p>
        </div>
        <div className="bo-overview__history-list">
          {history.map((item) => {
            const result = monthTotals(item)
            const ratio = result.planned > 0 ? result.spent / result.planned : null
            return (
              <div className="bo-overview__history-row" key={item.period}>
                <span>{monthLabel(item.period)}</span>
                <div className="bo-overview__history-track"><span className={ratio !== null && ratio > 1 ? 'is-over' : ''} style={{ width: `${Math.min(100, Math.max(0, (ratio ?? 0) * 100))}%` }} /></div>
                <strong>{money(result.spent, currency)}</strong>
                <small>{ratio === null ? 'No historical plan' : `${Math.round(ratio * 100)}% of plan`}</small>
              </div>
            )
          })}
        </div>
      </section>
      {view.unmapped && view.unmapped.amount_base > 0 && (
        <aside className="bo-overview__unmapped">
          <strong>Outside budget categories</strong>
          <span>{money(view.unmapped.amount_base, currency)}</span>
          <small>Unmapped activity is shown separately and is not silently assigned to a category.</small>
        </aside>
      )}
    </section>
  )
}
