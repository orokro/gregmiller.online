/*
	vuefinder/index.get.js
	----------------------

	API endpoint to list files/directories for VueFinder in admin.
*/

// imports
import fs from 'node:fs/promises';
import path from 'node:path';
import { requireAdmin } from '../../../utils/requireAdmin.js';
import { getAssetsRoot, resolveSafe, toPublicUrl } from '../../../utils/assetsRoot.js';
import { fromVuePath, listDir } from './_utils.js';


/**
 * Handle index requests
 */
export default defineEventHandler(async (event) => {

	requireAdmin(event);

	const root = getAssetsRoot();

	const q = getQuery(event);
	let relDir = fromVuePath(q.path || 'local://');

	// enforce safety / normalize
	resolveSafe(root, relDir);

	// VueFinder remembers the last folder it showed (in the browser), which may not exist
	// here - e.g. a folder from the live server while browsing a local copy. Fall back to
	// the nearest parent that does, so the browser lands somewhere instead of erroring.
	while (relDir) {
		try {
			if ((await fs.stat(path.join(root, relDir))).isDirectory())
				break;
		} catch { }
		relDir = relDir.includes('/') ? relDir.slice(0, relDir.lastIndexOf('/')) : '';
	}

	return await listDir({ root, relDir, toPublicUrl });
});
