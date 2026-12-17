// Shared by offline filtering and the signed-in semantic reranker.
function normalize(text) {
  return text.normalize('NFKC').toLowerCase()
    .replace(/橙色?|橘色/g,' orange ').replace(/蓝色?/g,' blue ').replace(/黄色?/g,' yellow ')
    .replace(/花卉|花朵?/g,' flower ').replace(/大号?|巨型/g,' large ').replace(/字母|字体|字/g,' letter ')
    .replace(/海报/g,' poster ').replace(/黑色?/g,' black ').replace(/白色?/g,' white ')
    .replace(/\b(big|huge|giant|oversi[sz]ed|massive|large|enormous)\b/g,'large')
    .replace(/\b(letters?|lettering|typefaces?|type|typography|typographic|fonts?|characters?)\b/g,'letter')
    .replace(/\b(flowers?|floral|blossoms?|blooms?)\b/g,'flower')
    .replace(/[^\p{L}\d]+/gu,' ').trim();
}

export function matches(text, query) {
  const raw = query.trim().toLowerCase();
  if (text.toLowerCase().includes(raw)) return true;
  const terms = normalize(raw);
  if (!terms) return false;
  const words = new Set(normalize(text).split(' '));
  return terms.split(' ').every(term=>words.has(term));
}
