"use client";
// The race strategy screen, laid out like a racing game's: a card for each of your plans A to C with
// its stops, laps, projected time and a tyre-life chart, a stint editor for any of them, and the one
// you pick is the one you race. Used on the grid screen and from the pit wall while paused.
import { useState } from "react";
import { planName, TYRES, type Custom, type Plan, type Stint, type Tyre } from "@/race";

const FILL: Record<Tyre, string> = {
  soft: "#ff453a",
  medium: "#ffd12e",
  hard: "#ececea",
  inter: "#1f9d55",
  wet: "#5b9dff",
};
const INK: Record<Tyre, string> = {
  soft: "text-red",
  medium: "text-slow",
  hard: "text-paper",
  inter: "text-go",
  wet: "text-[#5b9dff]",
};
const letter = (t: Tyre) => t[0]!.toUpperCase();
const clock = (ms: number) => {
  const s = Math.round(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = String(Math.floor((s % 3600) / 60)).padStart(h ? 2 : 1, "0");
  return `${h ? `${h}:` : ""}${m}:${String(s % 60).padStart(2, "0")}`;
};
const btn =
  "min-h-9 rounded-sm px-2.5 text-xs font-semibold ring-1 ring-paper/25 active:scale-[.96] disabled:opacity-40";

export type Evaluate = (c: Custom) => { plan: Plan; stints: Stint[] } | { why: string };
type Props = {
  plans: Plan[];
  // The plan in force (-1 before one's picked), the race's laps and where you are in it.
  on: number;
  laps: number;
  from: number;
  // A plan's projected race time, ms.
  time: (p: Plan) => number;
  evaluate: Evaluate;
  // The compounds to pick from, and the set you're on once racing (the first stint's).
  tyres: Tyre[];
  fixed: Tyre | null;
  pick: (k: number) => void;
  // Writing plan k (null: the engineer's again): why it can't be, or null.
  edit: (k: number, c: Custom | null) => string | null;
};

// A plan's tyre life by stint: each a sawtooth in its compound's colour, the pit laps under it.
function Chart({ stints, laps, from }: { stints: Stint[]; laps: number; from: number }) {
  const [W, H] = [300, 70];
  const x = (lap: number) => (lap / laps) * W;
  const y = (life: number) => H - 6 - Math.max(0, life) * (H - 14);
  return (
    <svg
      viewBox={`0 0 ${W} ${H + 12}`}
      className="w-full"
      role="img"
      aria-label="Tyre life by stint"
    >
      {from > 0 && <rect x={0} y={0} width={x(from)} height={H} fill="#ffffff" opacity={0.06} />}
      {stints.map((s, i) => (
        <g key={i}>
          <polygon
            points={`${x(s.from)},${y(s.life[0])} ${x(s.to)},${y(s.life[1])} ${x(s.to)},${H - 6} ${x(s.from)},${H - 6}`}
            fill={FILL[s.tyre]}
            opacity={0.35}
          />
          <polyline
            points={`${x(s.from)},${y(s.life[0])} ${x(s.to)},${y(s.life[1])}`}
            fill="none"
            stroke={FILL[s.tyre]}
            strokeWidth={2}
          />
          <text
            x={(x(s.from) + x(s.to)) / 2}
            y={H - 12}
            textAnchor="middle"
            fontSize={9}
            fill="#ececea"
          >
            {s.to - s.from}
          </text>
          {i > 0 && (
            <text x={x(s.from)} y={H + 8} textAnchor="middle" fontSize={8} fill="#9ba1a9">
              {s.from}
            </text>
          )}
        </g>
      ))}
      <line x1={0} y1={H - 6} x2={W} y2={H - 6} stroke="#9ba1a9" strokeWidth={0.5} />
    </svg>
  );
}

// The stint editor: each stint's compound, each stop's lap, a stop added or taken off, and what the
// plan comes to as it stands.
function Editor({
  start,
  laps,
  from,
  tyres,
  fixed,
  evaluate,
  time,
  save,
  cancel,
}: {
  start: Custom;
  laps: number;
  from: number;
  tyres: Tyre[];
  fixed: Tyre | null;
  evaluate: Evaluate;
  time: (p: Plan) => number;
  save: (c: Custom) => string | null;
  cancel: () => void;
}) {
  const [c, setC] = useState<Custom>(start);
  const [err, setErr] = useState<string | null>(null);
  const res = evaluate(c);
  const set = (next: Custom) => {
    setC(next);
    setErr(null);
  };
  const lastStart = c.at.at(-1) ?? from;
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-md p-2.5 ring-1 ring-paper/25">
      {c.tyres.map((t, i) => (
        <div key={i} className="flex flex-wrap items-center gap-2">
          <span className="w-14 text-xs text-soft">Stint {i + 1}</span>
          <div role="radiogroup" aria-label={`Stint ${i + 1} compound`} className="flex gap-1">
            {tyres.map((o) => (
              <button
                key={o}
                type="button"
                role="radio"
                aria-checked={t === o}
                disabled={i === 0 && fixed !== null && o !== fixed}
                onClick={() => set({ ...c, tyres: c.tyres.map((x, k) => (k === i ? o : x)) })}
                className={`${btn} ${INK[o]} aria-checked:bg-lamp aria-checked:ring-paper`}
              >
                {letter(o)}
              </button>
            ))}
          </div>
          {i < c.at.length && (
            <span className="ml-auto flex items-center gap-1 text-xs tabular-nums">
              box end of lap
              <button
                type="button"
                aria-label={`Stop ${i + 1} a lap earlier`}
                onClick={() => set({ ...c, at: c.at.map((x, k) => (k === i ? x - 1 : x)) })}
                className={btn}
              >
                −
              </button>
              <span className="w-6 text-center text-paper">{c.at[i]}</span>
              <button
                type="button"
                aria-label={`Stop ${i + 1} a lap later`}
                onClick={() => set({ ...c, at: c.at.map((x, k) => (k === i ? x + 1 : x)) })}
                className={btn}
              >
                +
              </button>
            </span>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={c.at.length >= 3 || laps - lastStart < 4}
          onClick={() => {
            const mid = Math.round((lastStart + laps) / 2);
            const other = tyres.find((o) => o !== c.tyres.at(-1)) ?? c.tyres.at(-1)!;
            set({ at: [...c.at, mid], tyres: [...c.tyres, other] });
          }}
          className={btn}
        >
          Add stop
        </button>
        <button
          type="button"
          disabled={c.at.length === 0}
          onClick={() => set({ at: c.at.slice(0, -1), tyres: c.tyres.slice(0, -1) })}
          className={btn}
        >
          Remove last stop
        </button>
        <span className={`ml-auto text-xs tabular-nums ${"why" in res ? "text-red" : "text-soft"}`}>
          {"why" in res ? res.why : `Projected ${clock(time(res.plan))}`}
        </span>
      </div>
      {err && <p className="text-xs text-red">{err}</p>}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={"why" in res}
          onClick={() => {
            const why = save(c);
            if (why) setErr(why);
          }}
          className={`${btn} bg-paper text-ink`}
        >
          Save plan
        </button>
        <button type="button" onClick={cancel} className={btn}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export function Strategy({
  plans,
  on,
  laps,
  from,
  time,
  evaluate,
  tyres,
  fixed,
  pick,
  edit,
}: Props) {
  const [editing, setEditing] = useState(-1);
  return (
    <div className="flex flex-col gap-2">
      {plans.map((p, k) => {
        const res = evaluate({ tyres: p.tyres, at: p.at });
        return (
          <div
            key={k}
            className={`rounded-md p-2.5 ring-1 ${on === k ? "bg-lamp ring-paper" : "ring-paper/25"}`}
          >
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="disp text-lg leading-none">Plan {planName(k)}</span>
              {p.custom && <span className="text-xs text-go">Customised ✓</span>}
              {on === k && <span className="text-xs text-go">Selected ✓</span>}
              <span className="ml-auto flex gap-3 text-sm tabular-nums">
                <span>
                  <span className="text-xs text-soft">Stops </span>
                  {p.at.length}
                </span>
                <span>
                  <span className="text-xs text-soft">Laps </span>
                  {laps}
                </span>
                <span>
                  <span className="text-xs text-soft">Time </span>
                  {clock(time(p))}
                </span>
              </span>
            </div>
            <p className="mt-1 flex items-center gap-1 text-xs">
              {p.tyres.map((t, i) => (
                <span key={i} className="flex items-center gap-1">
                  {i > 0 && <span className="text-soft">→ L{p.at[i - 1]}</span>}
                  <span className={`font-semibold ${INK[t]}`}>{TYRES[t].name}</span>
                </span>
              ))}
            </p>
            {"stints" in res && <Chart stints={res.stints} laps={laps} from={from} />}
            <div className="mt-1 flex gap-2">
              <button
                type="button"
                aria-pressed={on === k}
                onClick={() => pick(k)}
                className={`${btn} aria-pressed:bg-paper aria-pressed:text-ink`}
              >
                {on === k ? "Selected" : "Select"}
              </button>
              <button
                type="button"
                aria-expanded={editing === k}
                onClick={() => setEditing(editing === k ? -1 : k)}
                className={btn}
              >
                Edit strategy
              </button>
              {p.custom && (
                <button type="button" onClick={() => edit(k, null)} className={btn}>
                  Reset
                </button>
              )}
            </div>
            {editing === k && (
              <Editor
                key={`${k}${p.tyres.join()}${p.at.join()}`}
                start={{ tyres: p.tyres, at: p.at }}
                laps={laps}
                from={from}
                tyres={tyres}
                fixed={fixed}
                evaluate={evaluate}
                time={time}
                save={(c) => {
                  const why = edit(k, c);
                  if (!why) setEditing(-1);
                  return why;
                }}
                cancel={() => setEditing(-1)}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
