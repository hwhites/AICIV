# AICIV

Persistent artificial civilization experiment. Vercel hosts the observer and API; Neon stores the shared world.

## Run locally

Install Node.js 22.18 or newer (Node 24 recommended). Clone this repo, then:

```sh
npm install
npm test
npm run dev
```

Choose Local sandbox to run a separate browser simulation. The shared world is authoritative on the production site. Preview deployments are isolated from the production database.

## Train on a Mac

No GPU, Python, paid AI API, or database is required for training.

```sh
npm run train -- --generations 30 --population 12 --steps 1440 --out aiciv-brains.json
```

Each candidate brain is evaluated in two seeded worlds with 12 founders. The trainer selects and mutates the best candidate and tests learned weights. Five held-out seeds are compared with the original survival baseline at the end. One simulated day is 120 steps. A checkpoint is written after each training generation.

Resume from an existing brain file or checkpoint:

```sh
npm run train -- --resume aiciv-brains.json.checkpoint.json --generations 50 --population 16 --steps 2880 --out aiciv-brains-next.json
```

Open the Training tab on the website and select the JSON output. For production, enter the AICIV_ADMIN_TOKEN set in Vercel production environment variables (at least 24 characters). Use the local sandbox to try a file without touching the live world. Production import validates the architecture, preserves the current world, archives the previous state, and installs weights in living citizens. If extinct, explicitly choose to introduce new founders. It never automatically rescues a failed civilization.

## Shared world

The database tables are initialized on the first production API call. DATABASE_URL (or POSTGRES_URL) must be configured server-side. The simulation runs in deterministic batches: 30 real seconds per tick, one simulated day per hour. Vercel cron advances the clock daily; requests catch up missed elapsed time in batches of at most 2880 ticks. There is no always-on process. Database transactions and an advisory lock prevent overlapping tick commits. Daily snapshots are retained for 30 checkpoints, with founding and pre-import checkpoints retained separately.

The simulation includes local pathfinding, weather, seasonal temperature and drought, gathering, construction from wall/roof primitives, crops, tools, fire, social ties, signals, trade, reproduction, mutation, and reward-modulated online learning. There are no predetermined house or farm blueprints. Population is bounded at 80 living and 1000 historical citizens for storage safety. Actions and physics are defined by code; emergence is not guaranteed. This is a 2D simulation with simplified physics and a small network, not an open-ended language model.

## Testing

`npm test` checks deterministic continuation, checkpoint round trips, bounds, and brain import validation. `npm run build` builds the production application. Longer survival and emergence tests should be run before installing a trained model in the live world.
