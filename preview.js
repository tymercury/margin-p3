import { lookup } from 'node:dns/promises';
import { get as httpsGet } from 'node:https';
import { get as httpGet } from 'node:http';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';
import { Parser } from 'htmlparser2';

// Only contact public web hosts. Pin the checked address to the socket on every hop.
export async function destination(value, resolve = lookup) {
  const url = new URL(value);
  const host = url.hostname.replace(/\.$/, '');
  if (url.href.length > 2048 || !['https:', 'http:'].includes(url.protocol) ||
    url.port || url.username || url.password || isIP(host) || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host) ||
    /\.(local|localhost|internal|home|lan)$/i.test(host)) throw Error('Unsupported host');
  const records = await resolve(host, { all: true, family: 4 });
  if (!records.length || records.some(r => !ipaddr.IPv4.isValid(r.address) ||
    ipaddr.parse(r.address).range() !== 'unicast' || r.address === '168.63.129.16')) throw Error('Non-public IP');
  return { url, address: records[0].address };
}
const raster = /^image\/(jpeg|png|webp|avif|gif)$/i;
async function read(value, signal, redirects = 3) {
  const { url, address } = await destination(value);
  const get = url.protocol === 'https:' ? httpsGet : httpGet;
  const response = await new Promise((ok, fail) => {
    get(url, { signal, agent: false, family: 4,
      lookup: (_host, _options, next) => next(null, address, 4),
      headers: { 'User-Agent': 'Margin/1.0 (design reference preview)', Accept: 'text/html,image/*' }
    }, ok).on('error', fail);
  });
  const type = response.headers['content-type']?.split(';')[0].trim() || '';
  if (redirects && [301,302,303,307,308].includes(response.statusCode) && response.headers.location) {
    response.destroy();
    return read(new URL(response.headers.location, url), signal, redirects - 1);
  }
  if (response.statusCode !== 200 || !(raster.test(type) || type === 'text/html' || type === 'application/xhtml+xml')) {
    response.destroy();
    throw Error('No preview');
  }
  const limit = raster.test(type) ? 3 * 1024 * 1024 : 320 * 1024;
  let size = 0;
  const chunks = [];
  for await (const chunk of response) {
    size += chunk.length;
    chunks.push(chunk);
    if (size > limit) {
      if (raster.test(type)) throw Error('Large image');
      break;
    }
  }
  return { data: Buffer.concat(chunks), url, type };
}

export function extract(html, url) {
  const tags = {};
  let title = '', inTitle = false, heading = '', inHeading = false;
  let paragraph = '', inParagraph = false, ignored = 0;
  const ignore = new Set(['script','style','nav','footer','form','template','noscript']);
  const parser = new Parser({
    onopentag(name, attrs) {
      if (ignore.has(name)) ignored++;
      if (ignored) return;
      if (name === 'p' && paragraph.trim().length < 30) inParagraph = true;
      if (name === 'title') inTitle = true;
      if (name === 'h1' && !heading.trim()) inHeading = true;
      if (name !== 'meta') return;
      const key = (attrs.property || attrs.name || '').toLowerCase();
      if (/^(og:title|twitter:title|description|og:description|twitter:description|og:image(:url|:secure_url)?|twitter:image(:src)?)$/.test(key) && attrs.content) tags[key] ||= attrs.content;
    },
    ontext(text) {
      if (ignored) return;
      if (inParagraph && paragraph.length<500) paragraph += text;
      if (inTitle) title += text;
      if (inHeading) heading += text;
    },
    onclosetag(name) {
      if (ignore.has(name)) ignored = Math.max(0,ignored-1);
      if (name === 'p' && inParagraph) { inParagraph=false; paragraph+=' '; }
      if (name === 'title') inTitle = false;
      if (name === 'h1') inHeading = false;
    }
  });
  parser.end(html);
  const candidates = [tags['og:title'], tags['twitter:title'], title, heading];
  title = candidates.map(text => (text || '').replace(/\s+/g, ' ').trim())
    .find(text => text && !/^(home|untitled( document)?|index|just a moment\.*|access denied)$/i.test(text))
    ?.slice(0,120) || '';
  const description = (tags['og:description'] || tags.description || tags['twitter:description'] || (paragraph.trim().length >= 30 ? paragraph : '')).replace(/\s+/g,' ').trim().slice(0,480);
  const extra = description ? { description } : {};
  const image = tags['og:image:secure_url'] || tags['og:image'] || tags['og:image:url'] || tags['twitter:image'] || tags['twitter:image:src'];
  try { if (image) return { title, ...extra, image: new URL(image, url).href }; } catch {}
  return { title, ...extra };
}

export async function thumbnail(bytes) {
  const { default: sharp } = await import('sharp');
  const image = sharp(bytes, { limitInputPixels: 16000000, failOn: 'error' });
  const { format } = await image.metadata();
  if (!['jpeg','png','gif','webp','heif'].includes(format)) throw Error('Unsupported image');
  const resized = await image.rotate().resize(400,300,{ fit:'inside',withoutEnlargement:true }).webp({quality:74}).toBuffer();
  if (resized.length > 60000) throw Error('Oversize preview');
  return 'data:image/webp;base64,' + resized.toString('base64');
}

export async function preview(value) {
  const signal = AbortSignal.timeout(5800);
  const result = { title:'', preview:'' };
  try {
    let page = await read(value, signal);
    if (!raster.test(page.type)) {
      const meta = extract(page.data.toString('utf8'),page.url);
      result.title = meta.title;
      if (meta.description) result.description = meta.description;
      if (!meta.image) return result;
      page = await read(meta.image,signal);
    }
    if (raster.test(page.type)) result.preview = await thumbnail(page.data);
  } catch { /* A page can block previews. Keep the manual form usable. */ }
  return result;
}
