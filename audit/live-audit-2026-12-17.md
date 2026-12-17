# Live audit: WBDC Ignite Grant Round 14 (17 Dec 2026)

Grant: **WBDC Ignite Grant — Round 14 (Winter 2027)**, Women's Business Development Council.
Sources read by the production reader:

- Page: https://ctwbdc.org/ignite
- Official questions PDF: https://ctwbdc.org/wp-content/uploads/2026/12/WBDC-Ignite-Grant-R14-Official-Application-Questions.pdf
- Linked tutorial page: WBDC Grant Application Tutorial (Wizehive)

The reader fetched 3 documents, 21,891 characters, with no truncation.
The audit used the production reader, deterministic requirement scanner,
requirement merge, studio document mapping, Stark plan, writer prompt,
section parser and standards check. The AI extraction pass was not run.

Harness: a local scratch script (`practice/live-audit.practice.ts`, git-ignored). The tracked tests cover the same WBDC-style format with fixtures.

## What the funder asks

The official PDF has four sections:

- **Section A: Business Description** — question 1
- **Section B: How you would use the grant** — questions 2 to 8
- **Section C: Narrative of your business** — questions 9 to 16
- **Section D: Upload Supporting Documents** — uploads 17 to 26

The PDF states once: **"Each question has a 400-word limit."**
It also has an eligibility checklist with two accounting-system questions
and a profile prompt on the web page for preferred language. Those are
not narrative application questions.

## First read: gaps found

Before the fixes, the live read did **not** match the funder:

- The 16 numbered questions became **26 sentence fragments**. Multi-sentence
  questions such as 3, 6, 10, 11, 12 and 13 were split into separate boxes.
- Several official questions were missing, including question 1
  (Business Description), question 4 (Use of Funds) and question 5
  (Additional Project Funding).
- The **400-word limit was missing from all 26 prompts**. Studio boxes and
  Stark showed no limit, the draft plan fell back to 2,500 words, and an
  over-limit answer was not blocked.
- Profile and eligibility questions ("preferred language", "which digital
  accounting system") entered the narrative prompt list.

## Fixes made and rechecked

- A numbered question heading plus its paragraph is now one prompt, kept in
  document order. This restored all 16 official questions and their wording.
- A document-wide per-question limit is read and used only when a prompt has
  no own stated limit. Specific limits still win.
- Narrative filtering now accepts a question that ends in a period or starts
  with a polite or conditional request, and drops profile-only fields.
- The audit asserts the 16 official question openings and the 400-word cap,
  checks Stark labels map to writer `funderQuestions`, checks studio boxes
  and limits, and checks 400 words pass while 401 words block.

## Result by readiness level

| Level                           | Stark questions | Matches funder order | 400-word limit | Studio boxes | Writer mapping | 400 accepted / 401 blocked |
| ------------------------------- | --------------- | -------------------- | -------------- | ------------ | -------------- | -------------------------- |
| Pre-launch                      | 16              | Yes                  | 16 / 16        | 16           | Yes            | Yes / Yes                  |
| New business (under 1 year)     | 16              | Yes                  | 16 / 16        | 16           | Yes            | Yes / Yes                  |
| Established business (1+ years) | 16              | Yes                  | 16 / 16        | 16           | Yes            | Yes / Yes                  |

All three levels ask the same 16 funder questions in the same order.
Each Stark label `Funder question N` maps to `funderQuestions[N-1]`
in the writer prompt. The draft plan is `notice-prompts`, 16 sections,
6,400 total words (16 × 400). The parser clamps a 450-word answer to 400
words, and the standards check adds a blocking `section-word-limit` issue
at 401 words.

The legal gate was satisfied with saved facts in each test case, so the
audit reached the funder questions. **WBDC's own eligibility rules require
a woman-owned Connecticut business in operation for at least two years.**
Pre-launch and new-business founders are not eligible for this grant itself.
The table above confirms prompt parity across app readiness tracks, not
that WBDC accepts those founders.
