# Bookkeeping

A mobile-first ledger app for Pi Network Pioneers: keep contacts, record debit and credit entries, see balances and reports, pay contacts in Pi, and import past payments from the Pi blockchain. It runs inside the Pi Browser.

- **Frontend:** React + Vite + TypeScript (deployed on Vercel)
- **Backend:** Node + Express + Prisma + PostgreSQL (deployed on Railway), in `backend/`

## Running locally

```bash
npm install && npm run dev                # frontend on http://localhost:3000
cd backend && npm install && npm run dev  # backend on http://localhost:3001
```

Full setup, environment variables and the API list are in [SETUP.md](SETUP.md).
