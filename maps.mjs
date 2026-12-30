// The map services, asked by a computer: the same as on the phone (app/src/mapsource.mjs), but it says who is asking.
import { createMaps as create } from './app/src/mapsource.mjs';
export * from './app/src/mapsource.mjs';
const HEADERS = { 'User-Agent': 'g2-hub (personal, one user)', 'X-Client-Id': 'g2-hub' };
export const createMaps = (more) => create({ headers: HEADERS, ...more });
