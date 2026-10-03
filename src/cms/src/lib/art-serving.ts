// Thin bridge so the editor's dev middleware and build plugin can consume the
// shared asset-serving boundary (src/server/art-serving.ts — ticket 04)
// through a path inside the editor root, which the vite config bundler can
// resolve. All behaviour lives in the shared module and is tested by
// test/art-serving.test.ts.
export {
	serveArtFile,
	referencedArtFilenames,
	validateArtPackaging,
	listPortraits,
	referencedPortraitFilenames,
	validatePortraitPackaging,
	PORTRAITS_SUBDIR,
} from '../../../server/art-serving.js';
export type { ServeResult, PackagingPlan } from '../../../server/art-serving.js';
