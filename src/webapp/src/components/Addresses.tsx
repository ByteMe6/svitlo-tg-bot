// «Мої адреси» (ТЗ §11.1): картки 🏠 з чергою та попередженням про неточність,
// інлайн-перейменування (✏️), видалення з підтвердженням (🗑),
// «🔦 Чому немає світла?» (перехід у бота на екран причин),
// «➕ Додати адресу» з автокомплітом (GET /api/address/search).
// Візуал як в оригіналі: заголовок сірий над карткою, іконки праворуч,
// кнопки «Чому немає світла?» і «Додати адресу» — під карткою.

import { useRef, useState } from 'react';
import { api, ApiError, BOT_USERNAME_FALLBACK, type SavedAddress, type SearchMatch } from '../api';
import type { Dict } from '../i18n';
import { webApp, hapticImpact } from '../tg';

type Props = {
  addresses: SavedAddress[];
  botUsername: string | null;
  onMutated: () => void; // після успішних змін — оновити /api/me
  onError: (msg: string) => void;
  d: Dict;
};

export default function Addresses({ addresses, botUsername, onMutated, onError, d }: Props) {
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchMatch[] | null>(null);
  const [picked, setPicked] = useState<SearchMatch | null>(null);
  const [busy, setBusy] = useState(false);
  const searchTimer = useRef<number | null>(null);

  function onQueryChange(v: string): void {
    setQuery(v);
    setPicked(null);
    if (searchTimer.current) window.clearTimeout(searchTimer.current);
    const q = v.trim();
    if (q.length < 3) {
      setResults(null);
      return;
    }
    // Debounce 400 мс, щоб не дублювати запити на кожне натискання.
    searchTimer.current = window.setTimeout(() => {
      void api
        .searchAddress(q)
        .then((res) => setResults(res.results))
        .catch(() => setResults([]));
    }, 400);
  }

  async function savePicked(): Promise<void> {
    if (!picked || busy) return;
    setBusy(true);
    try {
      await api.saveAddress({ street: picked.street, house: picked.house, queue: picked.queue });
      hapticImpact('medium');
      resetForm();
      onMutated();
    } catch (e) {
      onError(e instanceof ApiError && e.code === 'limit_10' ? d.limit10 : d.saveError);
    } finally {
      setBusy(false);
    }
  }

  function resetForm(): void {
    setAdding(false);
    setQuery('');
    setResults(null);
    setPicked(null);
  }

  function whyLink(): string {
    const user = botUsername ?? BOT_USERNAME_FALLBACK;
    return `https://t.me/${user}?start=why`;
  }

  function openWhy(): void {
    const tg = webApp();
    const url = whyLink();
    const openLink = (tg as { openTelegramLink?: (u: string) => void } | null)?.openTelegramLink;
    if (tg && openLink) {
      openLink.call(tg, url); // у Telegram — відкрити в клієнті, не в TMA
      return;
    }
    window.open(url, '_blank', 'noopener');
  }

  return (
    <section className="addresses-section">
      <h2 className="section-title">{d.myAddresses}</h2>

      {addresses.length === 0 && !adding && (
        <div className="card">
          <p className="hint">{d.noAddresses}</p>
        </div>
      )}

      {addresses.length > 0 && (
        <div className="card addr-list">
          {addresses.map((a) => (
            <AddressCard
              key={a.id}
              a={a}
              onMutated={onMutated}
              onError={onError}
              d={d}
            />
          ))}
        </div>
      )}

      {!adding && (
        <div className="addr-footer-actions">
          <button type="button" className="btn why-btn" onClick={openWhy}>
            {d.whyNoLight}
          </button>
          <button type="button" className="btn add-ghost" onClick={() => setAdding(true)}>
            {d.addAddress}
          </button>
        </div>
      )}

      {adding && (
        <div className="card add-form">
          <input
            className="input"
            type="text"
            value={query}
            placeholder={d.streetPlaceholder}
            autoFocus
            onChange={(e) => onQueryChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && picked) void savePicked();
            }}
          />
          {results !== null && results.length === 0 && query.trim().length >= 3 && (
            <p className="hint">{d.nothingFound}</p>
          )}
          {results?.map((m, i) => {
            const isPicked = picked === m;
            return (
              <button
                key={`${m.street}-${m.house}-${m.queue}-${i}`}
                type="button"
                className={isPicked ? 'search-item picked' : 'search-item'}
                onClick={() => setPicked(m)}
              >
                <span>
                  {m.street}, {m.house}
                </span>
                <span className="search-meta">
                  {d.queueSuffix(m.queue)}
                  {!m.exact && ' ⚠️'}
                </span>
              </button>
            );
          })}
          <div className="add-actions">
            <button
              type="button"
              className="btn primary"
              disabled={!picked || busy}
              onClick={() => void savePicked()}
            >
              {d.save}
            </button>
            <button type="button" className="btn" onClick={resetForm}>
              {d.cancel}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

// --- картка адреси ----------------------------------------------------------------

type CardProps = {
  a: SavedAddress;
  onMutated: () => void;
  onError: (msg: string) => void;
  d: Dict;
};

function AddressCard({ a, onMutated, onError, d }: CardProps) {
  const [renaming, setRenaming] = useState(false);
  const [label, setLabel] = useState(a.label);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);

  async function saveLabel(): Promise<void> {
    const next = label.trim();
    if (!next || next === a.label || busy) return;
    setBusy(true);
    try {
      await api.renameAddress(a.id, next.slice(0, 32));
      setRenaming(false);
      onMutated();
    } catch {
      onError(d.saveError);
    } finally {
      setBusy(false);
    }
  }

  async function remove(): Promise<void> {
    if (busy) return;
    setBusy(true);
    try {
      await api.deleteAddress(a.id);
      onMutated();
    } catch {
      onError(d.saveError);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <div className="addr-card">
      <div className="addr-head">
        <span className="addr-label">🏠 {a.label}</span>
      </div>
      <div className="addr-street">
        {a.city}, вул. {a.street}, {a.house}
        {a.queue && ` ${d.queueSuffix(a.queue)}`}
      </div>
      {!a.exact && <div className="addr-warn">{d.inexactWarn}</div>}

      {!renaming && !confirming && (
        <div className="addr-icons">
          <button
            type="button"
            className="icon-btn"
            aria-label={d.rename}
            title={d.rename}
            onClick={() => setRenaming(true)}
          >
            ✏️
          </button>
          <button
            type="button"
            className="icon-btn"
            aria-label={d.delete}
            title={d.delete}
            onClick={() => setConfirming(true)}
          >
            🗑️
          </button>
        </div>
      )}

      {renaming && (
        <div className="add-actions addr-edit-row">
          <input
            className="input"
            type="text"
            value={label}
            maxLength={32}
            autoFocus
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void saveLabel();
              if (e.key === 'Escape') setRenaming(false);
            }}
          />
          <button type="button" className="btn primary" disabled={busy} onClick={() => void saveLabel()}>
            {d.save}
          </button>
          <button type="button" className="btn" onClick={() => setRenaming(false)}>
            {d.cancel}
          </button>
        </div>
      )}

      {confirming && (
        <div className="confirm addr-edit-row">
          <span>{d.deleteConfirm}</span>
          <button type="button" className="btn small danger" disabled={busy} onClick={() => void remove()}>
            {d.delete}
          </button>
          <button type="button" className="btn small" onClick={() => setConfirming(false)}>
            {d.cancel}
          </button>
        </div>
      )}
    </div>
  );
}
