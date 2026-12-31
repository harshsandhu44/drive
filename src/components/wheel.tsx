import { useImperativeHandle, useRef, useState, type ReactNode, type Ref } from "react";
import { choosePlan, planLoss, planName, reply, TYRES, type Race, type Tyre } from "@/race";

export const PAGES = ["Strategy", "Power", "Tyres", "Radio"] as const;

export type WheelHandle = { update(race: Race): void; next(): void };

// What the Strategy and Radio pages show, rebuilt from the race and only re-rendered on a change.
type Plan = { tyres: Tyre[]; at: number[]; loss: number; cost: number; custom: boolean };
export type View = {
  plans: Plan[];
  // The race's laps, the laps you've done and the set you're on.
  laps: number;
  from: number;
  live: boolean;
  tyre: Tyre;
  on: number;
  offer: number;
  stop: number | null;
  log: { lap: number; text: string }[];
};
const EMPTY: View = {
  plans: [],
  laps: 0,
  from: 0,
  live: false,
  tyre: "medium",
  on: -1,
  offer: -1,
  stop: null,
  log: [],
};

const same = (a: Tyre[], b: Tyre[] | undefined) => a.join() === b?.join();
export const viewOf = (race: Race): View => {
  const me = race.racers.find((r) => r.id === 0)!;
  const { options } = me;
  return {
    laps: race.laps,
    from: race.t ? me.laps : 0,
    live: race.t > 0,
    tyre: me.tyre,
    plans: options.map((p) => ({
      tyres: p.tyres,
      at: p.at,
      loss: Math.round(planLoss(race, p) * 10) / 10,
      cost: p.cost,
      custom: !!p.custom,
    })),
    // The plan you're on: your choice, else whichever the car's plan matches.
    on: options.findIndex((p) => p && same(p.tyres, me.choice ?? me.plan)),
    offer: me.offer ? options.findIndex((p) => p && same(p.tyres, me.offer!.tyres)) : -1,
    stop: me.stops.find((n) => n > me.laps) ?? null,
    log: race.log.slice(-5).reverse(),
  };
};

const key =
  "min-h-9 rounded-sm px-2 text-xs font-semibold ring-1 ring-paper/25 active:scale-[.96] aria-pressed:bg-paper aria-pressed:text-ink";

// Your plans, A to C: what each runs, when it stops and what it gives away.
export function Plans({ view, pick }: { view: View; pick: (k: number) => void }) {
  return view.plans.map((p, i) => (
    <button
      key={planName(i)}
      type="button"
      aria-pressed={view.on === i}
      onClick={() => pick(i)}
      className={`${key} flex items-center justify-between gap-2 text-left ${view.offer === i ? "ring-slow motion-safe:animate-pulse" : ""}`}
    >
      <span>
        {planName(i)}
        {p.custom ? " ✎" : ""} · {p.tyres.map((t) => TYRES[t].name[0]).join(" → ")}
      </span>
      <span className="tabular-nums opacity-70">
        {p.at.length ? `L${p.at.join(", L")}` : "No stop"}
        {p.loss > 0 ? ` +${p.loss.toFixed(1)}s` : ""}
      </span>
    </button>
  ));
}

// The steering wheel's screen and its buttons: four pages, clicked, tapped or cycled with Q.
export function Wheel({
  ref,
  race: current,
  power,
  tyres,
  wing,
}: {
  ref: Ref<WheelHandle>;
  race: () => Race | null;
  power: ReactNode;
  tyres: ReactNode;
  wing: ReactNode;
}) {
  const [page, setPage] = useState(0);
  // On a phone the pages are shut until a tab (or Q) opens one; the same tab shuts it again.
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(EMPTY);
  const last = useRef("");
  const show = (race: Race) => {
    const next = viewOf(race);
    const text = JSON.stringify(next);
    if (text !== last.current) {
      last.current = text;
      setView(next);
    }
  };
  useImperativeHandle(ref, () => ({
    update: show,
    next: () => {
      setOpen(true);
      setPage((p) => (p + 1) % PAGES.length);
    },
  }));
  const act = (f: (race: Race) => void) => () => {
    const race = current();
    if (!race) return;
    f(race);
    show(race);
  };

  return (
    // Buttons don't take focus from a press, so Space stays Overtake.
    <div className="pointer-events-auto mt-2" onPointerDown={(e) => e.preventDefault()}>
      <div role="tablist" aria-label="Wheel pages" className="grid grid-cols-4 gap-0.5">
        {PAGES.map((name, i) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={page === i}
            onClick={() => {
              setOpen(!open || page !== i);
              setPage(i);
            }}
            className="min-h-8 border-b-2 border-transparent text-[11px] text-soft aria-selected:border-accent aria-selected:text-paper"
          >
            {name}
          </button>
        ))}
      </div>
      <div
        className={
          open
            ? "short:absolute short:right-full short:bottom-0 short:mr-1 short:max-h-48 short:w-60 short:overflow-y-auto short:bg-ink short:p-2 short:ring-1 short:ring-paper/15"
            : "small:hidden"
        }
      >
        <div role="tabpanel" hidden={page !== 0} className="mt-1.5 flex flex-col gap-1">
          <Plans view={view} pick={(i) => act((race) => choosePlan(race, i))()} />
          <p className="text-xs text-soft">
            {view.stop === null ? "No stop planned" : `Box at the end of lap ${view.stop}`}
          </p>
        </div>
        <div role="tabpanel" hidden={page !== 1} className="mt-1.5">
          {power}
        </div>
        <div role="tabpanel" hidden={page !== 2} className="mt-1.5">
          {tyres}
        </div>
        <div role="tabpanel" hidden={page !== 3} className="mt-1.5 flex flex-col gap-1.5">
          <ol className="flex max-h-24 flex-col gap-1 overflow-y-auto text-xs leading-snug">
            {view.log.map((m, i) => (
              <li key={`${m.lap}-${i}`} className={i ? "text-soft" : "text-paper"}>
                <span className="tabular-nums">L{m.lap}</span> {m.text}
              </li>
            ))}
            {!view.log.length && <li className="text-soft">Radio&apos;s quiet.</li>}
          </ol>
          <div className="grid grid-cols-3 gap-1">
            <button type="button" className={key} onClick={act((r) => reply(r, "tyres"))}>
              Tyres gone
            </button>
            <button type="button" className={key} onClick={act((r) => reply(r, "box"))}>
              Box me
            </button>
            <button type="button" className={key} onClick={act((r) => reply(r, "stay"))}>
              Stay out
            </button>
          </div>
        </div>
        {wing}
      </div>
    </div>
  );
}
