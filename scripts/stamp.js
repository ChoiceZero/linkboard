// Runs with `npm version`, so package.json and the app always show the same version.
import { writeFileSync } from 'node:fs';

const file = new URL('../app/version.js', import.meta.url);
writeFileSync(file, `export const VERSION = '${process.env.npm_package_version}';\n`);
