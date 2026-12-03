# Kiroween 2026 Submission Guide

Track: Frankenstein.

**Deadline: Friday, December 4, 2026, 2:00 PM PT (Saturday, December 5, 2026, 3:30 AM IST).**
Aim to submit at least two hours early.

## Checklist

### Code
- [ ] `npm test` exits 0 (property-based tests)
- [ ] `npm run typecheck` exits 0
- [ ] `npm run lint` exits 0
- [ ] `npm run build` exits 0
- [ ] `npm start` serves the build, and every route in the README loads
- [ ] After one online visit, airplane mode still opens `/library`, `/lesson/<id>` and `/tutor/<id>`
- [ ] No secrets committed: `git grep -n "sk-"` returns nothing, and `.env.local` is not tracked
- [ ] `LICENSE` (MIT) is present and `package.json` says `"license": "MIT"`
- [ ] `.env.example` is committed (it is un-ignored in `.gitignore`); `.env.local` is not

### Repository (official rules)
- [ ] Repository is **public** and on **GitHub** (not GitLab or Bitbucket): https://github.com/Ganesh-0509/offlinefirst-knowledge
- [ ] Open source license file `LICENSE` (MIT) is at the repository root, and GitHub shows "MIT license" in the About section at the top of the repo page
- [ ] `/.kiro` exists at the repository root and is committed. Verify with `git ls-files .kiro | Select-Object -First 5`. Neither `.kiro` nor any sub-folder is in `.gitignore` (doing so can disqualify the submission)
- [ ] The repo has all source, assets and instructions needed to run the project (`README.md` Quick Start)
- [ ] `README.md` is current
- [ ] No `.bak` or scratch files in the tree
- [ ] Anything not built during the Submission Period (Oct 30 - Dec 4, 2026), apart from standard frameworks and libraries, is disclosed in the write-up

### Submission form (official rules)
- [ ] Project name and one-line pitch: "Khan Academy + YouTube + Wikipedia in 50KB lessons, offline, with a local AI tutor and device-to-device sharing."
- [ ] Category: **Frankenstein** (P2P file sharing + illustrated text + local AI). Name any bonus category you enter
- [ ] URL of the working application (live URL from Vercel, free to use, no login needed)
- [ ] Text description of features and functionality
- [ ] Public GitHub URL: https://github.com/Ganesh-0509/offlinefirst-knowledge
- [ ] Demo video: **under 3 minutes**, public on **YouTube**, shows the app running on the device it was built for, with no third-party trademarks or copyrighted music
- [ ] Kiro write-up (judges need to see how effectively Kiro was used). Cover each item with specifics:
  - Kiro IDE vs CLI vs Web, and which you used
  - Custom agents: `backend-architect`, `frontend-builder`, `qa-verifier` (`.kiro/agents/`)
  - Agent hooks: typecheck on save, spec sync, pre-commit MCP check (`.kiro/hooks/`)
  - Spec-driven development: `.kiro/specs/` and how it compared with vibe coding
  - Steering docs: `.kiro/steering/`
  - MCP: `.kiro/mcp/offlinefirst-mcp.mjs` and what it enabled
  - Property-based testing: `tests/pbt.mjs` and any bug it caught
  - Kiro powers, if any were used
- [ ] All materials in English
- [ ] Submitted before **Dec 4, 2026, 2:00 PM PT**. Late submissions are not accepted and there are no extensions

### Optional bonus entries
- [ ] Blog post: public, published during the Submission Period, mentions Kiroween 2026, URL added to the form
- [ ] Social post: starts with `#KiroweenHackathon26`, shares your favorite thing about Kiro, link added to the form

## Push to GitHub

Create an empty public repository on GitHub first (no README, no license, no .gitignore), then:

```bash
git status
git add .
git status          # confirm no .env files or node_modules are staged
git commit -m "OfflineFirst Knowledge: Kiroween 2026 submission"
git branch -M main
git remote add origin https://github.com/Ganesh-0509/offlinefirst-knowledge.git
git push -u origin main
```

If `origin` already exists, use `git remote set-url origin https://github.com/Ganesh-0509/offlinefirst-knowledge.git` instead of `remote add`.

After the push, open the repository page and confirm: the repo is Public, the About section shows the MIT license, and the `.kiro` folder is listed at the root.

## Deploy on Vercel

1. Sign in at https://vercel.com with GitHub and choose **Add New > Project**.
2. Import the `offlinefirst-knowledge` repository. The framework is detected as Next.js. Keep the defaults (`npm install`, `npm run build`).
3. Under **Environment Variables**, add `OPENAI_API_KEY` for Production if you want live lesson generation. Skip it to show the no-key fallback.
4. Click **Deploy**.
5. Open the deployed URL over HTTPS (the service worker needs it). Visit `/library`, `/lesson/<id>` and `/tutor/<id>` once, then turn on airplane mode and reload to confirm offline behavior.
6. Paste the URL into the submission form.

CLI alternative: `npx vercel --prod`.

Notes:
- The relay endpoint (`/api/relay`) is a fallback. The demo does not depend on it.
- The tutor model downloads once in the browser. Load it before the demo, on good Wi-Fi.

## 3-minute demo script

Prepare two browser windows (or two devices), both loaded once online. Pre-load the tutor model in window A.

| Time | Show | Say |
| --- | --- | --- |
| 0:00-0:20 | `/` | "2.3 billion people cannot stream video reliably. One 50 MB lesson costs about $0.50 on expensive data." |
| 0:20-0:45 | `/create`, paste a YouTube URL or Wikipedia title, generate | "Server agents turn the transcript into a Markdown lesson and tiny SVG diagrams. The package is about 50 KB." |
| 0:45-1:10 | `/lesson/[id]` | Point to the "Cached Offline" badge and the size vs. video ratio. "The ratio is computed, not claimed." Show a diagram and the "unreviewed" label. |
| 1:10-1:50 | Turn on airplane mode. Reload the lesson. Ask the tutor a question. | "No network. The WebLLM tutor answers from the lesson only. Ask something outside it to show the 'not in this lesson' response." |
| 1:50-2:30 | `/share` in window A (send) and window B (receive) | "Second device pulls the lesson from a peer. Every 16 KB chunk is checked against its SHA-256 hash. Zero bytes from the server." |
| 2:30-2:50 | `/savings` | "Bytes saved and dollars saved at your data price." Move the price slider. |
| 2:50-3:00 | Terminal or `.kiro/` tree | "Built with Kiro: specs, steering, three custom agents, hooks, an MCP server and property-based tests." |

Rehearse once with a timer. If the model download fails, the tutor falls back to extractive search over the lesson, so say so rather than retrying on camera.
