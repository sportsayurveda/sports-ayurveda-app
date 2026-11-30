// Simple horizontal bar list, no chart library needed.
export default function Bars({ items, empty = 'No data' }: { items: [string, number][]; empty?: string }) {
  if (!items.length) return <p className="hint">{empty}</p>;
  const max = Math.max(...items.map((i) => i[1]), 1);
  return (
    <div>
      {items.map(([label, n]) => (
        <div className="bar" key={label}>
          <span className="lbl">{label}</span>
          <span className="track"><span className="fill" style={{ width: `${(n / max) * 100}%`, display: 'block' }} /></span>
          <span className="num">{n}</span>
        </div>
      ))}
    </div>
  );
}
