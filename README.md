# Alhuda Management

Arabic-first business management system based on the Alhuda workbook. Built with Next.js App Router, Supabase Auth/Postgres, and Vercel-ready deployment settings.

## Included modules

- **Dashboard:** cash and bank balances, liquidity, collected revenue, expenses, profit, margin, upcoming bookings, and asset return.
- **Bookings:** customers, venue, provisional seven-day holds, same-day/venue conflict warnings, campaign attribution, split payments/refunds, and booking history.
- **Paid campaigns:** schedule, planned budget, actual linked spend, and booking attribution.
- **Employees:** employee records, salary advances, monthly payroll, deductions, and split salary payments.
- **Accounting:** chart of accounts, double-entry journal, trial balance, income statement, balance sheet, and monthly cash flow.
- **Expenses:** dated general expenses with categories, payment source, notes, and optional booking link.
- **Assets:** quantity, unit cost, payment source, status, rental count, total revenue, and ROI.
- **Transfers:** cash/bank movements, owner withdrawals, and capital injections.
- **Monthly reports:** 12-month revenue and expense chart, profit table, and CSV download.
- **Workspace settings:** opening cash and bank balances.

## Local setup

Requirements: Node.js 20.9 or newer and npm.

1. Create a Supabase project.
2. In that project's **SQL Editor**, run [`supabase/migrations/001_initial_schema.sql`](supabase/migrations/001_initial_schema.sql), then [`supabase/migrations/002_operations_and_accounting.sql`](supabase/migrations/002_operations_and_accounting.sql), and [`supabase/migrations/003_booking_cost_payment_splits.sql`](supabase/migrations/003_booking_cost_payment_splits.sql), then [`supabase/migrations/004_custom_categories.sql`](supabase/migrations/004_custom_categories.sql), and finally [`supabase/migrations/005_performance_and_accounting_fixes.sql`](supabase/migrations/005_performance_and_accounting_fixes.sql). When updating an existing deployment, run 005 **before** deploying the new app version. These migrations add campaigns, split payments, employees/payroll, double-entry accounting, and workspace-managed category lists. They create the chart of accounts for existing workspaces and migrate existing booking deposits and cost methods.
3. Copy `.env.example` to `.env.local` and set the Supabase project URL and **publishable** key. These two values are safe for browser use because every exposed table is protected by RLS. Do not use or add a `service_role`/secret key to this app.
4. After applying both migrations, sign in and open **المحاسبة → ترحيل السجلات** once to create journal entries for existing expenses, assets, transfers, completed bookings, and employee records. New and edited records are posted automatically. Opening balances should be entered as balanced journal entries; the old cash/bank opening-balance settings do not create a complete double-entry opening ledger.
5. In Supabase Auth settings, set the site URL to your local app (`http://localhost:3000`) and configure email confirmation/redirect URLs for local development. For deployment, add the Vercel domain as a redirect URL.
6. Install dependencies and start the app:

   ```bash
   npm install
   npm run dev
   ```

6. Open `http://localhost:3000`, create the first account, and confirm the email if confirmation is enabled. A workspace and zeroed opening balances are created automatically. Set the actual opening balances in **Settings**.

## Deploy to Vercel

Import this project folder into a GitHub repository, then import that repository in Vercel. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the Vercel project's environment variables for Preview and Production, then deploy. Set Supabase Auth's Site URL and redirect URL to the deployed domain. The app uses Vercel's native Next.js build and runtime; no custom server is needed.

## Data and accounting behavior

- Booking revenue is recognized when marked completed. Receipts and refunds come from the split payment ledger; completion does not mark a booking fully paid.
- Cash and bank are tracked separately from profit. Assets and transfers affect liquidity but are excluded from profit.
- Dashboard expenses are general expenses plus the transport, printing, and additional costs entered on bookings.
- The monthly report assigns booking revenue and booking costs to the event month. General expenses are assigned to their recorded expense date.
- Amounts are stored as numeric values in LYD. RLS scopes all records to a workspace membership; the app never uses an admin/service key.

## Project structure

```text
src/app/                 UI, authentication, responsive dashboard and records screens
src/lib/calculations.ts  Workbook-derived financial and monthly calculations
src/lib/supabase/        Browser, server and session-refresh clients
supabase/migrations/     Database schema, tenant access rules and account bootstrap
```






