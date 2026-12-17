// These original design studies are the public demo. They never enter a user's account.
export const samples = [
  {
    title:'Forma', category:'Branding', project:'Exhibition identity', study:'forma',
    note:'Repeating one oval creates movement without adding a second ink colour.',
  },
  {
    title:'Serif', category:'Typography', project:'Type study', study:'type',
    note:'Compare the weight of the capital A with the thin stroke at the top of the lowercase a.',
  },
  {
    title:'Flora', category:'Editorial', project:'Botanical journal', study:'flora',
    note:'Cropping the pale blue petals at the edge makes the flower feel bigger than the cover.',
  }
].map(item => ({...item, url:new URL('/studies/' + item.study + '.webp', location.origin).href}));
