---
type: fixed
---
**A saved answer the library marked "Not sure" after a failed memory search reads back as "not sure" from captured account evidence.** With `accountEvidence: true`, the captured state left out the turn's iteration count, so an answer whose memory search timed out, or found nothing above the score floor, was explained as "not assessed" and the library's own warning line was shown as the model's words. The key is now captured and the evidence version is raised. Evidence filed by 21.4.0 to 21.7.0 cannot be told apart from good evidence, so a reader on this release explains those filings from the whole recording instead, under the same byte ceiling. A store that reports no digests now keeps the recording under the ordinary index instead of refusing the whole filing.
