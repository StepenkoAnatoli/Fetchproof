# Engineering decision

**Approve redistribution subject to the packaging gate below. Do not approve branding with the upstream name or logo without a separate trademark review.**

Apache-2.0 permits modified source and binary distribution, including commercial redistribution (Apache License, [§§2, 4](https://www.apache.org/licenses/LICENSE-2.0.html)).

## Release checklist

1. Deliver the entire Apache-2.0 license to every recipient, in both distributions. Put LICENSE in each package (or an accompanying file delivered with it). A link alone is not a substitute for the license copy. [§4(a)](https://www.apache.org/licenses/LICENSE-2.0.html)
2. Mark every changed file visibly as changed by your company. Add a prominent change notice to each edited source file; do this during the build for the modified library. A general changelog alone does not replace the file notices. [§4(b)](https://www.apache.org/licenses/LICENSE-2.0.html)
3. In distributed derivative source code, keep the relevant upstream copyright, patent, trademark and attribution notices. You may omit those that concern no retained portion of the derivative. [§4(c)](https://www.apache.org/licenses/LICENSE-2.0.html)
4. Since upstream distributes NOTICE, include its applicable attribution entries in each distributed derivative, in legible form. The license allows a bundled NOTICE, accompanying source/documentation, or a generated display where third-party notices ordinarily appear. I recommend bundling NOTICE in the source archive and binary installer/archive. Remove only entries irrelevant to the derivative. NOTICE is informational, not a new license; you may append your own attributions without changing the license. [§4(d)](https://www.apache.org/licenses/LICENSE-2.0.html)
5. You may keep modifications proprietary and add your own copyright and licensing terms for modifications or the derivative as a whole, without overriding upstream Apache-2.0 compliance. There is no obligation in §4 to publish modified source merely because you distribute a binary. [§4, final paragraph](https://www.apache.org/licenses/LICENSE-2.0.html)
6. Note that the contributor patent grant covers only necessarily infringed claims described in §3; it terminates for that work if you initiate covered patent litigation. [§3](https://www.apache.org/licenses/LICENSE-2.0.html)

## Marketing and trademarks

- The software license does **not** license the licensor's trade names, trademarks, service marks or product names for promotional branding. Its exception is normal reasonable origin identification and reproduction of NOTICE. [§6](https://www.apache.org/licenses/LICENSE-2.0.html)
- Prefer an independently branded product with factual copy such as “Acme Library includes a modified version of Project X.” Avoid an upstream logo, upstream product name as your brand, and language suggesting endorsement or certification; obtain separate permission for branding beyond the origin-use exception. This is a conservative implementation of [§6](https://www.apache.org/licenses/LICENSE-2.0.html).
- If this is an Apache Software Foundation (ASF) project, its separate trademark policy permits narrow nominative use when needed to identify the project, limited to the necessary use, without implying sponsorship or endorsement. [ASF Trademark Policy, “What is nominative use?”](https://www.apache.org/foundation/marks/)
- ASF generally requires modified distributions to have a different name; limited exceptions are referenced in its downstream policy. Its marketing rules also distinguish identifying upstream software from using upstream marks to name or brand your product; logo and “Powered by” usages have special rules. [ASF Trademark FAQs, “May I distibute modified versions of Apache Software under the original name?”, “May I use Apache marks (names, logos) in software product names?”, “May I use Apache Powered by... marks or logos in software product names or logos?”](https://apache.org/foundation/marks/faq/)

## Unknowns / sign-off

I have not been told the project, trademark owner, jurisdiction, exact license and NOTICE contents, additional embedded dependencies, actual artifacts, modifications or proposed marketing copy. An Apache-2.0 project need not belong to ASF; apply its own owner's trademark rules if not ASF. Inspect the pinned upstream release, review all bundled component licenses, compare modified files, unpack both final artifacts and check that LICENSE/NOTICE actually ship. Have counsel review any intended prominent trademark usage or borderline local-law issues before campaign launch. This is an engineering compliance plan, not a legal opinion on the particular product.
