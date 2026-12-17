#!/usr/bin/env node
// Build the release tarball the GitHub Release attaches.
//
// The market installs a plugin either from npm or from a prebuilt tarball on
// a GitHub Release. This script produces that tarball: the same `npm pack`
// layout, but built without npm so the repository has no install-time
// dependency on a package manager being present.
import { execFileSync } from "node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
const name = `${pkg.name}-${pkg.version}.tgz`

// `npm pack` writes into the current directory; run it there so the file
// lands next to the sources instead of inside scripts/.
execFileSync('npm', ['pack', '--pack-destination', root], { cwd: root, stdio: 'inherit' })

const built = path.join(root, name)
if (!fs.existsSync(built)) {
  console.error(`expected ${built} to exist after npm pack`)
  process.exit(1)
}
console.log(`release tarball: ${built} (${fs.statSync(built).size} bytes)`)
