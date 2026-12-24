# Changelog

All notable changes to this project are documented here. Format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); the project aims for
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.1.2]

### Changed

- Code comments cleaned up. No functional changes.

## [0.1.1]

### Fixed

- `require('@nexenio/zugferd-ts')` no longer crashes. The CommonJS build had no
  `import.meta.url` and failed on load.

## [0.1.0]

### Fixed

- **CII `TaxTotalAmount` (BT-110) now carries `@currencyID`.** EN16931 rule
  `BR-CO-15` selects the tax total by document currency, so the missing attribute
  made strict validators read it as `0` and falsely fail "grand total = net + VAT"
  on any invoice with non-zero tax. Verified against four independent validators
  (lib `validateXml`, Mustangproject CLI 2.23.1, and the EU ITB / EN16931
  reference validator in both pass and fail directions).

### Changed

- `pdf-lib` is now bundled into `dist` (tsup `noExternal`) and moved to
  `devDependencies`. The published package is self-contained with no `file:`
  dependency for consumers to resolve.

### Added

- Regression test covering a non-zero-tax (S, 19%) EN16931 invoice through
  XSD + EN16931 Schematron.
- GitHub Actions CI (build, typecheck, lint, test on Node 20 & 22).

### Initial library

- Initial library: ZUGFeRD 2.x / Factur-X (CII) and XRechnung (UBL + CII)
  generation, PDF/A-3b embed/extract, parsing, and validation
  (Factur-X XSD, EN16931 Schematron, PDF/A-3b structural subset).
