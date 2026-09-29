## 1. Workspace

- [x] 1.1 Set up the pnpm workspace, `AGENTS.md`, `README.md`, the MIT license, and `.gitignore` with `.stele/`.
- [x] 1.2 Pin the Stele that publishes the contracts in `stele-artifact.json` and install it with `tooling/install-stele.ts`; test every refusal.
- [x] 1.3 Initialize OpenSpec and Stele with the pinned Stele, and configure the Node runner for `packages/` and `tooling/`.

## 2. Adapter kit

- [x] 2.1 Port the process runner, Stele's runner arguments, run IDs, retention, and the resource lock from the pilot.
- [x] 2.2 Port Playwright report reading and add the Playwright-shaped report writer.
- [x] 2.3 Add the UI contract types, request reading, and media references.
- [x] 2.4 Port the image judgement and its tests.
- [x] 2.5 Test the kit against Stele's recorded contracts and schemas.

## 3. CI and traceability

- [x] 3.1 Add CI on macOS and Linux for package checks and self-verification with the pinned Stele.
- [x] 3.2 Anchor every requirement and planned evidence entry; check with `pnpm stele verify --stage proposal --change adapter-kit`, which reports the unapproved plan until the maintainer approves it.
