# Deploying the 75F Toolkit to static hosting

The toolkit is a collection of browser-only HTML tools, not a server application
or a single-page router. Deploy the complete static asset layout over **HTTPS**.
Python is only a local development server; do not run it on Azure Static Web Apps.

## Dependencies

| Where | Required | Notes |
| --- | --- | --- |
| Build machine / CI | Node.js 22 LTS or a newer supported LTS | Generators and tests use Node built-ins, including recursive directory reads and `node:test`. No `npm install`, package manifest, bundler or third-party Node packages are required. |
| Regression history checks | Git and complete repository history | Use full checkout history. A pre-existing missing release-history entry for `235442b` currently fails the full suite; resolve that history issue before making the full suite a required deployment gate. Do not silently suppress failures. |
| Local Windows launcher | Windows PowerShell and Python 3 with `py.exe` | Double-click `start_toolkit.bat`. No pip packages are required. Neither dependency is needed on the hosting platform. |
| Production host | Static hosting, HTTPS, correct MIME types and asset paths | Node/Python are not production runtime dependencies. Azure provides HTTPS for its default domain; configure TLS for custom domains too. |
| Browser | Current Chrome/Edge recommended | Requires modern JavaScript, Blob/File APIs, Web Workers, WebAssembly, streams and `DecompressionStream` for the applicable archive tools. PWA use requires service workers, Cache Storage and a secure origin. Browser storage, clipboard and download permissions affect related features. |
| Optional portal bridge | Chrome/Edge extension from `token_bridge_extension.zip` | Install separately. Static hosting cannot automatically install extensions or bypass browser/organization policies. |
| Live version/artifact queries | Reachable APIs, valid bearer tokens and API-side CORS permission | Local parsing does not require these APIs. Hosting the toolkit does not make third-party API access work automatically. |

JavaScript, archive decoding, exports and the sevenzip WebAssembly runtime are
embedded in the tool pages; no runtime CDN downloads or separate npm/Wasm
installation are required. Preserve the embedded third-party license notices
and source links when redistributing the tools.

## Build and validate

Run from the repository root, in this exact order:

```powershell
node token_bridge_extension\build_package.js
node scripts\build_ccu_comparison_parser.js
node scripts\build_toolkit_updates.js
node scripts\build_pwa.js

node scripts\build_ccu_comparison_parser.js --check
node scripts\build_toolkit_updates.js --check
node scripts\build_pwa.js --check
node --test tests\
```

The extension generator rebuilds the downloadable ZIP. The parser generator
embeds shared entity search and the analyzer parser into the comparison. The
release generator updates navigation, titles and release bundles. **PWA generation
must be last**: it embeds installation support, creates manifests/icons, and
hashes the final HTML, guides and assets into the root service worker cache name.
Repeat generation if any input changes afterward. Include generated HTML,
`guides/toolkit_updates.js`, all generated PWA assets, `sw.js` and the extension ZIP
in the release. Never manually edit generated blocks or `sw.js`.

Investigate every failed check before release. Currently, the full test suite has
the historical release-note failure described above; feature checks do not prove
that the full suite passes.

## Deployment artifact

Publish the following paths **with their existing relative layout and filenames**:

| Path at published root | Purpose |
| --- | --- |
| `tools/` | All ten tool HTML pages; do not publish this folder alone. |
| `guides/` | Guide HTML, JavaScript, CSS, and every screenshot under `images/`. |
| `pwa/` | Shared toolkit manifest, legacy per-page manifests, icons and `install.js`; copying the complete folder is simplest. |
| `scripts/toolkit_navigation.css` | Shared guide navigation stylesheet. |
| `sw.js` | Generated service worker, at the published root above both `tools/` and `guides/`. |
| `token_bridge_extension.zip` | Download used by Recommended Versions. |

The service worker precaches the entire tool/guide asset list atomically.
**One missing, blocked or mis-capitalized asset can prevent offline setup.**
Retain even apparently unused assets listed in generated `sw.js`. Linux hosts are
case-sensitive. Do not upload logs, user JSON, tokens, local browser profiles,
`.git/`, IDE settings or other private files. Build scripts, tests, Python and the
launcher do not need to be published.

There is no root `index.html`. Configure `/` to **redirect** to
`/guides/index.html` (tool directory) or `/tools/ccu_logs_comparison.html`. A redirect
is important: rewriting a nested HTML file to `/` would break its relative links
and service-worker registration path. Do not add an SPA fallback that returns
HTML for missing JavaScript, PNG or manifest URLs.

## Azure Static Web Apps

Create an Azure Static Web App connected to the intended repository and production
branch. Select a custom/no-framework preset. Use the generated deployment token
as a GitHub Actions secret, never as a literal in source. The example below
builds with Node explicitly, stages only public assets, then tells Azure to skip
its automatic framework build. Azure configuration belongs at the **root of the
staged artifact**, not inside `tools/`.

Create `staticwebapp.config.json` at the repository root:

```json
{
  "routes": [
    {
      "route": "/",
      "redirect": "/guides/index.html",
      "statusCode": 302
    },
    {
      "route": "/sw.js",
      "headers": { "Cache-Control": "no-cache" }
    }
  ],
  "globalHeaders": {
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff"
  },
  "mimeTypes": {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".webmanifest": "application/manifest+json",
    ".png": "image/png",
    ".webp": "image/webp",
    ".zip": "application/zip"
  }
}
```

This is a public-site example. Do not assume route authentication protects
previously downloaded offline assets; the PWA intentionally persists static
tools/guides on the device. If authentication is required, plan offline access
and logout behavior, and ensure every precached asset is accessible during setup.
Never place confidential content in the static artifact.

Create or adapt the Azure deployment workflow under `.github/workflows/`.
Use this minimal production-push example (replace the secret name if Azure
generated a different one). URL and workflow paths use `/`, as required by their
formats; local PowerShell commands above use Windows paths.

```yaml
name: Deploy toolkit
on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: actions/setup-node@v4
        with:
          node-version: '22'
      - name: Generate static assets
        shell: pwsh
        run: |
          $ErrorActionPreference = 'Stop'
          foreach ($script in @('token_bridge_extension/build_package.js',
            'scripts/build_ccu_comparison_parser.js',
            'scripts/build_toolkit_updates.js', 'scripts/build_pwa.js')) {
            node $script
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
          }
          foreach ($script in @('scripts/build_ccu_comparison_parser.js',
            'scripts/build_toolkit_updates.js', 'scripts/build_pwa.js')) {
            node $script --check
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
          }
      - name: Regression gate
        shell: pwsh
        run: |
          node --test tests/
          exit $LASTEXITCODE
      - name: Stage public files
        shell: pwsh
        run: |
          $ErrorActionPreference = 'Stop'
          New-Item -ItemType Directory -Path dist/scripts | Out-Null
          Copy-Item tools,guides,pwa -Destination dist -Recurse
          Copy-Item scripts/toolkit_navigation.css -Destination dist/scripts
          Copy-Item sw.js,token_bridge_extension.zip,staticwebapp.config.json -Destination dist
      - uses: Azure/static-web-apps-deploy@v1
        with:
          azure_static_web_apps_api_token: ${{ secrets.AZURE_STATIC_WEB_APPS_API_TOKEN }}
          action: upload
          app_location: dist
          api_location: ''
          output_location: ''
          skip_app_build: true
          skip_api_build: true
```

The regression gate intentionally blocks while the known history failure remains.
Windows-only launcher tests are skipped on this Linux runner; validate them on
Windows before releasing launcher changes. No Azure Functions/API application
is supplied. Add preview/close-PR jobs separately if preview environments are
needed; this example deploys production pushes only.

## Other static hosts

For Azure Storage static website hosting, Netlify, Cloudflare Pages or another
static host, run the same generators and upload the same public artifact.
Configure HTTPS, MIME types, cache revalidation and the root redirect using that
host's configuration; `staticwebapp.config.json` is Azure Static Web Apps-specific.
Azure Storage may require a CDN/Front Door or a separate entry page for the desired
root redirect behavior.

GitHub Pages supports publishing under a repository URL such as
`https://example.github.io/75f_toolkit/`. Preserve the entire layout beneath that
prefix; manifests and worker registration resolve the prefix relatively. Use a
Pages artifact workflow rather than publishing only `tools/`. Where redirects are
unavailable, distribute the full `/guides/index.html` URL as the entry point.
Do not serve the service worker from a different origin or relocate it into
`pwa/`; its parent scope must contain both tool and guide paths.

## Browser policies, CORS and credentials

Avoid adding a restrictive Content Security Policy without testing every tool.
Tools contain inline scripts/styles and some use Blob workers and embedded
WebAssembly; an external-scripts-only policy, blocked `blob:` workers, or blocked
Wasm compilation will break those features. Scope any policy deliberately and
verify actual parsing, archive loading and exports, not just page rendering.

Recommended Versions calls the configured version-management API directly.
Its default environments use:

| Environment | API host |
| --- | --- |
| 75F Prod | `version-management-api.prod.service.75f.io` |
| Carrier | `version-management-api.carrier.service.75f.io` |
| Airoverse | `version-management-api.airoverse.service.75f.io` |

The API must permit the deployed origin and requested headers (including
`Authorization`) in CORS/preflight responses. Setting CORS on the **static host**
cannot fix a remote API's CORS policy. HTTPS pages cannot call HTTP APIs.
Use legitimate API-side configuration or a separately secured backend if needed;
do not disable browser protections. Enter tokens through the tool/optional bridge,
not deployment files or public environment substitutions.

Uploaded data and API responses are not service-worker cached. Static offline
tools remain usable after installation, but live API queries and portal logins
still require a network connection.

## Post-deployment verification and troubleshooting

1. Open `/guides/index.html` and both CCU tools over HTTPS. Check navigation,
   User Guide, Release Notes, theme, screenshots and extension ZIP download.
2. In browser developer tools, check Network: `sw.js`, the page's `.webmanifest`,
   icons, guide assets and every precached file must return actual content with
   the correct MIME type, not a login page or HTML fallback with status 200.
3. In Application > Manifest / Service Workers, confirm the shared toolkit
   manifest and Points Decoder start URL, valid 192/512 icons, active worker and scope covering both folders.
   Use **Install App** for the native prompt when offered, or follow its browser-specific instructions.
   The shared app replaces separate per-tool installations; existing installed
   copies remain separate until removed. Browser install events and local storage
   provide best-effort detection, so uninstalling may not immediately restore the
   button on browsers that do not report installability.
4. Parse representative synthetic ZIP/7z/plain logs and JSON, search in analyzer
   and comparison, and exercise CSV/Excel/JSON downloads. Test each optional live
   API environment with an authorized token.
5. After online setup completes, switch developer tools to Offline and navigate
   between a tool and its guide. Confirm screenshots load and local analysis
   works. Test a fresh browser profile too, not only an existing cached install.
6. After an update, reopen online and close other toolkit tabs/windows to allow
   a waiting worker to activate. Confirm the new release notes and cache version.

| Symptom | Check |
| --- | --- |
| Install is greyed out | A `file://` page cannot install. Use HTTPS or `http://127.0.0.1:8000`, then check manifest/worker errors, existing installation and organization policy. |
| Offline setup fails | Check every URL in `sw.js`; a missing screenshot, wrong MIME type, auth redirect or storage quota can prevent precaching. |
| Old behavior after redeployment | Revalidate `sw.js`/HTML/manifests, allow the waiting worker to activate, and retest online. For diagnosis, unregister the worker and clear site storage; this removes local preferences/offline caches. |
| Root URL breaks navigation | Use a redirect to a real nested page, not a rewrite that leaves the browser at `/`. |
| Live API fails | Inspect API CORS preflight, token expiry, VPN/firewall/network access and mixed-content errors. |
| Launcher appears to keep processing | The launcher finishes after readiness and opens the browser. The separate Python window remains running by design. Close it to stop serving, or re-click the launcher and choose **Y** to stop the verified Python server; choose **N** to keep it running and open the toolkit. |
| Python missing or port occupied | Install Python 3 with `py.exe`; the launcher lists running servers, lets you stop or keep each Python one, and starts on the first free port from 8000 to 8020. |

The launcher probes localhost directly without corporate/system HTTP proxies.
Each request has a three-second timeout; transient timeouts during startup are
retried up to five readiness attempts. An already-running but unresponsive
server is reported explicitly: close its Python window and launch again.

No guide can guarantee compatibility with every browser policy or API environment;
perform the hosted checks above before sharing a release.

Azure references: [build configuration](https://learn.microsoft.com/en-us/azure/static-web-apps/build-configuration)
and [routing, headers and MIME configuration](https://learn.microsoft.com/en-us/azure/static-web-apps/configuration).
