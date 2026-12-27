# Cloudflare Workers deployment

The target is the existing **sopwith-camel** Worker at [sopwith-camel.jgust74.workers.dev](https://sopwith-camel.jgust74.workers.dev/). It serves the Vite client as static assets. The game needs no server code, database or runtime secrets for diagnostics. This guide supersedes earlier Pages planning notes.

## Build and publish

Use the repository root, Node from .nvmrc and the reviewed commit. Cloudflare Workers Builds tracks `develop` as the production branch. After a push, verify the home screen build ID and open [Free Flight](https://sopwith-camel.jgust74.workers.dev/flight/).

If a push does not start a build, check that the Cloudflare GitHub app has access to `Viking-Maker/Sopwith-Camel` and that builds are enabled for `develop`.

| Step | Command |
| --- | --- |
| Install from lockfile | `npm ci` |
| Build site | `npm run build` |
| Validate static Worker without publishing | `npm run check:worker` |
| Publish built assets with authorized Cloudflare credentials | `npm run deploy:worker` |

The last two commands pin the Cloudflare CLI. They use the existing dist directory, including the root and diagnostics entry points. Never upload the repository root. The deployment enables the workers.dev route. Inspect the destination, current deployment, bindings and routes before replacing a Worker. Avoid forced updates.

## Cloud build settings

In the existing Worker's build settings, verify the Git provider, Viking-Maker/Sopwith-Camel, root directory and target branch. Build with `npm run build` and deploy with `npm run deploy:worker`. Keep feature branches off the live URL. Use the existing account's build integration or a manual deployment from the reviewed commit. Choose one publisher to avoid competing deployments. Store credentials only in the deployment service.

## Verification and rollback

1. Record the previous deployment ID and active route state. Verify that GitHub checks passed for the chosen revision.
2. Open the [home screen](https://sopwith-camel.jgust74.workers.dev/) and [live diagnostics](https://sopwith-camel.jgust74.workers.dev/diagnostics/). Check the build ID against the intended revision. Confirm referenced JS and CSS load.
3. Test audio, benchmark, report freeze and resume, export, restart and home. The [simulated fallback](https://sopwith-camel.jgust74.workers.dev/diagnostics/?fixture=missingWebGL) must identify itself as simulated.
4. Complete [device testing](TESTING.md). If a deployment breaks the site, roll back to the recorded working version through the Worker deployment history and recheck both paths.
