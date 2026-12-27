# Cloudflare Pages

C04 builds a static site. No worker, database, runtime secrets or API token are needed. The workspace has no authenticated Cloudflare account. An existing Pages project could not be confirmed. Check the account before creating anything.

## Connect or verify the project

1. Sign in to the Cloudflare dashboard and select the account that owns the site. Open **Workers & Pages**. Search existing Pages projects and check **Settings → Builds & deployments** for a Git connection to **Viking-Maker/Sopwith-Camel**. Reuse that project if present. If it belongs to another account or uses Direct Upload, confirm ownership and deployment method before creating a duplicate.
2. Only if absent, choose **Create application → Pages → Connect to Git** (also shown as **Import an existing Git repository**). Choose GitHub, authorize Cloudflare Pages for just this repository, select **Viking-Maker/Sopwith-Camel** and click **Begin setup**. Choose an available project name such as **sopwith-camel**.
3. Under **Set up builds and deployments**, set production branch to **main**, framework preset to **None**, build command to **npm run build**, output directory to **dist** and root to the repository root (leave blank). Use the Node version in `.nvmrc` for previews and production. If necessary set **Settings → Variables and Secrets → NODE_VERSION** to that version. Keep automatic dependency installation enabled. Pages supplies the commit SHA.
4. For a new project, choose **Save and Deploy**. The initial main build may fail because main currently has no app or package.json. Keep main as production. Do not merge development code to unblock it. For an existing project, check the same build settings under **Settings → Builds & deployments → Build configurations**.
5. Under **Settings → Builds & deployments → Branch control**, keep production on **main**. Set preview deployments to **Custom branches**. Include **develop** and **codex/diagnostics-integration** to preview C04 before merge. Preserve any other authorized preview branches. Save the settings.
6. A push to an enabled branch triggers a preview. Under **Deployments**, filter for **Preview**, choose the matching branch and commit, and retry an existing build if necessary. If there is no build for an already-pushed branch, trigger it with the next push or create a **Deploy hook** for that branch in **Settings → Builds & deployments**, invoke it privately and delete it after use. Treat the hook URL as a secret.
7. Open **View deployment** for the successful preview. Copy its actual HTTPS URL and append `/diagnostics/`. Verify the build plate matches the intended short SHA. Record the verified link in [progress](PROGRESS.md). Check preview access policies on the target devices before sharing. No Pages URL has been verified yet.

## Smoke test

Open the preview root and select **Open diagnostics**. Confirm live readings, test audio after a tap, start the benchmark, check fullscreen, export JSON, restart and return home. Check `/diagnostics/?fixture=missingWebGL` for the simulated badge and fallback. Follow [physical device checks](TESTING.md) for each target. Use **Deployments** to inspect failures and retry the affected preview. Never promote a preview to production during C04.
