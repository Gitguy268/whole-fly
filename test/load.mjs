import { readFileSync } from 'node:fs';
import { loadBrain } from '../web/lib/brain.js';
import { createBody, unpackBody } from '../web/lib/body.js';
const file = (name) => readFileSync(new URL(`../web/data/${name}`, import.meta.url));
export const brain = () => loadBrain(file('brain.bin'));
export const body = async () => createBody(await unpackBody(file('body.bin')));
export const realWalk = JSON.parse(readFileSync(new URL('./real-walk.json', import.meta.url)));
