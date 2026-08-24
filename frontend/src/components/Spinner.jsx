export default function Spinner({ page = false, label = 'Loading' }) {
  return (
    <div className={page ? 'spinner spinner--page' : 'spinner'} role="status">
      <span className="visually-hidden">{label}</span>
    </div>
  );
}
