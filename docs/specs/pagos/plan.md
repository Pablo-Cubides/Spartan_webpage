# Plan: Pagos

## Technical Approach

- Checkout endpoints create pending `Purchase` records before sending users to MercadoPago (COP).
- Stripe stays in the code but is off behind `PAYMENT_STRIPE_ENABLED` (`docs/adr/004-mercadopago-only.md`): `buy-stripe` answers `404`.
- Webhooks verify provider signatures before reading payloads or granting credits.
- Credit granting is idempotent by checking terminal purchase state before mutation.
- Email confirmation failures are logged but do not fail successful payment webhooks.

## Verification

- Run `frontend/tests/payments/flow.test.ts`.
- Run `frontend/tests/payments/mercadopago-only.test.ts`.
- Run `node scripts/qa-spec-completeness.js --strict`.
- Run `node scripts/qa-spec-verifier.js --strict`.

## Rollback

- Do not drop purchase data during rollback.
- Disable the affected provider checkout if webhook verification or credit granting regresses.
