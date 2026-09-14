# EasyBuka Monorepo

Turborepo housing both EasyBuka apps for the `eazybuka-v2` Firebase project.

```
apps/
  provider/   Provider / field-expert app (was the "client" repo)
  user/       Customer-facing app (was the "user" repo)
packages/     Shared code (types, Stream call contract, firebase config)
functions/    Single Cloud Functions package + Firebase config (consolidated)
```

## Commands

```bash
npm install          # install all workspaces
npm run dev          # turbo run dev (all apps)
npm run build        # turbo run build
npm run lint         # turbo run lint
```

Both apps are Vite + React 19 + Firebase, npm workspaces orchestrated by Turborepo.
