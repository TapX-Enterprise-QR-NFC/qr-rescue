# Contributing to QR Rescue

Contribute at https://github.com/TapX-Enterprise-QR-NFC/qr-rescue. Fork the repository, create a branch and submit a pull request. You can also open an issue with a synthetic reproduction. Maintainers review changes before merging; public download access does not grant direct write access.

1. Reproduce a failure with a generated or explicitly consented QR image. Never attach private credentials, customer documents, payment details or personal contact cards.
2. Record QR version/correction level where known, damage location, input dimensions, browser/OS, expected bytes and actual result. Clearly label synthetic fixtures.
3. Add a meaningful regression: exact recovered bytes or matrix; or an explicit refusal when evidence is insufficient. Do not approve an output because it merely looks like a QR.
4. Run `npm test` and `npm run build`. Exercise both a successful recovery and a failure path. Check keyboard editing and small screens for UI changes.
5. Explain assumptions and runtime/memory costs. Keep processing local. An optional cloud decoder must be separately opt-in and must never receive existing files silently.

Recovery criteria: preserve unmarked data bits, unique solution per block, all parity syndromes zero, and independently decode the final output. Never replace missing content with a plausible URL, scrape a likely business link or silently re-target a QR. Do not call parity verification an authenticity certificate.

Proposed roadmap: multiple-photo module evidence fusion; better alignment proposals; uncertainty-aware sampling; block-level errors-plus-erasures decoding; structured-append and metadata-preserving decoding; decoder diversity; opt-in photographed damage corpus; accessibility improvements. These are not implemented features of version 0.1.

Use small pull requests. Include the same MIT license for new original source and retain dependency notices. Credit research and any reused code accurately.
