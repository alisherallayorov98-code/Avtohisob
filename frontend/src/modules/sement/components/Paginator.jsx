export default function Paginator({ total, page, setPage, pageSize = 100 }) {
  if (total <= pageSize) return null;
  const pages = Math.ceil(total / pageSize);
  return (
    <div className="pgn">
      <span>{total} tadan {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)}</span>
      <button onClick={() => setPage(1)} disabled={page === 1}>Boshi</button>
      <button onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>Oldingi</button>
      <button onClick={() => setPage(p => Math.min(pages, p + 1))} disabled={page === pages}>Keyingi</button>
      <button onClick={() => setPage(pages)} disabled={page === pages}>Oxiri</button>
    </div>
  );
}
