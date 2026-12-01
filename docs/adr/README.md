# Architecture Decision Records

An ADR records **one** significant decision: the context, what we chose, and the consequences we
accept. ADRs are immutable once accepted. To change a decision, write a new ADR that
**supersedes** the old one.

Template: [`TEMPLATE.md`](TEMPLATE.md).

| #    | Decision                                                                                                                                     | Status                     |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| 0001 | [Modular monolith with hexagonal modules](0001-modular-monolith.md)                                                                          | Accepted                   |
| 0002 | [Functions + factory DI, one composition root](0002-factory-di.md)                                                                           | Accepted                   |
| 0003 | [Result types for expected failures](0003-result-types.md)                                                                                   | Accepted                   |
| 0004 | [Append-only ledger for money](0004-append-only-ledger.md)                                                                                   | Accepted                   |
| 0005 | [Unit of Work across modules](0005-unit-of-work.md)                                                                                          | Accepted                   |
| 0006 | [CQRS-lite: query functions for reads](0006-cqrs-lite-reads.md)                                                                              | Accepted                   |
| 0007 | [External data behind an anti-corruption layer](0007-external-data-acl.md)                                                                   | Accepted                   |
| 0008 | [Server-side, injectable randomness and time](0008-injected-rng-clock.md)                                                                    | Accepted                   |
| 0009 | [Lint-enforced architecture boundaries](0009-lint-enforced-boundaries.md)                                                                    | Accepted                   |
| 0010 | [Nix flake + direnv dev environment](0010-nix-dev-environment.md)                                                                            | Accepted                   |
| 0011 | [Track cards at printing × finish granularity](0011-printing-level-ownership.md)                                                             | Accepted                   |
| 0012 | [Better Auth for identity only, behind a port](0012-better-auth-identity-only.md)                                                            | Accepted                   |
| 0013 | [Daily price history and a store transaction ledger](0013-price-history-and-store-ledger.md)                                                 | Accepted                   |
| 0014 | [Price singles at market value and sealed product at MSRP](0014-pricing-sources.md)                                                          | Accepted                   |
| 0015 | [Official product photos and key art from Wizards Play Network pages](0015-wpn-product-imagery.md)                                           | Accepted                   |
| 0016 | [A browser-safe public API per module (`client.ts`)](0016-client-safe-module-api.md)                                                         | Accepted                   |
| 0017 | [One card search language, shared by every module that searches cards](0017-shared-card-search.md)                                           | Accepted                   |
| 0018 | [Live updates: Postgres LISTEN/NOTIFY and Server-Sent Events](0018-live-updates.md)                                                          | Accepted                   |
| 0019 | [Store what each card does, worked out by the catalog sync and versioned](0019-precomputed-card-features.md)                                 | Accepted                   |
| 0020 | [Import every paper set's printings, as reference sets, for real collections](0020-reference-sets.md)                                        | Accepted                   |
| 0021 | [Never sell sealed product for less than its contents sell back for](0021-sealed-value-floor.md)                                             | Accepted (amended by 0024) |
| 0022 | [Serve LLM tools from one registry, over MCP and OpenAPI, signed in with access tokens](0022-llm-tool-api.md)                                | Accepted                   |
| 0023 | [Make `pnpm check` incremental, and size the design doc and lesson to the feature](0023-faster-checks-and-a-process-sized-to-the-feature.md) | Accepted                   |
| 0028 | [Mount one Better Auth route: the Authentik callback](0028-authentik-callback-route.md)                                                      | Accepted                   |
| 0024 | [Sell at the official MSRP by default; make value-based pricing an admin switch](0024-msrp-pricing-by-default.md)                            | Accepted                   |
| 0031 | [Give contents to sealed products MTGJSON hasn't filled in, from data files](0031-sealed-contents-overrides.md)                              | Accepted                   |
| 0032 | [Rate limited cards from 17Lands' public data dumps](0032-17lands-public-data.md)                                                            | Proposed                   |
