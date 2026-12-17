// A readable last resort when a page has no metadata or is still loading.
export function linkTitle(value) {
  let address;
  try { address = new URL(value); } catch { return ''; }
  if (!/^https?:$/.test(address.protocol) || address.username || address.password) return '';
  const site = address.hostname.replace(/^www\./, '').slice(0, 120);
  if (/(^|\.)pinterest\.(?:com|ca|co\.uk|[a-z]{2})$/.test(site) && /^\/pin\//.test(address.pathname)) return 'Pinterest pin';
  if (site==='pin.it') return 'Pinterest pin';
  const segment = address.pathname.split('/').filter(Boolean).pop();
  if (!segment) return site;
  let slug;
  try { slug = decodeURIComponent(segment).replace(/\.(?:html?|php|aspx?|pdf|png|jpe?g|webp|gif)$/i, ''); }
  catch { return site; }
  if (slug.length > 120 || /^(home|index|default|untitled|[a-f\d-]{12,})$/i.test(slug) ||
      !/\p{L}/u.test(slug) || /[^\p{L}\p{M}\d _-]/u.test(slug) || /[a-z\d]{20,}/i.test(slug)) return site;
  const words = slug.replace(/[-_ ]+/g, ' ').trim();
  return (words.charAt(0).toUpperCase() + words.slice(1)).slice(0, 120);
}

export function genericTitle(text) {
  return /^(?:home|untitled(?: document)?|index|just a moment\.*|access denied|(?:[a-z0-9-]+\.)+[a-z]{2,}|pinterest(?: pin)?|behance|pin (?:on|by|di|en|sur|auf|em|de|van) .+|收藏到\s*.+)$/i.test(text.trim());
}
