# OSINT Investigation Report

Template: MyRecon OSINT investigation report, version 2026-11-29
Source: https://www.myrecon.xyz/templates/osint-investigation-report-template.html
Licence: free to use, copy and adapt.

Delete the guidance in [square brackets] before you share the report.

---

## Cover

- Case title:
- Case reference:
- Prepared by (analyst):
- Prepared for (client or team):
- Report date (UTC):
- Classification / handling: [e.g. Internal, Confidential]
- Version: [1.0, and list revisions at the end]

## 1. Scope and authorisation

- Requested by and date:
- Authorisation basis: [contract, written consent, your own accounts, legal duty]
- Questions in scope: [list each question as a sentence]
- Out of scope: [what you were told not to do or look at]
- Method limits: [public sources only, no account creation, no contact with the subject, etc.]

## 2. Executive summary

[Three to five sentences. Answer each question in scope, give the confidence for each answer, and name the most important limitation.]

| Question | Answer | Confidence |
|---|---|---|
| | | Confirmed / Probable / Possible / Unresolved |

## 3. Starting selectors

[Every identifier you started from, and where it came from.]

| Selector | Type | Provided by | Date received |
|---|---|---|---|
| | username / email / domain / phone / name / image | | |

## 4. Method and tools

| Tool or source | Version or URL | Date and time run (UTC) | What it was used for |
|---|---|---|---|
| | | | |

[Note any searches that returned nothing. "Not found" and "not checked" are different results.]

## 5. Findings

[One row per finding. Each finding must point to an evidence item in Appendix A.]

| ID | Finding | Source URL | Evidence item | Confidence | Corroborated by |
|---|---|---|---|---|---|
| F1 | | | E1 | | |

## 6. Analysis

- How the findings connect:
- Alternative explanations considered: [same username used by different people, impersonation, recycled handles]
- Why each alternative was accepted or rejected:

## 7. Limitations and unknowns

- Sources that were unavailable, rate-limited or behind a login:
- Results marked unknown or ambiguous:
- Facts that could change the conclusions:

## 8. Conclusions and recommendations

[Answer each question again in plain language. Recommend next steps that stay within the authorisation.]

## Appendix A: Evidence log

[Attach or paste the evidence log. Use osint-evidence-log-template.csv.
For each saved file, record its filename, source URL, time captured in UTC
and SHA-256 digest. Record an edited or redacted copy as a separate file.]

## Appendix B: Confidence scale

- Confirmed: verified at the original source and supported by at least one independent source.
- Probable: verified at the original source, with consistent but not independent support.
- Possible: a single unverified signal, such as a matching username.
- Unresolved: conflicting, ambiguous or unavailable evidence.

## Revision history

| Version | Date | Change | By |
|---|---|---|---|
| 1.0 | | First issue | |
