# Preview isolation and service recovery

A missing project import is a compilation error inside that project's preview.
It must leave project lists, file access, conversations, and other projects
available. A missing package-manager executable must likewise fail the preview
request rather than exit the daemon.

## Preview lifecycle

Package-manager selection follows project settings, `package.json.packageManager`,
lockfiles, then npm. The selected executable is checked against the environment
passed to the child before dependency installation changes `node_modules`.
The packaged runtime provides Node/npm; Bun, pnpm, and Yarn require an executable
available to the application. Missing managers produce an actionable project
error. There is no silent switch to another manager.

Spawn errors, early exits, readiness timeouts, cancellation, and exits after
startup are handled throughout the child lifecycle. Output is bounded and
included in the project error. Superseded launches cannot publish late state.
Stopping a preview closes its proxy and terminates the process group, including
descendants.

HTTP readiness and content diagnostics are separate. Once the development
server responds, a separate loopback proxy forwards its HTTP traffic and HMR
WebSocket. Failed module responses produce compilation diagnostics. A browser
bridge reports uncaught exceptions and rejected promises to that same proxy.
The daemon owns diagnostic state and the renderer displays it through project events.
Browser reports must have the proxy's origin and current document ID; late reports
and module responses from an old document are ignored. Diagnostics clear after a
successful module response, HMR update, or new document, including when a broken
module was removed rather than repaired.
The development server stays alive while project code is repaired.

The proxy injects an external classic script into uncompressed HTML up to 2 MiB,
before project scripts, and preserves CSP, including an existing script nonce.
The bridge has its own function scope so it cannot collide with project globals.
Larger or compressed pages keep their original representation;
browser diagnostics can be unavailable when injection is skipped or CSP blocks
the bridge. The application's recovery controls do not depend on that bridge.
Automatic project-cover capture pauses while an error is visible.

See [preview configuration and lifecycle](preview-runtime.md) for startup modes,
automatic policy, idle collection, stable storage origins, and window diagnostics.

## Browser daemon lifecycle

The browser renderer connects to the local daemon through the Vite `/api`
proxy. `bun run dev` starts both processes for development; if either exits,
start the command again. A standalone daemon can be started with `bun run start`.
The browser build does not include a desktop process supervisor or native
service-restart control.

## Validation scenarios

- A Bun project under a PATH without Bun returns a preview error while
  `/health`, project lists, and workspace files remain accessible.
- An executable removed between preflight and spawn produces one local error.
  Startup timeout, process exit, cancellation, and replacement release children.
- A Vite project importing a missing CSS file keeps its server and HMR alive.
  Creating that file recovers the preview. Runtime exceptions stay in the iframe;
  repairing the script removes the old error without losing host input.
- Replacing a broken entry point clears its obsolete error on navigation or HMR;
  late old-page reports and foreign-origin reports cannot restore it.
- A root page returning HTTP 500 still counts as a listening server. Its content
  error remains visible without terminating the development process.
- Browser preview diagnostics stay attached to their project and clear when
  the broken module is repaired or the document changes.

Tests cover these behaviors in `preview.test.ts`, `preview-proxy.test.ts`,
`browser-preview.test.tsx`, and related API tests. Windows command quoting and
process cleanup require validation on Windows.
