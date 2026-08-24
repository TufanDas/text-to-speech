import { useEffect, useState } from 'react';

/** Up to two initials from the display name, falling back to the email, then '?'. */
function initialsFor(user) {
  const words = (user?.displayName ?? '').trim().split(/\s+/).filter(Boolean);
  const initials = words
    .slice(0, 2)
    .map((word) => word[0])
    .join('');
  if (initials) return initials.toUpperCase();

  const email = (user?.email ?? '').trim();
  return email ? email[0].toUpperCase() : '?';
}

export default function Avatar({ user, size = 'md' }) {
  const url = user?.avatarUrl ?? null;
  const [broken, setBroken] = useState(false);

  // A fresh upload replaces avatarUrl, so give the new image its own chance to load.
  useEffect(() => setBroken(false), [url]);

  return (
    <span className={`avatar avatar--${size}`}>
      {url && !broken ? (
        <img className="avatar__image" src={url} alt="" onError={() => setBroken(true)} />
      ) : (
        <span className="avatar__initials">{initialsFor(user)}</span>
      )}
    </span>
  );
}
