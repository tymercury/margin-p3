import express from 'express';
import { fileURLToPath } from 'node:url';
import app from './app.js';
app.use(express.static(fileURLToPath(new URL('./public', import.meta.url))));
const port = process.env.PORT || 5051;
app.listen(port, '127.0.0.1', () => console.log('Margin P3 is ready at http://127.0.0.1:' + port));
