import settingsJson from './settings.json' with { type: 'json' };
import { validateSettings } from '../settings.js';

/** The game's settings from the validated canonical file; an invalid file fails at startup. */
export const settings = validateSettings(settingsJson);
