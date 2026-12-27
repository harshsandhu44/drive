// The career's totals: titles, wins, podiums, points and best finish over every season so far, who
// you drive for now and until when, and each season's line.
import { LEVELS } from "@/race";
import { playerOf, summary, type World } from "@/world";

export default function CareerStats({ world }: { world: World }) {
  const me = playerOf(world)!;
  const s = summary(world);
  const tiles: [string, string | number][] = [
    ["Seasons", s.seasons],
    ["Titles", s.titles],
    ["Wins", s.wins],
    ["Podiums", s.podiums],
    ["Points", s.points],
    ["Best finish", s.best ? `P${s.best}` : "–"],
  ];
  return (
    <section aria-label="Career stats" className="mt-5">
      <p className="disp text-xl">Career</p>
      <p className="mt-1 text-sm text-soft">
        Age {me.age}
        {me.retired === undefined && (
          <>
            , {LEVELS[me.series].teams[me.team]} ({LEVELS[me.series].series}), contract to{" "}
            {me.until}
          </>
        )}
        .
      </p>
      <dl className="mt-3 grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {tiles.map(([k, v]) => (
          <div key={k} className="rounded-md px-2 py-2 ring-1 ring-paper/25">
            <dt className="text-xs text-soft">{k}</dt>
            <dd className="disp text-lg tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>
      {s.log.length > 0 && (
        <table className="mt-3 w-full text-left text-sm tabular-nums">
          <thead className="text-soft">
            <tr>
              <th>Year</th>
              <th>Series</th>
              <th>Team</th>
              <th>Pos</th>
              <th>Pts</th>
              <th>Wins</th>
            </tr>
          </thead>
          <tbody>
            {s.log.map((r) => (
              <tr key={r.year}>
                <td>{r.year}</td>
                <td>{LEVELS[r.series].series}</td>
                <td>{LEVELS[r.series].teams[r.team]}</td>
                <td>P{r.rank}</td>
                <td>{r.points}</td>
                <td>{r.wins}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
