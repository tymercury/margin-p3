import { cloudflare, semanticRanker } from './ai.js';
import { linkTitle } from './public/link-title.js';
import { preview, thumbnail } from './preview.js';
import express from 'express';
import mongoose from 'mongoose';
import { authConfig, mountAuth, requireOwner } from './auth.js';

export const categories = ['Typography', 'Branding', 'Packaging', 'UI & Web', 'Editorial', 'Motion'];
const httpUrl = value => {
  try { const url = new URL(value); return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password; }
  catch { return false; }
};
const schema = new mongoose.Schema({
  ownerId: { type: String, required: true, immutable: true, select: false },
  title: { type: String, required: true, trim: true, maxlength: 120 },
  url: { type: String, required: true, trim: true, maxlength: 2000, validate: httpUrl },
  category: { type: String, required: true, enum: categories },
  project: { type: String, trim: true, maxlength: 80, default: '' },
  note: { type: String, default: '', trim: true, maxlength: 1200 },
  preview: { type: String, maxlength: 81000, default: '', select: false },
  aiDescription: { type:String, trim:true, maxlength:260, default:'' },
  previewRemoved: {type:Boolean,default:false},
  hasPreview: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'references', strict: 'throw' });
schema.index({ ownerId: 1, deletedAt: 1, createdAt: -1, _id: -1 });
schema.set('toJSON', { transform(_doc, data) { delete data.ownerId; delete data.preview; return data; } });
export const Reference = mongoose.models.Reference || mongoose.model('Reference', schema);
let connection;
async function connect() {
  if (!process.env.MONGODB_URI) throw Object.assign(new Error('Database is not configured'), { code: 'NO_DATABASE' });
  connection ??= mongoose.connect(process.env.MONGODB_URI, { dbName: 'margin_p3', serverSelectionTimeoutMS: 8000 }).catch(error => { connection = null; throw error; });
  await connection;
  return mongoose.connection;
}
async function safePreview(data) {
  try {
    if (typeof data !== 'string' || data.length > 100000 || !/^data:image\/(?:webp|png|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(data)) throw Error();
    return await thumbnail(Buffer.from(data.split(',')[1], 'base64'));
  } catch { throw Object.assign(new Error('Invalid preview.'), { status:400 }); }
}
async function fields(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw Object.assign(new Error('Please send a reference object.'), { status: 400 });
  const result = {};
  for (const key of ['title', 'url', 'category', 'project', 'note']) {
    if (body[key] !== undefined && typeof body[key] !== 'string') throw Object.assign(new Error(`${key} must be text.`), { status: 400 });
    if (key === 'note' && body.note === undefined) continue;
    result[key] = body[key] ?? '';
  }
  if (body.aiDescription !== undefined) {
    if (typeof body.aiDescription !== 'string' || body.aiDescription.length > 260) throw Object.assign(new Error('Invalid description'),{status:400});
    result.aiDescription = body.aiDescription;
  }
  if (!result.title.trim()) result.title = linkTitle(result.url);
  if (body.preview !== undefined) {
    if (body.preview === '') result.preview = '';
    else {
      result.preview = await safePreview(body.preview);
    }
    result.hasPreview = !!result.preview;
    result.previewRemoved = !result.hasPreview && body.previewRemoved===true;
  }
  return result;
}
export function createApp({ model = Reference, database = connect, config = authConfig(), ai = cloudflare(), readPage = preview } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
    next();
  });
  app.use(express.json({ limit: '128kb' }));
  app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  app.locals.origin = config?.baseURL;
  app.locals.aiEnabled = !!ai;
  const rank = semanticRanker(ai);
  mountAuth(app, config);
  app.get('/api/health', async (req, res) => { const db = await database(); await db.db.command({ ping: 1 }); res.json({ status: 'connected' }); });
  const budgets = new Map();
  function limit(group, max) {
    return (req,res,next) => {
      const key = group + ':' + res.locals.ownerId;
      const now = Date.now();
      for (const [user,window] of budgets) if (window.until < now) budgets.delete(user);
      const budget = budgets.get(key) || { count:0, until:now + 60000 };
      budgets.set(key,budget);
      if (++budget.count > max) return res.status(429).json({error:'Try again in a minute.'});
      next();
    };
  }
  const validLink = url => typeof url === 'string' && url.length <= 2000 && httpUrl(url);
  app.post('/api/preview', requireOwner, limit('preview',30), async (req, res) => {
    if (!validLink(req.body?.url)) return res.sendStatus(400);
    res.json(await readPage(req.body.url));
  });
  app.post('/api/suggest', requireOwner, limit('suggest',6), async (req,res) => {
    if (!validLink(req.body?.url)) return res.sendStatus(400);
    if (ai) {
      try {
        const page = req.body.preview ? {preview:await safePreview(req.body.preview)} : await readPage(req.body.url);
        if (req.body.preview === '') delete page.preview;
        const suggestion = await ai.suggest(page,categories);
        if (suggestion) return res.json(suggestion);
        return res.status(422).json({error:'Paste a screenshot or choose an image, then try again.'});
      } catch (error) { if (error.status === 400) return res.status(400).json({error:'Invalid preview.'}); }
    }
    res.status(503).json({error:'AI is unavailable. You can still save manually.'});
  });
  app.use('/api/references', requireOwner, async (req, res, next) => { await database(); next(); });
  app.post('/api/references/semantic', limit('semantic',12), async(req,res)=>{
    const query = req.body?.query;
    if (typeof query !== 'string' || !query.trim() || query.length>300) return res.status(400).json({error:'Enter a search of up to 300 characters.'});
    if (ai) {
      const ownerId = res.locals.ownerId;
      const rows = await model.find({ownerId,deletedAt:null}).select('_id title category aiDescription').lean();
      try {
        const ids = rows.length ? await rank(rows,query.trim(),ownerId) : [];
        return res.json({ids});
      } catch { /* Leave keyword search available. */ }
    }
    res.status(503).json({error:'Semantic search is unavailable. Showing keyword matches.'});
  });
  app.get('/api/references', async (req, res) => {
    const items = await model.find({ ownerId: res.locals.ownerId, deletedAt: null }).sort({ createdAt: -1, _id: -1 }).lean();
    res.json(items);
  });
  app.post('/api/references', async (req, res) => {
    const item = await model.create({ ...await fields(req.body), ownerId: res.locals.ownerId });
    res.status(201).json(item);
  });
  app.param('id', (req, res, next, id) => {
    if (!/^[a-f0-9]{24}$/i.test(id)) return res.status(400).json({ error: 'Invalid reference ID.' });
    next();
  });
  app.get('/api/references/:id/preview', async (req,res) => {
    const row = await model.findOne({ _id:req.params.id, ownerId:res.locals.ownerId, deletedAt:null }).select('+preview').lean();
    if (!row?.preview) return res.sendStatus(404);
    res.json({preview:row.preview});
  });
  app.put('/api/references/:id', async (req, res) => {
    const data = await fields(req.body);
    const version = req.body.__v;
    if (!Number.isInteger(version) || version < 0) return res.status(400).json({ error: 'Reload the reference before editing.' });
    // Validate the complete replacement before applying an atomic version check.
    await new Reference({ ...data, ownerId: res.locals.ownerId }).validate();
    const item = await model.findOneAndUpdate({ _id: req.params.id, ownerId: res.locals.ownerId, deletedAt: null, __v: version }, { $set: data, $inc: { __v: 1 } }, { returnDocument: 'after', runValidators: true });
    if (!item) return res.status(409).json({ error: 'This reference changed or was removed. Reload the library before editing again.' });
    res.json(item);
  });
  app.delete('/api/references/:id', async (req, res) => {
    await model.updateOne({ _id: req.params.id, ownerId: res.locals.ownerId, deletedAt: null }, { $set: { deletedAt: new Date() }, $inc: { __v: 1 } });
    res.status(204).end();
  });
  app.post('/api/references/:id/restore', async (req, res) => {
    const item = await model.findOneAndUpdate({ _id: req.params.id, ownerId: res.locals.ownerId, deletedAt: { $ne: null } }, { $set: { deletedAt: null }, $inc: { __v: 1 } }, { returnDocument: 'after' });
    if (!item) return res.status(404).json({ error: 'Reference could not be restored.' });
    res.json(item);
  });
  app.use('/api', (req, res) => res.status(404).json({ error: 'API endpoint not found.' }));
  app.use((error, req, res, next) => {
    if (error.code === 'NO_DATABASE') return res.status(503).json({ error: 'Private storage has not been connected yet.' });
    if (error.name === 'ValidationError' || error.name === 'StrictModeError') return res.status(400).json({ error: 'Check the source link, discipline and field lengths.' });
    if (error.status && error.status < 500) return res.status(error.status).json({ error: error.status === 413 ? 'This reference is too large.' : 'Check your submitted data.' });
    console.error('API request failed:', error.name);
    res.status(503).json({ error: 'The library is temporarily unavailable. Check your connection and try again.' });
  });
  return app;
}
export default createApp();
