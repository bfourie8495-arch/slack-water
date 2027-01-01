import { CONFIG } from '../src/config';
import { fairPlay } from './fair-play';

// Harder must never mean crooked, so the top of the ladder is held to the same rules as the opponent it starts with.
fairPlay('basin', CONFIG.rival.rungs.length);
