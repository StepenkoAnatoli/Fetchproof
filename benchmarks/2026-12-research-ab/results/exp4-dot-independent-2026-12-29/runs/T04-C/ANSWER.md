# Apache-2.0 redistribution and marketing

Yes: you may distribute a modified library commercially or otherwise, in source and compiled/object form. The four conditions in [Apache License 2.0 §4](https://www.apache.org/licenses/LICENSE-2.0) apply to redistribution.

## Release checklist

1. Give every recipient a copy of the complete Apache-2.0 license with **each** distribution. Put `LICENSE` in both source and binary packages as a simple implementation (§4.1).
2. Ensure every changed file carries a prominent notice of the changes (§4.2); for example, in modified source files, “Modified by Our Company.” A top-level changelog is useful but is not a replacement for the file-level notice. Make the modified-file attribution available with compiled distributions too, rather than relying on a source package that binary recipients might not receive.
3. In distributed derivative source, preserve upstream copyright, patent, trademark and attribution notices, except those not pertaining to any part of the derivative (§4.3).
4. Because upstream has a NOTICE file, include a readable copy of all applicable attribution notices in **both** releases (§4.4). You may omit only notices that do not pertain to any part of the derivative. The allowed places are a NOTICE file shipped with the derivative; accompanying source or documentation; or a generated display where such third-party notices normally appear. Packaging a `NOTICE` file at the top level of both archives is the simplest option. The NOTICE is informational and does not alter the license; you may add your own attribution alongside or as an addendum provided it does not appear to change the license.
5. You may add your own copyright and different or additional terms for your modifications or the derivative as a whole, provided you still comply with Apache-2.0 for the upstream work. There is no requirement in §4 to publish the modified source, license your modifications under Apache-2.0, or submit changes upstream. The license also contains a patent grant with a patent-litigation termination condition (§3). [Apache License §§3–5](https://www.apache.org/licenses/LICENSE-2.0)
6. Audit what actually ships in each package, including third-party components/assets bundled only into binaries, and fulfill their separate license requirements. ASF's packaging guidance recommends that each artifact's LICENSE and NOTICE accurately represent its contents; this is guidance, not extra universal Apache-2.0 terms. [ASF licensing how-to, “Guiding principle” and “Binary distributions”](https://apache.org/dev/licensing-howto.html)

## Marketing and trademarks

Apache-2.0 is not a general trademark license. Its §6 permits reasonable, customary use of the licensor's names and marks needed to describe the work's origin and reproduce NOTICE, not general branding or endorsement. [Apache License §6](https://www.apache.org/licenses/LICENSE-2.0)

If the marks belong to the Apache Software Foundation, the ASF policy further describes permissible nominative use: identify the actual upstream product only as much as reasonably needed, and do not imply sponsorship or endorsement. Use your own product name and logo. A truthful phrase such as “Our product includes a modified version of Apache [Project]” is an example of a descriptive reference, if consistent with the applicable rules. Do not market the derivative under a confusingly similar name or logo; use of an ASF logo outside stated exceptions requires written approval, and product branding is generally prohibited. [ASF Trademark Policy, “What is nominative use?”, “Specific ASF Trademark Policies,” and “Using ASF Trademarks in software product branding”](https://www.apache.org/foundation/marks/).

**Before shipping:** the specific library, actual LICENSE/NOTICE and dependency contents, trademark owner, jurisdiction and marketing design are not specified. An Apache-2.0 project is not necessarily ASF-owned. Confirm its actual mark policy and applicable local law, and obtain authorization for uses outside lawful descriptive references. This is a general license checklist, not project-specific legal clearance.

Evidence captured on 2026-12-29; gate PASS with warnings: single authority (Apache) for the license and conditional ASF guidance, plus unresolved project-specific details that cannot be determined without identifying the project.
