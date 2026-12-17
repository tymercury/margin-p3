// Search only the four visible text fields on a library card.
export function matches(item, query) {
  const keyword = query.trim().toLowerCase();
  return !keyword || [item.title, item.note, item.project, item.category]
    .some(value => (value || '').toLowerCase().includes(keyword));
}
