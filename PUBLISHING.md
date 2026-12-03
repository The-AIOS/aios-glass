# Publishing AIOS Glass (maintainers)

AIOS Glass auto-publishes to **[Open VSX](https://open-vsx.org)** (the registry Antigravity / VS Code-OSS use). Once a teammate has installed Glass *from Open VSX*, every tagged release **auto-updates on their IDE** — they do nothing.

The publish is automated by [`.github/workflows/publish.yml`](.github/workflows/publish.yml): it fires on any `vX.Y.Z` tag (or a manual run of that tag) and pushes the build to Open VSX.

---

## One-time setup (do this once)

1. **Sign in** to <https://open-vsx.org> with GitHub.
2. **Sign the publisher agreement** — Open VSX requires the Eclipse publisher agreement once (it prompts you on first publish / from your user settings).
3. **Create the namespace** (once; already done for `the-aios`, which must match `package.json` → `publisher`). It needs a personal access token for this one command only: open-vsx.org → your avatar → *Settings* → *Access Tokens* → generate one, run
   ```bash
   npx --yes ovsx@1.4.0 create-namespace the-aios -p <YOUR_TOKEN>
   ```
   and revoke the token right after. Publishing never uses one.
4. **Trust the publish workflow** (trusted publishing, #50): open <https://open-vsx.org/user-settings/trusted-publishers>, add a trusted publisher for the extension `the-aios.aios-glass` with provider **GitHub Actions**, and fill in the four fields Open VSX asks for:

   | Field | Value |
   |---|---|
   | Organization or User name | `The-AIOS` |
   | Repository name | `aios-glass` |
   | Workflow filename | `publish.yml` |
   | Environment name (optional) | `release` (always fill it in) |

   Open VSX records the repository and owner by their numeric ids, so a renamed or re-created repository with the same name is not trusted. **Pin the environment**: Open VSX then refuses an identity token from any job that did not run in `release`, so the owner's approval stays in front of every publish.

   **How it works.** The publish job has `id-token: write`. At publish time GitHub gives it a short-lived OIDC identity token naming the repository, the workflow and the environment; `ovsx publish --trusted-publishing` sends it to Open VSX, which checks it against this trusted publisher and returns a publishing token that expires within minutes. No token is stored anywhere: nothing to leak, rotate or re-enter.

   **Two jobs.** The workflow builds in one job and publishes in another. The **build** job runs everything that brings third-party code (`npm ci`, the compile, `vsce` from the committed lockfile in `tools/vsce`) with a read-only token, no identity and no credential left behind, and passes on the `.vsix` and its SHA-256. The **publish** job, in `release`, installs nothing of the extension: it checks the `.vsix` against that SHA-256, installs `ovsx` from the committed lockfile in `tools/ovsx` with no install scripts, and publishes. To move either tool to a newer version, change its `tools/*/package.json` and regenerate the lockfile with `npm install --package-lock-only --ignore-scripts` in that folder; the workflow test pins both.

   **Why an environment.** Anyone with write access can push a branch and run a workflow on it. The `release` environment admits the publish job only when it runs from `main` or a `v*` tag, and only after the owner approves the run; with the environment pinned in the trusted publisher, that is the only job Open VSX will issue a token to.

That's it — never repeated.

### Retiring the old token (once, after the first trusted publish)

Until #50, the workflow published with a stored token, `OVSX_TOKEN`, a secret of the `release` environment. The workflow no longer reads it. Keep it only until the first release has published through trusted publishing (the run's log shows `Trusted publishing token issued for the-aios.aios-glass`), so a first attempt that fails can be fixed without a scramble. Then:

1. Delete the secret: `gh secret delete OVSX_TOKEN --env release --repo The-AIOS/aios-glass`.
2. Revoke the token at open-vsx.org → *Settings* → *Access Tokens*.

If the first trusted publish fails, the run says why (most often a field in the trusted publisher that does not match: a different workflow filename, or the environment). Fix the trusted publisher and re-run the job; the version check makes a re-run safe.

---

## Releasing an update (every time)

1. Make your changes.
2. **Bump the version** in `package.json` (e.g. `0.1.0` → `0.1.1`). Open VSX rejects re-publishing the same version, so this must increment.
3. Land the change on `main` through a pull request (`main` accepts no direct push and needs an approving review).
4. **The owner tags the merge commit** (only the owner can create `v*` tags):
   ```bash
   git tag -a v0.1.1 -m "AIOS Glass 0.1.1" <merge-commit>
   git push origin v0.1.1
   ```
5. The **Publish to Open VSX** run waits for approval: open it → *Review deployments* → `release` → *Approve and deploy*. It then packages and publishes. Teammates auto-update.

> The tag is just the trigger; the version that actually publishes is whatever `package.json` says — keep the tag and `package.json` version in sync.

**Manual run:** Actions tab → *Publish to Open VSX* → *Run workflow*, choosing the `vX.Y.Z` **tag** (not a branch) in *Use workflow from*. Both jobs run only for a `v*` tag (`if: startsWith(github.ref, 'refs/tags/v')`), so a run from `main` or any branch builds and publishes nothing; the run still waits for the owner's approval. Useful to retry a tag whose publish failed, or for the very first publish after setup.

---

## How teammates install (once it's on Open VSX)

Open the Extensions view → search **"AIOS Glass"** → Install. This pulls it from Open VSX, **auto-installs the Foam dependency**, and **enables auto-updates**. The `.vsix` sideload in [INSTALL.md](INSTALL.md) stays as the offline / pre-publish fallback.
