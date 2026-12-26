# Our own breach records

One JSON file per breach, named like the story in `../breach-stories/`. When a
record exists it replaces the Have I Been Pwned (HIBP) entry for that breach on
the page, in the Android feed and in the public API. A record can also exist for
a breach HIBP does not list. The build stops if a record breaks a rule below.

## Rules

- Every fact names a source from the record's own `sources` list, and somebody
  has opened that page and found the fact in it.
- At least two publishers. A page on haveibeenpwned.com cannot be a source.
- If the only public count was made by HIBP, use it as reported elsewhere and
  say so in `count.by`. Never present somebody else's count as ours. If there is
  no reliable count, set `count` to `null` and the page says "number not known".
- What a hacker says stays "according to the hacker".
- Write `summary` ourselves. Never paste or lightly reword HIBP's description.
- Unproven claims go in `disputed`, not in `exposed`.
- Set `sensitive` to `true` for adult, dating, health, political or similar
  sites. That removes the email check from the page.
- We never download or hold leaked data to make a record.
- Every record also needs a story in `../breach-stories/`.

## Dates

- `incident`: when it happened, as far as a source can say. The label says what
  the date really is, for example "Newest records in the file".
- `public`: when it became public. New entries are sorted by this date.
- `checked`: when we last opened every source.
