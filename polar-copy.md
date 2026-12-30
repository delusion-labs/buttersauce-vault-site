# Polar Production Product & Enterprise Launch Copy

Publisher: **Delusion Labs** (Italy, EU)  
Product URL: `https://buttersauce.dev`  
Support Email (Polar profile): `support@buttersauce.dev`  
Enterprise Contact: `enterprise@buttersauce.dev`  
Security Reports: `security@buttersauce.dev`  
Merchant of Record: **Polar** (Custom Benefit manual offline Ed25519 license delivery; no online License Keys API).

## Polar Storefront Profile Fields

- **Product Name:** Buttersauce Vault
- **Product URL:** `https://buttersauce.dev`
- **Support Email:** `support@buttersauce.dev`
- **Short Description (for Polar onboarding / listing):**
  > Local-first Linux credential broker and security suite (CLI + desktop) by Delusion Labs. Keeps real GitHub, LLM, and package tokens inside a separate-UID daemon while AI agents receive placeholder credentials. Free Core (`MIT OR Apache-2.0`), annual Pro and Team offline Ed25519 licenses for signed compliance audit exports, and Enterprise Linux deployment engagements.

## Products

### 1. Pro — $99 / year

- **Headline:** Single-developer offline license for signed compliance exports
- **Description:**
  > Offline Ed25519-signed Pro license for 1 developer unlocking signed compliance audit bundle export (`bsv audit export`), plus direct email support via `support@buttersauce.dev`. Verified locally against the release public key with zero phone-home telemetry. Core vault custody and encrypted vault export/restore remain free permanently, even if a license expires. 14-day refund window through Polar.
- **Custom Benefit Title:** Offline-signed Buttersauce Vault Pro license
- **Custom Benefit Description:**
  > After Polar confirms your order, Delusion Labs signs your Ed25519 Pro license file offline and delivers it privately from `support@buttersauce.dev`. The issuer private key stays strictly offline; delivery requires no online license server.

### 2. Team — $499 / year

- **Headline:** Commercial team license for up to 10 developers with priority support
- **Description:**
  > Offline Ed25519-signed Team license covering a contractual allowance of up to 10 developers, signed compliance audit bundle exports (`bsv audit export`), priority email support, and hands-on assistance authoring and signing `.bsvpolicy` organization packs and SIEM webhook checkpoints. Seat allowances are contractual rather than online DRM. 14-day refund window through Polar.
- **Custom Benefit Title:** Offline-signed Buttersauce Vault Team license (10 developers)
- **Custom Benefit Description:**
  > After Polar confirms your order, Delusion Labs signs your Ed25519 Team license file offline and delivers it from `support@buttersauce.dev` along with priority onboarding instructions for signed `.bsvpolicy` distribution.

### 3. Enterprise Deployment — $1,500 one-time

- **Headline:** Scoped Linux fleet rollout, signed policy packs, and acceptance verification
- **Description:**
  > One-time scoped engineering engagement by Delusion Labs for an organization's Linux workstation or CI environment: Debian 13 / systemd and Bubblewrap (`>= 0.12.0`) rollout audit, single-repository GitHub App and LLM broker workflow setup, signed `.bsvpolicy` distribution and SIEM checkpoint integration, and a documented `bsv drill` acceptance run with operator handoff. Delusion Labs never accesses your production private keys or customer secrets. Multi-seat Enterprise licensing (>10 developers) available via `enterprise@buttersauce.dev`.
- **Custom Benefit Title:** Scoped Enterprise Linux deployment & acceptance handoff
- **Custom Benefit Description:**
  > Within 1 business day of Polar order confirmation, Delusion Labs reaches out from `enterprise@buttersauce.dev` to schedule the scoped rollout audit, policy-pack setup, and acceptance verification run.

## Operator Delivery Checklist (Manual Offline Signing)

1. Confirm Polar order ID, tier, holder organization/name, and term.
2. On the offline signing machine, run `scripts/sign-license-offline.py` with the encrypted `issuer-private.pem`.
3. Verify the signed JSON license locally against the release public key.
4. Deliver the license file from `support@buttersauce.dev` with `bsv license install <file>` instructions.
5. Record only non-sensitive metadata (order ID, tier, license ID, expiry, delivery timestamp) in `$HOME/bsv-launch-evidence/checkout/`. Never store card data or private keys in git.
