# Contributing to Coloris

Thank you for contributing to **Coloris**!

## Local Setup

```bash
git clone https://github.com/Shubham-Mohite7/Coloris.git
cd Coloris
npm install
```

## Development & Verification

```bash
npm run dev    # Start Vite dev server
npm run lint   # Run ESLint with --max-warnings 0
npm test       # Run Vitest unit tests
npm run build  # Build production bundle with Vite
```

## Project Structure

- `src/App.jsx` — Main camera palette interface
- `src/utils/color.js`, `palette.js`, `localImage.js` — Color extraction & utility helpers
- `src/utils/*.test.js` — Vitest unit tests

## Pull Request Guidelines

1. Create a branch from `main` (e.g., `feat/wcag-contrast`, `ci/github-actions`).
2. Verify `npm run lint`, `npm test`, and `npm run build` all pass locally.
3. Keep PRs focused and link the relevant issue (`Closes #<number>`).

If you find Coloris useful, feel free to star the repo!
