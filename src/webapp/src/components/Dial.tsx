// Циферблат доби (ТЗ §11.1): коло 24 год; жовті дуги — є світло (#FFC23D),
// темні — відключення (#1F1F1F темна / #FFFFFF світла тема, §11.4);
// позначки 00/06/12/18 + годинні насічки; поточний час — біла крапка на колі
// зі стрілкою; плавне обертання 300 мс при відкритті. Центр: статус + час +
// зворотний відлік. Геометрія відтворює оригінальний бот (еталонний скриншот):
// товсте кільце 28, зовнішній радіус 136, внутрішній 108 (у viewBox 330×330).

import { useEffect, useMemo, useState } from 'react';
import type { TimeRange } from '../api';
import type { Dict } from '../i18n';
import { hhmmToMin, minToHhmm, fmtDuration } from '../time';

const R = 122; // середина кільця (між 108 і 136)
const STROKE = 28; // товщина кільця
const OUTER = R + STROKE / 2; // 136
const SIZE = 330; // viewBox SIZE×SIZE, центр у (0,0) — місце під підписи 00/06/12/18

/** Кут (град) для хвилин доби; 0° = верх (00:00), за годинниковою. */
function degOf(min: number): number {
  return (min / 1440) * 360;
}

/** Точка на колі радіуса r під кутом a (град; 0° — верх). */
function polar(r: number, a: number): [number, number] {
  const t = ((a - 90) * Math.PI) / 180;
  return [r * Math.cos(t), r * Math.sin(t)];
}

/** Дуга кільця від a0 до a1 (град) як SVG path; sweep=1 (за годинниковою). */
function arcPath(r: number, a0: number, a1: number): string {
  const span = a1 - a0;
  if (span >= 359.999) {
    // Повне коло — path дугою не малюється, повертаємо два півкола.
    const top = `M 0 ${-r} A ${r} ${r} 0 1 1 0 ${r}`;
    const bottom = `A ${r} ${r} 0 1 1 0 ${-r}`;
    return `${top} ${bottom}`;
  }
  const [x0, y0] = polar(r, a0);
  const [x1, y1] = polar(r, a1);
  const large = span > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

export type DialState = {
  /** Чи є світло зараз. */
  hasPower: boolean;
  /** Поточний інтервал відключення (якщо зараз без світла). */
  current: TimeRange | null;
  /** Наступне відключення після зараз (хв), null — до кінця доби відключень немає. */
  nextOutageMin: number | null;
};

/** Стан циферблата для моменту `nowMin` за переліком відключень. */
export function dialState(ranges: TimeRange[], nowMin: number): DialState {
  let current: TimeRange | null = null;
  let nextOutageMin: number | null = null;
  for (const r of ranges) {
    const s = hhmmToMin(r.start);
    const e = hhmmToMin(r.end);
    if (s <= nowMin && nowMin < e) current = r;
    else if (s > nowMin && (nextOutageMin === null || s < nextOutageMin)) nextOutageMin = s;
  }
  return { hasPower: current === null, current, nextOutageMin };
}

type Props = {
  ranges: TimeRange[];
  /** Скасовані сьогодні інтервали — пунктирна бірюзова дуга (як в оригіналі). */
  cancelledRanges?: TimeRange[];
  nowMin: number;
  d: Dict;
  /** Анімація обертання стрілки при відкритті/зміні вкладки (300 мс). */
  animateKey?: string;
};

export default function Dial({ ranges, cancelledRanges = [], nowMin, d, animateKey }: Props) {
  const st = useMemo(() => dialState(ranges, nowMin), [ranges, nowMin]);

  // Плавне обертання до поточного часу при відкритті (300 мс, ТЗ §11.1):
  // спочатку 0°, потім цільовий кут — CSS-transition на <g>.
  const [angle, setAngle] = useState(0);
  useEffect(() => {
    setAngle(0);
    const id = requestAnimationFrame(() => setAngle(degOf(nowMin)));
    return () => cancelAnimationFrame(id);
  }, [nowMin, animateKey]);

  const outageArcs = useMemo(
    () =>
      ranges.map((r, i) => ({
        key: i,
        path: arcPath(R, degOf(hhmmToMin(r.start)), degOf(hhmmToMin(r.end))),
      })),
    [ranges],
  );
  // Точки скасованих інтервалів — рівномірно по дузі в центрі кільця
  // (радіус R, дрібні r=3): не торкаються країв кільця й тексту в центрі.
  const cancelledDots = useMemo(() => {
    const dots: { key: string; x: number; y: number }[] = [];
    const STEP = 16; // відстань між центрами крапок, px
    cancelledRanges.forEach((r, i) => {
      const a0 = degOf(hhmmToMin(r.start));
      const a1 = degOf(hhmmToMin(r.end));
      const span = a1 - a0;
      if (span <= 0) return;
      const arcLen = (span / 360) * 2 * Math.PI * R;
      const n = Math.max(1, Math.round(arcLen / STEP));
      for (let k = 0; k < n; k++) {
        const a = a0 + (span * (k + 0.5)) / n;
        const [x, y] = polar(R, a);
        dots.push({ key: `${i}-${k}`, x, y });
      }
    });
    return dots;
  }, [cancelledRanges]);

  // Центр: три рядки тексту.
  let line2 = '';
  let line3 = '';
  if (st.hasPower) {
    if (st.nextOutageMin !== null) {
      line2 = d.until(minToHhmm(st.nextOutageMin));
      line3 = d.outageIn(fmtDuration(st.nextOutageMin - nowMin, d));
    } else {
      line2 = d.lightAllDay;
      line3 = '';
    }
  } else if (st.current) {
    // Як в оригіналі: під час відключення — «до HH:MM» (коли повернеться світло).
    line2 = d.until(st.current.end);
    line3 = d.stillLeft(fmtDuration(hhmmToMin(st.current.end) - nowMin, d));
  }

  // Годинні насічки (кожні 15°), крім 00/06/12/18 — там довші білі риски.
  const minorTicks = Array.from({ length: 24 }, (_, h) => h).filter((h) => h % 6 !== 0);
  const majorMarks = [
    { min: 0, label: '00' },
    { min: 360, label: '06' },
    { min: 720, label: '12' },
    { min: 1080, label: '18' },
  ];

  return (
    <div className="dial-wrap">
      <svg
        viewBox={`${-SIZE / 2} ${-SIZE / 2} ${SIZE} ${SIZE}`}
        className="dial"
        role="img"
        aria-label={st.hasPower ? d.lightIs : d.noLight}
      >
        {/* Жовта база — «світло» (фіксована палітра §11.4) */}
        <circle r={R} fill="none" stroke="var(--light-arc)" strokeWidth={STROKE} />
        {/* Дуги відключень — темні (§11.4: #1F1F1F / #FFFFFF) */}
        {outageArcs.map((a) => (
          <path key={a.key} d={a.path} fill="none" stroke="var(--outage)" strokeWidth={STROKE} />
        ))}
        {/* Скасовані інтервали — рівні бірюзові крапки по колу */}
        {cancelledDots.map((p) => (
          <circle key={p.key} cx={p.x} cy={p.y} r={3} fill="#2dd4bf" />
        ))}
        {/* Годинні насічки (короткі, приглушені) */}
        {minorTicks.map((h) => {
          const a = degOf(h * 60);
          const [x0, y0] = polar(OUTER + 2.5, a);
          const [x1, y1] = polar(OUTER + 7.5, a);
          return (
            <line
              key={`t${h}`}
              x1={x0}
              y1={y0}
              x2={x1}
              y2={y1}
              className="dial-tick-minor"
            />
          );
        })}
        {/* Позначки 00/06/12/18: біла риска + сірий підпис */}
        {majorMarks.map((m) => {
          const a = degOf(m.min);
          const [x0, y0] = polar(OUTER + 4, a);
          const [x1, y1] = polar(OUTER + 12, a);
          const [lx, ly] = polar(OUTER + 22, a);
          return (
            <g key={m.label}>
              <line x1={x0} y1={y0} x2={x1} y2={y1} className="dial-tick-major" />
              <text
                x={lx}
                y={ly}
                textAnchor="middle"
                dominantBaseline="central"
                className="dial-mark"
              >
                {m.label}
              </text>
            </g>
          );
        })}
        {/* Поточний час: біла крапка на кільці (з «вирізом» кольору фону) +
            стрілка всередину; обертання 300 мс */}
        <g
          className="dial-now"
          style={{
            transform: `rotate(${angle}deg)`,
            transition: 'transform 300ms ease-out',
          }}
        >
          <line
            x1={0}
            y1={-(R - 40)}
            x2={0}
            y2={-(R - 11)}
            stroke="#ffffff"
            strokeWidth={3}
            strokeLinecap="butt"
          />
          <circle
            cx={0}
            cy={-R}
            r={10.5}
            fill="var(--bg)"
            stroke="#ffffff"
            strokeWidth={3}
          />
        </g>
      </svg>
      <div className="dial-center">
        <div className={`dial-status ${st.hasPower ? 'ok' : 'off'}`}>
          {st.hasPower ? d.lightIs : d.noLight}
        </div>
        {line2 && <div className="dial-line2">{line2}</div>}
        {line3 && <div className="dial-line3">{line3}</div>}
      </div>
    </div>
  );
}
