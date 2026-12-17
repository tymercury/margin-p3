// These original design studies are the public demo. They never enter a user's account.
export const samples = [
  {
    title:'Forma', category:'Branding', project:'Exhibition identity', study:'forma',
    note:'I like how one repeated oval makes this orange poster feel like it’s moving.',
  },
  {
    title:'Serif', category:'Typography', project:'Type study', study:'type',
    note:'The big letters make it easy to compare the thick and thin strokes of the two A’s.',
  },
  {
    title:'Flora', category:'Editorial', project:'Botanical journal', study:'flora',
    note:'Cropping the blue flower at the edge makes it feel bigger than the cover.',
  }
].map(item => ({...item, url:new URL('/studies/' + item.study + '.webp', globalThis.location?.origin || 'https://example.org').href}));
