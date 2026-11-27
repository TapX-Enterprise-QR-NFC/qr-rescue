# QR Rescue: documented demonstration

These four screenshots were supplied by TapX on 27 November 2026. They show the tool's **synthetic torn-QR demonstration**, linking to `https://tapx.pk/`. They are evidence of this particular interface and recovery example, not a customer case study or a measured real-world recovery rate.

Try the [free QR repair tool](https://tapx.pk/resources/free-tools/qr-repair), read the [source and limitations](../../README.md), or [contribute an improvement](../../CONTRIBUTING.md).

## Damaged input and reconstructed output

![A synthetic damaged QR beside a successfully reconstructed version-4, level-H output.](01-damaged-qr-success.png)

The marked input contains two damaged rectangles, including a missing upper-left finder area. This run reports a version-4, 33 × 33 output at correction level H: **775 readable data bits preserved, 25 missing data bits solved, and 81 structural modules restored**. The recovered text is `https://tapx.pk/`. These counts apply to this demonstration only; structural modules are distinct from recovered payload bits.

## Marking the surviving evidence

![Manual corner and damage controls with version 4 and a threshold of 127.](02-marked-evidence-controls.png)

Four outer symbol corners are selected clockwise, with the white border excluded. Two damage regions are marked. The selected grid is version 4, the light/dark threshold is 127, and inverted colours are off. Accurate alignment and trustworthy unmarked data are assumptions of assisted recovery. Keyboard controls are available as an alternative to drawing.

## Verification and download controls

![Two-reader agreement, recovered text, PNG and SVG downloads, and an optional JSON content setting.](03-verified-result-downloads.png)

The interface reports a unique parity solution and agreement between two independent readers on the output text. It displays the recovered destination as text without opening it automatically. PNG and SVG exports contain that encoded content. The JSON report omits decoded content by default; including it is a separate opt-in. A readable result does not authenticate a product, validate payment details, or establish that a destination is safe.

## Mathematical evidence and explicit report opt-in

![Four recovery blocks showing unknown bits, rank and equations; decoded-content inclusion is checked.](04-parity-evidence-report.png)

The first two blocks report 16 and 9 unknown bits, with matching ranks of 16 and 9. The remaining two blocks have no unknown bits. Each row lists 128 parity equations. Full rank is assessed per block, alongside parity consistency and output decoding; the number of equations alone is not a recovery guarantee. In this screenshot the optional **Include decoded content in the JSON report** setting is deliberately checked, so a report downloaded in that state includes the payload.

## What this evidence establishes

- The displayed example recovers the known public demonstration payload.
- The workflow exposes alignment controls, recovery counts, block evidence and output verification.
- The example depends on the selected geometry, threshold, format information and unmarked modules being trustworthy.
- It does not establish recovery of every half-missing QR, phone/print performance, customer outcomes or the authenticity of an encoded destination.

Original QR Rescue work and screenshots: **TapX.pk**. Source code remains under the repository's MIT license; retain TapX and upstream notices. Screenshots document TapX branding and the interface and do not grant rights to impersonate TapX or claim endorsement. Never contribute private QR images, credentials, payment details or customer data.
