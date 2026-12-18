// Рядок підписки на чергу (ТЗ §11.1): «Ви отримуєте сповіщення для черги
// 5.2» + «Вимкнути» (миттєво, синхронізовано з ботом — POST /api/subscription).

import { useState } from 'react';
import { api } from '../api';
import type { Dict } from '../i18n';
import { hapticImpact } from '../tg';

type Props = {
  queue: string;
  subscribed: boolean; // чи є черга в settings.queues (явний вибір)
  onChanged: (queues: string[]) => void;
  d: Dict;
};

export default function SubscriptionRow({ queue, subscribed, onChanged, d }: Props) {
  const [busy, setBusy] = useState(false);

  async function toggle(): Promise<void> {
    if (busy) return;
    setBusy(true);
    hapticImpact('light');
    try {
      const res = await api.subscribe(queue, !subscribed);
      onChanged(res.queues);
    } catch {
      // Помилку показує App (тот same банер); стан не змінюємо.
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card sub-row">
      <span className="sub-text">{subscribed ? d.subOn(queue) : d.subOff}</span>
      <button type="button" className="btn small" disabled={busy} onClick={() => void toggle()}>
        {subscribed ? d.disable : d.enable}
      </button>
    </section>
  );
}
